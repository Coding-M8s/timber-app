import { type AgentSetting, findAgent } from "./agent";
import { type ModelChoice, choiceOf, commandModels } from "./agent-model";
import { modelsApart } from "./agent-usage";
import type { CrewQuestion } from "./crew";
import { delegatedBrief, issueWorker } from "./crew-plan";
import { handedOutRow } from "./crew-outside-plan";
import { crewFor } from "./crews";
import { type DispatchedWorker, type IssueRef, dispatchPrompt, isFix } from "./dispatch";
import { type ProgramOf, savedCommand } from "./dispatch-offer";
import type { SavedDispatches } from "./dispatch-queue";
import type { DispatchClock, DispatchParts, DispatchRunner, TakeOverPlace } from "./dispatch-runner";
import { messageOf } from "./error-message";
import type { AgentTurn, FollowUpSession } from "./follow-up";
import { isBeforeReset } from "./follow-up-queue";
import { type FollowUpRunner, pressedIn } from "./follow-up-runner";
import { handoverText, workerHandover } from "./handover";
import type { Repository, Worktree } from "./model";
import { type LowPlan, type PlanReading, judgePlan, reserveOn } from "./plan-hold";
import type { Preferences } from "./preferences";
import { type PullRequestList, foundPullRequests } from "./pull-requests";
import { isRacing } from "./race-attempt";
import { type OpenTerminalRequest, type OpenTerminalResult, pasteProblem } from "./terminal";
import { createTurns } from "./turns";
import type { WorkflowList } from "./workflows";
import {
	CUT_SHORT, type Candidate, type OfferSources, RESET_MESSAGE, type Stopped, type SwitchRecord, type SwitchTarget, type WorkedOn, type WorkerLimit, type WorkerLimitAnswer, type WorkerLimitList, type WorkerOffer,
	offerOf, offerSources, readWorkerLimitRequest, stoppedBy, usedUp, whyNoStronger, whyNoWait, whyNoTakingOver, workedOn,
} from "./worker-limit";

/**
 * Notices a worker whose agent stopped at its plan limit, offers who can take
 * over, and does the switch (issue 1247). The main process and the mock
 * engine run this same code over their own parts.
 *
 * - The old agent is closed before the new one starts, and everything that can
 *   refuse the new one is asked before the old one is closed.
 * - The app switches by itself only where the approved plan names who takes
 *   over, the agent said it failed, it is the only one there, and a read says
 *   it has no pull request; anything less clear asks the person.
 * - Plan limits are read only for a worker whose agent stopped.
 */
export interface WorkerLimitParts {
	saved: DispatchParts["saved"];
	dispatch: Pick<DispatchRunner, "takeOver">;
	followUps: Pick<FollowUpRunner, "waitForReset" | "dropWaits" | "look">;
	repositories(): Promise<readonly string[]>;
	includes(repository: string): Promise<boolean>;
	/** The repository as it is now, or null when it is not listed. */
	find(repository: string): Promise<Repository | null>;
	/** The repository as last listed, for the looks that happen at every change. */
	known(repository: string): Promise<Repository | null>;
	/** Read its pull requests now, asked before the app switches by itself. */
	readPullRequests(repository: string): Promise<PullRequestList>;
	preferences(): Promise<Pick<Preferences, "agents" | "agentSignInKinds" | "crews" | "showOrchestration" | "planHoldPercent" | "orchestratorReservePercent">>;
	programOf: ProgramOf;
	/** Whether the agent's program is there to start. */
	installed(setting: AgentSetting): boolean;
	planFor(row: AgentSetting): Promise<PlanReading | null>;
	accountFor(row: AgentSetting): string | null;
	/** The saved agents of the orchestrators that run or sleep. */
	orchestrators(): readonly string[];
	/** The agents running in a worktree, the newest first. */
	sessions(worktree: string): FollowUpSession[];
	/** Whether an agent typed into a terminal runs in the worktree. */
	typedAgent(worktree: string): boolean;
	/** Whether a review loop's reviewer runs in the worktree (issue 1245). */
	reviewerIn(worktree: string): boolean;
	/** Whether an agent sleeps in the worktree. */
	asleep(repository: string, worktree: string): Promise<boolean>;
	close(session: string): Promise<void>;
	open(request: OpenTerminalRequest, brief: string): Promise<OpenTerminalResult>;
	/** The `timber crew ask` questions that have no answer. */
	questions(): readonly CrewQuestion[];
	/** The branch's commits and the changed files, read-only. */
	changes(repository: string, worktree: Worktree): Promise<{ commits: string[]; committed: string[]; uncommitted: string[] }>;
	/** Resolves once every report read so far is saved. */
	reportsSaved(): Promise<void>;
	workflows(repository: string): Promise<WorkflowList>;
	ready(): boolean;
	elsewhere(): string | null;
	tell(list: WorkerLimitList): void;
	clock?: DispatchClock;
}

export interface WorkerLimitRunner {
	/** Where each stopped or switched worker stands, or null for a repository not in the list. */
	read(repository: string): Promise<WorkerLimitList | null>;
	change(request: unknown): Promise<WorkerLimitAnswer>;
	/** Look again, switching where the plan says to, and tell. */
	look(repository: string): Promise<void>;
	lookAll(): void;
	/**
	 * Continue a worker whose review did not pass with another agent or model,
	 * in the same worktree (issue 1245), on the person's press. No plan limit
	 * is needed. `review` is what is still open.
	 */
	handOverTo(repository: string, worktree: string, to: SwitchTarget, review: string): Promise<WorkerLimitAnswer>;
	/** A worker's agent started a turn or ended one. */
	turn(repository: string, worktree: string, turn: AgentTurn): void;
	pullRequestsRead(repository: string, list: PullRequestList): void;
}

/** How often a stopped worker is looked at again, at most: as often as a client may be asked. */
export const LIMIT_RECHECK_MILLISECONDS = 5 * 60_000;

const SYSTEM_CLOCK: DispatchClock = {
	now: Date.now,
	later(milliseconds, run) {
		const timer = setTimeout(run, milliseconds);
		return () => clearTimeout(timer);
	},
};

const refused = (message: string): WorkerLimitAnswer => ({ outcome: "refused", message });
const DONE: WorkerLimitAnswer = { outcome: "done" };

const TYPED_AGENT = "An agent runs in a terminal of this worktree. End it first.";
const SEVERAL = "Another agent runs in this worktree too. End it first.";
const STARTED = "An agent was started there meanwhile.";
const WENT_ON = "Its agent went on meanwhile, so nothing was switched.";
const REVIEWER = "A reviewer runs in this worktree. Wait for it, or close it first.";
const PULL_UNREAD = "Timber could not read whether it has a pull request.";
const ASLEEP = "An agent sleeps in this worktree. Wake it, or close its sleeping chip, to switch.";

type Settings = Awaited<ReturnType<WorkerLimitParts["preferences"]>>;

/** What one worker is judged from. */
interface Judged {
	repository: string;
	worktree: Worktree;
	saved: SavedDispatches;
	settings: Settings;
	sources: OfferSources;
	record: SwitchRecord | undefined;
	worker: DispatchedWorker | undefined;
	/** The agents running there, the newest first. */
	running: FollowUpSession[];
}

/** A worker whose account is used up. */
interface AtLimit {
	agent: string;
	session: FollowUpSession;
	stopped: Stopped;
	low: LowPlan;
}

const recordOf = (saved: SavedDispatches, worktree: string) => saved.switches?.find(record => record.worktree === worktree);

const withRecord = (saved: SavedDispatches, record: SwitchRecord | null, worktree: string): SavedDispatches =>
	({ ...saved, switches: [...(saved.switches ?? []).filter(each => each.worktree !== worktree), ...(record === null ? [] : [record])] });

/** The record once an agent runs there again: a switch that did not finish is over, and one that did start it counts. */
function caughtUp(record: SwitchRecord, running: FollowUpSession | undefined, sources: OfferSources): SwitchRecord | null {
	const { pending, failed: _failed, ...kept } = record;
	// Where the same agent takes over, the session that was to be closed still running means it did not happen.
	if (pending !== undefined && running?.name === pending.to.agent && running.id !== pending.from) return { ...kept, history: [...kept.history, tookOver(pending.to, sources)], handover: pending.handover };
	return kept.history.length > 1 ? kept : null;
}

/** What is kept of an agent that took over. */
const tookOver = ({ agent, model }: SwitchTarget, sources: OfferSources): WorkedOn => ({ ...workedOn(agent, sources), ...(model === undefined ? {} : { model }) });

/** The agents that worked on it, once one took over, each with the model picked for it. */
const workedNames = (record: SwitchRecord | undefined) =>
	record !== undefined && record.history.length > 1 ? record.history.map(one => one.model === undefined ? one.agent : `${one.agent} (${one.model})`) : [];

/** Every account the worker ran on, with the one of the agent it has now. */
function usedBy({ record, sources }: Judged, agent: string): WorkedOn[] {
	const history = record?.history ?? [];
	return history.at(-1)?.agent === agent ? history : [...history, workedOn(agent, sources)];
}

/** The agent the worker has: the one that runs, else the one that last worked here, else the one it was dispatched to. */
function agentOf({ running, record, worker }: Judged): string | null {
	return running[0]?.name ?? record?.history.at(-1)?.agent ?? worker?.agent ?? null;
}

/** An attempt of a race nobody picked in yet (issue 1244): its arena holds that agent's try, and the others go on. */
const racer = ({ worker }: Judged) => worker !== undefined && isRacing(worker);

const RACING = "It is racing: no other agent takes over an attempt. Pick a winner first.";

/** Who the approved plan, or else the crew, names to take over. */
function fallbackOf({ repository, worktree, saved, settings, worker }: Judged): SwitchTarget | null {
	if (worker?.delegated !== undefined) return handedOutRow(saved, worktree.path)?.fallback ?? null;
	return crewFor(settings.crews, repository)?.implementer?.fallback ?? null;
}

const choiceFor = (setting: AgentSetting, fallback: SwitchTarget | null): ModelChoice => fallback?.agent === setting.name ? choiceOf(fallback) : {};

/** The model its command sets, or the one it was dispatched with, or null for the agent's own. */
function modelOf(setting: AgentSetting, worker: DispatchedWorker | undefined, agent: string): string | null {
	const command = savedCommand(setting);
	const chosen = worker?.agent === agent ? worker.model : undefined;
	return chosen ?? (command === null ? null : commandModels(command.executable, command.arguments, command.chosen)?.fixedModel ?? null);
}

/** What a task of the worker was, in words, for one with no brief of its own. */
function issueTask(issue: IssueRef): string {
	return `Work on ${issueWorker(issue.tracker, issue.key)}. Read the issue first.`;
}

export function createWorkerLimitRunner(parts: WorkerLimitParts): WorkerLimitRunner {
	const clock = parts.clock ?? SYSTEM_CLOCK;
	const turn = createTurns();
	/** The worktrees being switched by this run, with the agent each gets. */
	const switching = new Map<string, string>();
	const pulls = new Map<string, ReturnType<typeof foundPullRequests>>();
	const told = new Map<string, string>();
	/** Why the app last did not switch a worktree by itself, and until when it does not try again. */
	const held = new Map<string, { why: string; until: number }>();
	/** Calls off the timer of each repository that looks again. */
	const wakes = new Map<string, () => void>();

	const enabled = async () => (await parts.preferences()).showOrchestration;

	/** Why nothing is switched at all, or null. */
	async function whyNot(): Promise<string | null> {
		if (!parts.ready()) return "Timber is still looking for its sessions.";
		return parts.elsewhere() ?? (await enabled() ? null : "Orchestration is off.");
	}

	async function sourcesOf(): Promise<{ settings: Settings; sources: OfferSources }> {
		const settings = await parts.preferences();
		return { settings, sources: offerSources(settings, parts) };
	}

	async function judged(repository: string, worktree: Worktree): Promise<Judged> {
		const [saved, { settings, sources }] = await Promise.all([parts.saved.read(repository), sourcesOf()]);
		return {
			repository, worktree, saved, settings, sources,
			record: recordOf(saved, worktree.path),
			worker: saved.workers.find(one => one.worktree === worktree.path),
			running: parts.sessions(worktree.path),
		};
	}

	/** The worker whose used-up account stopped its agent, or null. The plan is read only once the agent stopped. */
	async function atLimit(of: Judged): Promise<AtLimit | null> {
		const session = of.running[0];
		const agent = agentOf(of);
		if (session === undefined || agent === null) return null;
		const stopped = stoppedBy({ session, pull: pulls.get(of.repository)?.get(of.worktree.path)?.state ?? null, reported: of.worker?.report !== undefined });
		if (stopped === null) return null;
		const low = await lowFor(of, agent);
		return low === null ? null : { agent, session, stopped, low };
	}

	/** The limit of a saved agent's account that is used up for the worker's model, or null. */
	async function lowFor(of: Judged, agent: string): Promise<LowPlan | null> {
		const setting = findAgent(of.settings.agents, agent);
		if (setting === null) return null;
		const plan = await parts.planFor(setting).catch(() => null);
		return usedUp(plan, modelOf(setting, of.worker, agent), plan !== null && modelsApart(plan.agent), clock.now());
	}

	/** An agent that may take over, with what its plan has left, held to what Dispatch keeps back. */
	async function candidate({ settings }: Judged, setting: AgentSetting, choice: ModelChoice): Promise<Candidate> {
		const reading = await parts.planFor(setting).catch(() => null);
		// With nothing kept back, one with nothing left is still not offered.
		const floor = Math.max(settings.planHoldPercent, 1);
		if (reading === null) return { setting, choice, plan: null };
		const reserve = reserveOn(reading, parts.orchestrators(), settings.agents, row => parts.accountFor(row), settings.orchestratorReservePercent);
		const model = choice.model ?? modelOf(setting, undefined, setting.name);
		const judgement = judgePlan(reading, { model, apart: modelsApart(reading.agent), floor, reserve }, clock.now());
		return { setting, choice, plan: judgement.state === "low" ? judgement : null };
	}

	/** Every saved agent but `current` that may take over, the fallback first. */
	async function offers(of: Judged, current: string): Promise<WorkerOffer[]> {
		// Switching closes what runs there, and only one of them is known to have stopped.
		if (of.running.length > 1 || racer(of)) return [];
		const fallback = fallbackOf(of);
		const takesOver = { used: usedBy(of, current) };
		const others = of.settings.agents.filter(setting => setting.name !== current);
		const found = await Promise.all(others.map(async setting => {
			const one = await candidate(of, setting, choiceFor(setting, fallback));
			return whyNoTakingOver(one, takesOver, of.sources) === null ? offerOf(one, of.sources, fallback?.agent === setting.name) : null;
		}));
		const offered = found.filter(offer => offer !== null);
		return [...offered.filter(offer => offer.fallback), ...offered.filter(offer => !offer.fallback)];
	}

	function whyNoOffer(of: Judged, agent: string): string {
		const { sources, running } = of;
		if (running.length > 1) return SEVERAL;
		if (racer(of)) return RACING;
		return workedOn(agent, sources).provider === null
			? `Timber cannot tell whose account ${agent} uses, so no other agent can take over.`
			: "No other saved agent can take over now.";
	}

	const waits = ({ saved, worktree }: Judged) => (saved.followUps ?? []).some(each => each.worktree === worktree.path && isBeforeReset(each, clock.now()));

	/** Why the plan's fallback does not take over by itself, or null when it does. Undefined where the plan names none. */
	async function whyAsksFirst(of: Judged, at: AtLimit): Promise<string | null | undefined> {
		const fallback = of.worker?.delegated === undefined ? null : fallbackOf(of);
		if (fallback === null) return undefined;
		const setting = findAgent(of.settings.agents, fallback.agent);
		if (setting === null) return `There is no agent named ${fallback.agent} in Settings, Agents.`;
		const held = whyHeld(of, at);
		if (held !== null) return held;
		return whyNoTakingOver(await candidate(of, setting, choiceOf(fallback)), { used: usedBy(of, at.agent) }, of.sources, true);
	}

	/** What about the worker itself keeps the app from switching by itself, or null. */
	function whyHeld(of: Judged, { stopped }: AtLimit): string | null {
		if (of.saved.crewPlan?.paused === true) return "The orchestrator is paused.";
		if (of.running.length > 1) return SEVERAL;
		if (waits(of)) return "You chose to wait for the reset.";
		if (parts.questions().some(question => question.path === of.worktree.path)) return "A question of its waits for an answer.";
		return stopped.byItself ? null : "Timber cannot tell for certain that the limit stopped it.";
	}

	async function stoppedCard(of: Judged, at: AtLimit): Promise<NonNullable<WorkerLimit["stopped"]>> {
		const { agent, session, low, stopped } = at;
		const offered = await offers(of, agent);
		const asksFirst = await whyAsksFirst(of, at) ?? (fallbackOf(of) === null ? null : held.get(of.worktree.path)?.why ?? null);
		const noWait = whyNoWait(low.resetsAt);
		return {
			agent,
			why: `${agent}'s ${low.label} limit${low.model === null ? "" : ` for ${low.model}`} is used up.`,
			resetsAt: low.resetsAt,
			...(stopped.asks ? { asks: true as const } : {}),
			offers: offered,
			...(offered.length > 0 ? {} : { noOffer: whyNoOffer(of, agent) }),
			...(asksFirst === null ? {} : { asksFirst }),
			...(noWait === null ? { wait: { session: session.id, message: RESET_MESSAGE, ...(waits(of) ? { waiting: true as const } : {}) } } : { noWait }),
		};
	}

	/** A switch that started no agent, while none was started there by hand since. */
	async function unfinished(of: Judged): Promise<WorkerLimit["unfinished"]> {
		const { record, running } = of;
		const pending = record?.pending;
		if (pending === undefined || running.length > 0) return undefined;
		const current = record!.history.at(-1)?.agent ?? "";
		const others = (await offers(of, current)).filter(offer => offer.agent !== pending.to.agent);
		const setting = findAgent(of.settings.agents, pending.to.agent);
		const again = setting === null ? null : await candidate(of, setting, choiceOf(pending.to));
		const first = again !== null && whyNoStronger(again, current, { used: usedBy(of, current) }, of.sources) === null ? [offerOf(again, of.sources, false)] : [];
		return { to: pending.to.agent, why: record!.failed ?? CUT_SHORT, offers: [...first, ...others] };
	}

	/** One worker's card, or null when there is nothing to say of it. */
	async function cardOf(of: Judged): Promise<WorkerLimit | null> {
		const worktree = of.worktree.path;
		const worked = workedNames(of.record);
		const to = switching.get(worktree);
		if (to !== undefined) return { worktree, worked, switching: to };
		const left = await unfinished(of);
		if (left !== undefined) return { worktree, worked, unfinished: left };
		const state = await limitState(of);
		const handover = of.record?.handover;
		return state === null && worked.length === 0 ? null : { worktree, worked, ...(handover === undefined ? {} : { handover }), ...state };
	}

	async function limitState(of: Judged): Promise<Pick<WorkerLimit, "stopped" | "asleep"> | null> {
		const at = await atLimit(of);
		if (at !== null) return { stopped: await stoppedCard(of, at) };
		return await sleepsAtLimit(of) ? { asleep: ASLEEP } : null;
	}

	async function sleepsAtLimit(of: Judged): Promise<boolean> {
		const agent = agentOf(of);
		if (of.running.length > 0 || agent === null || !await parts.asleep(of.repository, of.worktree.path)) return false;
		return await lowFor(of, agent) !== null;
	}

	/** The worktrees a card may stand for: not the primary checkout, which is the orchestrator's. */
	async function workersIn(repository: string, read: WorkerLimitParts["find"] = parts.known): Promise<Worktree[]> {
		const listed = await read(repository);
		return (listed?.worktrees ?? []).filter(worktree => worktree.path !== repository && worktree.pathExists);
	}

	/** Whether there can be anything to say of a worktree, without reading anything that costs. */
	function concerns(saved: SavedDispatches, { path }: Worktree): boolean {
		return switching.has(path) || recordOf(saved, path) !== undefined || parts.sessions(path).length > 0 || saved.workers.some(worker => worker.worktree === path);
	}

	async function listOf(repository: string): Promise<WorkerLimitList> {
		if (!await enabled() || !parts.ready()) return { repository, workers: [] };
		const [saved, listed] = await Promise.all([parts.saved.read(repository), workersIn(repository)]);
		const cards = await Promise.all(listed.filter(worktree => concerns(saved, worktree)).map(async worktree => cardOf(await judged(repository, worktree))));
		return { repository, workers: cards.filter(card => card !== null) };
	}

	/** Look again while a worker is stopped or a message waits for a reset: at the reset, and no later than in 5 minutes. */
	async function setWake(list: WorkerLimitList): Promise<void> {
		const { repository, workers } = list;
		const saved = await parts.saved.read(repository);
		const now = clock.now();
		const waiting = (saved.followUps ?? []).flatMap(each => each.notBefore === undefined ? [] : [Date.parse(each.notBefore)]).filter(time => time > now);
		const stopped = workers.flatMap(worker => worker.stopped === undefined ? [] : [Date.parse(worker.stopped.resetsAt ?? "")]);
		// Nothing is awaited from here, so one timer at most is left.
		wakes.get(repository)?.();
		wakes.delete(repository);
		if (waiting.length === 0 && stopped.length === 0) return;
		const next = Math.min(now + LIMIT_RECHECK_MILLISECONDS, ...[...waiting, ...stopped].filter(time => time > now));
		wakes.set(repository, clock.later(next - now, () => {
			wakes.delete(repository);
			void parts.followUps.look(repository).finally(() => look(repository));
		}));
	}

	async function tell(repository: string): Promise<WorkerLimitList | null> {
		if (!await parts.includes(repository)) return null;
		const list = await listOf(repository);
		const text = JSON.stringify(list);
		if (text !== (told.get(repository) ?? JSON.stringify({ repository, workers: [] }))) {
			told.set(repository, text);
			parts.tell(list);
		}
		return list;
	}

	/** Whether the worker has no pull request, as a read of now says. */
	async function noPullRequest(repository: string, worktree: string): Promise<boolean> {
		const list = await parts.readPullRequests(repository);
		if (!list.ok) return false;
		pulls.set(repository, foundPullRequests(list));
		return list.worktrees.some(entry => entry.path === worktree && entry.outcome === "none");
	}

	/** Why the app did not switch a worker it meant to, or null once it did. */
	async function byPlan(repository: string, worktree: string, agent: string): Promise<string | null> {
		if (!await noPullRequest(repository, worktree)) return PULL_UNREAD;
		const answer = await switchWorker(repository, worktree, agent, true);
		return answer.outcome === "done" ? null : answer.message;
	}

	/** The workers the plan switches by itself now. */
	async function switchByPlan(repository: string): Promise<void> {
		for (const worktree of await workersIn(repository)) {
			const of = await judged(repository, worktree);
			if (of.worker?.delegated === undefined || of.record?.pending !== undefined) continue;
			const at = await atLimit(of);
			if (at === null || await whyAsksFirst(of, at) !== null) {
				held.delete(worktree.path);
				continue;
			}
			// One refused is not tried at every change: it reads Git and the pull requests.
			if ((held.get(worktree.path)?.until ?? 0) > clock.now()) continue;
			const why = await byPlan(repository, worktree.path, fallbackOf(of)!.agent);
			if (why === null) held.delete(worktree.path);
			else held.set(worktree.path, { why, until: clock.now() + LIMIT_RECHECK_MILLISECONDS });
		}
	}

	/** Forget a switch that did not finish once an agent runs there again, as after one was started by hand. */
	async function catchUp(repository: string): Promise<void> {
		const { switches = [] } = await parts.saved.read(repository);
		const over = switches.filter(record => record.pending !== undefined && !switching.has(record.worktree) && parts.sessions(record.worktree).length > 0);
		if (over.length === 0) return;
		const { sources } = await sourcesOf();
		await parts.saved.change(repository, saved => over.reduce((next, record) => withRecord(next, caughtUp(record, parts.sessions(record.worktree)[0], sources), record.worktree), saved));
	}

	async function lookNow(repository: string): Promise<void> {
		// What could not be read or saved is tried again at the next change.
		if (await whyNot() === null) await catchUp(repository).then(() => switchByPlan(repository)).catch(() => {});
		const list = await tell(repository).catch(() => null);
		if (list !== null) await setWake(list).catch(() => {});
	}

	const look = (repository: string) => turn(repository, () => lookNow(repository));

	/** The task as the new agent is told it. */
	async function taskOf(of: Judged): Promise<string> {
		const { worker, worktree } = of;
		if (worker !== undefined) return [await workflowPrompt(of.repository, worker), worker.brief ?? (isFix(worker) ? "" : issueTask(worker))].filter(Boolean).join("\n\n");
		return worktree.issue?.kind === "linked" ? issueTask(worktree.issue) : "It was not recorded. Read the commits and changes below.";
	}

	async function workflowPrompt(repository: string, { workflow }: DispatchedWorker): Promise<string> {
		if (workflow === null) return "";
		const list = await parts.workflows(repository);
		return dispatchPrompt(list.ok ? list.workflows.find(one => one.name === workflow) ?? null : null);
	}

	/** What the new agent is sent, from the work as it is now. */
	async function briefFor(of: Judged, from: string, questions: readonly string[], review?: string): Promise<string> {
		const [brief, changes] = await Promise.all([taskOf(of), parts.changes(of.repository, of.worktree)]);
		const answer = of.worker?.lastAnswer;
		const answered = answer === undefined ? "" : `\n\nIt asked: ${answer.question}\nThe answer was: ${answer.text}`;
		const handover = workerHandover({ from, brief: handoverText(`${brief}${answered}`), report: of.worker?.report ?? null, questions, ...changes, ...(review === undefined ? {} : { review }) });
		if (of.worker?.delegated === undefined) return handover;
		return delegatedBrief(isFix(of.worker) ? null : of.worker, handover);
	}

	/** Why something else is in the worktree that a switch would close or cross, or null. */
	async function whyOccupied(of: Judged): Promise<string | null> {
		const path = of.worktree.path;
		if (parts.typedAgent(path)) return TYPED_AGENT;
		if (parts.reviewerIn(path)) return REVIEWER;
		if (await parts.asleep(of.repository, path)) return ASLEEP;
		if (of.running.length > 1) return SEVERAL;
		return racer(of) ? RACING : null;
	}

	/** Everything that can refuse a switch, asked before anything is closed. */
	async function preflight(of: Judged, agent: string, byItself: boolean): Promise<{ refusal: string } | { from: string; offer: WorkerOffer; session: string | null }> {
		const busy = await whyOccupied(of);
		if (busy !== null) return { refusal: busy };
		// A switch that did not finish needs no limit again: its agent is closed already.
		const left = of.record?.pending !== undefined && of.running.length === 0;
		const at = left ? null : await atLimit(of);
		const from = left ? of.record!.history.at(-1)?.agent ?? null : at?.agent ?? null;
		if (from === null) return { refusal: "This worker is not stopped at a limit any more." };
		const setting = findAgent(of.settings.agents, agent);
		if (setting === null) return { refusal: `There is no agent named ${agent} in Settings, Agents.` };
		const choice = choiceFor(setting, left ? of.record!.pending!.to : fallbackOf(of));
		const one = await candidate(of, setting, choice);
		// The one a review's stronger model is (issue 1245): its own name, with another model.
		const same = left && of.record!.pending!.to.agent === from;
		const why = same ? whyNoStronger(one, from, { used: usedBy(of, from) }, of.sources)
			: agent === from ? `${agent} is the one that stopped.` : whyNoTakingOver(one, { used: usedBy(of, from) }, of.sources, byItself);
		return why === null ? { from, offer: offerOf(one, of.sources, false), session: at?.session.id ?? null } : { refusal: why };
	}

	/** Why the old agent is not closed after all, asked right before: what was judged of it may be old by now. */
	function whyNotClose(path: string, stopped: string | null, byItself: boolean): string | null {
		const running = parts.sessions(path);
		if (running.some(session => session.id !== stopped)) return STARTED;
		const [old] = running;
		if (old === undefined) return null;
		return old.state === "working" || (byItself && (old.state !== "error" || old.asks)) ? WENT_ON : null;
	}

	/** Why the new agent may not start now, asked with nothing between it and the start. Closes nothing. */
	async function whyNotOpen(repository: string, path: string): Promise<string | null> {
		const why = await whyNot() ?? (await parts.asleep(repository, path) ? ASLEEP : null);
		if (why !== null) return why;
		if (parts.sessions(path).length > 0) return STARTED;
		return parts.typedAgent(path) ? TYPED_AGENT : null;
	}

	async function openThere(of: Judged, to: SwitchTarget, brief: string): Promise<string | null> {
		const { repository, worktree: { path } } = of;
		const why = await whyNotOpen(repository, path);
		if (why !== null) return why;
		const result = await parts.open({ repository, worktree: path, cols: 80, rows: 24, agent: to.agent, ...choiceOf(to) }, brief);
		return result.outcome === "opened" ? null : result.message;
	}

	/** What a switch is made of, once nothing refuses it. */
	interface Switch {
		from: string;
		to: SwitchTarget;
		draft: string;
		questions: readonly string[];
		/** The session of the agent that stopped, or null for a switch that did not finish, whose agent is closed. */
		session: string | null;
		byItself: boolean;
		/** What a review left open, for a switch made of it. */
		review?: string;
	}

	/** How a switch went: the new agent runs with `brief`, none started (`failed`), or nothing was closed (`kept`). */
	type Outcome = { brief: string } | { failed: string } | { kept: string };

	/** Close the old agent and start the new one. */
	async function handOver(of: Judged, { from, to, draft, questions, session, byItself, review }: Switch): Promise<Outcome> {
		const { repository, worktree: { path } } = of;
		// One that did not finish has its handover already: the work since is in the worktree.
		if (session === null) {
			const why = await openThere(of, to, draft);
			return why === null ? { brief: draft } : { failed: why };
		}
		const kept = whyNotClose(path, session, byItself);
		if (kept !== null) return { kept };
		await Promise.all(parts.sessions(path).map(one => parts.close(one.id)));
		// The report as its agent last wrote it, and the changes as it left them.
		await parts.reportsSaved();
		const now = await judged(repository, of.worktree);
		const fresh = await briefFor(now, from, questions, review).catch(() => draft);
		const brief = pasteProblem(fresh) === null ? fresh : draft;
		const why = await openThere(of, to, brief);
		return why === null ? { brief } : { failed: why };
	}

	async function switchWorker(repository: string, path: string, agent: string, byItself: boolean): Promise<WorkerLimitAnswer> {
		const stopped = await whyNot();
		if (stopped !== null) return refused(stopped);
		const worktree = (await workersIn(repository, parts.find)).find(one => one.path === path);
		if (worktree === undefined) return refused("That worker's worktree is not there any more.");
		const of = await judged(repository, worktree);
		const checked = await preflight(of, agent, byItself);
		if ("refusal" in checked) return refused(checked.refusal);
		const { from, offer, session } = checked;
		// A switch that did not finish kept its handover, with the questions its agent can no longer be asked.
		const kept = session === null ? of.record!.pending!.handover : null;
		return placed(of, { from, to: { agent, ...choiceOf(offer) }, session, byItself }, kept);
	}

	/** Write the handover, unless one was kept, claim a place, and switch. */
	async function placed(of: Judged, one: Omit<Switch, "draft" | "questions">, kept: string | null): Promise<WorkerLimitAnswer> {
		const { repository, worktree: { path } } = of;
		const questions = one.session === null ? [] : parts.questions().filter(question => question.path === path).map(question => question.text);
		const draft = kept ?? await briefFor(of, one.from, questions, one.review);
		const problem = pasteProblem(draft);
		if (problem !== null) return refused(problem);
		const place = await parts.dispatch.takeOver(repository, path);
		if (place === null) return refused("Dispatch has no free place for it. Raise the number of workers at once, or wait.");
		return run(of, { ...one, draft, questions }, place);
	}

	/** Save that a switch began, hand the worker over, and keep how it went. The place is settled on every path. */
	async function run(of: Judged, one: Switch, place: TakeOverPlace): Promise<WorkerLimitAnswer> {
		const { repository, worktree: { path } } = of;
		const { from, to, draft } = one;
		const closing = to.agent === from && one.session !== null ? { from: one.session } : {};
		const record: SwitchRecord = { worktree: path, history: usedBy(of, from), pending: { to, handover: draft, ...closing } };
		const save = (next: SwitchRecord | null) => parts.saved.change(repository, saved => withRecord(saved, next, path));
		try {
			await save(record);
		} catch (error) {
			await place.undo();
			return refused(`The switch could not be saved (${messageOf(error)}).`);
		}
		switching.set(path, to.agent);
		await tell(repository).catch(() => {});
		// Nothing is closed yet where the waits cannot be dropped; after that, an error is a start that failed.
		const outcome = await parts.followUps.dropWaits(repository, path).then(
			() => handOver(of, one).catch((error: unknown): Outcome => ({ failed: messageOf(error) })),
			(error: unknown): Outcome => ({ kept: messageOf(error) }),
		);
		try {
			return await settled(of, record, to, outcome, save, place);
		} finally {
			switching.delete(path);
			await tell(repository).catch(() => {});
		}
	}

	/** Keep how a switch went. What could not be saved is caught up with at a later look. */
	async function settled(of: Judged, record: SwitchRecord, to: SwitchTarget, outcome: Outcome, save: (next: SwitchRecord | null) => Promise<void>, place: TakeOverPlace): Promise<WorkerLimitAnswer> {
		if ("kept" in outcome) {
			await save(of.record ?? null).catch(() => {});
			await place.undo();
			return refused(outcome.kept);
		}
		if ("failed" in outcome) {
			await save({ ...record, failed: outcome.failed }).catch(() => {});
			await place.failed(outcome.failed);
			return refused(outcome.failed);
		}
		await save({ worktree: record.worktree, history: [...record.history, tookOver(to, of.sources)], handover: outcome.brief }).catch(() => {});
		await place.started(to);
		return DONE;
	}

	async function stronger(repository: string, path: string, to: SwitchTarget, review: string): Promise<WorkerLimitAnswer> {
		const stopped = await whyNot();
		if (stopped !== null) return refused(stopped);
		const worktree = (await workersIn(repository, parts.find)).find(one => one.path === path);
		if (worktree === undefined) return refused("That worker's worktree is not there any more.");
		const of = await judged(repository, worktree);
		const busy = await whyOccupied(of);
		if (busy !== null) return refused(busy);
		const from = agentOf(of);
		const setting = findAgent(of.settings.agents, to.agent);
		if (from === null || setting === null) return refused(`There is no agent named ${to.agent} in Settings, Agents.`);
		const why = whyNoStronger(await candidate(of, setting, choiceOf(to)), from, { used: usedBy(of, from) }, of.sources);
		if (why !== null) return refused(why);
		return placed(of, { from, to, session: of.running[0]?.id ?? null, byItself: false, review }, null);
	}

	async function wait(repository: string, path: string): Promise<WorkerLimitAnswer> {
		const card = (await listOf(repository)).workers.find(worker => worker.worktree === path);
		const stopped = card?.stopped;
		if (stopped?.wait === undefined || stopped.resetsAt === null) return refused(stopped?.noWait ?? "This worker is not stopped at a limit any more.");
		const why = await parts.followUps.waitForReset(repository, { worktree: path, session: stopped.wait.session, text: stopped.wait.message, notBefore: stopped.resetsAt });
		return why === null ? DONE : refused(why);
	}

	/** Drop a switch that did not finish, and keep who worked here. */
	async function dismiss(repository: string, path: string): Promise<WorkerLimitAnswer> {
		await parts.saved.change(repository, saved => {
			const record = recordOf(saved, path);
			if (record === undefined) return saved;
			const { pending: _pending, failed: _failed, ...kept } = record;
			return withRecord(saved, kept.history.length > 1 ? kept : null, path);
		});
		return DONE;
	}

	async function applied(repository: string, worktree: string, change: NonNullable<ReturnType<typeof readWorkerLimitRequest>>["change"]): Promise<WorkerLimitAnswer> {
		if (change.kind === "wait") return wait(repository, worktree);
		if (change.kind === "dismiss") return dismiss(repository, worktree);
		return switchWorker(repository, worktree, change.agent, false);
	}

	return {
		async read(repository) {
			return await parts.includes(repository) ? listOf(repository) : null;
		},
		async change(asked) {
			const request = readWorkerLimitRequest(asked);
			if (request === null) return refused("The request names no change to a worker this app knows.");
			const { repository, worktree, change } = request;
			return pressedIn({ parts, turn, repository, refused, apply: () => applied(repository, worktree, change), after: () => lookNow(repository) });
		},
		look,
		handOverTo: (repository, worktree, to, review) => turn(repository, async () => {
			const answer = await stronger(repository, worktree, to, review).catch((error: unknown) => refused(messageOf(error)));
			await lookNow(repository);
			return answer;
		}),
		lookAll() {
			// A setting or the list of sessions changed: what was refused may go now.
			held.clear();
			void parts.repositories().then(all => Promise.all(all.map(look))).catch(() => {});
		},
		turn(repository, worktree, state) {
			// It went on before the reset, so nothing is to be said then.
			const went = state === "working" ? parts.followUps.dropWaits(repository, worktree) : Promise.resolve();
			void went.catch(() => {}).then(() => look(repository));
		},
		pullRequestsRead(repository, list) {
			if (!list.ok) return;
			pulls.set(repository, foundPullRequests(list));
			void look(repository);
		},
	};
}
