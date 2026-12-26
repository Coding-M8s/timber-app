import { programByName } from "../../src/shared/dispatch-offer";
import { type DispatchIssue, type DispatchState } from "../../src/shared/dispatch";
import type { DispatchQueueChange, SavedDispatches } from "../../src/shared/dispatch-queue";
import { type DispatchParts, createDispatchRunner } from "../../src/shared/dispatch-runner";
import type { IssueDetails } from "../../src/shared/issue-details";
import type { SuggestedIssue } from "../../src/shared/issue-search";
import type { NewWorktreeRequest, Repository, Worktree, WorktreeCommandResult } from "../../src/shared/model";
import type { PullRequestList } from "../../src/shared/pull-requests";
import type { SetupWait } from "../../src/shared/setup-wait";
import { type OpenTerminalRequest, type OpenTerminalResult, type TerminalSession, WORKTREE_SETUP_SESSION_NAME } from "../../src/shared/terminal";
import type { WorkflowList } from "../../src/shared/workflows";

/** Dispatch over parts that record what they were asked (issues 1091 and 1092). No Timber runs, so no tracker is asked. */

export const REPOSITORY = "/work/timber";
export const pathOf = (key: string) => `/w/GH-${key}`;
const urlOf = (key: string) => `https://github.com/example/timber/issues/${key}`;
export const issue = (key: string, change: Partial<DispatchIssue> = {}): DispatchIssue => ({ tracker: "github", key, workflow: null, agent: "Codex", ...change });
export const linked = (key: string): Worktree => ({
	id: pathOf(key), path: pathOf(key), canonicalPath: pathOf(key), branch: `GH-${key}`, head: null, primary: false, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: { kind: "linked", tracker: "github", key, url: `https://github.com/example/timber/issues/${key}` }, sync: null, baseCounts: null,
});
const WORKFLOWS: WorkflowList = {
	ok: true,
	workflows: [
		{ name: "implement", description: null, agent: { kind: "command", command: "claude", args: ["/implement"] } },
		{ name: "explore", description: null, agent: { kind: "not-set" } },
	],
};
/** An open issue as the tracker lists it. */
export const listedIssue = (key: string, blockers: readonly string[] = [], change: Partial<SuggestedIssue> = {}): SuggestedIssue => ({
	tracker: "github", key, url: urlOf(key), title: `Issue ${key}`, status: { name: "Open", category: "open" }, assignee: null, worktree: null, pullRequests: [], assignedToMe: false,
	blockedBy: blockers.map(blocker => ({ key: blocker, title: `Issue ${blocker}`, url: urlOf(blocker) })), blocked: blockers.length > 0, labels: [], projectStatus: null, milestone: "none", ...change,
});
export const made = (key: string, change: Partial<Extract<WorktreeCommandResult, { outcome: "succeeded" }>> = {}): WorktreeCommandResult => ({
	outcome: "succeeded", worktree: { id: pathOf(key), path: pathOf(key), branch: `GH-${key}` }, created: true, setupSkipped: false,
	assignment: { result: "assigned", me: "octo-sam", previous: [], diagnostic: null }, ...change,
});
export const failed = (diagnostic: string, change: Partial<Extract<WorktreeCommandResult, { outcome: "failed" }>> = {}): WorktreeCommandResult => ({
	outcome: "failed", failure: { command: null, diagnostic, output: null }, worktree: null, created: false, setupSkipped: false, ...change,
});

export const settle = async () => {
	for (let round = 0; round < 60; round++) await Bun.sleep(0);
};

export function setUp(options: { results?: Record<string, WorktreeCommandResult | Promise<WorktreeCommandResult>>; wait?: SetupWait; open?: (request: OpenTerminalRequest) => OpenTerminalResult | undefined; worktrees?: Worktree[]; save?: (next: SavedDispatches) => void; limit?: number } = {}) {
	const created: NewWorktreeRequest[] = [];
	const opened: OpenTerminalRequest[] = [];
	const told: DispatchState[] = [];
	const sessions: TerminalSession[] = [];
	const worktrees = options.worktrees ?? [];
	let changed = 0;
	const reads: string[] = [];
	// What the tracker says, changed by a test: the open issues, and those closed since.
	const tracker = { open: null as SuggestedIssue[] | string | null, closed: new Set<string>(), found: [] as SuggestedIssue[] };
	const sleeping = new Set<string>();
	// The agents in Settings, changed by a test.
	const agents = [{ name: "Codex", command: "codex" }, { name: "Claude Code", command: "claude" }];
	const state = { enabled: true, ready: true, elsewhere: null as string | null };
	// What `timber workflows` answers, changed by a test.
	const workflows = { list: WORKFLOWS };
	let saved: SavedDispatches = { workers: [], queue: [], limit: options.limit ?? 20 };
	/** The keys of every issue asked for, open with nothing in the way, unless a test says otherwise. */
	const openIssues = () => tracker.open ?? saved.queue.filter(({ key }) => !tracker.closed.has(key)).map(({ key }) => listedIssue(key));
	const parts: DispatchParts = {
		repositories: async () => [REPOSITORY],
		includes: async path => path === REPOSITORY,
		find: async () => ({ path: REPOSITORY, worktrees: [...worktrees] }) as unknown as Repository,
		agents: async () => agents,
		programOf: programByName,
		signInKinds: async () => ({}),
		workflows: async () => workflows.list,
		setupWait: async () => options.wait ?? null,
		async create(request) {
			created.push(request);
			const key = request.name.split(":")[1]!;
			const result = await (options.results?.[key] ?? made(key));
			if (result.outcome !== "cancelled" && result.created) worktrees.push(linked(key));
			return result;
		},
		async open(request) {
			opened.push(request);
			const answer = options.open?.(request);
			if (answer !== undefined) return answer;
			const session = { id: `s${opened.length}`, repository: REPOSITORY, path: request.worktree, kind: request.timberWorktreeSetup ? "timber" : "agent", name: request.timberWorktreeSetup ? WORKTREE_SETUP_SESSION_NAME : "Codex", state: { kind: "running" } } as unknown as TerminalSession;
			sessions.push(session);
			return { outcome: "opened", session };
		},
		sessions: async () => sessions,
		agentsIn: async () => [...sleeping, ...sessions.filter(session => session.kind === "agent" && session.state.kind === "running").map(session => session.path)],
		enabled: async () => state.enabled,
		ready: () => state.ready,
		elsewhere: () => state.elsewhere,
		async listIssues(request) {
			reads.push(request.tracker);
			const issues = openIssues();
			return typeof issues === "string" ? { ok: false, unsupported: false, message: issues } : { ok: true, outcome: "found", issues: structuredClone(issues), truncated: false, sprint: null };
		},
		readIssueDetails: async ({ key }) => tracker.closed.has(key)
			? { ok: true, outcome: "found", details: { ...listedIssue(key), status: { name: "Closed", category: "closed" } } as unknown as IssueDetails }
			: tracker.found.some(one => one.key === key) ? { ok: true, outcome: "found", details: listedIssue(key) as unknown as IssueDetails }
			: { ok: true, outcome: "failed", reason: "not-found", diagnostic: `There is no issue ${key}.` },
		searchIssues: async () => ({ ok: true, outcome: "found", issues: structuredClone(tracker.found), truncated: false }),
		saved: {
			read: async () => structuredClone(saved),
			change: async (_repository, next) => {
				const after = next(structuredClone(saved));
				options.save?.(after);
				saved = after;
			},
		},
		tell: state => void told.push(state),
		changed: () => void (changed += 1),
	};
	let runner = createDispatchRunner(parts);
	return {
		get runner() { return runner; },
		agents, workflows, tracker, sleeping, reads, switches: state, saved: () => saved,
		/** Quit and open the app again: only what was saved stays, and each agent that ran sleeps. */
		restart(sleeps = true) {
			if (sleeps) for (const session of sessions) if (session.kind === "agent" && session.state.kind === "running") sleeping.add(session.path);
			sessions.length = 0;
			runner = createDispatchRunner(parts);
			runner.resume(true);
		},
		/** The repository leaves the list, and what was saved goes with it. */
		remove() {
			saved = { workers: [], queue: [], limit: options.limit ?? 20 };
			runner.forget(REPOSITORY);
		},
		/** The agent of an issue's worktree ends. */
		endAgent(key: string) {
			const session = sessions.find(one => one.kind === "agent" && one.path === pathOf(key))!;
			sessions.splice(sessions.indexOf(session), 1);
			runner.terminalChanged({ id: session.id, session: null });
		},
		/** The pull requests are read, one for each key given. */
		pulls: (states: Record<string, "open" | "merged">) => runner.pullRequestsRead(REPOSITORY, {
			ok: true, worktrees: Object.entries(states).map(([key, pull]) => ({ path: pathOf(key), branch: `GH-${key}`, outcome: "found", pullRequest: { state: pull } })),
		} as unknown as PullRequestList),
		change: (change: DispatchQueueChange) => runner.changeQueue({ repository: REPOSITORY, change }),
		created, opened, told, sessions, worktrees, changes: () => changed,
		dispatch: (...issues: DispatchIssue[]) => runner.dispatch({ repository: REPOSITORY, issues }),
		state: async () => (await runner.read(REPOSITORY))!,
	};
}
