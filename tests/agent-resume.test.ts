import { describe, expect, test } from "bun:test";
import { agentStartArguments, conversationMissingNote, resumableAgent } from "../src/shared/agent-resume";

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

	test("a subcommand or -- starts as typed, and so does a prompt to an agent whose subcommands are not known", () => {
		for (const args of [["mcp", "list"], ["plugins"], ["update"], ["kill", "x"], ["--", "fix it"], ["--model", "opus", "--", "fix it"]]) expect(resumableAgent("claude", args)).toBeNull();
		for (const args of [["fix the bug"], ["mcp", "list"], ["exec", "fix it"], ["--model", "o3", "--", "fix it"]]) expect(resumableAgent("codex", args)).toBeNull();
		// Qwen Code and Pi take a new id, but their subcommands were not checked: a leading word still starts them as typed.
		for (const program of ["qwen", "pi"]) expect(resumableAgent(program, ["fix it"])).toBeNull();
	});

	test("a prompt first leaves room for the id when the agent's subcommands are known (issue 1043)", () => {
		expect(resumableAgent("claude", ["/implement ABU-1162"])).toBe("claude");
		expect(resumableAgent("claude", ["fix it", "--model", "opus"])).toBe("claude");
		expect(resumableAgent("grok", ["fix it"])).toBe("grok");
		// An option that picks a conversation still wins, wherever it is.
		expect(resumableAgent("claude", ["fix it", "-p"])).toBeNull();
		expect(resumableAgent("claude", ["fix it", "--resume", "x"])).toBeNull();
		// Words are matched whole: a prompt that starts like a subcommand is a prompt.
		expect(resumableAgent("claude", ["mcp list"])).toBe("claude");
		expect(agentStartArguments("claude", ["/implement ABU-1162"], { fresh: ID })).toEqual(["--session-id", ID, "/implement ABU-1162"]);
	});

	test("going back to a conversation leaves out the prompt it started with, which was sent already", () => {
		expect(agentStartArguments("claude", ["/implement ABU-1162"], { resume: ID })).toEqual(["--resume", ID]);
		expect(agentStartArguments("claude", ["fix", "it", "--model", "opus"], { resume: ID })).toEqual(["--resume", ID, "--model", "opus"]);
		expect(agentStartArguments("grok", ["fix it"], { resume: ID })).toEqual(["--resume", ID]);
		expect(agentStartArguments("claude", ["--model", "opus", "fix it"], { resume: ID })).toEqual(["--resume", ID, "--model", "opus", "fix it"]);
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
		for (const args of [["--always-approve", "-cs"], ["-wm"], ["sessions", "list"], ["disk-usage"], ["--", "fix it"]]) expect(resumableAgent("grok", args)).toBeNull();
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

	test("OpenCode and GitHub Copilot CLI start as typed: their ways back are not verified yet", () => {
		for (const executable of ["opencode", "copilot"]) expect(resumableAgent(executable, [])).toBeNull();
		for (const conversation of [{ resume: ID }, { fresh: ID }]) expect(agentStartArguments(resumableAgent("copilot", []), ["--yolo"], conversation)).toEqual(["--yolo"]);
	});

	test("gemini, no longer an agent of the registry (issue 1061), starts as typed, a custom command", () => {
		expect(resumableAgent("gemini", [])).toBeNull();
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
