import { describe, expect, test } from "bun:test";
import type { AgentSetting } from "../src/shared/agent";
import { launchOfEditor } from "../src/shared/agent-launch";
import { describeCommandLine } from "../src/shared/command-line";
import { agentById } from "../src/shared/agent-registry";
import { findExecutableOn, locateAgentOn } from "../src/shared/executable-lookup";
import { type LaunchComputer, type LaunchPlace, type LaunchPlan, batchRefusal, commandProgramOf, conversationPick, launchSessionStart, lookupRefusal, savedPartsOf, sessionBaseOf, startPreviewOf } from "../src/shared/session-launch";
import type { SavedTyped } from "../src/shared/saved-sessions";
import { npmExecutable, npmScript } from "./support/npm-launchers";
import { type OpenTerminalRequest, POWERSHELL_UTF8_SCRIPT } from "../src/shared/terminal";

const id = "0b6a9f43-6d5f-4b0e-9b1c-2f9a6c1d3e4f";
const fresh = "11111111-2222-4333-8444-555555555555";
const tag = { worktree: "w1", index: 0 };
const request = (more: Partial<OpenTerminalRequest> = {}): OpenTerminalRequest => ({ repository: "/repo", worktree: "/repo/w", cols: 80, rows: 24, ...more });
const claude: AgentSetting = { name: "Claude", command: "claude" };

/** A pretend computer: `found` names what is on the PATH, a full path is an executable, and every conversation not in `gone` is there. */
function computer(more: Partial<LaunchComputer> = {}, found: Record<string, string> = {}, gone: string[] = []): LaunchComputer {
	return {
		windows: false, environment: { PATH: "/usr/bin", HOME: "/home/me" }, home: "/home/passwd", shell: () => "/bin/sh",
		which: name => found[name] ?? (/^([A-Za-z]:)?[\\/]/.test(name) ? name : `/usr/bin/${name}`),
		realPath: () => null,
		conversationFolder: (conversations, environment, home) => environment[conversations.folderVariable] ?? `${home}/${conversations.folder}`,
		conversationExists: (_store, conversation) => !gone.includes(conversation),
		newId: () => fresh,
		...more,
	};
}

const plan = (more: Partial<LaunchPlan> = {}): LaunchPlan => ({ chop: undefined, attempt: null, agent: null, multiplexer: null, signIn: null, run: null, workflow: null, ...more });
const place = (more: Partial<LaunchPlace> = {}): LaunchPlace => ({ request: request(), editor: undefined, branch: "main", typed: null, typedRows: [], ...more });

function launched(...[of, at, on]: Parameters<typeof launchSessionStart>) {
	const result = launchSessionStart(of, at, on);
	if (!result.ok) throw new Error(JSON.stringify(result.result));
	return result;
}
const messageOfStart = (...args: Parameters<typeof launchSessionStart>) => {
	const result = launchSessionStart(...args);
	return result.ok || !("message" in result.result) ? null : result.result.message;
};
const attempt = (argv: string[]) => ({ label: "a1", launch: { outcome: "ready" as const, argv, cwd: "/work", environment: {}, unset: [] } });

describe("a Windows batch file is refused, on any system", () => {
	const windows = computer({ windows: true }, { claude: "C:\\bin\\claude.cmd", tmux: "C:\\bin\\tmux.BAT", code: "C:\\bin\\code.cmd" });
	const refused = (path: string, name: string, section: string) => `${path} is a batch file, which Windows runs through cmd.exe, so the app does not start ${name} with it. Only npm's launchers, and VS Code's and Cursor's, are read for the program they run, and this is none of them. Use ${name}'s own .exe, as a full path if needed, in ${section}. Nothing was started.`;

	test("an agent and a multiplexer from Settings", () => {
		expect(messageOfStart(plan({ agent: claude }), place(), windows)).toBe(refused("C:\\bin\\claude.cmd", "Claude", "Settings, Agents"));
		expect(messageOfStart(plan({ multiplexer: { name: "tmux", command: "tmux" } }), place(), windows)).toBe(refused("C:\\bin\\tmux.BAT", "tmux", "Settings, Multiplexers"));
	});

	test("an arena attempt, a workflow's own agent, an editor, and a login", () => {
		expect(messageOfStart(plan({ attempt: attempt(["claude"]) }), place(), windows)).toBe(refused("C:\\bin\\claude.cmd", "a1", "Timber's arena presets"));
		expect(messageOfStart(plan({ workflow: { kind: "command", command: "claude", args: [] } }), place({ request: request({ workflowAgent: { workflow: "review" } }) }), windows)).toBe(refused("C:\\bin\\claude.cmd", "review", "Timber's settings"));
		expect(messageOfStart(plan(), place({ editor: launchOfEditor("code", []) }), windows)).toBe(refused("C:\\bin\\code.cmd", "code", "Settings, Editor"));
		const signIn = { name: "Sign in to Claude", agent: claude, row: { executable: "claude", agent: agentById("claude"), own: true }, executable: "claude", arguments: ["auth", "login"] };
		expect(messageOfStart(plan({ signIn }), place(), windows)).toBe(refused("C:\\bin\\claude.cmd", "Sign in to Claude", "Settings, Agents"));
	});

	test("a Timber batch file is not handed a rebase note, though it runs a worktree's setup", () => {
		const run = (name: string) => ({ timber: "C:\\bin\\timber.cmd", arguments: ["open"], name, what: "Resolve" as const });
		expect(messageOfStart(plan({ run: run("Resolve") }), place(), windows)).toContain("would pass the note through cmd.exe");
		expect(launched(plan({ run: run("Setup") }), place(), windows).start.kind).toBe("timber");
	});

	test("Settings says the same of the agent, and no other system refuses it", () => {
		expect(locateAgentOn(windows.which, true, claude, "")).toMatchObject({ state: "unusable" });
		expect(locateAgentOn(windows.which, false, claude, "")).toEqual({ state: "found", path: "C:\\bin\\claude.cmd" });
		expect(launched(plan({ agent: claude }), place(), computer({}, { claude: "/usr/bin/claude.cmd" })).start.kind).toBe("agent");
	});
});

describe("on Windows, the program behind an npm launcher starts in its place (issue 1597)", () => {
	const npm = "C:\\Users\\me\\AppData\\Roaming\\npm";
	const claudeExe = `${npm}\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe`;
	const geminiJs = `${npm}\\node_modules\\@google\\gemini-cli\\bundle\\gemini.js`;
	const node = "C:\\Program Files\\nodejs\\node.exe";
	const texts: Record<string, string> = {
		[`${npm}\\claude.cmd`]: npmExecutable("node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"),
		[`${npm}\\gemini.cmd`]: npmScript("node_modules\\@google\\gemini-cli\\bundle\\gemini.js"),
		[`${npm}\\other.cmd`]: "@echo off\r\nclaude %*\r\n",
	};
	const files = { isFile: (path: string) => [claudeExe, geminiJs].includes(path) || Object.hasOwn(texts, path), readText: (path: string) => texts[path] ?? null };
	const found = { claude: `${npm}\\claude.cmd`, gemini: `${npm}\\gemini.cmd`, other: `${npm}\\other.cmd`, node };
	const windows = computer({ windows: true, files }, found);

	test("Claude Code's launcher runs its executable, which gets the app's words, and the session's shell is the launcher found", () => {
		const { start } = launched(plan({ agent: claude }), place(), windows);
		expect(start).toMatchObject({ kind: "agent", argv: [claudeExe, "--session-id", fresh], shell: `${npm}\\claude.cmd`, program: "claude", crewAt: 1 });
		expect(start.command).toBe(describeCommandLine([claudeExe, "--session-id", fresh]));
	});

	test("a row that names the launcher itself, by name or full path, is still the agent", () => {
		for (const command of ["claude.cmd", `"${npm}\\claude.cmd"`]) {
			const at = computer({ windows: true, files, which: name => name === "claude.cmd" || name === `${npm}\\claude.cmd` ? `${npm}\\claude.cmd` : null });
			expect(launched(plan({ agent: { name: "Claude", command } }), place(), at).start).toMatchObject({ argv: [claudeExe, "--session-id", fresh], program: "claude", crewAt: 1 });
		}
	});

	test("an agent whose command is VS Code's launcher is refused: only Open in editor runs the editor behind it", () => {
		const vscode = "C:\\Programs\\Microsoft VS Code";
		const at = computer({ windows: true, files: { isFile: path => path === `${vscode}\\Code.exe`, readText: () => null } }, { code: `${vscode}\\bin\\code.cmd` });
		expect(messageOfStart(plan({ agent: { name: "Code", command: "code tunnel" } }), place(), at)).toContain("this is none of them");
		expect(launched(plan(), place({ editor: launchOfEditor("code", []) }), at).start.argv).toEqual([`${vscode}\\Code.exe`]);
		expect(launched(plan(), place({ editor: launchOfEditor("code", []) }), at).start.unset).toEqual(["ELECTRON_RUN_AS_NODE", "VSCODE_DEV"]);
	});

	test("Gemini CLI's launcher runs its script with node, and the app's words go after the script", () => {
		const gemini: AgentSetting = { name: "Gemini", command: "gemini --yolo" };
		const { start } = launched(plan({ agent: gemini }), place(), windows);
		expect(start.argv.slice(0, 2)).toEqual([node, geminiJs]);
		expect(start.argv.at(-1)).toBe("--yolo");
		expect(start).toMatchObject({ kind: "agent", crewAt: 2, shell: `${npm}\\gemini.cmd` });
	});

	test("an arena attempt, a multiplexer, and a login run the program behind the launcher too", () => {
		expect(launched(plan({ attempt: attempt(["claude", "-p", "x"]) }), place(), windows).start.argv.slice(0, 1)).toEqual([claudeExe]);
		expect(launched(plan({ multiplexer: { name: "g", command: "gemini" } }), place(), windows).start.argv).toEqual([node, geminiJs]);
		const signIn = { name: "Sign in to Claude", agent: claude, row: { executable: "claude", agent: agentById("claude"), own: true }, executable: "claude", arguments: ["auth", "login"] };
		expect(launched(plan({ signIn }), place(), windows).start.argv).toEqual([claudeExe, "auth", "login"]);
	});

	test("any other batch file is still refused, and a known launcher whose program is gone says why", () => {
		const other: AgentSetting = { name: "Other", command: "other" };
		expect(messageOfStart(plan({ agent: other }), place(), windows)).toContain("Only npm's launchers, and VS Code's and Cursor's, are read for the program they run, and this is none of them.");
		const gone = computer({ windows: true, files: { ...files, isFile: path => Object.hasOwn(texts, path) } }, found);
		expect(messageOfStart(plan({ agent: claude }), place(), gone)).toBe(`${npm}\\claude.cmd is npm's launcher of ${claudeExe}, which is not there. Install the package again. Nothing was started.`);
		// With no files to read, no launcher is known.
		expect(messageOfStart(plan({ agent: claude }), place(), computer({ windows: true }, found))).toContain("this is none of them");
	});

	test("Settings finds the agent its session starts, and says why one cannot start", () => {
		expect(locateAgentOn(windows.which, true, claude, "", files)).toEqual({ state: "found", path: `${npm}\\claude.cmd` });
		expect(locateAgentOn(windows.which, true, { name: "Other", command: "other" }, "", files)).toMatchObject({ state: "unusable" });
		expect(locateAgentOn(windows.which, true, claude, "", { ...files, isFile: path => Object.hasOwn(texts, path) })).toEqual({ state: "unusable", message: `${npm}\\claude.cmd is npm's launcher of ${claudeExe}, which is not there. Install the package again.` });
	});
});

describe("a relative path is told from a full one by the system's own rules", () => {
	const words = { what: "it", command: "The command", section: "Settings, Agents" };
	const reason = (windows: boolean, executable: string) => {
		const found = findExecutableOn(() => null, windows, executable, "a;b", words);
		return found.ok ? "found" : found.reason;
	};

	test("a drive or a leading slash on Windows, only a slash elsewhere", () => {
		expect(["C:\\x\\claude.exe", "C:/x/claude.exe", "\\x\\claude.exe", "/x/claude"].map(path => reason(true, path))).toEqual(["not-found", "not-found", "not-found", "not-found"]);
		expect([reason(true, "C:x\\claude.exe"), reason(false, "C:\\x\\claude.exe"), reason(false, "./claude")]).toEqual(["relative", "relative", "relative"]);
	});

	test("the PATH is split as that system writes it", () => {
		expect(findExecutableOn(() => null, true, "claude", "a;b", words)).toMatchObject({ message: expect.stringContaining("the app was started with: a;b.") });
	});
});

describe("an agent behind env", () => {
	const personal: AgentSetting = { name: "Personal", command: "env CLAUDE_CONFIG_DIR=/x claude", configFolder: "~/.row" };

	test("gets its words after the program, and env's folder wins over the row's", () => {
		const { start } = launched(plan({ agent: personal }), place(), computer());
		expect(start).toMatchObject({ argv: ["/usr/bin/env", "CLAUDE_CONFIG_DIR=/x", "claude", "--session-id", fresh], shell: "/usr/bin/claude", program: "claude", conversationFolder: "/x", crewAt: 3 });
		expect(start.environment).toEqual({ CLAUDE_CONFIG_DIR: "/home/me/.row" });
	});

	test("is looked for on the PATH env sets", () => {
		const asked: string[] = [];
		const on = computer({ which: (name, searchPath) => (asked.push(`${name} on ${searchPath}`), `/opt/${name}`) });
		launched(plan({ agent: { name: "Opt", command: "env PATH=/opt claude" } }), place(), on);
		expect(asked).toEqual(["env on /usr/bin", "claude on /opt"]);
	});

	test("with an empty HOME, keeps its conversations in the computer's home", () => {
		expect(launched(plan({ agent: { name: "Bare", command: "env HOME= claude" } }), place(), computer()).start.conversationFolder).toBe("/home/passwd/.claude");
	});

	test("an option of env starts as typed, and nothing is added", () => {
		expect(launched(plan({ agent: { name: "Opt", command: "env -i claude", agent: "claude" } }), place(), computer()).start).toMatchObject({ argv: ["/usr/bin/env", "-i", "claude"], conversation: null, crewAt: null });
	});

	test("names the program the command runs", () => {
		expect(commandProgramOf(computer(), "env", ["A=1", "codex"], null)).toBe("codex");
		expect(commandProgramOf(computer(), "claude", [], null)).toBe("claude");
		expect(commandProgramOf(computer(), "env", ["A=1", "sh"], null)).toBeNull();
	});
});

describe("going back to a conversation, and its preview", () => {
	const saved = { request: request({ resume: id }) };
	const preview = (result: ReturnType<typeof launched>) => startPreviewOf(result, "/repo/w");

	test("a saved conversation still there", () => {
		const result = launched(plan({ agent: claude }), place(saved), computer());
		expect(preview(result)).toMatchObject({ command: `/usr/bin/claude --resume ${id}`, program: "claude", loss: null });
	});

	test("one that is gone is lost, and the new id is masked", () => {
		const result = launched(plan({ agent: claude }), place(saved), computer({}, {}, [id]));
		expect(result.start.missing).toBe(true);
		expect(preview(result)).toMatchObject({ command: "/usr/bin/claude --session-id <new id>", loss: "lost" });
		expect(preview(result).identity).not.toContain(fresh);
	});

	test("lost too for an agent that takes no new id", () => {
		const result = launched(plan({ agent: { name: "Codex", command: "codex" } }), place(saved), computer({}, {}, [id]));
		expect(preview(result)).toMatchObject({ command: "/usr/bin/codex", program: "codex", loss: "lost" });
	});

	test("a command that picks its own conversation still names its program", () => {
		expect(preview(launched(plan({ agent: { name: "Claude", command: "claude --continue" } }), place(), computer()))).toMatchObject({ command: "/usr/bin/claude --continue", program: "claude", loss: null });
	});

	test("the folder it starts in is part of which start it is", () => {
		const result = launched(plan({ agent: claude }), place(saved), computer());
		expect(startPreviewOf(result, "/repo/w/sub").identity).not.toBe(preview(result).identity);
	});

	test("a workflow's own agent is marked, and an attempt's", () => {
		const workflow = launched(plan({ workflow: { kind: "command", command: "claude", args: [] } }), place({ request: request({ workflowAgent: { workflow: "review" } }) }), computer());
		expect(workflow).toMatchObject({ workflow: "review", attempt: false });
		expect(launched(plan({ attempt: attempt(["claude"]) }), place(), computer())).toMatchObject({ workflow: null, attempt: true });
	});
});

describe("an agent typed into a Terminal chip", () => {
	const typed: SavedTyped = { program: "claude", executable: "claude-work", conversation: id, folder: "/work-folder" };
	const at = (more: Partial<LaunchPlace> = {}) => place({ typed: { ...typed, executable: "claude" }, ...more });

	test("comes back in its conversation, with the folder it kept it in", () => {
		const result = launched(plan(), at(), computer());
		expect(result.start).toMatchObject({ kind: "agent", argv: ["/usr/bin/claude", "--resume", id], environment: { CLAUDE_CONFIG_DIR: "/work-folder" } });
		expect(result.typed).toEqual({ program: "claude", row: null, executable: "claude", folder: "/work-folder" });
		expect(result.asked).toBe(id);
	});

	test("from its row while that runs it alone, else by the name it was typed as", () => {
		const row: AgentSetting = { name: "Work", command: "claude-work", agent: "claude" };
		const fromRow = { typed: { ...typed, row: "Work" }, typedRows: [row] };
		expect(launched(plan(), place(fromRow), computer())).toMatchObject({ start: { base: "Work", argv: ["/usr/bin/claude-work", "--resume", id] }, typed: { row: "Work" } });
		// The row is gone, and `claude-work` alone is no agent's name.
		expect(launched(plan(), place({ typed: { ...typed, row: "Work" } }), computer()).start).toMatchObject({ kind: "terminal", shellInstead: true });
	});

	test("opens a shell in its place when its conversation or its executable is gone", () => {
		const gone = launched(plan(), at(), computer({}, {}, [id]));
		expect(gone.start).toMatchObject({ kind: "terminal", argv: ["/bin/sh"], shellInstead: true });
		expect(gone.typed).toBeNull();
		expect(startPreviewOf(gone, "/repo/w").loss).toBe("shell");
		expect(launched(plan(), at(), computer({ which: () => null })).start.shellInstead).toBe(true);
	});

	test("a Windows PowerShell shell starts with UTF-8 encodings, shown as the shell alone (issue 1371)", () => {
		const POWERSHELL = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
		const windows = computer({ windows: true, shell: () => POWERSHELL });
		expect(launched(plan(), place(), windows).start).toMatchObject({ kind: "terminal", argv: [POWERSHELL, "-NoExit", "-Command", POWERSHELL_UTF8_SCRIPT], command: describeCommandLine([POWERSHELL]) });
		// One in place of a typed agent that cannot come back starts the same way.
		expect(launched(plan(), at(), computer({ windows: true, shell: () => POWERSHELL }, {}, [id])).start).toMatchObject({ argv: [POWERSHELL, "-NoExit", "-Command", POWERSHELL_UTF8_SCRIPT], shellInstead: true });
		const CMD = "C:\\Windows\\System32\\cmd.exe";
		expect(launched(plan(), place(), computer({ windows: true, shell: () => CMD })).start).toMatchObject({ argv: [CMD], command: describeCommandLine([CMD]) });
	});
});

describe("savedPartsOf", () => {
	test("an own launch reads the conversation, name, and tag", () => {
		expect(savedPartsOf(request({ resume: id, name: " Mine ", restore: tag }), true, true, undefined)).toEqual({ resume: id, name: "Mine", restored: tag });
	});

	test("only an agent reads a conversation, only a UUID is one, and a chop keeps no name", () => {
		expect(savedPartsOf(request({ resume: id }), true, false, undefined).resume).toBeNull();
		expect(savedPartsOf(request({ resume: "../x" }), true, true, undefined).resume).toBeNull();
		expect(savedPartsOf(request({ name: "Mine" }), true, true, { kind: "prompt", text: "x" }).name).toBeNull();
		expect(savedPartsOf(request({ restore: { worktree: "", index: 0 } }), true, true, undefined).restored).toBeNull();
	});

	test("nothing is read for another launch", () => {
		expect(savedPartsOf(request({ resume: id, name: "Mine", restore: tag }), false, true, undefined)).toEqual({ resume: null, name: null, restored: null });
	});
});

describe("sessionBaseOf", () => {
	const base = { chop: undefined, timberRun: false, launched: true, fixedName: false, naming: "branch" as const, base: "Claude", branch: "feat-x" };
	test("a command chop's name, then the naming in Settings", () => {
		expect(sessionBaseOf({ ...base, chop: { kind: "command", name: "Build", text: "make" } })).toBe("Build");
		expect(sessionBaseOf(base)).toBe("Claude: feat-x");
		expect(sessionBaseOf({ ...base, launched: false, base: "Terminal" })).toBe("feat-x");
	});

	test("a Timber command and a launch with a fixed name keep their base", () => {
		expect(sessionBaseOf({ ...base, timberRun: true, base: "Setup" })).toBe("Setup");
		expect(sessionBaseOf({ ...base, fixedName: true, base: "attempt-1" })).toBe("attempt-1");
	});
});

describe("refusals of an executable", () => {
	test("a relative path fails, anything else is not found", () => {
		expect(lookupRefusal({ reason: "relative", message: "m" }, "c", "x")).toEqual({ outcome: "failed", command: "c", message: "m" });
		expect(lookupRefusal({ reason: "missing", message: "m" }, "c", "x")).toEqual({ outcome: "not-found", command: "c", executable: "x", message: "m" });
	});

	test("a batch file is named with the program's own .exe to use", () => {
		const result = batchRefusal("C:\\bin\\claude.cmd", ["C:\\bin\\claude.cmd", "-p"], "Claude", "Settings, Agents");
		expect(result).toEqual({ outcome: "failed", command: "'C:\\bin\\claude.cmd' -p", message: "C:\\bin\\claude.cmd is a batch file, which Windows runs through cmd.exe, so the app does not start Claude with it. Only npm's launchers, and VS Code's and Cursor's, are read for the program they run, and this is none of them. Use Claude's own .exe, as a full path if needed, in Settings, Agents. Nothing was started." });
	});
});

describe("conversationPick", () => {
	const recipe = { fresh: ["--session-id"] };
	let made = 0;
	const newId = () => `new-${++made}`;
	test("a saved conversation still there is gone back to, and no new id is made", () => {
		made = 0;
		expect(conversationPick({ recipe, resume: id, folder: "/f", exists: () => true, newId })).toEqual({ resume: id });
		expect(made).toBe(0);
	});

	test("otherwise a fresh one when the agent takes a new id, once", () => {
		made = 0;
		expect(conversationPick({ recipe, resume: id, folder: "/f", exists: () => false, newId })).toEqual({ fresh: "new-1" });
		expect(conversationPick({ recipe, resume: id, folder: null, exists: () => true, newId })).toEqual({ fresh: "new-2" });
		expect(made).toBe(2);
	});

	test("none for an agent with no recipe or no fresh start", () => {
		expect(conversationPick({ recipe: null, resume: id, folder: "/f", exists: () => true, newId })).toBeNull();
		expect(conversationPick({ recipe: { fresh: null }, resume: null, folder: "/f", exists: () => true, newId })).toBeNull();
	});
});
