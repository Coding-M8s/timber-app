import { type ModelChoice, choiceOf } from "./agent-model";
import { type ArenaCreation, arenaOf, offeredArenaTools } from "./arenas";
import { delegatedBrief } from "./crew-plan";
import { type DispatchFailure, type DispatchFix, type DispatchTask, type DispatchedWorker, type IssueRef, isFix, readIssueRef } from "./dispatch";
import type { QueuedIssue, QueuedTask } from "./dispatch-queue";
import type { DispatchParts } from "./dispatch-runner";
import { messageOf } from "./error-message";
import type { Repository } from "./model";
import { type RaceOf, type RaceRun, issueRaceTask, judgeRace, judgeRacer, raceArena, raceName, raceRequest, racedTask } from "./race";
import type { Racer } from "./racers";
import { workerStack } from "./stacked-start";

/**
 * A race's turn in Dispatch's queue (issue 1244): `timber arena new`, one saved
 * worker for each attempt, and each attempt's agent opened by the arena's own
 * launch. Timber's arena keeps every rule of its own, and nothing here picks or
 * removes an attempt.
 */

/** A queued task that is a race. */
export type QueuedRace = QueuedTask & { racers: Racer[] };

/** The task a failure names. */
export type FailureAbout = (IssueRef | DispatchFix) & Pick<DispatchTask, "delegated">;

/** What a race needs of the runner it runs inside. */
export interface RaceHost {
	/** When a worker made now was made (issue 1248). */
	since(): string;
	parts: DispatchParts;
	/** What a failure says it is about. */
	about(task: QueuedRace): FailureAbout;
	fail(repository: string, failure: DispatchFailure): void;
	/** Take the task out of the queue and say why. */
	leaveWith(repository: string, failure: DispatchFailure): Promise<void>;
	hold(repository: string, task: QueuedRace, why: string): Promise<void>;
	stillNext(repository: string, task: QueuedRace): Promise<boolean>;
	/** Take the task out of the queue in the same write that saves its workers. */
	leave(repository: string, task: QueuedRace, workers: readonly DispatchedWorker[]): Promise<{ unsaved: string | null }>;
	/** A worker just saved: what `gh` is told, and its agent when `start` says it can have one. */
	follow(repository: string, task: QueuedRace, worker: DispatchedWorker, start: (() => Promise<boolean>) | null): Promise<void>;
}

/** The task a race is of, as Timber is given it. */
const raceOf = (task: QueuedRace): RaceOf => isFix(task) ? { branch: task.branch } : { tracker: task.tracker, key: task.key };

/** What every racer is given, by the arena's own launch. */
function taskOfRace(task: QueuedRace): string {
	const issue = isFix(task) ? null : task;
	const brief = isFix(task) || task.delegated !== undefined ? task.brief : undefined;
	if (task.delegated !== undefined && brief !== undefined) return racedTask(delegatedBrief(issue, brief));
	return racedTask(brief ?? issueRaceTask(issue!.title, issue!.url ?? `${issue!.tracker}:${issue!.key}`));
}

/** Who has an issue already, as `timber new --assign` refuses one: `mine` where it is the person's, or why that could not be read. */
async function assigneeOf({ parts }: RaceHost, repository: string, issue: QueuedIssue): Promise<{ mine: boolean; others: string[] } | { problem: string }> {
	const ref = readIssueRef(issue)!;
	try {
		const found = await parts.searchIssues({ repository, tracker: ref.tracker, text: ref.key });
		if (!found.ok) return { problem: found.message };
		if (found.outcome !== "found") return { problem: found.outcome === "failed" ? found.diagnostic : "Timber did not list it." };
		const listed = found.issues.find(each => each.key.toUpperCase() === ref.key.toUpperCase());
		if (listed === undefined) return { problem: "It is not among the open issues Timber lists." };
		const mine = listed.assignedToMe === true;
		return { mine, others: mine || listed.assignee === null ? [] : [listed.assignee] };
	} catch (error) {
		return { problem: messageOf(error) };
	}
}

/** Why the arena cannot be made, or what the issue's assignee is. */
async function beforeArena(host: RaceHost, repository: string, task: QueuedRace): Promise<{ assign: boolean } | { message: string; assignees?: string[] }> {
	const list = await host.parts.arenas.list(repository);
	if (list.state !== "listed") return { message: list.state === "unsupported" ? "The Timber found has no arenas for apps." : list.message };
	const arena = raceArena(raceOf(task));
	// Never created twice: the app may have quit after Timber made it.
	const there = arenaOf(list, arena);
	if (there !== null) {
		const picked = there.outcome === "read" && there.winner !== null;
		return { message: picked ? `The arena ${arena} was picked in already, and keeps its name. Nothing was created.` : `The arena ${arena} is there already. Open it from the sidebar to go on with it. Nothing was created.` };
	}
	if (isFix(task)) return { assign: false };
	const assignee = await assigneeOf(host, repository, task);
	if ("problem" in assignee) return { message: `Whether someone else has ${task.key} could not be read: ${assignee.problem} Nothing was created.` };
	if (assignee.others.length > 0) return { message: `${task.key} is assigned to ${assignee.others.join(", ")}. Nothing was created.`, assignees: assignee.others };
	return { assign: !assignee.mine };
}

/** The worker of one attempt: the task with its one racer, in the attempt's worktree. */
function attemptWorker(task: QueuedRace, arena: string, attempt: ArenaCreation["attempts"][number], racer: Racer, run: ModelChoice, listed: Repository | null, since: string): DispatchedWorker {
	const { racers: _racers, model: _model, effort: _effort, ...rest } = task;
	const own = { ...rest, agent: racer.agent, ...choiceOf(run), ...(isFix(task) ? { branch: attempt.branch } : {}) } as DispatchTask;
	const from = isFix(task) || task.from === undefined ? undefined : { ...workerStack(task.from, listed), mergeBase: task.from.branch };
	const ready = attempt.stage === "ready";
	return {
		...own, worktree: attempt.path, since,
		...(ready ? { place: "starting" as const } : {}),
		...(from === undefined ? {} : { from }),
		attempt: { arena, label: attempt.label, ...(ready ? {} : { stopped: true as const }) },
	};
}

/** Why an attempt's agent is not opened after all: `arena new` runs every setup first, which can take minutes. */
async function whyNotOpen({ parts }: RaceHost, repository: string, task: QueuedRace, racer: Racer): Promise<string | null> {
	// Orchestration and Pause hold only what still waits: a worktree already made gets its agent.
	const [{ agents, agentSignInKinds: kinds }, tools] = await Promise.all([parts.preferences(), parts.arenas.tools(repository)]);
	const judged = judgeRacer(racer, agents, { programOf: parts.programOf, kinds, tools: offeredArenaTools(tools), by: task.delegated === undefined ? "dispatch" : "app" });
	return judged.ok ? null : judged.why;
}

/** Open one attempt's agent, as the arena's own screen does. Answers whether it started. */
async function openAttempt(host: RaceHost, repository: string, task: QueuedRace, worker: DispatchedWorker, racer: Racer): Promise<boolean> {
	const { worktree, attempt } = worker;
	const { arena, label } = attempt!;
	let problem: string | null;
	try {
		problem = await whyNotOpen(host, repository, task, racer);
		if (problem === null) {
			const opened = await host.parts.open({ repository, worktree, cols: 80, rows: 24, arenaAttempt: { arena, attempt: label } });
			problem = opened.outcome === "opened" ? null : opened.message;
		}
	} catch (error) {
		problem = messageOf(error);
	}
	if (problem !== null) host.fail(repository, { ...host.about(task), kind: "agent", message: `${label}: ${problem}`, worktree });
	return problem === null;
}

/** Assign a raced issue, which `arena new` cannot, once its arena is there. */
async function assignRaced(host: RaceHost, repository: string, task: QueuedRace, worktree: string): Promise<void> {
	if (isFix(task)) return;
	const { tracker, key } = task;
	let message: string | null;
	try {
		const result = await host.parts.updateIssue(repository, key, { tracker, assignee: "me" });
		message = result.outcome === "failed" ? result.message : result.assignee.outcome === "set" ? null : "Timber did not assign it.";
	} catch (error) {
		message = messageOf(error);
	}
	if (message !== null) host.fail(repository, { ...host.about(task), kind: "not-assigned", message, worktree });
}

/** The attempts `arena new` made, each with the agent it was asked for: they come in the order asked, of the tool asked. */
const attemptsMade = (task: QueuedRace, runs: readonly RaceRun[], arena: ArenaCreation | null) =>
	(arena?.attempts ?? []).flatMap((attempt, index) => attempt.created && attempt.tool === runs[index]?.tool ? [{ attempt, racer: task.racers[index]!, run: runs[index]! }] : []);

/** A race of which `arena new` made nothing. */
function noneMade(host: RaceHost, repository: string, task: QueuedRace, arena: ArenaCreation | null, why: string | null): Promise<void> {
	const kept = arena === null ? "" : ` The arena ${arena.name} keeps its name. Open it from the sidebar.`;
	return host.leaveWith(repository, { ...host.about(task), kind: "not-created", message: `${why ?? "Timber made no attempt."}${kept}` });
}

/** What follows `arena new`: the workers are saved and each ready attempt's agent is opened, or the board says what went wrong. */
async function raced(host: RaceHost, repository: string, task: QueuedRace, runs: readonly RaceRun[], arena: ArenaCreation | null, why: string | null, assign: boolean, listed: Repository | null): Promise<void> {
	const made = attemptsMade(task, runs, arena);
	if (made.length === 0) return noneMade(host, repository, task, arena, why);
	const workers = made.map(({ attempt, racer, run }) => ({ attempt, racer, worker: attemptWorker(task, arena!.name, attempt, racer, run, listed, host.since()) }));
	const { unsaved } = await host.leave(repository, task, workers.map(({ worker }) => worker));
	const first = workers[0]!.worker.worktree;
	if (unsaved !== null) host.fail(repository, { ...host.about(task), kind: "not-saved", message: unsaved, worktree: first });
	if (made.length < task.racers.length) {
		host.fail(repository, { ...host.about(task), kind: "stopped", message: `Timber made ${made.length} of ${task.racers.length} attempts. ${why ?? ""}`.trim(), worktree: first });
	}
	if (assign) await assignRaced(host, repository, task, first);
	for (const { attempt, racer, worker } of workers) {
		const ready = attempt.stage === "ready";
		if (!ready) host.fail(repository, { ...host.about(task), kind: "setup", message: `${attempt.label} stopped at ${attempt.failedStage ?? attempt.stage}. ${why ?? ""}`.trim(), worktree: worker.worktree });
		await host.follow(repository, task, worker, ready ? () => openAttempt(host, repository, task, worker, racer) : null);
	}
}

/** One race's arena, unless it may not start any more, and what follows it. `listed` is the repository as it was before. */
export async function makeRace(host: RaceHost, repository: string, task: QueuedRace, listed: Repository | null): Promise<void> {
	const { parts } = host;
	const [{ agents, agentSignInKinds: kinds }, tools, before] = await Promise.all([parts.preferences(), parts.arenas.tools(repository), beforeArena(host, repository, task)]);
	// Those reads took a while: it may have been removed meanwhile.
	if (!await host.stillNext(repository, task)) return;
	const refuse = (message: string, assignees?: string[]) => host.leaveWith(repository, { ...host.about(task), kind: "not-created", message, ...(assignees === undefined ? {} : { assignees }) });
	if ("message" in before) return refuse(before.message, before.assignees);
	const judged = judgeRace(task.racers, agents, { programOf: parts.programOf, kinds, tools: offeredArenaTools(tools), by: task.delegated === undefined ? "dispatch" : "app" });
	if (!judged.ok) return host.hold(repository, task, judged.why);
	const name = raceName(raceOf(task));
	if (name === null) return refuse("Timber cannot be given its key.");
	const base = isFix(task) ? null : task.from?.base ?? null;
	const result = await parts.arenas.create(raceRequest(repository, name, taskOfRace(task), judged.runs, base)).catch((error: unknown) => ({
		outcome: "failed" as const, arena: null, failure: { command: null, diagnostic: messageOf(error), output: null },
	}));
	parts.changed(repository);
	const why = result.outcome === "failed" ? result.failure.diagnostic : null;
	// A quit can end it with nothing made: it stays queued, for the next launch.
	if (result.outcome === "failed" && result.arena === null && !parts.ready()) return;
	await raced(host, repository, task, judged.runs, result.arena, why, before.assign, listed);
}
