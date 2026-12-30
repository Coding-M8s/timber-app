import { type AgentRuleChoices, ruleInForce, whyAgentMayNot } from "./agent-rules";
import { entered, recordOf, withRecord } from "./check-return";
import { type CheckReturnParts, checkMemory, createCheckReturns } from "./check-return-runner";
import { crewRefusalFile, crewReplyFile } from "./crew";
import { PAUSED, noCrewPlan, withCrewReply } from "./crew-plan";
import { withConflictSent } from "./crew-merge";
import { whyMessageOutsidePlan, whyOutsidePlan } from "./crew-outside-plan";
import type { DispatchRunner, DispatchParts } from "./dispatch-runner";
import type { SavedDispatches } from "./dispatch-queue";
import { messageOf } from "./error-message";
import {
	FOLLOW_UP_PROBLEMS, FOLLOW_UP_WAITS, hasResetWait, type FollowUp, type FollowUpAnswer, type FollowUpChange, type FollowUpList, type FollowUpProblem, type FollowUpSend, type FollowUpSession,
	type FollowUpSettled, type FollowUpTarget, type FollowUpTyped, type FollowUpView, followUpPaste, followUpTextProblem, pressOverrides, readFollowUpRequest,
	waitsForPerson,
} from "./follow-up";
import { followUpsOf, isBeforeReset, queueFollowUp, removeOneFirst, withHold, withNotSent, withoutFollowUps, withoutResetWaits, withReleased, withSending, withWords } from "./follow-up-queue";
import type { Repository } from "./model";
import { loopOf, withReviewMessageRemoved } from "./review-loop";
import { createRunnerCycle } from "./runner-cycle";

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
 *   inside an approved plan, or to a worker the person approved outside it
 *   (issue 1529), and where the provider rules allow it; any other waits for a
 *   press.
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
	/** Whether the app itself is rebasing or pushing a worker's worktree (issue 1554). */
	busy?(worktree: string): boolean;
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
	/**
	 * Drop the orchestrator's messages that wait for a worker the person took
	 * out of its plan (issue 1341), answering each. One whose text may be in
	 * the input already is left for the person.
	 */
	dropFromOrchestrator(repository: string, worktree: string): Promise<void>;
	/** Type what can be typed now, and tell where each stands. */
	look(repository: string): Promise<void>;
	/** Look at every repository. */
	lookAll(): void;
	/** A read of the repository's pull requests was taken (issue 1246). */
	checksRead(repository: string): Promise<void>;
	/** A worker's agent ended a turn, or was found ready. */
	ready(repository: string, worktree: string): void;
	/** The repository was removed. */
	forget(repository: string): void;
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

/** The saved value with the reply to a `send` that was not answered. */
function answered(saved: SavedDispatches, { id, ask }: FollowUp, text: string): SavedDispatches {
	return ask === undefined ? saved : { ...saved, crewPlan: withCrewReply(saved.crewPlan ?? noCrewPlan(), { id, session: ask.session }, text) };
}

/** Whether the app wrote it for the worker itself: about failing checks, or about conflicts (issue 1554). */
const ofTheApp = ({ from }: Pick<FollowUp, "from">): boolean => from === "checks" || from === "merge";

/** The saved value with a try counted for a message about failing checks, or about conflicts, that was entered. */
function counted(saved: SavedDispatches, { id, worktree, check }: FollowUp, agent: string | null): SavedDispatches {
	if (check === undefined) return withConflictSent(saved, id);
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

export function createFollowUpRunner(parts: FollowUpParts): FollowUpRunner {
	/** The ones being typed by this run. Saved as being typed and not here, one was cut short by a quit. */
	const inFlight = new Set<string>();
	/** The ones that went and could not be taken out of the file: never typed again, also once their repository is added again. */
	const gone = new Set<string>();
	/** `noPlace` has the workers no place was free for, when last tried. */
	const cycle = createRunnerCycle({
		parts,
		view: viewsOf,
		empty: repository => ({ repository, followUps: [], checks: [] }),
		keep: () => ({ noPlace: new Set<string>(), checks: checkMemory() }),
		discard: ({ checks }) => checks.discard(),
	});
	const { turn } = cycle;

	const now = () => parts.clock?.now() ?? Date.now();
	/** Whether it still waits for a plan limit to reset. */
	const early = (entry: FollowUp) => isBeforeReset(entry, now());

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
		const outside = entry.from === "orchestrator" ? whyMessageOutsidePlan : whyOutsidePlan;
		return outside(saved, entry.worktree, session.name ?? "")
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
		// The app is rebasing or pushing the worktree, so nothing starts a turn in it, a press neither (issue 1554).
		if (parts.busy?.(entry.worktree) === true) return { reason: FOLLOW_UP_WAITS.merging, send: null };
		if (press !== null) return null;
		// It holds no other back: the person may want something said before the reset.
		if (early(entry)) return { reason: FOLLOW_UP_WAITS.reset, send: "send" };
		// A check typed into a worker that waits for its reset would start a turn, and that drops the wait.
		if (ofTheApp(entry) && hasResetWait(followUpsOf(saved), entry.worktree)) return { reason: FOLLOW_UP_WAITS.reset, send: "send" };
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
		return ofTheApp({ from }) && approved !== true ? checks.automaticSession(saved, choices, worktree) ?? undefined : undefined;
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
				await change(repository, saved => outcome === "entered"
					? counted(withoutFollowUps(saved, each => each.id === entry.id), entry, agent)
					: withNotSent(saved, entry.id, outcome));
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
			cycle.kept(repository).noPlace.add(entry.worktree);
			return;
		}
		cycle.kept(repository).noPlace.delete(entry.worktree);
		try {
			await change(repository, saved => withSending(saved, entry.id, targetOf(session)));
		} catch (error) {
			await claim.undo().catch(() => {});
			throw error;
		}
		inFlight.add(entry.id);
		const result = parts.type(session.id, followUpPaste(entry), enter, outcome => void settle(repository, entry, session.name, outcome, claim).catch(() => {}));
		if (result.outcome === "typed" && enter) return;
		// Typed with no Enter it stays, for the person to send; not typed at all, it waits as before.
		try {
			await change(repository, saved => withNotSent(saved, entry.id, result.outcome === "typed" ? "pasted" : null));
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
			const waits = "type" in at ? { reason: cycle.kept(repository).noPlace.has(worktree) ? FOLLOW_UP_WAITS.place : FOLLOW_UP_WAITS.sending, send: null } : at;
			const reason = stopped !== null && !sending ? stopped : waits.reason;
			return { id, worktree, from, text, reason, send: stopped === null ? waits.send : null, held: held === true, sending, ...(early(entry) ? { notBefore: entry.notBefore } : {}), ...(waitsForPerson(entry) ? { asks: true as const } : {}) };
		});
		const cards = stopped === null ? await sources(repository).then(from => checks.views(repository, from.saved, from.choices)) : [];
		return { repository, followUps, checks: cards };
	}

	/** Type what can go, then tell. */
	async function lookNow(repository: string, press: Press | null = null): Promise<void> {
		// What could not be read or saved is tried again at the next change.
		await deliver(repository, press).catch(() => {});
		await cycle.tell(repository).catch(() => {});
	}

	async function look(repository: string): Promise<void> {
		const waiting = followUpsOf(await parts.saved.read(repository));
		if (waiting.length === 0 && !cycle.told(repository) && !checks.hasRead(repository)) return;
		await turn(repository, () => lookNow(repository));
		// An agent that started since the last read is sent what fails. Not awaited: the logs may take seconds.
		if (checks.hasRead(repository)) void checks.again(repository).catch(() => {});
		// Before the first read, a waiting message about failing checks asks for one.
		else if (waiting.some(entry => entry.from === "checks")) await checks.schedule(repository).catch(() => {});
	}

	/** Why a message cannot be kept whatever waits already, or null. */
	async function whyNotAdded(repository: string, worktree: string, text: string): Promise<string | null> {
		const problem = followUpTextProblem(text);
		if (problem !== null) return problem;
		const listed = await parts.find(repository);
		return worktree === repository || !listed?.worktrees.some(each => each.path === worktree) ? "That worker's worktree is not there any more." : null;
	}

	async function add(repository: string, { worktree, session, text }: Extract<FollowUpChange, { kind: "add" }>): Promise<FollowUpAnswer> {
		const why = await whyNotAdded(repository, worktree, text);
		if (why !== null) return refused(why);
		const sessions = parts.sessions(worktree);
		const id = parts.newId();
		const target = writtenTo(sessions, session);
		const entry: FollowUp = { id, worktree, from: "person", text, ...(target === undefined ? {} : { target }) };
		const full = await queueFollowUp(parts.saved, repository, entry);
		if (full !== null) return refused(removeOneFirst(full));
		await lookNow(repository, { id, typeOnly: false, ahead: false });
		return DONE;
	}

	const checks = createCheckReturns({
		parts,
		memory: repository => cycle.kept(repository).checks,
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

	/** Why a change to one that waits is refused, or null. */
	function whyNotChanged(entry: FollowUp, request: Exclude<FollowUpChange, { kind: "add" | "checks" }>): string | null {
		if (inFlight.has(entry.id)) return BEING_TYPED;
		if (request.kind === "edit") return followUpTextProblem(request.text);
		if (request.kind !== "send") return null;
		// One that may be in the input already is typed again only by "Send again", never by a Send pressed before that was known, as on another device (issue 1529).
		const problem = problemOf(entry);
		return problem !== undefined && (problem === "pasted" || request.again !== true) ? FOLLOW_UP_PROBLEMS[problem] : null;
	}

	/** A change to one that waits. */
	async function changeOne(repository: string, request: Exclude<FollowUpChange, { kind: "add" | "checks" }>): Promise<FollowUpAnswer> {
		const entry = followUpsOf(await parts.saved.read(repository)).find(each => each.id === request.id);
		if (entry === undefined || gone.has(request.id)) return refused(GONE);
		const why = whyNotChanged(entry, request);
		if (why !== null) return refused(why);
		await change(repository, saved => {
			if (request.kind === "remove") return withReviewMessageRemoved(answered(withoutFollowUps(saved, each => each.id === entry.id), entry, crewRefusalFile(entry.id, "The person removed it.")), entry);
			if (request.kind === "send") return answered(withReleased(saved, entry.id), entry, crewReplyFile(entry.id, {}));
			return request.kind === "hold" ? withHold(saved, entry.id, request.held) : withWords(saved, entry.id, request.text);
		});
		await lookNow(repository, request.kind === "send" ? { id: entry.id, typeOnly: request.paste, ahead: true } : null);
		return DONE;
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
				// It replaces the worker's earlier waits for a reset.
				const full = await queueFollowUp(parts.saved, repository, entry, saved => withoutResetWaits(saved, worktree, now(), new Set([entry.id])));
				if (full !== null) return removeOneFirst(full);
			} catch (error) {
				return `The message could not be saved (${messageOf(error)}).`;
			}
			await lookNow(repository);
			return null;
		}),
		dropWaits: (repository, worktree) => turn(repository, async () => {
			const dropped = (saved: SavedDispatches) => withoutResetWaits(saved, worktree, now(), inFlight);
			const saved = await parts.saved.read(repository);
			if (followUpsOf(dropped(saved)).length === followUpsOf(saved).length) return;
			await change(repository, dropped);
			await lookNow(repository);
		}),
		dropFromOrchestrator: (repository, worktree) => turn(repository, async () => {
			const waits = (entry: FollowUp) => entry.from === "orchestrator" && entry.worktree === worktree && !inFlight.has(entry.id) && problemOf(entry) === undefined;
			const dropped = (saved: SavedDispatches) => followUpsOf(saved).filter(waits).reduce(
				(next, entry) => answered(withoutFollowUps(next, each => each.id === entry.id), entry, crewRefusalFile(entry.id, "The person removed the worker from the plan.")), saved);
			const saved = await parts.saved.read(repository);
			if (!followUpsOf(saved).some(waits)) return;
			await change(repository, dropped);
			await lookNow(repository);
		}),
		fromOrchestrator: (repository, { id, session, worktree, agent, text, why }) => turn(repository, async () => {
			const sessions = parts.sessions(worktree);
			const running = sessions.find(each => each.name === agent) ?? sessions[0];
			const entry: FollowUp = {
				id, worktree, from: "orchestrator", text,
				...(running === undefined ? {} : { target: targetOf(running) }),
				...(why === null ? {} : { ask: { session, why } }),
			};
			try {
				// The reply and the message in one write, so a restart never queues it twice.
				const full = await queueFollowUp(parts.saved, repository, entry, saved =>
					why === null ? { ...saved, crewPlan: withCrewReply(saved.crewPlan ?? noCrewPlan(), { id, session }, crewReplyFile(id, {})) } : saved);
				if (full !== null) return full;
			} catch (error) {
				return `The message could not be saved (${messageOf(error)}).`;
			}
			await lookNow(repository);
			return null;
		}),
		look,
		checksRead: checks.heard,
		ready: checks.ready,
		lookAll: () => cycle.lookAll(look),
		forget: cycle.forget,
	};
}
