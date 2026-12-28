import type { PlanReading } from "../../src/shared/plan-hold";
import type { Arena, ArenaList, NewArenaRequest, NewArenaResult } from "../../src/shared/arenas";
import type { IssueUpdateResult } from "../../src/shared/bots";
import type { LabelRule, Role } from "../../src/shared/crews";
import { programByName } from "../../src/shared/dispatch-offer";
import { type DispatchFix, type DispatchIssue, type DispatchState, isFix } from "../../src/shared/dispatch";
import type { DispatchQueueChange, SavedDispatches } from "../../src/shared/dispatch-queue";
import { type DispatchParts, createDispatchRunner } from "../../src/shared/dispatch-runner";
import { type KnownPulls, createKnownPulls } from "../../src/shared/known-pulls";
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
	blockedBy: blockers.map(blocker => ({ key: blocker, title: `Issue ${blocker}`, url: urlOf(blocker) })), blocked: blockers.length > 0, labels: [], projectStatus: null, milestone: "none", generatedBranch: null, ...change,
});
export const made = (key: string, change: Partial<Extract<WorktreeCommandResult, { outcome: "succeeded" }>> = {}): WorktreeCommandResult => ({
	outcome: "succeeded", worktree: { id: pathOf(key), path: pathOf(key), branch: `GH-${key}` }, created: true, setupSkipped: false,
	assignment: { result: "assigned", me: "octo-sam", previous: [], diagnostic: null }, ...change,
});
export const fix = (branch: string, change: Partial<DispatchFix> = {}): DispatchFix => ({ branch, brief: `Do ${branch}`, agent: "Codex", workflow: null, ...change });
export const fixPath = (branch: string) => `/w/${branch}`;
export const unlinked = (branch: string): Worktree => ({ ...linked("0"), id: fixPath(branch), path: fixPath(branch), canonicalPath: fixPath(branch), branch, issue: null });
export const madeFix = (branch: string): WorktreeCommandResult => ({ outcome: "succeeded", worktree: { id: fixPath(branch), path: fixPath(branch), branch }, created: true, setupSkipped: false });
export const failed = (diagnostic: string, change: Partial<Extract<WorktreeCommandResult, { outcome: "failed" }>> = {}): WorktreeCommandResult => ({
	outcome: "failed", failure: { command: null, diagnostic, output: null }, worktree: null, created: false, setupSkipped: false, ...change,
});

export const attemptPath = (arena: string, label: string) => `/w/arena-${arena}-${label}`;

/** Timber's arenas as a test acts them out: each group of one run is an attempt, listed with its worktree. */
function fakeArenas(worktrees: Worktree[]) {
	const state = {
		list: "listed" as ArenaList["state"],
		made: [] as Arena[],
		asked: [] as NewArenaRequest[],
		/** Change what the next creation answers. */
		answer: null as ((result: NewArenaResult) => NewArenaResult) | null,
	};
	const commands: DispatchParts["arenas"] = {
		list: async () => state.list === "listed" ? { state: "listed", arenas: structuredClone(state.made) } : state.list === "unsupported" ? { state: "unsupported" } : { state: "failed", message: "Timber broke." },
		tools: async () => ({ state: "listed", tools: [{ tool: "claude", effort: true }, { tool: "codex", effort: true }] }) as Awaited<ReturnType<DispatchParts["arenas"]["tools"]>>,
		async create(request) {
			state.asked.push(request);
			const name = request.name.startsWith("github:") ? `gh-${request.name.slice(7)}` : request.name;
			const attempts = request.groups.map((group, index) => {
				const tool = group.kind === "tool" ? group.tool : "claude";
				const label = `${tool}-${request.groups.slice(0, index + 1).filter(other => other.kind === "tool" && other.tool === tool).length}`;
				return { label, tool, preset: "", model: null, effort: null, branch: `arena/${name}/${label}`, path: attemptPath(name, label), created: true, stage: "ready", failedStage: null };
			});
			const created: NewArenaResult = { outcome: "created", arena: { name, base: { ref: "main", commit: "abc" }, failure: null, attempts } };
			const result = state.answer?.(created) ?? created;
			const made = result.arena;
			if (made !== null) {
				state.made.push({
					name: made.name, outcome: "read", base: made.base, createdAt: null, ticket: null, active: false, winner: null,
					attempts: made.attempts.map(one => ({ ...one, state: "prepared", git: one.created ? "ok" : "missing", archive: null })),
				});
				for (const one of made.attempts) if (one.created) worktrees.push({ ...unlinked(one.branch), id: one.path, path: one.path, canonicalPath: one.path });
			}
			return result;
		},
	};
	return Object.assign(state, {
		commands,
		/** `timber arena pick`: the losers go, and with `takeName` the winner moves to the arena's own folder and branch. */
		pick(name: string, winner: string, takeName = false) {
			const arena = state.made.find(one => one.name === name) as Extract<Arena, { outcome: "read" }>;
			arena.winner = winner;
			for (const attempt of arena.attempts) {
				const at = worktrees.findIndex(tree => tree.path === attempt.path);
				if (attempt.label !== winner) {
					attempt.git = "missing";
					worktrees.splice(at, 1);
				} else if (takeName) {
					Object.assign(attempt, { branch: name, path: `/w/${name}` });
					worktrees[at] = { ...unlinked(name), id: attempt.path, path: attempt.path, canonicalPath: attempt.path };
				}
			}
		},
	});
}

/** The scene's time, which readings are dated by. */
export const PLAN_NOW = Date.UTC(2026, 11, 26, 12);

/** A plan's limits as read now: `percent` used of its 5-hour window, which resets in `hours`. */
export function planRead(account: string, percentUsed: number, { hours = 2, readAt = PLAN_NOW, stale = false }: { hours?: number | null; readAt?: number; stale?: boolean } = {}): PlanReading {
	const resetsAt = hours === null ? null : new Date(PLAN_NOW + hours * 3_600_000).toISOString();
	const name = account === "codex" ? "Codex" : "Claude Code";
	return { account, name, agent: account === "codex" ? "codex" : "claude", reading: { state: "read", windows: [{ label: "5-hour", percentUsed, resetsAt, model: null }] }, readAt, stale };
}

export const settle = async () => {
	for (let round = 0; round < 60; round++) await Bun.sleep(0);
};

export function setUp(options: { results?: Record<string, WorktreeCommandResult | Promise<WorktreeCommandResult>>; wait?: SetupWait; open?: (request: OpenTerminalRequest) => OpenTerminalResult | undefined; worktrees?: Worktree[]; save?: (next: SavedDispatches) => void; limit?: number; tell?: (state: DispatchState) => void } = {}) {
	const created: NewWorktreeRequest[] = [];
	const opened: OpenTerminalRequest[] = [];
	// The quick fixes' briefs, with the worktree each was sent in.
	const briefs: [string, string][] = [];
	const told: DispatchState[] = [];
	const sessions: TerminalSession[] = [];
	const worktrees = options.worktrees ?? [];
	let changed = 0;
	// `gh-merge-base` of each branch, and every time it was asked to change.
	const mergeBases = new Map<string, string>();
	const mergeBaseAsks: [string, string | null, string | null][] = [];
	const config = { fails: null as string | null };
	const reads: string[] = [];
	// What the tracker says, changed by a test: the open issues, and those closed since.
	const tracker = { open: null as SuggestedIssue[] | string | null, closed: new Set<string>(), found: [] as SuggestedIssue[] };
	const sleeping = new Set<string>();
	// Timber's arenas, changed by a test: what was asked, what exists, and how the next creation goes.
	const arenas = fakeArenas(worktrees);
	// The tracker updates asked for, and why the next one fails.
	const updates: [string, unknown][] = [];
	const update = { fails: null as string | null };
	// The agents in Settings, changed by a test.
	const agents = [{ name: "Codex", command: "codex" }, { name: "Claude Code", command: "claude" }];
	const state = { enabled: true, ready: true, elsewhere: null as string | null, implementer: null as Role | null, rules: [] as LabelRule[], signInKinds: {} as Record<string, string> };
	// The plan limits each command's account answers, changed by a test: none at first, so no issue is held.
	const plans = new Map<string, PlanReading | null | Promise<PlanReading | null> | "fails">();
	/** The commands whose plan was asked, in order. */
	const asked: string[] = [];
	const orchestrators: string[] = [];
	const amounts = { floor: 10, reserve: 10 };
	/** The clock the runner sets its timer on: a test moves it. */
	const clock = { time: PLAN_NOW, timers: new Set<{ at: number; run: () => void }>() };
	// What `timber workflows` answers, changed by a test.
	const workflows = { list: WORKFLOWS };
	let saved: SavedDispatches = { workers: [], queue: [], limit: options.limit ?? 20 };
	/** The keys of every issue asked for, open with nothing in the way, unless a test says otherwise. */
	const openIssues = () => tracker.open ?? saved.queue.flatMap(task => isFix(task) || tracker.closed.has(task.key) ? [] : [listedIssue(task.key)]);
	const listing = () => ({ path: REPOSITORY, failure: null, remotes: ["origin"], worktrees: [...worktrees] }) as unknown as Repository;
	/** What happens while the last listing is being answered, set by a test. */
	const hooks = { listed: () => {} };
	/** The last known pull requests, which the runners of a test share; `forgetKnown` empties it, as a restart does. */
	let store = createKnownPulls();
	const known: KnownPulls = {
		of: (...args) => store.of(...args),
		found: repository => store.found(repository),
		readAt: repository => store.readAt(repository),
		take: (...args) => store.take(...args),
		drop: (...args) => store.drop(...args),
		forget: (...args) => store.forget(...args),
	};
	/** A read taken and then heard by Dispatch, as the wiring does it. */
	const read = (list: PullRequestList) => {
		if (known.take(REPOSITORY, list, clock.time) && list.ok) runner.pullRequestsRead(REPOSITORY, list);
	};
	const parts: DispatchParts = {
		pulls: known,
		repositories: async () => [REPOSITORY],
		includes: async path => path === REPOSITORY,
		find: async () => listing(),
		async known() {
			await Promise.resolve();
			hooks.listed();
			return listing();
		},
		async preferences() {
			const crew = { name: "Duo", ...(state.implementer === null ? {} : { implementer: state.implementer }), ...(state.rules.length === 0 ? {} : { rules: state.rules }) };
			const none = state.implementer === null && state.rules.length === 0;
			return {
				agents, agentSignInKinds: state.signInKinds, showOrchestration: state.enabled, planHoldPercent: amounts.floor, orchestratorReservePercent: amounts.reserve,
				crews: { list: none ? [] : [crew], default: none ? "" : "Duo", repositories: {} },
			};
		},
		programOf: programByName,
		workflows: async () => workflows.list,
		setupWait: async () => options.wait ?? null,
		async create(request) {
			created.push(request);
			// A quick fix is asked for by its branch, an issue by its selector.
			const key = request.name.split(":")[1];
			const result = await (options.results?.[key ?? request.name] ?? (key === undefined ? madeFix(request.name) : made(key)));
			if (result.outcome !== "cancelled" && result.created) worktrees.push(key === undefined ? unlinked(request.name) : linked(key));
			return result;
		},
		async open(request, brief) {
			opened.push(request);
			if (brief !== undefined) briefs.push([request.worktree, brief]);
			const answer = options.open?.(request);
			if (answer !== undefined) return answer;
			const session = { id: `s${opened.length}`, repository: REPOSITORY, path: request.worktree, kind: request.timberWorktreeSetup ? "timber" : "agent", name: request.timberWorktreeSetup ? WORKTREE_SETUP_SESSION_NAME : "Codex", state: { kind: "running" } } as unknown as TerminalSession;
			sessions.push(session);
			return { outcome: "opened", session };
		},
		sessions: () => sessions,
		sleeping: () => [...sleeping],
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
		arenas: arenas.commands,
		async updateIssue(_repository, key, change) {
			updates.push([key, change]);
			if (update.fails !== null) return { outcome: "failed", reason: "failed", message: update.fails, detail: null };
			return { outcome: "updated", key, assignee: { outcome: "set", id: "octo-sam" } } as unknown as IssueUpdateResult;
		},
		saved: {
			read: async () => structuredClone(saved),
			change: async (_repository, next) => {
				const after = next(structuredClone(saved));
				options.save?.(after);
				saved = after;
			},
		},
		tell: state => {
			told.push(state);
			options.tell?.(state);
		},
		async setMergeBase(_repository, branch, next, onlyIf) {
			mergeBaseAsks.push([branch, next, onlyIf]);
			if (config.fails !== null) throw new Error(config.fails);
			const current = mergeBases.get(branch) ?? null;
			if (current === next) return true;
			if (current !== onlyIf) return false;
			if (next === null) mergeBases.delete(branch);
			else mergeBases.set(branch, next);
			return true;
		},
		changed: () => void (changed += 1),
		async planFor(row) {
			asked.push(row.command);
			const plan = plans.get(row.command) ?? null;
			if (plan === "fails") throw new Error("The client could not start.");
			return plan;
		},
		accountFor: row => row.command.split(" ")[0]!,
		orchestrators: () => orchestrators,
		clock: {
			now: () => clock.time,
			later(milliseconds, run) {
				const timer = { at: clock.time + milliseconds, run };
				clock.timers.add(timer);
				return () => void clock.timers.delete(timer);
			},
		},
	};
	let runner = createDispatchRunner(parts);
	return {
		get runner() { return runner; },
		/** What the runner was made over, for another part that shares its saved queue. */
		parts,
		agents, workflows, tracker, sleeping, hooks, reads, arenas, updates, update, switches: state, saved: () => saved, plans, asked, orchestrators, amounts,
		/** How long until each timer the runner set runs. */
		timers: () => [...clock.timers].map(timer => timer.at - clock.time),
		/** Time passes, and each timer that came due runs. */
		pass(milliseconds: number) {
			clock.time += milliseconds;
			for (const timer of [...clock.timers]) if (timer.at <= clock.time && clock.timers.delete(timer)) timer.run();
		},
		/** Quit and open the app again: only what was saved stays, and each agent that ran sleeps. */
		restart(sleeps = true) {
			if (sleeps) for (const session of sessions) if (session.kind === "agent" && session.state.kind === "running") sleeping.add(session.path);
			sessions.length = 0;
			store = createKnownPulls();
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
		pulls: (states: Record<string, "open" | "merged">) => read({
			ok: true, worktrees: Object.entries(states).map(([key, pull]) => ({ path: pathOf(key), branch: `GH-${key}`, outcome: "found", pullRequest: { state: pull, checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] } } })),
		} as unknown as PullRequestList),
		known, read,
		forgetKnown: () => void (store = createKnownPulls()),
		change: (change: DispatchQueueChange) => runner.changeQueue({ repository: REPOSITORY, change }),
		created, opened, briefs, told, sessions, worktrees, changes: () => changed, mergeBases, mergeBaseAsks, config,
		dispatchFixes: (fixes: DispatchFix[], issues: DispatchIssue[] = []) => runner.dispatch({ repository: REPOSITORY, issues, fixes }),
		dispatch: (...issues: DispatchIssue[]) => runner.dispatch({ repository: REPOSITORY, issues }),
		state: async () => (await runner.read(REPOSITORY))!,
	};
}
