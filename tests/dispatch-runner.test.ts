import { describe, expect, test } from "bun:test";
import { type DispatchIssue, type DispatchState, type DispatchedWorker, dispatchWorktreeRequest, withDispatchedWorker } from "../src/shared/dispatch";
import { type DispatchParts, createDispatchRunner } from "../src/shared/dispatch-runner";
import type { NewWorktreeRequest, Repository, Worktree, WorktreeCommandResult } from "../src/shared/model";
import type { SetupWait } from "../src/shared/setup-wait";
import { type OpenTerminalRequest, type OpenTerminalResult, type TerminalSession, WORKTREE_SETUP_SESSION_NAME } from "../src/shared/terminal";
import type { WorkflowList } from "../src/shared/workflows";

/** What Dispatch does (issue 1091), over parts that record what they were asked. No Timber runs, so no tracker is asked. */

const REPOSITORY = "/work/timber";
const pathOf = (key: string) => `/w/GH-${key}`;
const issue = (key: string, change: Partial<DispatchIssue> = {}): DispatchIssue => ({ tracker: "github", key, workflow: null, agent: "Codex", ...change });
const linked = (key: string): Worktree => ({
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
const made = (key: string, change: Partial<Extract<WorktreeCommandResult, { outcome: "succeeded" }>> = {}): WorktreeCommandResult => ({
	outcome: "succeeded", worktree: { id: pathOf(key), path: pathOf(key), branch: `GH-${key}` }, created: true, setupSkipped: false,
	assignment: { result: "assigned", me: "octo-sam", previous: [], diagnostic: null }, ...change,
});
const failed = (diagnostic: string, change: Partial<Extract<WorktreeCommandResult, { outcome: "failed" }>> = {}): WorktreeCommandResult => ({
	outcome: "failed", failure: { command: null, diagnostic, output: null }, worktree: null, created: false, setupSkipped: false, ...change,
});

const settle = async () => {
	for (let round = 0; round < 30; round++) await Bun.sleep(0);
};

function setUp(options: { results?: Record<string, WorktreeCommandResult | Promise<WorktreeCommandResult>>; wait?: SetupWait; open?: (request: OpenTerminalRequest) => OpenTerminalResult | undefined; worktrees?: Worktree[]; save?: () => void } = {}) {
	const created: NewWorktreeRequest[] = [];
	const opened: OpenTerminalRequest[] = [];
	const told: DispatchState[] = [];
	const sessions: TerminalSession[] = [];
	const worktrees = options.worktrees ?? [];
	let changed = 0;
	let workers: DispatchedWorker[] = [];
	const parts: DispatchParts = {
		includes: async path => path === REPOSITORY,
		find: async () => ({ path: REPOSITORY, worktrees: [...worktrees] }) as unknown as Repository,
		agents: async () => [{ name: "Codex", command: "codex" }, { name: "Claude Code", command: "claude" }],
		workflows: async () => WORKFLOWS,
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
		saved: { load: async () => workers, add: async (_repository, worker) => { options.save?.(); workers = withDispatchedWorker(workers, worker); } },
		tell: state => void told.push(state),
		changed: () => void (changed += 1),
	};
	const runner = createDispatchRunner(parts);
	return {
		runner, created, opened, told, sessions, worktrees, changes: () => changed,
		dispatch: (...issues: DispatchIssue[]) => runner.dispatch({ repository: REPOSITORY, issues }),
		state: async () => (await runner.read(REPOSITORY))!,
	};
}

describe("a dispatch", () => {
	test("three issues become three linked, assigned worktrees in turn, each with its workflow and agent", async () => {
		const scene = setUp();
		const issues = [issue("51"), issue("52", { workflow: "implement", agent: null }), issue("53", { workflow: "implement", agent: "Codex" }), issue("54", { workflow: "explore" })];
		expect(await scene.dispatch(...issues)).toEqual({ outcome: "started" });
		await settle();
		// Exactly the requests the dialog shows the commands of.
		expect(scene.created).toEqual(issues.map(one => dispatchWorktreeRequest(REPOSITORY, one)!));
		expect(scene.created.map(({ name, assign }) => [name, assign])).toEqual([["github:51", "assign"], ["github:52", "assign"], ["github:53", "assign"], ["github:54", "assign"]]);
		expect(scene.opened.map(({ worktree, agent, workflowAgent }) => ({ worktree, agent, workflowAgent }))).toEqual([
			{ worktree: pathOf("51"), agent: "Codex", workflowAgent: undefined },
			{ worktree: pathOf("52"), agent: undefined, workflowAgent: { workflow: "implement" } },
			{ worktree: pathOf("53"), agent: undefined, workflowAgent: { workflow: "implement", agent: "Codex", override: true, prompt: "/implement" } },
			{ worktree: pathOf("54"), agent: undefined, workflowAgent: { workflow: "explore", agent: "Codex" } },
		]);
		expect(await scene.state()).toEqual({ repository: REPOSITORY, starting: [], failures: [], workers: issues.map(one => ({ ...one, worktree: pathOf(one.key) })) });
		expect(scene.changes()).toBe(4);
	});

	test("the next worktree waits for the one before, and the state says which are in line", async () => {
		const first = Promise.withResolvers<WorktreeCommandResult>();
		const scene = setUp({ results: { 51: first.promise } });
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51"]);
		expect((await scene.state()).starting).toEqual([{ tracker: "github", key: "51" }, { tracker: "github", key: "52" }]);
		first.resolve(made("51"));
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51", "github:52"]);
		expect(scene.told.at(-1)).toMatchObject({ starting: [], workers: [{ key: "51" }, { key: "52" }] });
	});

	test("one that fails says Timber's reason, the rest still start, and it can be dispatched again", async () => {
		const results: Record<string, WorktreeCommandResult> = { 51: failed("GitHub is not reachable. Nothing was created.") };
		const scene = setUp({ results });
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		expect(await scene.state()).toMatchObject({ failures: [{ tracker: "github", key: "51", kind: "not-created", message: "GitHub is not reachable. Nothing was created." }], workers: [{ key: "52" }] });
		delete results[51];
		await scene.dispatch(issue("51"));
		await settle();
		expect(await scene.state()).toMatchObject({ failures: [], workers: [{ key: "52" }, { key: "51" }] });
	});

	test("a create that throws is a failure too, and the rest go on", async () => {
		const scene = setUp({ results: { 51: Promise.reject(new Error("no pipe")) } });
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		expect(await scene.state()).toMatchObject({ starting: [], failures: [{ key: "51", message: "no pipe" }], workers: [{ key: "52" }] });
	});

	test("an issue someone else took meanwhile names them", async () => {
		const scene = setUp({ results: { 51: failed("Rerun with --reassign.", { assignment: { result: "not-attempted", me: "octo-sam", previous: ["jo-park"], diagnostic: null } }) } });
		await scene.dispatch(issue("51"));
		await settle();
		expect((await scene.state()).failures).toMatchObject([{ kind: "not-created", assignees: ["jo-park"] }]);
	});

	test("the same issue from two devices makes one worktree, in line or once it is there", async () => {
		const first = Promise.withResolvers<WorktreeCommandResult>();
		const scene = setUp({ results: { 51: first.promise } });
		await scene.dispatch(issue("51"));
		await scene.dispatch(issue("51"), issue("52"));
		first.resolve(made("51"));
		await settle();
		await scene.dispatch(issue("51"));
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51", "github:52"]);
		expect(scene.opened).toHaveLength(2);
	});

	test("a worktree Timber found and did not make gets no agent and is no dispatched worker", async () => {
		const scene = setUp({ results: { 51: made("51", { created: false }) } });
		await scene.dispatch(issue("51"));
		await settle();
		expect(scene.opened).toEqual([]);
		expect((await scene.state()).workers).toEqual([]);
	});

	test("an issue that could not be assigned says so, and its agent starts", async () => {
		const scene = setUp({ results: { 51: made("51", { assignment: { result: "failed", me: "octo-sam", previous: [], diagnostic: "no permission" } }) } });
		await scene.dispatch(issue("51"));
		await settle();
		expect((await scene.state()).failures).toEqual([{ tracker: "github", key: "51", kind: "not-assigned", message: "no permission", worktree: pathOf("51") }]);
		expect(scene.opened).toHaveLength(1);
	});

	test("Timber stopped before setup: the worker is kept, and no agent starts", async () => {
		const scene = setUp({ results: { 51: failed("disk full", { worktree: { id: "x", path: pathOf("51"), branch: "GH-51" }, created: true }) } });
		await scene.dispatch(issue("51"));
		await settle();
		expect(await scene.state()).toMatchObject({ failures: [{ kind: "stopped", message: "disk full", worktree: pathOf("51") }], workers: [{ key: "51" }] });
		expect(scene.opened).toEqual([]);
	});

	test("a worker that could not be saved says so, and its agent still starts", async () => {
		const scene = setUp({ save: () => { throw new Error("disk full"); } });
		await scene.dispatch(issue("51"));
		await settle();
		expect((await scene.state()).failures).toEqual([{ tracker: "github", key: "51", kind: "not-saved", message: "disk full", worktree: pathOf("51") }]);
		expect(scene.opened).toHaveLength(1);
	});

	test("a repository added back while a turn still runs waits for it, and makes one worktree at a time", async () => {
		const first = Promise.withResolvers<WorktreeCommandResult>();
		const scene = setUp({ results: { 51: first.promise } });
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		scene.runner.forget(REPOSITORY);
		await scene.dispatch(issue("53"));
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51"]);
		first.resolve(made("51"));
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51", "github:53"]);
	});

	test("a repository that leaves the list starts nothing more", async () => {
		const first = Promise.withResolvers<WorktreeCommandResult>();
		const scene = setUp({ results: { 51: first.promise } });
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		scene.runner.forget(REPOSITORY);
		first.resolve(made("51"));
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51"]);
		expect(scene.opened).toEqual([]);
	});
});

describe("setup, then the agent", () => {
	const skipped = { 51: made("51", { setupSkipped: true }) };
	const waits: SetupWait = { agent: true, workflows: {} };

	test("the agent starts beside setup, which gets the workflow", async () => {
		const scene = setUp({ results: skipped, wait: { agent: false, workflows: {} } });
		await scene.dispatch(issue("51", { workflow: "explore" }));
		await settle();
		expect(scene.opened.map(({ timberWorktreeSetup, workflowAgent }) => ({ timberWorktreeSetup, workflowAgent }))).toEqual([
			{ timberWorktreeSetup: { workflow: "explore" }, workflowAgent: undefined },
			{ timberWorktreeSetup: undefined, workflowAgent: { workflow: "explore", agent: "Codex" } },
		]);
	});

	test("with wait_for_setup, the agent starts once setup exits with 0", async () => {
		const scene = setUp({ results: skipped, wait: waits });
		await scene.dispatch(issue("51"));
		await settle();
		expect(scene.opened).toHaveLength(1);
		scene.runner.terminalChanged({ id: "s1", session: { ...scene.sessions[0]!, state: { kind: "exited", exitCode: 0, signal: null } } as TerminalSession });
		await settle();
		expect(scene.opened.map(request => request.agent)).toEqual([undefined, "Codex"]);
	});

	test("a setup that fails holds the agent back, and an agent started later ends the word of it", async () => {
		const scene = setUp({ results: skipped, wait: waits });
		await scene.dispatch(issue("51"));
		await settle();
		scene.runner.terminalChanged({ id: "s1", session: { ...scene.sessions[0]!, state: { kind: "exited", exitCode: 2, signal: null } } as TerminalSession });
		await settle();
		expect((await scene.state()).failures).toMatchObject([{ kind: "held-back", message: "setup ended with exit code 2" }]);
		expect(scene.opened).toHaveLength(1);
		scene.runner.terminalChanged({ id: "s9", session: { ...scene.sessions[0]!, id: "s9", kind: "agent" } as TerminalSession });
		await settle();
		expect((await scene.state()).failures).toEqual([]);
	});

	test("an agent that cannot start says why", async () => {
		const scene = setUp({ open: () => ({ outcome: "not-configured", message: "Codex is gone." }) });
		await scene.dispatch(issue("51"));
		await settle();
		expect((await scene.state()).failures).toMatchObject([{ kind: "agent", message: "Codex is gone.", worktree: pathOf("51") }]);
	});
});
