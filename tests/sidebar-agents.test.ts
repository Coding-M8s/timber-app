import { describe, expect, test } from "bun:test";
import { browserSampleRepositories, createMockEngine } from "../src/mainview/engine/mock";
import { REBASE_RESOLVE_SESSION_NAME, type TerminalSession } from "../src/shared/terminal";
import { type AgentRepository, agentRepositories, chatShown } from "../src/mainview/sidebar-agents-format";
import { createAppStore } from "../src/mainview/store/store";

/**
 * What the sidebar's Agents view lists (issue 1656), over the mock engine: the
 * orchestrator, its workers, and the other chats, each once, asleep ones too.
 */

const TIMBER = "/work/timber";
const API = "/work/api-server";
const LOOKUP = "/work/timber-worktrees/feat-github-issue-lookup";
const SPIKE = "/work/timber-worktrees/spike-new-idea";

async function started(showOrchestration = true) {
	const engine = createMockEngine();
	const store = createAppStore(engine);
	store.start();
	await until(() => store.getState().loaded);
	await store.savePreferences({ showOrchestration });
	const open = async (worktree: string, name: string, repository = TIMBER, agent: string | null = "Claude Code") => {
		await store.openTerminal({ repository, worktree, cols: 80, rows: 24, name, ...(agent === null ? {} : { agent }) });
		return store.getState().terminals.find(session => session.name === name)!.id;
	};
	const list = (filter = "") => agentRepositories(store.getState(), filter);
	const timber = (filter = "") => list(filter).find(repository => repository.path === TIMBER);
	return { engine, store, open, list, timber };
}

async function until(done: () => boolean): Promise<void> {
	for (let round = 0; round < 500 && !done(); round += 1) await Bun.sleep(2);
	expect(done()).toBe(true);
}

const titles = (chats: AgentRepository["workers"]) => chats.map(chat => chat.title);
const all = (repository: AgentRepository) => [...(repository.lead === null ? [] : [repository.lead]), ...repository.workers, ...repository.others];

describe("the Agents view's list", () => {
	test("the orchestrator, then its workers by their issue, then the other chats", async () => {
		const { store, open, timber } = await started();
		await open(TIMBER, "one");
		await open(TIMBER, "two");
		await open(LOOKUP, "worker chat");
		await open(SPIKE, "spike chat");
		await until(() => timber()!.workers[0]?.title !== "#41");
		const listed = timber()!;
		expect(listed.lead).toMatchObject({ title: "Orchestrator", detail: "two in main" });
		expect(listed.workers).toHaveLength(1);
		expect(listed.workers[0]!.detail).toBe("feat/github-issue-lookup");
		expect(listed.workers[0]!.title).not.toBe("worker chat");
		expect(titles(listed.others).sort()).toEqual(["one", "spike chat"]);
		expect(all(listed).map(chat => chat.id).sort()).toEqual(store.getState().terminals.map(session => session.id).sort());
	});

	test("a second chat of a worker's worktree goes by its own name under the orchestrator", async () => {
		const { open, timber } = await started();
		await open(LOOKUP, "first");
		await open(LOOKUP, "second");
		const listed = timber()!;
		expect(listed.workers).toHaveLength(2);
		expect(titles(listed.workers)).toContain("first");
		expect(titles(listed.workers)).not.toContain("second");
	});

	test("a plain shell is no chat", async () => {
		const { open, timber } = await started();
		await open(TIMBER, "shell", TIMBER, null);
		expect(timber()).toMatchObject({ lead: null, offer: true, workers: [], others: [] });
	});

	test("a repository without a chat in its main checkout offers to start one, and not while a filter is typed", async () => {
		const { open, list, timber } = await started();
		expect(list().map(repository => [repository.path, repository.offer])).toEqual([[TIMBER, true], [API, true]]);
		await open(LOOKUP, "worker chat");
		expect(timber()!.offer).toBe(true);
		expect(list("worker chat").map(repository => [repository.path, repository.offer])).toEqual([[TIMBER, false]]);
	});

	test("with Orchestration off the chats are listed, with no orchestrator and no offer", async () => {
		const { open, list } = await started(false);
		expect(list()).toEqual([]);
		await open(TIMBER, "one");
		await open(LOOKUP, "worker chat");
		expect(list()).toHaveLength(1);
		expect(list()[0]).toMatchObject({ lead: null, offer: false, workers: [] });
		expect(list()[0]!.others).toHaveLength(2);
	});

	test("a chat put to sleep stays listed once, asleep, and is the one on screen", async () => {
		const { store, open, timber } = await started();
		await open(TIMBER, "lead");
		const spike = await open(SPIKE, "spike chat");
		await store.sleepSession(spike);
		await until(() => store.getState().terminals.every(session => session.id !== spike));
		const asleep = timber()!.others.filter(chat => chat.title === "spike chat");
		expect(asleep).toHaveLength(1);
		expect(asleep[0]!.mark).toMatchObject({ asleep: true, words: "spike chat: not started" });
		expect(all(timber()!)).toHaveLength(2);
		store.revealSession(asleep[0]!.id);
		expect(chatShown(store.getState())).toBe(asleep[0]!.id);
	});

	test("a chat's state is its session's, and the one that needs you comes first", async () => {
		const { engine, open, timber } = await started(false);
		const one = await open(SPIKE, "one");
		const two = await open(SPIKE, "two");
		engine.agentStatus(one, "state=idle");
		engine.agentStatus(two, "state=blocked:kind=permission");
		await until(() => timber()!.others[0]?.id === two);
		expect(timber()!.others.map(chat => chat.mark.status.kind)).toEqual(["needs-you", "idle"]);
		engine.agentStatus(one, "state=blocked:kind=permission");
		engine.agentStatus(two, "state=idle");
		await until(() => timber()!.others[0]?.id === one);
	});

	test("the filter matches a chat's name, its worktree, its repository, and its issue's key", async () => {
		const { open, list } = await started();
		await open(TIMBER, "Alpha");
		await open(LOOKUP, "Beta");
		await open("/work/api-server", "Gamma", API);
		const found = (filter: string) => list(filter).flatMap(all).map(chat => chat.id).length;
		expect(found("alpha")).toBe(1);
		expect(found("beta")).toBe(1);
		expect(found("issue-lookup")).toBe(1);
		expect(found("api-server")).toBe(1);
		expect(found("#41")).toBe(1);
		expect(found("timber")).toBe(2);
		expect(list("no such chat")).toEqual([]);
	});

	test("an agent that exited is listed and does not lead, and one that left a shell is gone", async () => {
		const { store, open } = await started();
		await open(TIMBER, "gone");
		const state = store.getState();
		const opened = state.terminals[0]!;
		const exited = agentRepositories({ ...state, terminals: [{ ...opened, state: { kind: "exited", exitCode: 1, signal: null } }] }, "")[0]!;
		expect(exited).toMatchObject({ lead: null, offer: true });
		expect(titles(exited.others)).toEqual(["gone"]);
		// As the app leaves it: a terminal with the agent's end on it, and no program of its own.
		const { program: _program, ...rest } = opened;
		const shell = { ...rest, kind: "terminal" as const, endedAgent: { command: "claude", exitCode: 0, signal: null } as never };
		expect(agentRepositories({ ...state, terminals: [shell] }, "")[0]).toMatchObject({ lead: null, offer: true, workers: [], others: [] });
	});

	test("Timber's resolve is a chat while it runs, also renamed once its program says which agent it is", async () => {
		const { store, open } = await started(false);
		await open(TIMBER, "seed");
		const state = store.getState();
		const { program: _program, ...seed } = state.terminals[0]!;
		const resolve = { ...seed, kind: "timber" as const, name: REBASE_RESOLVE_SESSION_NAME, command: "timber sync" };
		const listed = (session: TerminalSession) => agentRepositories({ ...state, terminals: [session] }, "").flatMap(all).map(chat => chat.title);
		expect(listed(resolve)).toEqual([REBASE_RESOLVE_SESSION_NAME]);
		expect(listed({ ...resolve, state: { kind: "exited", exitCode: 0, signal: null } })).toEqual([]);
		expect(listed({ ...resolve, name: "renamed" })).toEqual([]);
		expect(listed({ ...resolve, name: "renamed", status: { app: "claude-code", state: "idle" } as never })).toEqual(["renamed"]);
	});

	test("a shell with a typed agent shows that agent's mark, also one another agent ended in, and asleep it is named by it", async () => {
		const { store, open } = await started(false);
		await open(TIMBER, "Terminal", TIMBER, null);
		const state = store.getState();
		const typed = { program: "codex" as const, executable: "codex" };
		const session = { ...state.terminals[0]!, typed, endedAgent: { command: "claude", exitCode: 0, signal: null } as never };
		expect(agentRepositories({ ...state, terminals: [session] }, "")[0]!.others[0]!.mark.brand).toBe("codex");
		const saved = { kind: "terminal" as const, name: "Terminal", typed };
		const asleep = agentRepositories({ ...state, terminals: [], savedChips: [{ id: "slept", worktree: session.worktree, saved } as never] }, "")[0]!;
		// Like its chip, an asleep one has a letter and no brand; its words name the agent.
		expect(asleep.others[0]!.mark).toMatchObject({ asleep: true, brand: null, words: "Codex: not started" });
	});

	test("an agent typed into a terminal is listed and can lead, and a reviewer goes by its own name", async () => {
		const { store, open } = await started();
		await open(TIMBER, "Terminal", TIMBER, null);
		await open(LOOKUP, "Review");
		await open(LOOKUP, "worker");
		const state = store.getState();
		const terminals = state.terminals.map(session => session.name === "Terminal" ? { ...session, typed: { program: "codex" as const, executable: "codex" } }
			: session.name === "Review" ? { ...session, reviewer: true as const } : session);
		const listed = agentRepositories({ ...state, terminals }, "")[0]!;
		expect(listed.lead).toMatchObject({ detail: "Terminal in main", mark: { brand: "codex" } });
		expect(titles(listed.workers)).toContain("Review");
		expect(listed.workers).toHaveLength(2);
		expect(titles(listed.workers)).not.toContain("worker");
	});

	test("a snoozed worktree's chats stay listed, asleep", async () => {
		const { store, open, timber } = await started(false);
		await open(SPIKE, "spike chat");
		const worktree = store.getState().terminals[0]!.worktree;
		await store.sleepPicked({ action: "snooze", repository: TIMBER, worktrees: [worktree] });
		await until(() => store.getState().terminals.length === 0);
		expect(timber()!.others.map(chat => [chat.title, chat.mark.asleep])).toEqual([["spike chat", true]]);
	});

	test("each agent of a race is a worker under the orchestrator", async () => {
		const { store, open } = await started();
		await open(LOOKUP, "claude attempt");
		await open(SPIKE, "codex attempt");
		const read = store.getState();
		// A race's attempts are worktrees of one issue.
		const issue = read.repositories[0]!.worktrees.find(worktree => worktree.path === LOOKUP)!.issue;
		const state = { ...read, repositories: read.repositories.map(repository => ({ ...repository, worktrees: repository.worktrees.map(worktree => worktree.path === SPIKE ? { ...worktree, issue } : worktree) })) };
		const workers = [LOOKUP, SPIKE].map((worktree, at) => ({ tracker: "github" as const, key: "41", worktree, agent: "Claude Code", workflow: null, place: true, attempt: { arena: "gh-41", label: `claude-${at + 1}` } }));
		const listed = agentRepositories({ ...state, dispatches: { ...state.dispatches, [TIMBER]: { repository: TIMBER, starting: [], failures: [], workers, queue: [], limit: 3, taken: 2 } as never } }, "")[0]!;
		expect(listed.workers.map(chat => chat.detail).sort()).toEqual(["feat/github-issue-lookup", "spike/new-idea"]);
		expect(listed.workers.map(chat => chat.title)).not.toContain("codex attempt");
		expect(listed.others).toEqual([]);
	});

	test("a chat in an agent's own worktree is listed", async () => {
		const DOCS = "/work/docs-site";
		const engine = createMockEngine(browserSampleRepositories);
		const store = createAppStore(engine);
		store.start();
		await until(() => store.getState().loaded);
		await store.openTerminal({ repository: DOCS, worktree: `${DOCS}/.claude/worktrees/agent-b7e09f1233aa4c21`, cols: 80, rows: 24, agent: "Claude Code", name: "inner" });
		expect(agentRepositories(store.getState(), "inner").flatMap(all).map(chat => chat.title)).toEqual(["inner"]);
	});

	test("no chat is on screen while a board covers the worktree", async () => {
		const { store, open } = await started();
		const id = await open(TIMBER, "one");
		store.revealSession(id);
		expect(chatShown(store.getState())).toBe(id);
		store.openOrchestration(TIMBER);
		expect(chatShown(store.getState())).toBeNull();
	});
});
