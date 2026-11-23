import { describe, expect, test } from "bun:test";
import { agentStartArguments, conversationMissingNote, resumableAgent, resumeCommand } from "../src/shared/agent-resume";

const ID = "01a17995-a303-7160-8d6d-d7587e0d5d50";

describe("which agents can go back to their conversation", () => {
	test("Claude Code and Codex by their executable's name, wherever they are", () => {
		expect(resumableAgent("claude", [])).toBe("claude");
		expect(resumableAgent("/usr/local/bin/codex", ["--model", "o4"])).toBe("codex");
		expect(resumableAgent("C:\\tools\\claude.exe", [])).toBe("claude");
		expect(resumableAgent("C:\\tools\\CODEX.EXE", [])).toBe("codex");
	});

	test("Qwen Code and Pi by their executable's name, and not a name that only starts the same", () => {
		expect(resumableAgent("qwen", [])).toBe("qwen");
		expect(resumableAgent("/usr/local/bin/pi", ["--model", "x"])).toBe("pi");
		expect(resumableAgent("C:\\tools\\pi.exe", [])).toBe("pi");
		for (const executable of ["pipx", "pine", "qwen-code", "mypi"]) expect(resumableAgent(executable, [])).toBeNull();
	});

	test("Qwen Code and Pi started with a way to pick a conversation, or to run without one, start as typed", () => {
		for (const args of [["--session-id", "x"], ["--session-id=x"], ["--resume", "x"], ["-r"], ["--continue"], ["-c"], ["-cp"], ["--fork-session"], ["--worktree"], ["-p", "hi"], ["--prompt", "hi"], ["--acp"], ["--experimental-acp"], ["--output-format", "json"], ["-o", "json"], ["--input-format", "stream-json"], ["-l"], ["--help"], ["--version"], ["-v"]]) {
			expect(resumableAgent("qwen", args)).toBeNull();
		}
		for (const args of [["--session-id", "x"], ["--session=x"], ["--continue"], ["-c"], ["-r"], ["--resume"], ["--fork", "x"], ["--no-session"], ["--session-dir", "d"], ["--agent-dir", "d"], ["-p", "hi"], ["--print"], ["--mode", "json"], ["--export", "f"], ["--list-models"], ["-h"], ["-v"]]) {
			expect(resumableAgent("pi", args)).toBeNull();
		}
		expect(resumableAgent("qwen", ["--model", "m", "--approval-mode", "default"])).toBe("qwen");
		expect(resumableAgent("pi", ["--model", "m", "--thinking", "high"])).toBe("pi");
		// Pi reads no group of short options, and its own short options have several letters.
		for (const args of [["-nc"], ["-np"], ["-nt"], ["-ne", "-ns"]]) expect(resumableAgent("pi", args)).toBe("pi");
	});

	test("Amp starts as typed, with no way back", () => {
		expect(resumableAgent("amp", [])).toBeNull();
		expect(resumableAgent("amp", ["-m", "openai/gpt-6-luna"])).toBeNull();
	});

	test("any other program is not one", () => {
		for (const executable of ["aider", "claude-wrapper", "mycodex", "/bin/sh", "", "claude.sh"]) expect(resumableAgent(executable, [])).toBeNull();
	});

	test("a command that already picks a conversation is started as typed", () => {
		for (const args of [["-c"], ["--continue"], ["--resume", "x"], ["-r"], ["--session-id", "x"], ["--session-id=x"], ["--resume=x"], ["-p"], ["--print", "hi"], ["--from-pr", "1"], ["--teleport"]]) {
			expect(resumableAgent("claude", args)).toBeNull();
		}
		for (const args of [["exec", "hi"], ["e"], ["resume", "--last"], ["fork"], ["review"]]) expect(resumableAgent("codex", args)).toBeNull();
	});

	test("only whole words count", () => {
		expect(resumableAgent("claude", ["--continue-on-error"])).toBe("claude");
		expect(resumableAgent("claude", ["--model", "opus", "--resume-later"])).toBe("claude");
		expect(resumableAgent("codex", ["--resume"])).toBe("codex");
	});

	test("a group of short options that picks a conversation counts too", () => {
		for (const args of [["-cp"], ["-pc"], ["--model", "opus", "-rp"], ["-dc"]]) expect(resumableAgent("claude", args)).toBeNull();
		expect(resumableAgent("codex", ["-hV"])).toBeNull();
		// Codex's -c is --config, which picks nothing.
		expect(resumableAgent("codex", ["-c", "model=o3"])).toBe("codex");
	});

	test("a subcommand, a prompt, or -- starts as typed", () => {
		for (const args of [["mcp", "list"], ["fix it"], ["--", "fix it"], ["--model", "opus", "--", "fix it"]]) expect(resumableAgent("claude", args)).toBeNull();
		for (const args of [["fix the bug"], ["mcp", "list"], ["--model", "o3", "--", "fix it"]]) expect(resumableAgent("codex", args)).toBeNull();
	});

	test("Grok Build and Cursor CLI by their executables", () => {
		expect(resumableAgent("grok", ["--model", "grok-4.7"])).toBe("grok");
		expect(resumableAgent("/home/me/.local/bin/cursor-agent", [])).toBe("cursor");
		expect(resumableAgent("C:\\tools\\GROK.EXE", [])).toBe("grok");
	});

	test("a Grok Build command that already picks a conversation, or starts elsewhere, is started as typed", () => {
		for (const args of [["-s", "x"], ["--session-id", "x"], ["--session-id=x"], ["-r"], ["--resume", "x"], ["--resume=x"], ["-c"], ["--continue"], ["--fork-session"], ["-p", "hi"], ["--single"], ["--prompt-file", "a"], ["--prompt-json", "[]"], ["-w"], ["--worktree", "x"], ["--cwd", "/x"], ["-h"], ["--version"], ["-v"]]) {
			expect(resumableAgent("grok", args)).toBeNull();
		}
		for (const args of [["--always-approve", "-cs"], ["-wm"], ["sessions", "list"], ["fix it"], ["--", "fix it"]]) expect(resumableAgent("grok", args)).toBeNull();
		expect(resumableAgent("grok", ["-m", "grok-4.7", "--always-approve"])).toBe("grok");
	});

	test("a Cursor CLI command that already picks a chat, or starts elsewhere, is started as typed", () => {
		for (const args of [["--resume"], ["--resume", "x"], ["--resume=x"], ["--continue"], ["-p"], ["--print"], ["--new-session-id", "x"], ["-w"], ["--worktree", "x"], ["--workspace", "/x"], ["--list-models"], ["-c"], ["--cloud"], ["-b"], ["--background"], ["-h"], ["-v"], ["-fp"], ["-fb"], ["ls"], ["resume"], ["create-chat"], ["fix it"], ["--", "fix it"]]) {
			expect(resumableAgent("cursor-agent", args)).toBeNull();
		}
		// Cursor's -f is --force, and -e takes an endpoint: neither picks a chat.
		expect(resumableAgent("cursor-agent", ["-f", "--model", "gpt-5"])).toBe("cursor");
	});

	test("an option with = that picks a conversation counts", () => {
		expect(resumableAgent("claude", ["--from-pr=12"])).toBeNull();
		expect(resumableAgent("claude", ["--model=opus"])).toBe("claude");
	});
});

describe("the arguments an agent starts with", () => {
	test("Claude Code resumes with --resume and starts fresh with an id of the app's choosing", () => {
		expect(agentStartArguments("claude", ["--model", "opus"], { resume: ID })).toEqual(["--resume", ID, "--model", "opus"]);
		expect(agentStartArguments("claude", ["--model", "opus"], { fresh: ID })).toEqual(["--session-id", ID, "--model", "opus"]);
		expect(agentStartArguments("claude", ["--model", "opus"], null)).toEqual(["--model", "opus"]);
	});

	test("Codex resumes with its subcommand and starts plain otherwise", () => {
		expect(agentStartArguments("codex", ["--model", "o4"], { resume: ID })).toEqual(["resume", ID, "--model", "o4"]);
		// Before an option that takes several values, which would read the id as one of them.
		expect(agentStartArguments("codex", ["-i", "shot.png"], { resume: ID })).toEqual(["resume", ID, "-i", "shot.png"]);
		expect(agentStartArguments("codex", ["--model", "o4"], { fresh: ID })).toEqual(["--model", "o4"]);
		expect(agentStartArguments("codex", ["--model", "o4"], null)).toEqual(["--model", "o4"]);
	});

	test("Grok Build resumes with --resume and starts fresh with an id of the app's choosing", () => {
		expect(agentStartArguments("grok", ["--model", "grok-4.7"], { resume: ID })).toEqual(["--resume", ID, "--model", "grok-4.7"]);
		expect(agentStartArguments("grok", ["--model", "grok-4.7"], { fresh: ID })).toEqual(["--session-id", ID, "--model", "grok-4.7"]);
		expect(agentStartArguments("grok", ["--model", "grok-4.7"], null)).toEqual(["--model", "grok-4.7"]);
	});

	test("Cursor CLI resumes with --resume and starts as typed otherwise", () => {
		// Before an option such as --add-dir, so nothing can take the id for its value.
		expect(agentStartArguments("cursor", ["--add-dir", "../docs"], { resume: ID })).toEqual(["--resume", ID, "--add-dir", "../docs"]);
		expect(agentStartArguments("cursor", ["--model", "gpt-5"], { fresh: ID })).toEqual(["--model", "gpt-5"]);
		expect(agentStartArguments("cursor", ["--model", "gpt-5"], null)).toEqual(["--model", "gpt-5"]);
	});

	test("Qwen Code resumes with --resume and starts fresh with --session-id, an id of the app's choosing", () => {
		expect(agentStartArguments("qwen", ["--approval-mode", "default"], { resume: ID })).toEqual(["--resume", ID, "--approval-mode", "default"]);
		expect(agentStartArguments("qwen", ["--approval-mode", "default"], { fresh: ID })).toEqual(["--session-id", ID, "--approval-mode", "default"]);
		expect(agentStartArguments("qwen", ["--approval-mode", "default"], null)).toEqual(["--approval-mode", "default"]);
	});

	test("Pi goes back and starts fresh with the same --session-id, which creates a session it does not have", () => {
		expect(agentStartArguments("pi", ["--model", "m"], { resume: ID })).toEqual(["--session-id", ID, "--model", "m"]);
		expect(agentStartArguments("pi", ["--model", "m"], { fresh: ID })).toEqual(["--session-id", ID, "--model", "m"]);
		expect(agentStartArguments("pi", ["--model", "m"], null)).toEqual(["--model", "m"]);
	});

	test("Amp keeps its arguments as typed whatever conversation it is given", () => {
		for (const conversation of [{ resume: ID }, { fresh: ID }, null]) expect(agentStartArguments("amp", ["-m", "x"], conversation)).toEqual(["-m", "x"]);
	});

	test("Gemini CLI, OpenCode, and GitHub Copilot CLI start as typed: their ways back are not verified yet", () => {
		for (const executable of ["gemini", "opencode", "copilot"]) expect(resumableAgent(executable, [])).toBeNull();
		for (const conversation of [{ resume: ID }, { fresh: ID }]) expect(agentStartArguments(resumableAgent("gemini", []), ["--yolo"], conversation)).toEqual(["--yolo"]);
	});

	test("any other agent keeps its arguments", () => {
		for (const conversation of [{ resume: ID }, { fresh: ID }, null]) expect(agentStartArguments(null, ["--yes"], conversation)).toEqual(["--yes"]);
	});

	test("the arguments given are not changed", () => {
		const args = ["--model", "opus"];
		agentStartArguments("claude", args, { fresh: ID });
		expect(args).toEqual(["--model", "opus"]);
	});

	test("the note for a conversation that is gone", () => {
		const note = conversationMissingNote("Codex");
		expect(note).toContain("The saved conversation was not found, so Codex started fresh.");
		expect(note.endsWith("\r\n")).toBe(true);
		expect(note).not.toContain(String.fromCharCode(0x2014));
	});
});

describe("the command that starts an ended agent in its conversation by hand", () => {
	const base = { conversation: ID, configFolder: null, windows: false } as const;

	test("is the executable as typed and the app's words first, then the arguments", () => {
		expect(resumeCommand({ ...base, agent: "claude", executable: "claude", arguments: ["--model", "opus"] })).toBe(`claude --resume ${ID} --model opus`);
		expect(resumeCommand({ ...base, agent: "codex", executable: "/opt/codex bin/codex", arguments: [] })).toBe(`'/opt/codex bin/codex' resume ${ID}`);
	});

	test("sets the row's own config folder with env, quoted for a shell", () => {
		const configFolder = { variable: "CLAUDE_CONFIG_DIR", path: "/home/a/my claude" };
		expect(resumeCommand({ ...base, agent: "claude", executable: "claude", arguments: [], configFolder })).toBe(`env 'CLAUDE_CONFIG_DIR=/home/a/my claude' claude --resume ${ID}`);
		expect(resumeCommand({ ...base, agent: "codex", executable: "codex", arguments: [], configFolder: { variable: "CODEX_HOME", path: "/home/a/.codex-work" } })).toBe(`env CODEX_HOME=/home/a/.codex-work codex resume ${ID}`);
	});

	test("on Windows is given for plain words only, and never with a config folder", () => {
		expect(resumeCommand({ ...base, windows: true, agent: "claude", executable: "C:\\tools\\claude.exe", arguments: ["--model", "opus"] })).toBe(`C:\\tools\\claude.exe --resume ${ID} --model opus`);
		expect(resumeCommand({ ...base, windows: true, agent: "claude", executable: "claude", arguments: ["--append-system-prompt", "be brief"] })).toBeNull();
		expect(resumeCommand({ ...base, windows: true, agent: "claude", executable: "C:\\Program Files\\claude.exe", arguments: [] })).toBeNull();
		expect(resumeCommand({ ...base, windows: true, agent: "claude", executable: "claude", arguments: [""] })).toBeNull();
		expect(resumeCommand({ ...base, windows: true, agent: "claude", executable: "claude", arguments: [], configFolder: { variable: "CLAUDE_CONFIG_DIR", path: "C:\\c" } })).toBeNull();
	});
});
