import type { AgentSetting } from "./agent";
import {
	type DispatchAnswer, type DispatchFailure, type DispatchIssue, type DispatchRequest, type DispatchState, type DispatchedWorker,
	dispatchAgentRequest, dispatchWorktreeRequest, readDispatchRequest, sameIssue, whyNotDispatched, worktreeOfIssue,
} from "./dispatch";
import { messageOf } from "./error-message";
import type { NewWorktreeRequest, ReportedWorktree, Repository, WorktreeCommandResult } from "./model";
import { type SetupWait, setupExitOf, setupWaitReason, waitsForSetup } from "./setup-wait";
import { type OpenTerminalRequest, type OpenTerminalResult, type TerminalChange, type TerminalSession, WORKTREE_SETUP_SESSION_NAME } from "./terminal";
import type { Workflow, WorkflowList } from "./workflows";
import { assigneeRefusal } from "./worktree-commands";

/**
 * What Dispatch does (issue 1091): for each issue in turn it runs `timber
 * new`, keeps the worker, and starts setup and the agent in the background,
 * as Start work does when the issues board stays open. One that fails never
 * stops the rest. The main process and the mock engine run this same code
 * over their own parts, as they do the alerts (./status-notices.ts).
 *
 * Every rule stays Timber's: whether an issue may start, its branch, its
 * assignee, and its setup scripts.
 */
export interface DispatchParts {
	/** Whether a repository is in the app's list. */
	includes(repository: string): Promise<boolean>;
	/** The repository as Timber lists it now, or null when it cannot be read. */
	find(repository: string): Promise<Repository | null>;
	/** The agents saved in Settings. */
	agents(): Promise<readonly AgentSetting[]>;
	workflows(repository: string): Promise<WorkflowList>;
	/** What Timber's settings say about waiting for setup, or null when they cannot be read. */
	setupWait(repository: string): Promise<SetupWait | null>;
	/** Run `timber new`. */
	create(request: NewWorktreeRequest): Promise<WorktreeCommandResult>;
	open(request: OpenTerminalRequest): Promise<OpenTerminalResult>;
	/** The sessions there are now. */
	sessions(): Promise<readonly TerminalSession[]>;
	/** The dispatched workers, kept over a restart. */
	saved: { load(repository: string): Promise<DispatchedWorker[]>; add(repository: string, worker: DispatchedWorker): Promise<void> };
	/** Where Dispatch stands in a repository changed. */
	tell(state: DispatchState): void;
	/** `timber new` ended, so the repository should be read again. */
	changed(repository: string): void;
}

export interface DispatchRunner {
	/** Check the request and begin. The work goes on after the answer. */
	dispatch(request: DispatchRequest): Promise<DispatchAnswer>;
	/** Where Dispatch stands, or null for a repository not in the list. */
	read(repository: string): Promise<DispatchState | null>;
	/** Hear every change of a session: a setup that ended lets its agent start, and a session that runs after all ends the word that it did not start. */
	terminalChanged(change: TerminalChange): void;
	/** The saved workers changed outside a dispatch, as when a worktree was removed: tell where Dispatch stands again. */
	workersChanged(repository: string): void;
	/** Drop what is remembered of a repository that left the list. An issue whose turn has not come is not started. */
	forget(repository: string): void;
}

/** One issue whose turn has not ended, with its workflow as read when it was dispatched. */
interface Turn {
	issue: DispatchIssue;
	workflow: Workflow | null;
}

interface Batch {
	turns: Turn[];
	running: boolean;
	failures: DispatchFailure[];
	/** The repository left the list while an issue's turn ran. Dispatching in it again, once added back, joins the same line. */
	gone: boolean;
}

/** The failures that are over once a session runs in their worktree: setup was run again, or an agent started after all. */
function endedBy({ kind, name }: TerminalSession): readonly DispatchFailure["kind"][] {
	if (kind === "agent") return ["agent", "held-back"];
	// Other Timber commands run in a session of this kind too.
	return kind === "timber" && name.startsWith(WORKTREE_SETUP_SESSION_NAME) ? ["setup", "stopped"] : [];
}

const refused = (message: string): DispatchAnswer => ({ outcome: "refused", message: `${message} Nothing was started.` });

/** What `timber new` said went wrong, when it made no worktree. */
function notCreated({ tracker, key }: DispatchIssue, result: Exclude<WorktreeCommandResult, { outcome: "succeeded" }>): DispatchFailure {
	const message = result.outcome === "cancelled" ? "timber new was cancelled." : result.failure.diagnostic;
	const assignees = assigneeRefusal(result);
	return { tracker, key, kind: "not-created", message, ...(assignees === null ? {} : { assignees }) };
}

/** That the worktree is there but the issue is not the person's, or null when it is or was not asked about. */
function notAssigned({ tracker, key }: DispatchIssue, result: Extract<WorktreeCommandResult, { outcome: "succeeded" }>): DispatchFailure | null {
	const { assignment, worktree } = result;
	if (assignment !== undefined && assignment.result !== "failed" && assignment.result !== "not-attempted") return null;
	const message = assignment === undefined ? "Timber did not say whether it was." : assignment.diagnostic ?? "Timber gave no reason.";
	return { tracker, key, kind: "not-assigned", message, worktree: worktree.path };
}

export function createDispatchRunner(parts: DispatchParts): DispatchRunner {
	const batches = new Map<string, Batch>();
	/** Who waits for a setup session to end, by its id. */
	const waiting = new Map<string, (exit: number | null) => void>();

	const batchOf = (repository: string): Batch => {
		const batch = batches.get(repository) ?? { turns: [], running: false, failures: [], gone: false };
		batches.set(repository, batch);
		return batch;
	};

	async function stateOf(repository: string): Promise<DispatchState> {
		const workers = await parts.saved.load(repository);
		const { turns, failures } = batches.get(repository) ?? { turns: [], failures: [] };
		return structuredClone({ repository, starting: turns.map(({ issue: { tracker, key } }) => ({ tracker, key })), failures, workers });
	}

	// One at a time, so a state read earlier is never told after a later one.
	let telling: Promise<void> = Promise.resolve();
	const tell = (repository: string) => {
		telling = telling.then(async () => parts.tell(await stateOf(repository))).catch(() => {
			// The next change tells the whole state again.
		});
		return telling;
	};

	function fail(repository: string, failure: DispatchFailure): void {
		// The repository left the list meanwhile: nothing shows it any more.
		const batch = batches.get(repository);
		if (batch === undefined || batch.gone) return;
		batch.failures = [...batch.failures, failure];
		void tell(repository);
	}

	/** How a setup session ended: its exit code, or null when it was closed or a signal stopped it. */
	async function setupEnded(id: string): Promise<number | null> {
		// Listened for before the sessions are read, so one that ends meanwhile is still heard.
		const heard = new Promise<number | null>(resolve => waiting.set(id, resolve));
		const session = (await parts.sessions()).find(candidate => candidate.id === id);
		const exit = session === undefined ? null : setupExitOf(session);
		if (exit === undefined) return heard;
		waiting.delete(id);
		return exit;
	}

	/** Open a session in the worktree, and answer its id, or why it did not start. */
	async function open(request: OpenTerminalRequest): Promise<{ id: string } | { problem: string }> {
		try {
			const result = await parts.open(request);
			return result.outcome === "opened" ? { id: result.session.id } : { problem: result.message };
		} catch (error) {
			return { problem: messageOf(error) };
		}
	}

	/** Setup in a session of its own when Timber left it to the app, then the agent beside it, or after it when Timber's settings say `wait_for_setup`. */
	async function startSessions(repository: string, turn: Turn, worktree: ReportedWorktree, setupSkipped: boolean): Promise<void> {
		const { tracker, key, workflow } = turn.issue;
		const problem = (kind: "setup" | "agent" | "held-back", message: string) => fail(repository, { tracker, key, kind, message, worktree: worktree.path });
		// The pane gives each session its real size once it shows.
		const request = { repository, worktree: worktree.path, cols: 80, rows: 24 };
		if (setupSkipped) {
			const rule = parts.setupWait(repository).catch(() => null);
			const setup = await open({ ...request, timberWorktreeSetup: workflow === null ? {} : { workflow } });
			const ended = "id" in setup ? setupEnded(setup.id) : Promise.resolve(undefined);
			if ("problem" in setup) problem("setup", setup.problem);
			const read = await rule;
			const reason = read !== null && waitsForSetup(read, workflow) ? setupWaitReason(await ended) : null;
			if (reason !== null) return problem("held-back", reason);
		}
		const agent = await open({ ...request, ...dispatchAgentRequest(turn.issue, turn.workflow) });
		if ("problem" in agent) problem("agent", agent.problem);
	}

	/** One issue's worktree, and what follows it. */
	async function run(repository: string, turn: Turn): Promise<void> {
		const { issue } = turn;
		const request = dispatchWorktreeRequest(repository, issue);
		// Another device, Start work, or the command line may have started on it since the person pressed Dispatch.
		const listed = await parts.find(repository).catch(() => null);
		if (request === null || (listed !== null && worktreeOfIssue(listed.worktrees, issue) !== undefined)) return;
		const result = await parts.create(request);
		if (result.outcome !== "succeeded" && (result.outcome === "cancelled" || !result.created || result.worktree === null)) return fail(repository, notCreated(issue, result));
		const worktree = result.worktree!;
		// Found, not made: it is someone's worktree already, so no agent of Dispatch's starts in it.
		if (!result.created || batches.get(repository)?.gone !== false) return;
		// The worker's tile only loses its workflow then, so its setup and agent still start.
		await parts.saved.add(repository, { ...issue, worktree: worktree.path }).catch(error => {
			fail(repository, { tracker: issue.tracker, key: issue.key, kind: "not-saved", message: messageOf(error), worktree: worktree.path });
		});
		if (result.outcome === "failed") return fail(repository, { tracker: issue.tracker, key: issue.key, kind: "stopped", message: result.failure.diagnostic, worktree: worktree.path });
		const unassigned = notAssigned(issue, result);
		if (unassigned !== null) fail(repository, unassigned);
		// Not waited for: the next issue's worktree is made meanwhile.
		void startSessions(repository, turn, worktree, result.setupSkipped);
	}

	async function runAll(repository: string, batch: Batch): Promise<void> {
		batch.running = true;
		while (batch.turns.length > 0) {
			const turn = batch.turns[0]!;
			try {
				await run(repository, turn);
			} catch (error) {
				fail(repository, { tracker: turn.issue.tracker, key: turn.issue.key, kind: "not-created", message: messageOf(error) });
			}
			batch.turns = batch.turns.slice(1);
			// Read again after every outcome, because even a failure can leave a worktree behind.
			parts.changed(repository);
			await tell(repository);
		}
		batch.running = false;
		if (batch.gone) batches.delete(repository);
	}

	return {
		async dispatch(asked) {
			const request = readDispatchRequest(asked);
			if (request === null) return refused("The request names no issues this app can dispatch.");
			const { repository, issues } = request;
			if (!await parts.includes(repository)) return refused(`${repository} is not a repository in this app's list.`);
			const [agents, workflows] = await Promise.all([parts.agents(), issues.some(issue => issue.workflow !== null) ? parts.workflows(repository) : null]);
			const why = issues.map(issue => whyNotDispatched(issue, agents, workflows)).find(reason => reason !== null);
			if (why !== undefined) return refused(why);
			const batch = batchOf(repository);
			batch.gone = false;
			// One already in line keeps its place, so two devices dispatching the same issue make one worktree.
			const added = issues.filter(issue => !batch.turns.some(turn => sameIssue(turn.issue, issue)));
			batch.failures = batch.failures.filter(failure => !added.some(issue => sameIssue(issue, failure)));
			batch.turns = [...batch.turns, ...added.map(issue => ({ issue, workflow: workflows?.ok ? workflows.workflows.find(({ name }) => name === issue.workflow) ?? null : null }))];
			void tell(repository);
			if (!batch.running) void runAll(repository, batch);
			return { outcome: "started" };
		},
		read: async repository => await parts.includes(repository) ? stateOf(repository) : null,
		workersChanged: repository => void tell(repository),
		terminalChanged({ id, session }) {
			const exit = session === null ? null : setupExitOf(session);
			if (exit !== undefined) {
				waiting.get(id)?.(exit);
				waiting.delete(id);
			}
			if (session?.state.kind !== "running") return;
			const over = endedBy(session);
			const batch = batches.get(session.repository);
			if (batch === undefined) return;
			const kept = batch.failures.filter(failure => failure.kind === "not-created" || failure.worktree !== session.path || !over.includes(failure.kind));
			if (kept.length === batch.failures.length) return;
			batch.failures = kept;
			void tell(session.repository);
		},
		forget(repository) {
			const batch = batches.get(repository);
			if (batch === undefined) return;
			if (!batch.running) return void batches.delete(repository);
			// The turn that runs ends first, so two worktrees are never made at once in one repository.
			Object.assign(batch, { turns: batch.turns.slice(0, 1), failures: [], gone: true });
		},
	};
}
