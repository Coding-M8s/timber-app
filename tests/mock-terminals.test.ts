import { describe, expect, test } from "bun:test";
import {
	type MockLaunch, type MockSessionParts, actedOf, agentOf, agentStartOf, attemptOf, commandOf, greetingOf, launchOf, launchWhat,
	MOCK_RESOLVE_FAILURE, createMockTerminals, launchedShell, notStartedOf, restoredNamesOf, resumeNoteOf, sessionBaseNameOf, sessionKindOf, sessionOf, setupOf, workflowLaunchOf,
} from "../src/mainview/engine/mock-terminals";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { createEngineEventHub } from "../src/shared/engine-events";
import type { AgentSetting } from "../src/shared/agent";
import type { ArenaLaunch } from "../src/shared/arenas";
import { SLEEP_REFUSALS } from "../src/shared/sleep";
import type { OpenTerminalRequest, OpenTerminalResult } from "../src/shared/terminal";
import type { WorkflowList } from "../src/shared/workflows";

const worktree = sampleRepositories[0]!.worktrees[1]!;
const base: OpenTerminalRequest = { repository: "/work/timber", worktree: worktree.path, cols: 80, rows: 24 };
const asked = (extra: Partial<OpenTerminalRequest> = {}): OpenTerminalRequest => ({ ...base, ...extra });
const claude: AgentSetting = { name: "Claude", command: "claude" };
const agents = () => [claude];
const editor = { name: "nvim", executable: "nvim", arguments: ["."] };
const command = { kind: "command" as const, name: "Build", text: "bun run build" };
const promptChop = { kind: "prompt" as const, text: "hi" };
const CONVERSATION = "0b7a1c2e-3d4f-4a5b-8c6d-7e8f9a0b1c2d";
const launch = (extra: Partial<MockLaunch> = {}): MockLaunch => ({ name: "Claude", executable: "claude", arguments: [], command: "The command of Claude", section: "Settings, Agents", ...extra });
const parts = (extra: Partial<MockSessionParts> = {}): MockSessionParts => ({
	chop: undefined, editor: undefined, launch: null, attempt: null, agent: null, setup: null, savedName: null, shell: "/bin/mock-shell", args: [], ...extra,
});
const failedWith = (answer: { ok: true } | { ok: false; result: OpenTerminalResult }) => (answer.ok || !("message" in answer.result) ? null : answer.result.message);

describe("attemptOf", () => {
	const ready: ArenaLaunch = { outcome: "ready", argv: ["codex", "go"], cwd: worktree.path, environment: {}, unset: [] };
	const arena = (answer: ArenaLaunch) => () => answer;
	const wanted = { arenaAttempt: { arena: "speed", attempt: "a1" } };

	test("no attempt asked for", () => {
		expect(attemptOf(base, arena(ready))).toEqual({ ok: true, attempt: null });
	});

	test("Timber says what the attempt runs", () => {
		expect(attemptOf(asked(wanted), arena(ready))).toEqual({ ok: true, attempt: { label: "a1", argv: ["codex", "go"] } });
	});

	test("a request with anything else, or bad names, cannot be read", () => {
		expect(failedWith(attemptOf(asked({ ...wanted, agent: "Claude" }), arena(ready)))).toBe("The request for an arena attempt cannot be read. Nothing was started.");
		expect(failedWith(attemptOf(asked({ arenaAttempt: { arena: "../x", attempt: "a1" } }), arena(ready)))).toBe("The request for an arena attempt cannot be read. Nothing was started.");
	});

	test("Timber's answers that start nothing", () => {
		expect(attemptOf(asked(wanted), arena({ outcome: "failed", message: "no arena" }))).toEqual({ ok: false, result: { outcome: "failed", message: "no arena" } });
		expect(attemptOf(asked(wanted), arena({ outcome: "no-agent" }))).toMatchObject({ ok: false, result: { outcome: "not-configured" } });
		expect(failedWith(attemptOf(asked(wanted), arena({ ...ready, cwd: "/elsewhere" })))).toBe(`Timber gives /elsewhere as the folder of a1, not ${worktree.path}. Nothing was started.`);
	});
});

describe("the mock's open decides as the main process", () => {
	const terminals = () => createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), agents);

	test("a command chop whose name or text cannot be typed into a shell starts nothing", async () => {
		const mock = terminals();
		const cannot = { outcome: "failed", message: "The chop cannot be typed into a shell. Nothing was started." } as const;
		expect(await mock.openChopTerminal(base, { ...command, name: " Build " })).toEqual(cannot);
		expect(await mock.openChopTerminal(base, { ...command, text: "a\rb" })).toEqual(cannot);
		expect(await mock.openChopTerminal(asked({ agent: "Claude" }), { kind: "prompt", text: "  " })).toEqual({ outcome: "failed", message: "The prompt cannot be sent to an agent. Nothing was started." });
		expect(await mock.listTerminals()).toEqual([]);
	});

	test("an arena attempt that is no record cannot be read, rather than failing to read it", async () => {
		expect(await terminals().openTerminal(asked({ arenaAttempt: null as never }))).toEqual({ outcome: "failed", message: "The request for an arena attempt cannot be read. Nothing was started." });
	});
});

describe("a workflow's own agent in the mock knows its conversation from the start (issue 1043)", () => {
	const listing = (command: string, args: string[]) => async () => ({ ok: true, workflows: [{ name: "implement", description: null, agent: { kind: "command", command, args } }] }) as WorkflowList;
	const terminals = (command: string, args: string[]) => createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), agents, undefined, undefined, undefined, listing(command, args));

	test("Claude Code with a prompt starts with a new id before it, and sleeps as typed in that conversation", async () => {
		const mock = terminals("claude", ["/implement ABU-1162"]);
		const opened = await mock.openTerminal(asked({ workflowAgent: { workflow: "implement" } }));
		if (opened.outcome !== "opened") throw new Error(JSON.stringify(opened));
		const conversation = mock.conversationOf(opened.session.id);
		expect(conversation).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
		expect(opened.session.command).toBe(`/usr/local/bin/claude --session-id ${conversation} '/implement ABU-1162'`);
		const [outcome] = await mock.sleepSessions({ sessions: [opened.session.id], snooze: worktree.id });
		expect(outcome).toMatchObject({ outcome: "asleep", saved: { kind: "terminal", name: "implement", typed: { program: "claude", executable: "claude", conversation } } });
	});

	test("a subcommand, or an agent that takes no new id, starts as Timber gave it", async () => {
		for (const [command, args] of [["claude", ["mcp", "list"]], ["codex", ["/review"]]] as const) {
			const opened = await terminals(command, [...args]).openTerminal(asked({ workflowAgent: { workflow: "implement" } }));
			if (opened.outcome !== "opened") throw new Error(JSON.stringify(opened));
			expect(opened.session.command).toBe(`/usr/local/bin/${command} ${args.join(" ")}`);
		}
	});
});

describe("an agent typed into a Terminal chip in the mock sleeps again after each wake (issue 1195)", () => {
	const row: AgentSetting = { name: "Claude work", command: "claude-work", agent: "claude" };
	const terminals = (rows: () => readonly AgentSetting[] = () => [], more: Parameters<typeof createMockTerminals>[6] = {}) =>
		createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), rows, undefined, undefined, undefined, undefined, more);
	type Mock = ReturnType<typeof terminals>;
	const tag = { worktree: worktree.id, index: 0 };
	const place = { repository: base.repository, worktree: worktree.path };

	async function open(mock: Mock, extra: Partial<OpenTerminalRequest> = {}) {
		const opened = await mock.openTerminal(asked(extra));
		if (opened.outcome !== "opened") throw new Error(JSON.stringify(opened));
		return opened.session;
	}
	/** A Terminal chip with `line` typed into it. */
	async function typing(mock: Mock, line = "claude") {
		const session = await open(mock);
		mock.writeTerminal(session.id, `${line}\r`);
		return session.id;
	}
	const printed = async (mock: Mock, id: string) => (await mock.readTerminal(id))!.data;

	test("in the same conversation each time, started with nothing but it", async () => {
		const mock = terminals();
		let id = await typing(mock);
		const conversation = mock.conversationOf(id)!;
		for (let wake = 0; wake < 3; wake += 1) {
			expect(await mock.sleepable([id])).toEqual({ [id]: null });
			expect(await mock.sleepSessions({ sessions: [id] })).toEqual([{ id, outcome: "asleep", tag, saved: { kind: "terminal", typed: { program: "claude", executable: "claude", conversation }, asleep: true } }]);
			expect(await mock.listSleepingSessions(place)).toMatchObject([{ program: "claude", command: `/usr/local/bin/claude --resume ${conversation}`, problem: null }]);
			const woken = await open(mock, { restore: tag });
			expect(woken).toMatchObject({ kind: "agent", name: "Claude Code", program: "claude", command: `/usr/local/bin/claude --resume ${conversation}`, restored: tag });
			id = woken.id;
			expect(mock.conversationOf(id)).toBe(conversation);
		}
	});

	test("a woken one that ends goes on as a shell, which sleeps as one", async () => {
		const mock = terminals();
		await mock.sleepSessions({ sessions: [await typing(mock)] });
		const woken = await open(mock, { restore: tag });
		const conversation = mock.conversationOf(woken.id);
		mock.endTerminal(woken.id, 0);
		expect(mock.sessionById(woken.id)).toMatchObject({ kind: "terminal", endedAgent: { name: "Claude Code", agent: null, program: "claude", resumable: "claude", conversation } });
		expect(await mock.sleepSessions({ sessions: [woken.id] })).toMatchObject([{ outcome: "asleep", saved: { kind: "terminal", asleep: true } }]);
		expect(mock.conversationOf(woken.id)).toBeNull();
	});

	test("one whose conversation is gone is refused with the main process's reason, and is saved at quit as a shell", async () => {
		let text: string | null = null;
		const mock = terminals(() => [], { savedSessions: { read: () => text, write: next => void (text = next) } });
		const typed = await typing(mock);
		const gone = mock.conversationOf(typed)!;
		mock.missingConversations([gone]);
		expect(await mock.sleepable([typed])).toEqual({ [typed]: SLEEP_REFUSALS.program });
		mock.missingConversations([]);
		await mock.sleepSessions({ sessions: [typed] });
		const { id } = await open(mock, { restore: tag });
		mock.missingConversations([gone]);
		expect(await mock.sleepable([id])).toEqual({ [id]: SLEEP_REFUSALS.conversation });
		expect(await mock.sleepSessions({ sessions: [id], snooze: worktree.id })).toEqual([{ id, outcome: "kept", reason: SLEEP_REFUSALS.conversation }]);
		mock.saveSessionsNow();
		expect(JSON.parse(text!).worktrees[worktree.id].sessions).toEqual([{ kind: "terminal" }]);
	});

	test("one that left its agent is a shell, and an agent with no way back is a program that would be lost", async () => {
		const mock = terminals();
		const left = await typing(mock);
		mock.writeTerminal(left, "exit\r");
		expect(await mock.sleepSessions({ sessions: [left] })).toMatchObject([{ outcome: "asleep", saved: { kind: "terminal", asleep: true } }]);
		expect(await mock.listSleepingAgents()).toEqual([]);
		const amp = await typing(mock, "amp");
		expect(await mock.sleepable([amp])).toEqual({ [amp]: SLEEP_REFUSALS.program });
	});

	test("a conversation or an executable that is gone opens a shell in its place, and says so", async () => {
		for (const lose of [(mock: Mock, conversation: string) => mock.missingConversations([conversation]), (mock: Mock) => mock.missingExecutables(["claude"])]) {
			const mock = terminals();
			const id = await typing(mock);
			const conversation = mock.conversationOf(id)!;
			await mock.sleepSessions({ sessions: [id] });
			lose(mock, conversation);
			expect(await mock.listSleepingSessions(place)).toMatchObject([{ note: "Claude Code could not go back to its conversation, so this is a shell.", command: "/bin/mock-shell", problem: null }]);
			const shell = await open(mock, { restore: tag });
			expect(shell).toMatchObject({ kind: "terminal", shell: "/bin/mock-shell" });
			expect(await printed(mock, shell.id)).toContain("Claude Code could not go back to its conversation, so this is a shell.");
			expect(mock.conversationOf(shell.id)).toBeNull();
		}
	});

	test("one typed by its row's executable comes back from the row while the row runs it alone, else by the name it was typed as", async () => {
		let rows = [row];
		const mock = terminals(() => rows);
		const id = await typing(mock, "claude-work");
		expect(await mock.sleepSessions({ sessions: [id] })).toMatchObject([{ saved: { typed: { program: "claude", row: "Claude work", executable: "claude-work" } } }]);
		const fromRow = await open(mock, { restore: tag });
		expect(fromRow).toMatchObject({ name: "Claude work", kind: "agent", program: "claude" });
		await mock.sleepSessions({ sessions: [fromRow.id] });
		rows = [{ ...row, command: "claude-work --model opus" }];
		const byName = await open(mock, { restore: tag });
		expect(byName.name).toBe("Claude Code");
		expect(byName.command).not.toContain("--model");
	});
});

describe("columns a phone lends (issue 862)", () => {
	async function opened() {
		const { emit, subscriptions } = createEngineEventHub();
		const mock = createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), agents, undefined, undefined, undefined, undefined, { emit });
		const told: Array<number | undefined> = [];
		subscriptions.onTerminalChanged(change => void told.push(change.session?.phoneColumns));
		const result = await mock.openTerminal(asked({ cols: 100, rows: 30 }));
		if (result.outcome !== "opened") throw new Error("not opened");
		await Bun.sleep(20);
		told.length = 0;
		return { mock, id: result.session.id, told };
	}
	const lentOf = async (mock: Awaited<ReturnType<typeof opened>>["mock"], id: string) => (await mock.listTerminals()).find(session => session.id === id)?.phoneColumns;

	test("the pretend pseudo terminal is the window's size or the lent columns, whichever is wider, with the window's rows", async () => {
		const { mock, id, told } = await opened();
		mock.widenTerminal(id, 140);
		expect(mock.terminalSize(id)).toEqual({ cols: 140, rows: 30 });
		expect(mock.windowSize(id)).toEqual({ cols: 100, rows: 30 });
		expect(await mock.readTerminal(id)).toMatchObject({ cols: 140, rows: 30 });
		expect(await lentOf(mock, id)).toBe(140);
		mock.widenTerminal(id, 140);
		await Bun.sleep(20);
		expect(told).toEqual([140]);
		mock.widenTerminal(id, 60);
		expect(mock.terminalSize(id)).toEqual({ cols: 100, rows: 30 });
		expect(await lentOf(mock, id)).toBeUndefined();
	});

	test("the window resizing keeps its own size apart, and a wider pane takes the lent columns over", async () => {
		const { mock, id } = await opened();
		mock.widenTerminal(id, 140);
		mock.resizeTerminal(id, 120, 40);
		expect(mock.terminalSize(id)).toEqual({ cols: 140, rows: 40 });
		expect(mock.windowSize(id)).toEqual({ cols: 120, rows: 40 });
		expect(await lentOf(mock, id)).toBe(140);
		mock.resizeTerminal(id, 160, 40);
		expect(mock.terminalSize(id)).toEqual({ cols: 160, rows: 40 });
		expect(await lentOf(mock, id)).toBeUndefined();
		mock.resizeTerminal(id, 100, 40);
		expect(await lentOf(mock, id)).toBe(140);
	});

	test("a phone's own width is exact, narrower too, and the record says so (issue 1161)", async () => {
		const { mock, id } = await opened();
		mock.widenTerminal(id, 51, true);
		mock.resizeTerminal(id, 120, 40);
		expect(mock.terminalSize(id)).toEqual({ cols: 51, rows: 40 });
		expect((await mock.listTerminals()).find(session => session.id === id)).toMatchObject({ phoneColumns: 51, phoneFits: true });
		mock.widenTerminal(id, null);
		expect(mock.terminalSize(id)).toEqual({ cols: 120, rows: 40 });
		expect((await mock.listTerminals()).find(session => session.id === id)!.phoneFits).toBeUndefined();
	});

	test("giving them back, and a session that ended or is gone", async () => {
		const { mock, id } = await opened();
		mock.widenTerminal(id, 140);
		mock.widenTerminal(id, null);
		expect(mock.terminalSize(id)).toEqual({ cols: 100, rows: 30 });
		expect(await lentOf(mock, id)).toBeUndefined();
		mock.widenTerminal(id, 140);
		mock.endTerminal(id, 0);
		mock.widenTerminal("gone", 140);
		expect(mock.terminalSize("gone")).toBeNull();
		// A plain terminal's shell ends for good; nothing is lent to what ended.
		const ended = (await mock.listTerminals()).find(session => session.id === id)!;
		if (ended.state.kind === "exited") {
			expect(ended.phoneColumns).toBeUndefined();
			mock.widenTerminal(id, 150);
			expect(await lentOf(mock, id)).toBeUndefined();
		}
	});
});

describe("notStartedOf", () => {
	const none = { chop: undefined, editor: undefined, attempt: null, agent: null, setup: null };

	test("names what did not start in the main process's words", () => {
		expect(notStartedOf(base, { ...none, editor })).toBe("The editor was not started.");
		expect(notStartedOf(base, { ...none, attempt: { label: "a1", argv: [] } })).toBe("a1 was not started.");
		expect(notStartedOf(base, { ...none, agent: claude })).toBe("Claude was not started.");
		expect(notStartedOf(asked({ workflowAgent: { workflow: "review" } }), none)).toBe("The agent of the review workflow was not started.");
		expect(notStartedOf(asked({ timberWorktreeSetup: {} }), { ...none, setup: ["setup"] })).toBe("Setup was not started.");
		expect(notStartedOf(base, { ...none, chop: command })).toBe("Build was not started.");
		expect(notStartedOf(base, none)).toBe("No terminal was started.");
	});
});

describe("agentOf", () => {
	test("the agent the request names", () => {
		expect(agentOf(base, agents)).toEqual({ ok: true, agent: null });
		expect(agentOf(asked({ agent: "Claude" }), agents)).toEqual({ ok: true, agent: claude });
		expect(agentOf(asked({ agent: 3 as never }), agents)).toEqual({ ok: false, result: { outcome: "not-configured", message: "The request names no agent. Nothing was started." } });
		expect(failedWith(agentOf(asked({ agent: "Grok" }), agents))).toBe(`No agent called "Grok" is set in Settings, Agents. Nothing was started.`);
	});
});

describe("setupOf", () => {
	const ready = () => ({ state: "ready", source: "path", path: "/bin/timber", version: "1" }) as never;

	test("no setup asked for", () => {
		expect(setupOf(base, null, ready)).toEqual({ ok: true, setup: null });
	});

	test("the setup command from the Timber found now", () => {
		const setup = setupOf(asked({ timberWorktreeSetup: {} }), null, ready);
		expect(setup.ok && setup.setup?.[0]).toBe("/bin/timber");
	});

	test("resolving a paused rebase runs timber rebase --resolve, only while the rebase is paused there", () => {
		const paused = () => true;
		expect(setupOf(asked({ timberRebaseResolve: { note: "keep $(x)" } }), null, ready, undefined, paused))
			.toEqual({ ok: true, setup: ["/bin/timber", "rebase", "--resolve", "--resolve-note=keep $(x)", "--", worktree.path] });
		expect(setupOf(asked({ timberRebaseResolve: {} }), null, ready, undefined, paused)).toEqual({ ok: true, setup: ["/bin/timber", "rebase", "--resolve", "--", worktree.path] });
		expect(failedWith(setupOf(asked({ timberRebaseResolve: {} }), null, ready))).toStartWith("No rebase is paused in");
		expect(failedWith(setupOf(asked({ timberRebaseResolve: {}, agent: "Claude" }), claude, ready, undefined, paused))).toBe("The request to resolve the rebase with Timber cannot be read. Nothing was started.");
		expect(sessionBaseNameOf(asked({ timberRebaseResolve: {} }), parts(), "main", () => "plain")).toBe("Resolve");
	});

	test("a request that cannot be read, or no Timber", () => {
		expect(failedWith(setupOf(asked({ timberWorktreeSetup: {} }), claude, ready))).toBe("The request for Timber setup cannot be read. Nothing was started.");
		expect(failedWith(setupOf(asked({ timberWorktreeSetup: { workflow: "../x" } }), null, ready))).toBe("The request for Timber setup cannot be read. Nothing was started.");
		expect(failedWith(setupOf(asked({ timberWorktreeSetup: {} }), null, () => ({ state: "not-found", source: "path", path: null })))).toStartWith("No usable Timber was found");
	});
});

describe("workflowLaunchOf", () => {
	const listing = (list: WorkflowList) => async () => list;
	const of = (agent?: string) => ({ ...base, workflowAgent: { workflow: "review", ...(agent === undefined ? {} : { agent }) } });
	const workflow = (agent: unknown) => ({ ok: true, workflows: [{ name: "review", description: null, agent }] }) as WorkflowList;

	test("the agent command the workflow sets now", async () => {
		expect(await workflowLaunchOf(of("Claude"), agents, listing(workflow({ kind: "command", command: "codex", args: ["-q"] })))).toEqual({
			ok: true, agent: null,
			launch: { name: "review", executable: "codex", arguments: ["-q"], command: "The agent command of the review workflow", section: "Timber's settings" },
		});
	});

	test("a workflow that starts no agent", async () => {
		expect(failedWith(await workflowLaunchOf(of(), agents, listing(workflow({ kind: "none" }))))).toBe("The review workflow now starts no agent (agent = false). Nothing was started.");
	});

	test("the pick starts when the workflow sets no agent", async () => {
		expect(await workflowLaunchOf(of("Claude"), agents, listing(workflow({ kind: "not-set" })))).toEqual({ ok: true, launch: null, agent: claude });
		expect(failedWith(await workflowLaunchOf(of("Grok"), agents, listing(workflow({ kind: "not-set" }))))).toStartWith(`No agent called "Grok"`);
	});

	test("an override starts the picked agent and never reads the workflow (issue 769)", async () => {
		let reads = 0;
		const counted = async () => (reads += 1, workflow({ kind: "command", command: "codex", args: ["-q"] }));
		expect(await workflowLaunchOf({ ...base, workflowAgent: { workflow: "review", agent: "Claude", override: true } }, agents, counted)).toEqual({ ok: true, launch: null, agent: claude });
		expect(reads).toBe(0);
		// An override naming an agent no longer saved starts nothing, never the workflow's command.
		expect(failedWith(await workflowLaunchOf({ ...base, workflowAgent: { workflow: "review", agent: "Grok", override: true } }, agents, counted))).toStartWith(`No agent called "Grok"`);
		expect(reads).toBe(0);
	});

	test("without a pick: the list cannot be read, the workflow is gone, or it sets no agent", async () => {
		expect(failedWith(await workflowLaunchOf(of(), agents, async () => { throw new Error("boom"); }))).toBe("Could not read the agent of the review workflow: boom. Nothing was started.");
		expect(failedWith(await workflowLaunchOf(of(), agents, async () => { throw "odd"; }))).toBe("Could not read the agent of the review workflow: odd. Nothing was started.");
		expect(failedWith(await workflowLaunchOf(of(), agents, listing({ ok: true, workflows: [] })))).toBe(`Timber lists no workflow called "review" for /work/timber now. Nothing was started.`);
		expect(failedWith(await workflowLaunchOf(of(), agents, listing(workflow({ kind: "not-set" }))))).toStartWith("The review workflow no longer sets an agent.");
	});
});

describe("restoredNamesOf", () => {
	const restore = { worktree: "w", index: 0 };

	test("an agent from Settings keeps its conversation, name, and place", () => {
		expect(restoredNamesOf(asked({ resume: CONVERSATION, name: " Mine ", restore }), undefined, claude, null, null)).toEqual({ resume: CONVERSATION, savedName: "Mine", restored: restore });
	});

	test("a conversation only for an agent from Settings, and only as a UUID", () => {
		expect(restoredNamesOf(asked({ resume: CONVERSATION }), undefined, null, null, null).resume).toBeNull();
		expect(restoredNamesOf(asked({ resume: "nope" }), undefined, claude, null, null).resume).toBeNull();
	});

	test("no name or place for setup, an attempt, a workflow's own agent; no name for a chop", () => {
		const request = asked({ name: "Mine", restore });
		expect(restoredNamesOf(request, undefined, null, ["/bin/timber"], null)).toEqual({ resume: null, savedName: null, restored: null });
		expect(restoredNamesOf(request, undefined, null, null, { label: "a1", argv: [] })).toEqual({ resume: null, savedName: null, restored: null });
		expect(restoredNamesOf(asked({ name: "Mine", restore, workflowAgent: { workflow: "w" } }), undefined, null, null, null)).toEqual({ resume: null, savedName: null, restored: null });
		expect(restoredNamesOf(request, command, null, null, null)).toEqual({ resume: null, savedName: null, restored: restore });
		// Nor for an editor or a login, as the main process has it.
		expect(restoredNamesOf(request, undefined, null, null, null, true)).toEqual({ resume: null, savedName: null, restored: null });
	});
});

describe("launchOf", () => {
	test("the agent from Settings, then the editor, then the workflow's", () => {
		expect(launchOf(editor, claude, launch({ name: "w" }))).toEqual({ ok: true, launch: launch() });
		expect(launchOf(editor, null, launch({ name: "w" }))).toEqual({ ok: true, launch: { name: "nvim", executable: "nvim", arguments: ["."], command: "The editor command", section: "Settings, Editor" } });
		expect(launchOf(undefined, null, launch({ name: "w" }))).toEqual({ ok: true, launch: launch({ name: "w" }) });
		expect(launchOf(undefined, null, null)).toEqual({ ok: true, launch: null });
	});

	test("an agent command that cannot be split", () => {
		expect(failedWith(launchOf(undefined, { name: "Bad", command: "" }, null))).toEndWith("Change it in Settings, Agents. Nothing was started.");
	});
});

describe("launchWhat and launchedShell", () => {
	test("names the launch", () => {
		expect(launchWhat(launch(), editor, null)).toBe("the editor");
		expect(launchWhat(launch(), undefined, claude)).toBe("Claude");
		expect(launchWhat(launch({ name: "review" }), undefined, null)).toBe("the agent of the review workflow");
	});

	test("a plain shell without a launch", () => {
		expect(launchedShell(null, undefined, null, [])).toEqual({ ok: true, shell: "/bin/mock-shell", args: [] });
	});

	test("found on the PATH, or a full path", () => {
		expect(launchedShell(launch({ arguments: ["-c"] }), undefined, claude, [])).toEqual({ ok: true, shell: "/usr/local/bin/claude", args: ["-c"] });
		expect(launchedShell(launch({ executable: "/opt/claude" }), undefined, claude, ["claude"])).toEqual({ ok: true, shell: "/opt/claude", args: [] });
	});

	test("a relative path, or a missing executable", () => {
		expect(launchedShell(launch({ executable: "bin/claude" }), undefined, claude, [])).toMatchObject({ ok: false, result: { outcome: "failed", command: "bin/claude" } });
		expect(launchedShell(launch(), undefined, claude, ["claude"])).toMatchObject({ ok: false, result: { outcome: "not-found", executable: "claude", command: "claude" } });
	});
});

describe("agentStartOf", () => {
	test("an agent that cannot go back to a conversation starts as it is", () => {
		expect(agentStartOf({ name: "Shell", command: "bash" }, launch({ executable: "bash" }), ["-l"], CONVERSATION, [])).toEqual({ resumable: null, conversation: null, args: ["-l"] });
	});

	test("the conversation asked for, when it is still there", () => {
		const started = agentStartOf(claude, launch(), [], CONVERSATION, []);
		expect(started.resumable).toBe("claude");
		expect(started.conversation).toBe(CONVERSATION);
		expect(started.args).toContain(CONVERSATION);
	});

	test("a new conversation when none is asked for or it is gone", () => {
		for (const [resume, gone] of [[null, []], [CONVERSATION, [CONVERSATION]]] as const) {
			const started = agentStartOf(claude, launch(), [], resume, gone);
			expect(started.conversation).not.toBeNull();
			expect(started.conversation).not.toBe(CONVERSATION);
			expect(started.args).toContain(started.conversation!);
		}
	});
});

describe("an agent from Settings whose command starts with env (issue 659)", () => {
	const envClaude: AgentSetting = { name: "Personal", command: "env CLAUDE_CONFIG_DIR=/x claude -c" };
	const envLaunch = launch({ name: "Personal", executable: "env", arguments: ["CLAUDE_CONFIG_DIR=/x", "claude", "--model", "m"] });

	test("its words go right after the program, and the session's shell is the agent", () => {
		const started = agentStartOf(envClaude, envLaunch, envLaunch.arguments, CONVERSATION, []);
		expect(started).toEqual({ resumable: "claude", conversation: CONVERSATION, args: ["CLAUDE_CONFIG_DIR=/x", "claude", "--resume", CONVERSATION, "--model", "m"] });
		const session = sessionOf("t", base, worktree, parts({ launch: envLaunch, agent: envClaude, shell: "/usr/local/bin/env", args: started.args }), [], () => "plain");
		expect(session).toMatchObject({ shell: "/usr/local/bin/claude", program: "claude", command: `/usr/local/bin/env CLAUDE_CONFIG_DIR=/x claude --resume ${CONVERSATION} --model m` });
	});

	test("another program, or an env option, starts as typed", () => {
		const plain = launch({ executable: "env", arguments: ["A=1", "sh"] });
		expect(agentStartOf({ name: "Plain", command: "env A=1 sh" }, plain, plain.arguments, CONVERSATION, [])).toEqual({ resumable: null, conversation: null, args: ["A=1", "sh"] });
		const optioned = launch({ executable: "env", arguments: ["-i", "claude"] });
		expect(agentStartOf({ name: "Opt", command: "env -i claude", agent: "claude" }, optioned, optioned.arguments, CONVERSATION, [])).toEqual({ resumable: null, conversation: null, args: ["-i", "claude"] });
		expect(sessionOf("t", base, worktree, parts({ launch: plain, agent: { name: "Plain", command: "env A=1 sh" }, shell: "/usr/local/bin/env", args: ["A=1", "sh"] }), [], () => "plain").shell).toBe("/usr/local/bin/env");
	});
});

describe("commandOf", () => {
	const launched = { shell: "/usr/local/bin/claude", args: ["-c"] };

	test("the attempt's command, then setup's, then the launch's", () => {
		expect(commandOf(launched, null, { label: "a1", argv: ["codex", "go"] })).toEqual({ shell: "/usr/local/bin/codex", args: ["go"] });
		expect(commandOf(launched, null, { label: "a1", argv: ["/opt/codex"] })).toEqual({ shell: "/opt/codex", args: [] });
		expect(commandOf(launched, ["/bin/timber", "open"], null)).toEqual({ shell: "/bin/timber", args: ["open"] });
		expect(commandOf(launched, null, null)).toBe(launched);
	});
});

describe("sessionKindOf and sessionBaseNameOf", () => {
	test("the kind", () => {
		expect(sessionKindOf(parts({ editor }))).toBe("editor");
		expect(sessionKindOf(parts({ launch: launch() }))).toBe("agent");
		expect(sessionKindOf(parts({ attempt: { label: "a1", argv: [] } }))).toBe("agent");
		expect(sessionKindOf(parts({ setup: ["/bin/timber"] }))).toBe("timber");
		expect(sessionKindOf(parts())).toBe("terminal");
	});

	test("the name before it is made unique", () => {
		const plain = () => "plain" as const;
		let asks = 0;
		const counted = () => (asks++, "branch" as const);
		expect(sessionBaseNameOf(base, parts({ chop: command }), "main", counted)).toBe("Build");
		expect(sessionBaseNameOf(base, parts({ attempt: { label: "a1", argv: [] } }), "main", counted)).toBe("a1");
		expect(sessionBaseNameOf(asked({ timberWorktreeSetup: {} }), parts(), "main", counted)).toBe("Setup");
		expect(asks).toBe(0);
		expect(sessionBaseNameOf(base, parts({ launch: launch() }), "main", plain)).toBe("Claude");
		expect(sessionBaseNameOf(base, parts(), "main", plain)).toBe("Terminal");
	});
});

describe("sessionOf", () => {
	test("a running session in the worktree, named apart", () => {
		const session = sessionOf("mock-terminal-9", base, worktree, parts({ launch: launch(), agent: claude, shell: "/usr/local/bin/claude", args: ["-c"] }), ["Claude"], () => "plain");
		expect(session).toMatchObject({
			id: "mock-terminal-9", kind: "agent", name: "Claude 2", worktree: worktree.id, path: worktree.path, shell: "/usr/local/bin/claude",
			command: "/usr/local/bin/claude -c", state: { kind: "running" }, program: "claude",
		});
		expect("prompt" in session).toBe(false);
	});

	test("a shell has no program; a prompt chop is pending", () => {
		expect("program" in sessionOf("t", base, worktree, parts(), [], () => "plain")).toBe(false);
		// A name saved from before is not numbered, though it is taken.
		expect(sessionOf("t", base, worktree, parts({ savedName: "Mine" }), ["Mine"], () => "plain").name).toBe("Mine");
		expect(sessionOf("t", base, worktree, parts({ chop: promptChop, launch: launch() }), [], () => "plain").prompt).toEqual({ state: "pending" });
		expect(sessionOf("t", base, worktree, parts({ chop: { ...promptChop, review: true }, launch: launch() }), [], () => "plain").prompt).toEqual({ state: "pending", what: "review" });
	});
});

describe("resumeNoteOf and greetingOf", () => {
	const session = sessionOf("t", base, worktree, parts(), [], () => "plain");

	test("the note shows only when the conversation asked for was not used", () => {
		expect(resumeNoteOf(claude, CONVERSATION, "other")).toContain("Claude started fresh");
		expect(resumeNoteOf(claude, CONVERSATION, CONVERSATION)).toBe("");
		expect(resumeNoteOf(claude, null, "other")).toBe("");
		expect(resumeNoteOf(null, CONVERSATION, "other")).toBe("");
	});

	test("an agent greets with bracketed paste on; an attempt without; a shell as a shell", () => {
		expect(greetingOf(session, { launch: launch(), attempt: null }, "N")).toBe(`NA pretend Terminal in ${worktree.path}, started as /bin/mock-shell. Nothing runs in the browser. Try exit.\r\n\x1b[?2004h`);
		expect(greetingOf(session, { launch: null, attempt: { label: "a1", argv: [] } }, "")).toEndWith("Try exit.\r\n");
		expect(greetingOf(session, { launch: null, attempt: null }, "")).toBe(`A pretend shell in ${worktree.path}. Try pwd, clear, or exit.\r\n`);
	});
});

describe("actedOf", () => {
	const session = sessionOf("t", base, worktree, parts(), [], () => "plain");
	const none = { resumable: null, conversation: null };

	test("an agent's acted state", () => {
		const acted = actedOf(session, asked({ cols: 100, rows: 30 }), parts({ launch: launch(), agent: claude, savedName: "Mine", chop: promptChop }), { resumable: "claude", conversation: CONVERSATION }, { worktree: "w", index: 1 }, "Terminal");
		expect(acted).toMatchObject({
			size: { cols: 100, rows: 30 }, agent: "Claude", launchName: "Claude", resumable: "claude", conversation: CONVERSATION, renamed: true,
			restored: { worktree: "w", index: 1 }, waiting: { text: "hi", review: false },
		});
	});

	test("an attempt, and a plain shell", () => {
		expect(actedOf(session, base, parts({ attempt: { label: "a1", argv: [] } }), none, null, "Terminal")).toMatchObject({ agent: null, launchName: "a1", renamed: false, waiting: null });
		expect(actedOf(session, base, parts({ chop: command }), none, null, "Terminal")).toMatchObject({ launchName: "", waiting: null });
	});
});

describe("a worktree's setup that ends by itself goes on as a shell (issue 885)", () => {
	const ready = () => ({ state: "ready" as const, source: "path" as const, path: "/usr/local/bin/timber", version: "0.5.7" });
	const terminals = () => createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), agents, ready);
	const listed = async (mock: ReturnType<typeof terminals>, id: string) => (await mock.listTerminals()).find(session => session.id === id);

	for (const exitCode of [0, 1]) {
		test(`with exit code ${exitCode}: the same chip, named Setup, is a shell in the worktree with setup's output above`, async () => {
			const mock = terminals();
			mock.endWorktreeSetups(exitCode);
			const result = await mock.openTerminal(asked({ timberWorktreeSetup: {} }));
			if (result.outcome !== "opened") throw new Error("not opened");
			const { id, command: setupCommand } = result.session;
			expect(result.session.kind).toBe("timber");
			await Bun.sleep(20);
			expect(await listed(mock, id)).toMatchObject({ kind: "terminal", name: "Setup", path: worktree.path, shell: "/bin/mock-shell", state: { kind: "running" }, endedSetup: { command: setupCommand, exitCode, signal: null } });
			expect((await listed(mock, id))!.endedAgent).toBeUndefined();
			const printed = (await mock.readTerminal(id))!.data;
			expect(printed.indexOf("A pretend setup")).toBeLessThan(printed.indexOf(`Setup exited with code ${exitCode}. This is now a shell in ${worktree.path}.`));
			// A shell that exits later stays exited, with no second shell, and keeps how setup ended.
			mock.endTerminal(id, 4);
			await Bun.sleep(20);
			expect(await listed(mock, id)).toMatchObject({ kind: "terminal", state: { kind: "exited", exitCode: 4 }, endedSetup: { exitCode } });
		});
	}

	test("setup closed while it runs is gone, with no shell after it", async () => {
		const mock = terminals();
		mock.endWorktreeSetups(null);
		const result = await mock.openTerminal(asked({ timberWorktreeSetup: {} }));
		if (result.outcome !== "opened") throw new Error("not opened");
		await mock.closeTerminal(result.session.id);
		await Bun.sleep(20);
		expect(await listed(mock, result.session.id)).toBeUndefined();
	});

	test("resolving a paused rebase, the other Timber command, stays ended", async () => {
		const mock = createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), agents, ready, undefined, undefined, undefined, { rebasePaused: () => true });
		const result = await mock.openTerminal(asked({ timberRebaseResolve: {} }));
		if (result.outcome !== "opened") throw new Error("not opened");
		mock.endTerminal(result.session.id, 2);
		await Bun.sleep(20);
		expect(await listed(mock, result.session.id)).toMatchObject({ kind: "timber", state: { kind: "exited", exitCode: 2 } });
		expect((await mock.readTerminal(result.session.id))!.data).toContain("Timber exited with code 2. Its message is above.");
	});

	test("Resolve shows Timber backing up first, and acts out one that ends early with Timber's message and its exit code (issue 1004)", async () => {
		const mock = createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), agents, ready, undefined, undefined, undefined, { rebasePaused: () => true });
		const running = await mock.openTerminal(asked({ timberRebaseResolve: {} }));
		if (running.outcome !== "opened") throw new Error("not opened");
		await Bun.sleep(20);
		// It keeps running until told otherwise, as before.
		expect(await listed(mock, running.session.id)).toMatchObject({ state: { kind: "running" } });
		expect((await mock.readTerminal(running.session.id))!.data.startsWith(`Backing up ${worktree.path}, tracked and untracked files (ignored files are not included)...`)).toBe(true);
		mock.endRebaseResolves(1);
		const ended = await mock.openTerminal(asked({ timberRebaseResolve: {} }));
		if (ended.outcome !== "opened") throw new Error("not opened");
		await Bun.sleep(20);
		expect(await listed(mock, ended.session.id)).toMatchObject({ kind: "timber", name: "Resolve 2", state: { kind: "exited", exitCode: 1 } });
		const printed = (await mock.readTerminal(ended.session.id))!.data;
		expect(printed.indexOf(MOCK_RESOLVE_FAILURE)).toBeGreaterThan(printed.indexOf("Backing up"));
		expect(printed.indexOf("Timber exited with code 1. Its message is above.")).toBeGreaterThan(printed.indexOf(MOCK_RESOLVE_FAILURE));
	});
});
