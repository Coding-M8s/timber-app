import { describe, expect, test } from "bun:test";
import {
	type MockSessionParts, actedOf, greetingOf, MOCK_RESOLVE_FAILURE, createMockTerminals, mockLaunchComputer, sessionOf, startNoteOf,
} from "../src/mainview/engine/mock-terminals";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { launchOfEditor } from "../src/shared/agent-launch";
import type { ArenaLaunch } from "../src/shared/arenas";
import { type LaunchPlace, type LaunchPlan, launchSessionStart } from "../src/shared/session-launch";
import type { AgentSetting } from "../src/shared/agent";
import { SLEEP_REFUSALS } from "../src/shared/sleep";
import { pastEnter } from "./support/enter";
import { until } from "./support/runtime";
import type { OpenTerminalRequest, TerminalChange } from "../src/shared/terminal";
import type { WorkflowList } from "../src/shared/workflows";

const worktree = sampleRepositories[0]!.worktrees[1]!;
const base: OpenTerminalRequest = { repository: "/work/timber", worktree: worktree.path, cols: 80, rows: 24 };
const asked = (extra: Partial<OpenTerminalRequest> = {}): OpenTerminalRequest => ({ ...base, ...extra });
const claude: AgentSetting = { name: "Claude", command: "claude" };
const agents = () => [claude];
const editor = launchOfEditor("nvim", ["."]);
const command = { kind: "command" as const, name: "Build", text: "bun run build" };
const promptChop = { kind: "prompt" as const, text: "hi" };
const CONVERSATION = "0b7a1c2e-3d4f-4a5b-8c6d-7e8f9a0b1c2d";
/** What a new mock session is made from, for a plan of `more` in the worktree. */
function parts(more: Partial<LaunchPlan> = {}, extra: Partial<LaunchPlace> = {}): MockSessionParts {
	const plan: LaunchPlan = { chop: undefined, attempt: null, agent: null, multiplexer: null, signIn: null, run: null, workflow: null, ...more };
	const launched = launchSessionStart(plan, { request: base, editor: undefined, branch: "main", typed: null, typedRows: [], ...extra }, mockLaunchComputer([]));
	if (!launched.ok) throw new Error(JSON.stringify(launched.result));
	return { chop: plan.chop, agent: plan.agent, launched };
}
const attempt = (argv: string[]) => ({ label: "a1", launch: { outcome: "ready" as const, argv, cwd: "/work", environment: {}, unset: [] } });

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

	test("a multiplexer starts nothing with a chop or an editor, which the mock once opened (issue 1285)", async () => {
		const mock = createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), agents, undefined, undefined, undefined, undefined, { multiplexers: () => [{ name: "tmux", command: "tmux attach" }] });
		const together = { outcome: "failed", message: "A multiplexer cannot start together with an agent, a workflow, an arena attempt, an editor, or a chop. Nothing was started." } as const;
		expect(await mock.openChopTerminal(asked({ multiplexer: "tmux" }), command)).toEqual(together);
		expect(await mock.openEditorTerminal(asked({ multiplexer: "tmux" }), editor)).toEqual(together);
		expect(await mock.listTerminals()).toEqual([]);
	});

	test("Sign in on a worktree that is not listed names the login that did not start (issue 1285)", async () => {
		const shown = "claude auth login";
		const result = await createMockTerminals(() => null, agents).openTerminal(asked({ signIn: { agent: "Claude", shown } }));
		expect(result).toEqual({ outcome: "not-listed", message: `Timber lists no worktree at ${worktree.path} in /work/timber. Sign in to Claude was not started. Refresh the list.` });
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
		// The wrapper's own name is no agent's, so without its row it is a shell, as in the app (issue 1286).
		expect(await open(mock, { restore: tag })).toMatchObject({ kind: "terminal", shell: "/bin/mock-shell" });
	});

	test("one whose row no longer runs it alone comes back by the name it was typed as, with nothing of the row's", async () => {
		let rows: AgentSetting[] = [{ name: "Mine", command: "claude" }];
		const mock = terminals(() => rows);
		await mock.sleepSessions({ sessions: [await typing(mock)] });
		rows = [{ name: "Mine", command: "claude --model opus" }];
		const byName = await open(mock, { restore: tag });
		expect(byName).toMatchObject({ name: "Claude Code", kind: "agent" });
		expect(byName.command).not.toContain("--model");
	});
});

describe("sessionOf", () => {
	test("a running session in the worktree, named apart", () => {
		const session = sessionOf("mock-terminal-9", base, worktree, parts({ agent: { name: "Claude", command: "claude -c" } }), ["Claude"], () => "plain");
		expect(session).toMatchObject({
			id: "mock-terminal-9", kind: "agent", name: "Claude 2", worktree: worktree.id, path: worktree.path, shell: "/usr/local/bin/claude",
			command: "/usr/local/bin/claude -c", state: { kind: "running" }, program: "claude",
		});
		expect("prompt" in session).toBe(false);
	});

	test("a shell has no program; a prompt chop is pending", () => {
		expect("program" in sessionOf("t", base, worktree, parts(), [], () => "plain")).toBe(false);
		// A name saved from before is not numbered, though it is taken.
		expect(sessionOf("t", base, worktree, parts({}, { request: asked({ name: "Mine" }) }), ["Mine"], () => "plain").name).toBe("Mine");
		expect(sessionOf("t", base, worktree, parts({ chop: promptChop, agent: claude }), [], () => "plain").prompt).toEqual({ state: "pending" });
		expect(sessionOf("t", base, worktree, parts({ chop: { ...promptChop, review: true }, agent: claude }), [], () => "plain").prompt).toEqual({ state: "pending", what: "review" });
	});

	test("the name before it is made unique, naming read only where it is used", () => {
		let asks = 0;
		const counted = () => (asks++, "branch" as const);
		const named = (made: MockSessionParts, naming: () => "plain" | "branch" = counted) => sessionOf("t", base, worktree, made, [], naming).name;
		expect(named(parts({ chop: command }))).toBe("Build");
		expect(named(parts({ run: { timber: "/bin/timber", arguments: [], name: "Setup", what: "Setup" } }))).toBe("Setup");
		expect(asks).toBe(0);
		expect(named(parts({ attempt: attempt(["codex"]) }))).toBe("a1");
		expect(named(parts({ agent: claude }), () => "plain")).toBe("Claude");
		expect(named(parts(), () => "plain")).toBe("Terminal");
	});

	test("through env, the session's shell and program are the agent's (issue 659)", () => {
		const session = sessionOf("t", base, worktree, parts({ agent: { name: "Personal", command: "env CLAUDE_CONFIG_DIR=/x claude --model m" } }), [], () => "plain");
		expect(session).toMatchObject({ shell: "/usr/local/bin/claude", program: "claude" });
		expect(session.command).toStartWith("/usr/local/bin/env CLAUDE_CONFIG_DIR=/x claude --session-id ");
	});
});

describe("startNoteOf and greetingOf", () => {
	const session = sessionOf("t", base, worktree, parts(), [], () => "plain");
	const resumed = (gone: boolean) => {
		const made = parts({ agent: claude }, { request: asked({ resume: CONVERSATION }) });
		return { ...made, launched: { ...made.launched, start: { ...made.launched.start, missing: gone } } };
	};

	test("the note shows only when the conversation asked for was not used", () => {
		expect(startNoteOf(resumed(true))).toContain("Claude started fresh");
		expect(startNoteOf(resumed(false))).toBe("");
		expect(startNoteOf(parts())).toBe("");
	});

	test("an agent greets with bracketed paste on; an attempt without; a shell as a shell", () => {
		expect(greetingOf(session, parts({ agent: claude }).launched, "N")).toBe(`NA pretend Terminal in ${worktree.path}, started as /bin/mock-shell. Nothing runs in the browser. Try exit.\r\n\x1b[?2004h`);
		expect(greetingOf(session, parts({ attempt: attempt(["codex"]) }).launched, "")).toEndWith("Try exit.\r\n");
		expect(greetingOf(session, parts().launched, "")).toBe(`A pretend shell in ${worktree.path}. Try pwd, clear, or exit.\r\n`);
	});
});

describe("actedOf", () => {
	const session = sessionOf("t", base, worktree, parts(), [], () => "plain");

	test("an agent's acted state", () => {
		const restore = { worktree: "w", index: 1 };
		const made = parts({ agent: claude }, { request: asked({ resume: CONVERSATION, name: "Mine", restore }) });
		const acted = actedOf(session, asked({ cols: 100, rows: 30 }), { ...made, chop: promptChop }, "Terminal");
		expect(acted).toMatchObject({
			size: { cols: 100, rows: 30 }, agent: "Claude", launchName: "Claude", resumable: "claude", conversation: CONVERSATION, renamed: true,
			restored: restore, waiting: { text: "hi", review: false },
		});
	});

	test("an attempt, and a plain shell", () => {
		expect(actedOf(session, base, parts({ attempt: attempt(["codex"]) }), "Terminal")).toMatchObject({ agent: null, launchName: "a1", attempt: true, renamed: false, waiting: null });
		expect(actedOf(session, base, parts({ chop: command }), "Terminal")).toMatchObject({ launchName: "Terminal", conversation: null, waiting: null });
	});
});

describe("the mock launches as the main process does (issue 1286)", () => {
	const ready = () => ({ state: "ready" as const, source: "path" as const, path: "/usr/local/bin/timber", version: "0.5.7" });
	const listing = (args: string[], name = "claude") => async () => ({ ok: true, workflows: [{ name: "implement", description: null, agent: { kind: "command", command: name, args } }] }) as WorkflowList;
	const terminals = (rows: readonly AgentSetting[] = [claude], workflows?: () => Promise<WorkflowList>, launches?: () => ArenaLaunch) =>
		createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), () => rows, ready, undefined, launches, workflows);

	async function opened(mock: ReturnType<typeof terminals>, extra: Partial<OpenTerminalRequest>) {
		const result = await mock.openTerminal(asked(extra));
		if (result.outcome !== "opened") throw new Error(JSON.stringify(result));
		return result.session;
	}
	const CODEX: AgentSetting = { name: "Codex", command: "codex" };
	const wake = async (mock: ReturnType<typeof terminals>, index: number) => (await mock.listSleepingSessions({ repository: base.repository, worktree: worktree.path }))[index];

	test("a sleeping chip's preview names the program of a command that picks its own conversation, and says the saved one is lost", async () => {
		let rows = [claude];
		const mock = createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), () => rows);
		const session = await opened(mock, { agent: "Claude" });
		await mock.sleepSessions({ sessions: [session.id] });
		rows = [{ name: "Claude", command: "claude --continue" }];
		expect(await wake(mock, 0)).toMatchObject({ program: "claude", command: "/usr/local/bin/claude --continue", note: "The saved conversation was not found, so Claude started fresh." });
	});

	test("an arena attempt whose executable is not found, or is a relative path, starts nothing", async () => {
		for (const [argv, missing, message] of [[["codex"], ["codex"], "Could not start a1. \"codex\" was not found"], [["bin/codex"], [], "The command Timber gives for a1 starts with the relative path bin/codex."]] as const) {
			const mock = terminals([], undefined, () => ({ outcome: "ready", argv: [...argv], cwd: worktree.path, environment: {}, unset: [] }));
			mock.missingExecutables(missing);
			const result = await mock.openTerminal(asked({ arenaAttempt: { arena: "x", attempt: "a1" } }));
			expect("message" in result ? result.message : result.outcome).toContain(message);
		}
	});

	test("an executable not found by its full path is said as the app says it", async () => {
		const full = terminals([{ name: "Claude", command: "/opt/claude" }]);
		full.missingExecutables(["/opt/claude"]);
		expect(await full.openTerminal(asked({ agent: "Claude" }))).toMatchObject({ outcome: "not-found", message: "Could not start Claude. There is no executable file at /opt/claude." });
	});

	test("a Cursor CLI a workflow started wakes in its conversation", async () => {
		const mock = terminals([], listing([], "cursor-agent"));
		const session = await opened(mock, { workflowAgent: { workflow: "implement" } });
		await mock.sleepSessions({ sessions: [session.id] });
		const woken = await opened(mock, { restore: { worktree: worktree.id, index: 0 } });
		expect(woken).toMatchObject({ kind: "agent", program: "cursor" });
		expect(woken.command).toStartWith("/usr/local/bin/cursor-agent --resume ");
	});

	test("Codex's pretend conversation is the session's, never the preview's, and a gone one is noted", async () => {
		const gone = "0b7a1c2e-3d4f-4a5b-8c6d-7e8f9a0b1c2e";
		const mock = terminals([CODEX]);
		mock.missingConversations([gone]);
		const session = await opened(mock, { agent: "Codex", resume: gone });
		expect(mock.conversationOf(session.id)).not.toBeNull();
		expect(session.command).toBe("/usr/local/bin/codex");
		expect((await mock.readTerminal(session.id))!.data).toContain("Codex started fresh");
		await mock.sleepSessions({ sessions: [session.id] });
		expect(await wake(mock, 0)).toMatchObject({ program: "codex" });
	});

	test("the phone's starts name the program an agent behind env runs", async () => {
		const engine = createMockEngine();
		const preferences = await engine.loadPreferences();
		await engine.savePreferences({ ...preferences, agents: [{ name: "Behind", command: "env A=1 codex" }] });
		expect((await engine.listSessionStarts()).agents).toEqual([{ name: "Behind", program: "codex" }]);
	});

	test("a typed agent's shell in its place is named as the app names a shell", async () => {
		const mock = createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), () => [], undefined, () => "branch");
		const typed = await opened(mock, {});
		mock.writeTerminal(typed.id, "claude\r");
		const conversation = mock.conversationOf(typed.id)!;
		await mock.sleepSessions({ sessions: [typed.id] });
		mock.missingConversations([conversation]);
		expect(await opened(mock, { restore: { worktree: worktree.id, index: 0 } })).toMatchObject({ kind: "terminal", name: `Terminal: ${worktree.branch}` });
	});

	test("an editor's session is an editor's", async () => {
		const result = await terminals().openEditorTerminal(asked(), editor);
		expect(result).toMatchObject({ outcome: "opened", session: { kind: "editor", name: "nvim", command: "/usr/local/bin/nvim ." } });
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

describe("the mock's follow-ups go by the same rules as the main process's (issue 1239)", () => {
	const report = (state: string) => `\x1b]7501;state=${state}\x1b\\`;

	test("nothing while it asks, only a press while nothing is known, and with Enter once it is ready", async () => {
		const mock = createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), agents);
		const opened = await mock.openTerminal(asked({ agent: "Claude" }));
		if (opened.outcome !== "opened") throw new Error("not opened");
		const { id } = opened.session;
		const block = () => mock.followUpSessions(worktree.path)[0]!.block;
		expect(block()).toBe("unknown");
		expect(mock.followUp(id, "Fix it.", true)).toEqual({ outcome: "waits", block: "unknown" });
		mock.printInto(id, report("blocked:kind=permission"));
		expect(block()).toBe("asking");
		expect(mock.followUp(id, "Fix it.", false)).toEqual({ outcome: "waits", block: "asking" });
		mock.printInto(id, report("done"));
		expect(block()).toBeNull();
		const settled: string[] = [];
		expect(mock.followUp(id, "Fix it.", true, outcome => void settled.push(outcome))).toEqual({ outcome: "typed" });
		// Enter goes a moment after the paste, as in the main process.
		expect([mock.pastedInto(id), mock.promptsSentTo(id), settled]).toEqual([["Fix it."], [], []]);
		await until(() => settled.length > 0);
		expect([mock.promptsSentTo(id), settled]).toEqual([["Fix it."], ["entered"]]);
		expect(mock.followUp("gone", "Fix it.", true)).toEqual({ outcome: "waits", block: "gone" });
	});

	test("Enter is not pressed when a question, its own or a child's, arrives after the paste (issue 1334)", async () => {
		for (const question of [report("blocked:kind=permission"), report("blocked:kind=permission:id=review")]) {
			const mock = createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), agents);
			const opened = await mock.openTerminal(asked({ agent: "Claude" }));
			if (opened.outcome !== "opened") throw new Error("not opened");
			const { id } = opened.session;
			mock.printInto(id, report("done"));
			const settled: string[] = [];
			expect(mock.followUp(id, "Fix it.\nThen test.", true, outcome => void settled.push(outcome))).toEqual({ outcome: "typed" });
			mock.printInto(id, question);
			await until(() => settled.length > 0);
			expect([mock.pastedInto(id), mock.promptsSentTo(id), settled]).toEqual([["Fix it.\nThen test."], [], ["asked"]]);
		}
	});

	test("a prompt that was waiting says why when no Enter went: asked, ended, or nothing for a closed session (issue 1334)", async () => {
		const changes: TerminalChange[] = [];
		const mock = createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), agents, undefined, undefined, undefined, undefined, {
			emit: (event, ...told) => {
				if (event === "terminalChanged") changes.push(told[0] as TerminalChange);
			},
		});
		mock.holdNewAgents(true);
		const start = async () => {
			const opened = await mock.openChopTerminal(asked({ agent: "Claude" }), { kind: "prompt", text: "Fix it.\nThen test." });
			if (opened.outcome !== "opened") throw new Error(JSON.stringify(opened));
			mock.agentReady(opened.session.id);
			return opened.session.id;
		};
		const promptOf = async (id: string) => (await mock.listTerminals()).find(session => session.id === id)?.prompt;

		const asking = await start();
		expect(await promptOf(asking)).toEqual({ state: "pending" });
		mock.agentStatus(asking, "state=blocked:kind=permission");
		await until(async () => (await promptOf(asking))?.state !== "pending");
		expect(await promptOf(asking)).toMatchObject({ state: "not-sent", message: expect.stringContaining("asked a question") });
		expect(mock.promptsSentTo(asking)).toEqual([]);

		const ending = await start();
		mock.endTerminal(ending, 1);
		await until(async () => (await promptOf(ending))?.state !== "pending");
		// It went on as a shell, which the outcome is told on.
		expect((await mock.listTerminals()).find(session => session.id === ending)).toMatchObject({ kind: "terminal", prompt: { state: "not-sent", message: expect.stringContaining("ended before") } });
		expect(mock.promptsSentTo(ending)).toEqual([]);

		const closing = await start();
		await mock.closeTerminal(closing);
		await pastEnter();
		// The late outcome is not told: the window would show the closed session again.
		expect(changes.filter(change => change.id === closing).at(-1)).toEqual({ id: closing, session: null });
	});

	test("two prompts sent within the Enter's delay are both recorded (issue 1334)", async () => {
		const mock = createMockTerminals((_repository, path) => (path === worktree.path ? worktree : null), agents);
		const opened = await mock.openTerminal(asked({ agent: "Claude" }));
		if (opened.outcome !== "opened") throw new Error("not opened");
		const { id } = opened.session;
		mock.sendPrompt(id, base.repository, worktree.path, "one");
		mock.sendPrompt(id, base.repository, worktree.path, "two");
		await pastEnter();
		expect(mock.promptsSentTo(id)).toEqual(["one", "two"]);
	});
});
