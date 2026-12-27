import { type AgentRuleChoices, ruleInForce, whyAgentMayNot } from "./agent-rules";
import { entered, recordOf, withRecord } from "./check-return";
import { type CheckReturnParts, createCheckReturns } from "./check-return-runner";
import { crewRefusalFile, crewReplyFile } from "./crew";
import { PAUSED, noCrewPlan, withCrewReply } from "./crew-plan";
import { whyOutsidePlan } from "./crew-outside-plan";
import type { DispatchRunner, DispatchParts } from "./dispatch-runner";
import type { SavedDispatches } from "./dispatch-queue";
import { messageOf } from "./error-message";
import {
	FOLLOW_UP_LIMIT, FOLLOW_UP_PROBLEMS, FOLLOW_UP_WAITS, hasResetWait, type FollowUp, type FollowUpAnswer, type FollowUpChange, type FollowUpList, type FollowUpProblem, type FollowUpSend, type FollowUpSession,
	type FollowUpSettled, type FollowUpTarget, type FollowUpTyped, type FollowUpView, followUpPaste, followUpTextProblem, pressOverrides, readFollowUpRequest,
} from "./follow-up";
import type { Repository } from "./model";
import type { PullRequestList } from "./pull-requests";
import { loopOf, withReviewMessageRemoved } from "./review-loop";
import { createTurns } from "./turns";

/**
 * The follow-ups that wait for each worker, and when each is typed (issue
 * 1239). The main process and the mock engine run this same code over their
 * own parts.
 *
 * - One is typed only into an agent that runs and can read it, checked and
 *   written in one turn by the engine.
 * - It is saved as being typed before it is typed, and removed once Enter
 *   went, so a quit at any moment never types it twice.
 * - The person's own goes by itself. The orchestrator's goes by itself only
 *   inside an approved plan and where the provider rules allow it; any other
 *   waits for a press.
 * - A worker sent back takes a place of Dispatch's again before it is typed.
 * - A failing check of a worker's pull request is sent the same way (issue
 *   1246, ./check-return-runner.ts).
 */
export interface FollowUpParts extends CheckReturnParts {
	saved: DispatchParts["saved"];
	dispatch: Pick<DispatchRunner, "sendBack">;
	repositories(): Promise<readonly string[]>;
	includes(repository: string): Promise<boolean>;
	/** The repository as it is now, or null when it is not listed. */
	find(repository: string): Promise<Repository | null>;
	/** The agents running in a worktree, the newest first. */
	sessions(worktree: string): FollowUpSession[];
	/** Type into one (`TerminalSessions.followUp`). */
	type(session: string, text: string, enter: boolean, settled: (outcome: FollowUpSettled) => void): FollowUpTyped;
	/** Whether an agent sleeps in the worktree. */
	asleep(repository: string, worktree: string): Promise<boolean>;
	/** Whether the sessions are known and stay: false while the app starts and quits. */
	ready(): boolean;
	/** Why another running copy of the app has the queue, or null when this one does. */
	elsewhere(): string | null;
	/** Whether Orchestration is on: with it off no card shows a message, so none is typed. */
	enabled(): Promise<boolean>;
	/** Whether the review loop is on: with it off a review's points are not typed by themselves. */
	reviewing(): Promise<boolean>;
	rules(): Promise<AgentRuleChoices>;
	newId(): string;
	tell(list: FollowUpList): void;
}

/** A `timber crew send` to queue. `why` holds it for the person. */
export interface OrchestratorFollowUp {
	/** The request's id. */
	id: string;
	session: string;
	worktree: string;
	/** The saved agent meant, or null when none runs there. */
	agent: string | null;
	text: string;
	why: string | null;
}

export interface FollowUpRunner {
	/** A repository's follow-ups, or null for a repository not in the list. */
	read(repository: string): Promise<FollowUpList | null>;
	change(request: unknown): Promise<FollowUpAnswer>;
	/** Queue a person's message that goes once a plan limit reset (issue 1247). Answers why not, or null. */
	waitForReset(repository: string, wait: { worktree: string; session: string; text: string; notBefore: string }): Promise<string | null>;
	/** Drop what waits for a reset that is still to come, as when the worker went on or was switched. */
	dropWaits(repository: string, worktree: string): Promise<void>;
	/** Queue the orchestrator's message. Answers why not, or null. */
	fromOrchestrator(repository: string, send: OrchestratorFollowUp): Promise<string | null>;
	/** Type what can be typed now, and tell where each stands. */
	look(repository: string): Promise<void>;
	/** Look at every repository. */
	lookAll(): void;
	/** Hear a read of a repository's pull requests that began at `startedAt` (issue 1246). */
	checksRead(repository: string, list: PullRequestList, startedAt: number): Promise<void>;
	/** A worker's agent ended a turn, or was found ready. */
	ready(worktree: string): void;
}

/**
 * The person asked for this one just now, which an agent that is not offered
 * needs. `typeOnly` types it with no Enter, over what stops Enter. `ahead`, a
 * press of Send, passes the ones that wait before it.
 */
interface Press {
	id: string;
	typeOnly: boolean;
	ahead: boolean;
}

/** What is read once for judging every follow-up of a repository. */
interface Sources {
	saved: SavedDispatches;
	choices: AgentRuleChoices;
	reviewing: boolean;
}

/** Where one follow-up stands: the session to type it into, or why it waits. */
type Standing =
	| { type: FollowUpSession; enter: boolean }
	/** `queues` holds back the ones after it. */
	| { reason: string; send: FollowUpSend; queues?: true };

const refused = (message: string): FollowUpAnswer => ({ outcome: "refused", message });
const DONE: FollowUpAnswer = { outcome: "done" };
const GONE = "That message is gone. It may have been sent.";
const BEING_TYPED = "It is being typed now.";
const NOT_STARTED = "Timber is still looking for its sessions.";

const followUpsOf = (saved: SavedDispatches) => saved.followUps ?? [];

/** The saved value with one follow-up changed, or taken out with null. */
const changed = (saved: SavedDispatches, id: string, next: (entry: FollowUp) => FollowUp | null): SavedDispatches =>
	({ ...saved, followUps: followUpsOf(saved).flatMap(entry => entry.id === id ? next(entry) ?? [] : [entry]) });

/** The saved value with the reply to a `send` that was not answered. */
function answered(saved: SavedDispatches, { id, ask }: FollowUp, text: string): SavedDispatches {
	return ask === undefined ? saved : { ...saved, crewPlan: withCrewReply(saved.crewPlan ?? noCrewPlan(), { id, session: ask.session }, text) };
}

/** The saved value with a try counted for a message about failing checks that was entered. */
function counted(saved: SavedDispatches, { worktree, check }: FollowUp, agent: string | null): SavedDispatches {
	if (check === undefined) return saved;
	const records = saved.checkReturns ?? [];
	return { ...saved, checkReturns: withRecord(records, entered(recordOf(records, worktree, check.pull), check, agent)) };
}

const targetOf = ({ id, agent, conversation }: FollowUpSession): FollowUpTarget => ({ session: id, agent, conversation });

/** The session that runs what the message was written for: its conversation, else its session. */
function writtenFor(sessions: readonly FollowUpSession[], target: FollowUpTarget | undefined): FollowUpSession | undefined {
	if (target === undefined) return undefined;
	const conversation = target.conversation === null ? undefined : sessions.find(session => session.conversation === target.conversation);
	return conversation ?? sessions.find(session => session.id === target.session && (target.conversation === null || session.conversation === null));
}

/** What a message written on a card is for: the session the card shows, also one whose agent ended meanwhile, so no other gets it. */
function writtenTo(sessions: readonly FollowUpSession[], shown: string | null): FollowUpTarget | undefined {
	const session = shown === null ? sessions[0] : sessions.find(each => each.id === shown);
	if (session !== undefined) return targetOf(session);
	return shown === null ? undefined : { session: shown, agent: null, conversation: null };
}

/** Why nothing of a repository may be changed by this copy of the app, or null. */
export async function whyNoChange(parts: Pick<FollowUpParts, "includes" | "elsewhere">, repository: string): Promise<string | null> {
	return await parts.includes(repository) ? parts.elsewhere() : "That repository is not in this app's list.";
}

/** A press on a worker's card: refused where this copy may change nothing, else applied in the repository's turn, and looked at after. */
export async function pressedIn<Answer>({ parts, turn, repository, refused, apply, after }: {
	parts: Pick<FollowUpParts, "includes" | "elsewhere">;
	turn: <Value>(repository: string, run: () => Promise<Value>) => Promise<Value>;
	repository: string;
	refused: (message: string) => Answer;
	apply: () => Promise<Answer>;
	after: () => Promise<void>;
}): Promise<Answer> {
	const why = await whyNoChange(parts, repository);
	if (why !== null) return refused(why);
	return turn(repository, async () => {
		const answer = await apply().catch((error: unknown) => refused(messageOf(error)));
		await after();
		return answer;
	});
}

/** What a press of Send lets through: the message as it now is. */
function released({ held: _held, sending: _sending, problem: _problem, notBefore: _notBefore, ask, ...entry }: FollowUp): FollowUp {
	return entry.from !== "person" || ask !== undefined ? { ...entry, approved: true } : entry;
}

export function createFollowUpRunner(parts: FollowUpParts): FollowUpRunner {
	const turn = createTurns();
	/** The ones being typed by this run. Saved as being typed and not here, one was cut short by a quit. */
	const inFlight = new Set<string>();
	/** The ones that went and could not be taken out of the file: never typed again. */
	const gone = new Set<string>();
	/** The workers no place was free for, when last tried. */
	const noPlace = new Set<string>();
	const told = new Map<string, string>();

	const now = () => parts.clock?.now() ?? Date.now();
	/** Whether it still waits for a plan limit to reset. */
	const early = ({ notBefore }: FollowUp) => notBefore !== undefined && Date.parse(notBefore) > now();

	const change = (repository: string, next: (saved: SavedDispatches) => SavedDispatches) => parts.saved.change(repository, next);

	const sources = async (repository: string): Promise<Sources> => {
		const [saved, choices, reviewing] = await Promise.all([parts.saved.read(repository), parts.rules(), parts.reviewing()]);
		return { saved, choices, reviewing };
	};

	const problemOf = ({ id, sending, problem }: FollowUp): FollowUpProblem | undefined => problem ?? (sending === true && !inFlight.has(id) ? "quit" : undefined);

	/** Why a message the person did not write waits for them, or null when the app may type it. */
	function whyNeedsPress({ saved, choices, reviewing }: Sources, entry: FollowUp, session: FollowUpSession): string | null {
		if (entry.from === "person" || entry.approved === true) return null;
		if (entry.from === "review" && !reviewing) return "The review loop is off.";
		if (entry.ask !== undefined) return entry.ask.why;
		if (saved.crewPlan?.paused === true) return PAUSED;
		return whyOutsidePlan(saved, entry.worktree, session.name ?? "")
			?? whyAgentMayNot({ agent: session.agent, name: session.name ?? "this agent", act: "follow-up", by: "app", inApprovedPlan: true }, choices);
	}

	/** Why the agent cannot read it now, or the session that can. An agent that is not offered is typed to only on a press. */
	function readBy({ choices }: Sources, session: FollowUpSession, press: Press | null): Standing {
		if (session.block !== null) {
			const over = pressOverrides(session.block);
			if (press?.typeOnly === true && over) return { type: session, enter: false };
			return { reason: FOLLOW_UP_WAITS[session.block], send: over ? "paste" : null, queues: true };
		}
		const rule = ruleInForce(session.agent, choices.agentSignInKinds);
		return press === null && rule?.allows === "not-offered" ? { reason: rule.why, send: "send" } : { type: session, enter: true };
	}

	/** Why it waits whoever runs in its worktree, when only a press lets it go now, or null. */
	function heldBack({ saved }: Sources, entry: FollowUp, press: Press | null): Standing | null {
		if (entry.held === true) return { reason: FOLLOW_UP_WAITS.held, send: "send" };
		if (press !== null) return null;
		// It holds no other back: the person may want something said before the reset.
		if (early(entry)) return { reason: FOLLOW_UP_WAITS.reset, send: "send" };
		// A check typed into a worker that waits for its reset would start a turn, and that drops the wait.
		if (entry.from === "checks" && hasResetWait(followUpsOf(saved), entry.worktree)) return { reason: FOLLOW_UP_WAITS.reset, send: "send" };
		// A review reads what is there now, so what would start a turn by itself waits for it.
		return entry.from !== "person" && loopOf(saved, entry.worktree)?.state.kind === "reviewing" ? { reason: FOLLOW_UP_WAITS.review, send: "send" } : null;
	}

	async function standing(repository: string, from: Sources, entry: FollowUp, press: Press | null): Promise<Standing> {
		if (inFlight.has(entry.id)) return { reason: FOLLOW_UP_WAITS.sending, send: null, queues: true };
		const problem = problemOf(entry);
		if (problem !== undefined) return { reason: FOLLOW_UP_PROBLEMS[problem], send: problem === "pasted" ? null : "again", queues: true };
		const waits = heldBack(from, entry, press);
		if (waits !== null) return waits;
		const sessions = parts.sessions(entry.worktree);
		if (sessions.length === 0) return { reason: await noSession(repository, entry), send: null };
		const session = writtenFor(sessions, entry.target) ?? plannedFor(from, entry);
		// Only a press of Send gives it to another than the one it was written for.
		if (session === undefined && press?.ahead !== true) return { reason: FOLLOW_UP_WAITS[entry.target === undefined ? "fresh" : "other"], send: "send" };
		return standingAt(repository, from, entry, session ?? sessions[0]!, press);
	}

	/** The app's own message is a whole task for whoever the approved plan gives the worker to now, as after a switch at a limit. */
	function plannedFor({ saved, choices }: Sources, { from, approved, worktree }: FollowUp): FollowUpSession | undefined {
		return from === "checks" && approved !== true ? checks.automaticSession(saved, choices, worktree) ?? undefined : undefined;
	}

	/** Where it stands with the session it would be typed into. */
	function standingAt(repository: string, from: Sources, entry: FollowUp, chosen: FollowUpSession, press: Press | null): Standing {
		const why = whyNeedsPress(from, entry, chosen);
		if (why !== null) return { reason: why, send: "send" };
		const at = readBy(from, chosen, press);
		// One about failing checks goes on a fresh read, however it was approved: only the press itself passes an older one.
		const unread = press === null && entry.from === "checks" && "type" in at ? checks.gate(repository, entry) : null;
		return unread === null ? at : { reason: unread, send: "send", queues: true };
	}

	async function noSession(repository: string, { worktree, target }: FollowUp): Promise<string> {
		if (await parts.asleep(repository, worktree)) return FOLLOW_UP_WAITS[target?.conversation == null ? "asleepUnknown" : "asleep"];
		// Only a conversation that can be told again goes by itself.
		return target?.conversation == null ? FOLLOW_UP_WAITS.gone : FOLLOW_UP_WAITS.ended;
	}

	/** Why nothing is typed at all, or null. */
	async function whyNothingGoes(): Promise<string | null> {
		if (!parts.ready()) return NOT_STARTED;
		return parts.elsewhere() ?? (await parts.enabled() ? null : "Orchestration is off.");
	}

	/** Take one out, or note what stopped its Enter. */
	async function settle(repository: string, entry: FollowUp, agent: string | null, outcome: FollowUpSettled, claim: { undo(): Promise<void> }): Promise<void> {
		await turn(repository, async () => {
			try {
				await change(repository, saved => {
					const next = changed(saved, entry.id, current => {
						if (outcome === "entered") return null;
						const { sending: _sending, ...kept } = current;
						return { ...kept, problem: outcome };
					});
					return outcome === "entered" ? counted(next, entry, agent) : next;
				});
			} catch {
				// Never typed again in this run; the file still says it was being typed.
				if (outcome === "entered") gone.add(entry.id);
			}
			inFlight.delete(entry.id);
			if (outcome !== "entered") await claim.undo().catch(() => {});
		});
		await look(repository);
	}

	/** Save that it is being typed, then type it. Nothing is typed when that cannot be saved. */
	async function typeIn(repository: string, entry: FollowUp, session: FollowUpSession, enter: boolean): Promise<void> {
		const claim = enter ? await parts.dispatch.sendBack(repository, entry.worktree) : { undo: async () => {} };
		if (claim === null) {
			noPlace.add(entry.worktree);
			return;
		}
		noPlace.delete(entry.worktree);
		try {
			await change(repository, saved => changed(saved, entry.id, current => ({ ...current, target: targetOf(session), sending: true })));
		} catch (error) {
			await claim.undo().catch(() => {});
			throw error;
		}
		inFlight.add(entry.id);
		const result = parts.type(session.id, followUpPaste(entry), enter, outcome => void settle(repository, entry, session.name, outcome, claim).catch(() => {}));
		if (result.outcome === "typed" && enter) return;
		// Typed with no Enter it stays, for the person to send; not typed at all, it waits as before.
		try {
			await change(repository, saved => changed(saved, entry.id, current => {
				const { sending: _sending, ...kept } = current;
				return result.outcome === "typed" ? { ...kept, problem: "pasted" } : kept;
			}));
		} finally {
			// Where that cannot be saved, the file still says it was being typed, so only a press types it.
			inFlight.delete(entry.id);
			if (result.outcome !== "typed") await claim.undo().catch(() => {});
		}
	}

	/** Each follow-up of a repository with where it stands, in order. One that waits for its agent holds back the ones after it for the same worker. */
	async function judge(repository: string, press: Press | null): Promise<[FollowUp, Standing][]> {
		const from = await sources(repository);
		const queued = new Set<string>();
		// One being typed is not passed even by a press: the two would end up in one message.
		const typing = new Set(followUpsOf(from.saved).filter(entry => inFlight.has(entry.id)).map(entry => entry.worktree));
		const judged: [FollowUp, Standing][] = [];
		for (const entry of followUpsOf(from.saved)) {
			if (gone.has(entry.id)) continue;
			const pressed = press?.id === entry.id ? press : null;
			let at = await standing(repository, from, entry, pressed);
			const goes = "type" in at || at.queues === true;
			const passes = pressed?.ahead === true && !typing.has(entry.worktree);
			if (goes && !passes && queued.has(entry.worktree)) at = { reason: FOLLOW_UP_WAITS.queued, send: null, queues: true };
			if (goes) queued.add(entry.worktree);
			judged.push([entry, at]);
		}
		return judged;
	}

	async function deliver(repository: string, press: Press | null): Promise<void> {
		if (await whyNothingGoes() !== null) return;
		const next = (await judge(repository, press)).filter(([, at]) => "type" in at);
		for (const [entry, at] of next) {
			if ("type" in at) await typeIn(repository, entry, at.type, at.enter);
		}
	}

	async function viewsOf(repository: string): Promise<FollowUpList> {
		const stopped = await whyNothingGoes();
		const judged = await judge(repository, null);
		const followUps = judged.map(([entry, at]): FollowUpView => {
			const { id, worktree, from, text, held } = entry;
			const sending = inFlight.has(id);
			const waits = "type" in at ? { reason: noPlace.has(worktree) ? FOLLOW_UP_WAITS.place : FOLLOW_UP_WAITS.sending, send: null } : at;
			const reason = stopped !== null && !sending ? stopped : waits.reason;
			return { id, worktree, from, text, reason, send: stopped === null ? waits.send : null, held: held === true, sending, ...(early(entry) ? { notBefore: entry.notBefore } : {}) };
		});
		const cards = stopped === null ? await sources(repository).then(from => checks.views(repository, from.saved, from.choices)) : [];
		return { repository, followUps, checks: cards };
	}

	async function tell(repository: string): Promise<void> {
		if (!await parts.includes(repository)) return;
		const list = await viewsOf(repository);
		const text = JSON.stringify(list);
		if (text === (told.get(repository) ?? JSON.stringify({ repository, followUps: [], checks: [] }))) return;
		told.set(repository, text);
		parts.tell(list);
	}

	/** Type what can go, then tell. */
	async function lookNow(repository: string, press: Press | null = null): Promise<void> {
		// What could not be read or saved is tried again at the next change.
		await deliver(repository, press).catch(() => {});
		await tell(repository).catch(() => {});
	}

	async function look(repository: string): Promise<void> {
		const waiting = followUpsOf(await parts.saved.read(repository));
		if (waiting.length === 0 && !told.has(repository) && !checks.hasRead(repository)) return;
		await turn(repository, () => lookNow(repository));
		// An agent that started since the last read is sent what fails. Not awaited: the logs may take seconds.
		if (checks.hasRead(repository)) void checks.again(repository).catch(() => {});
		// Before the first read, a waiting message about failing checks asks for one.
		else if (waiting.some(entry => entry.from === "checks")) await checks.schedule(repository).catch(() => {});
	}

	async function whyNotAdded(repository: string, worktree: string, text: string): Promise<string | null> {
		const problem = followUpTextProblem(text);
		if (problem !== null) return problem;
		const listed = await parts.find(repository);
		if (worktree === repository || !listed?.worktrees.some(each => each.path === worktree)) return "That worker's worktree is not there any more.";
		const waiting = followUpsOf(await parts.saved.read(repository)).filter(entry => entry.worktree === worktree).length;
		return waiting < FOLLOW_UP_LIMIT ? null : `${FOLLOW_UP_LIMIT} messages wait for this worker already. Remove one first.`;
	}

	async function add(repository: string, { worktree, session, text }: Extract<FollowUpChange, { kind: "add" }>): Promise<FollowUpAnswer> {
		const why = await whyNotAdded(repository, worktree, text);
		if (why !== null) return refused(why);
		const sessions = parts.sessions(worktree);
		const id = parts.newId();
		const target = writtenTo(sessions, session);
		const entry: FollowUp = { id, worktree, from: "person", text, ...(target === undefined ? {} : { target }) };
		await change(repository, saved => ({ ...saved, followUps: [...followUpsOf(saved), entry] }));
		await lookNow(repository, { id, typeOnly: false, ahead: false });
		return DONE;
	}

	const checks = createCheckReturns({
		parts,
		read: repository => parts.saved.read(repository),
		change,
		includes: parts.includes,
		sessions: parts.sessions,
		rules: parts.rules,
		whyNothingGoes,
		newId: parts.newId,
		writtenTo,
		turn,
		lookNow: (repository, pressed) => lookNow(repository, pressed === undefined ? null : { id: pressed, typeOnly: false, ahead: false }),
	});

	/** A change to one that waits. */
	async function changeOne(repository: string, request: Exclude<FollowUpChange, { kind: "add" | "checks" }>): Promise<FollowUpAnswer> {
		const entry = followUpsOf(await parts.saved.read(repository)).find(each => each.id === request.id);
		if (entry === undefined || gone.has(request.id)) return refused(GONE);
		if (inFlight.has(entry.id)) return refused(BEING_TYPED);
		if (request.kind === "edit") {
			const problem = followUpTextProblem(request.text);
			if (problem !== null) return refused(problem);
		}
		await change(repository, saved => {
			if (request.kind === "remove") return withReviewMessageRemoved(answered(changed(saved, entry.id, () => null), entry, crewRefusalFile(entry.id, "The person removed it.")), entry);
			if (request.kind === "send") return answered(changed(saved, entry.id, released), entry, crewReplyFile(entry.id, {}));
			return changed(saved, entry.id, current => edited(current, request));
		});
		await lookNow(repository, request.kind === "send" ? { id: entry.id, typeOnly: request.paste, ahead: true } : null);
		return DONE;
	}

	/** One with new words, or held, or let go. */
	function edited(entry: FollowUp, request: Extract<FollowUpChange, { kind: "edit" | "hold" }>): FollowUp {
		const { held: _held, ...free } = entry;
		if (request.kind === "hold") return request.held ? { ...entry, held: true } : free;
		// New words were not typed anywhere, and are the person's, so a check that passes does not drop them.
		const { problem: _problem, sending: _sending, ...fresh } = entry;
		return { ...fresh, from: fresh.from === "checks" ? "person" : fresh.from, text: request.text };
	}

	return {
		async read(repository) {
			return await parts.includes(repository) ? viewsOf(repository) : null;
		},
		async change(asked) {
			const request = readFollowUpRequest(asked);
			if (request === null) return refused("The request names no change to a message this app knows.");
			const { repository, change: one } = request;
			const why = await whyNoChange(parts, repository);
			if (why !== null) return refused(why);
			// Not in the turn: the logs are read first, and may take seconds.
			if (one.kind === "checks") return checks.press(repository, one.worktree, one.session).catch(error => refused(`The message could not be saved (${messageOf(error)}).`));
			return turn(repository, async () => {
				try {
					return await (one.kind === "add" ? add(repository, one) : changeOne(repository, one));
				} catch (error) {
					return refused(`The message could not be saved (${messageOf(error)}).`);
				}
			});
		},
		waitForReset: (repository, { worktree, session, text, notBefore }) => turn(repository, async () => {
			const why = await whyNotAdded(repository, worktree, text);
			if (why !== null) return why;
			const target = writtenTo(parts.sessions(worktree), session);
			const entry: FollowUp = { id: parts.newId(), worktree, from: "person", text, notBefore, ...(target === undefined ? {} : { target }) };
			try {
				await change(repository, saved => ({ ...saved, followUps: [...followUpsOf(saved).filter(each => each.worktree !== worktree || !early(each)), entry] }));
			} catch (error) {
				return `The message could not be saved (${messageOf(error)}).`;
			}
			await lookNow(repository);
			return null;
		}),
		dropWaits: (repository, worktree) => turn(repository, async () => {
			const dropped = (each: FollowUp) => each.worktree === worktree && early(each) && !inFlight.has(each.id);
			if (!followUpsOf(await parts.saved.read(repository)).some(dropped)) return;
			await change(repository, saved => ({ ...saved, followUps: followUpsOf(saved).filter(each => !dropped(each)) }));
			await lookNow(repository);
		}),
		fromOrchestrator: (repository, { id, session, worktree, agent, text, why }) => turn(repository, async () => {
			const waiting = followUpsOf(await parts.saved.read(repository)).filter(entry => entry.worktree === worktree).length;
			if (waiting >= FOLLOW_UP_LIMIT) return `${FOLLOW_UP_LIMIT} messages wait for this worker already.`;
			const sessions = parts.sessions(worktree);
			const running = sessions.find(each => each.name === agent) ?? sessions[0];
			const entry: FollowUp = {
				id, worktree, from: "orchestrator", text,
				...(running === undefined ? {} : { target: targetOf(running) }),
				...(why === null ? {} : { ask: { session, why } }),
			};
			try {
				// The reply and the message in one write, so a restart never queues it twice.
				await change(repository, saved => {
					const next = { ...saved, followUps: [...followUpsOf(saved), entry] };
					return why === null ? { ...next, crewPlan: withCrewReply(next.crewPlan ?? noCrewPlan(), { id, session }, crewReplyFile(id, {})) } : next;
				});
			} catch (error) {
				return `The message could not be saved (${messageOf(error)}).`;
			}
			await lookNow(repository);
			return null;
		}),
		look,
		checksRead: checks.heard,
		ready: checks.ready,
		lookAll() {
			void parts.repositories().then(all => Promise.all(all.map(look))).catch(() => {});
		},
	};
}
