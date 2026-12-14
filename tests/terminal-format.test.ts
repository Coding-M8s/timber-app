import { describe, expect, test } from "bun:test";
import { chipBrand, chipStatusParts, describeSessionChip, typedAgentName, macSessionKey, markedStateWords, otherSessionKey, pendingPromptWords } from "../src/mainview/terminal-format";
import type { ChordKeys } from "../src/shared/shortcuts";
import type { EndedAgent, TerminalSession } from "../src/shared/terminal";

const key = (pressed: string, mods: Partial<ChordKeys> = {}): ChordKeys => ({ type: "keydown", key: pressed, ctrlKey: false, shiftKey: false, metaKey: false, altKey: false, ...mods });
const status = (state: "idle" | "working" | "done" | "blocked" | "error", more: Partial<NonNullable<TerminalSession["status"]>> = {}) =>
	({ state, kind: null, progress: null, app: null, title: null, message: null, ...more });
const agent = (change: Partial<Pick<TerminalSession, "state" | "status" | "children" | "endedAgent" | "endedSetup">> = {}) =>
	({ kind: "agent" as const, state: { kind: "running" } as TerminalSession["state"], status: null as TerminalSession["status"], children: [], ...change });
const ended = (exitCode: number | null): EndedAgent => ({ name: "Codex", agent: "Codex", program: "codex", resumable: "codex", conversation: null, command: "codex", exitCode, signal: null }) as EndedAgent;
const exited = (exitCode: number): TerminalSession["state"] => ({ kind: "exited", exitCode, signal: null });

describe("macSessionKey", () => {
	test("Cmd+Shift with a bracket moves, in either shifted form", () => {
		expect(macSessionKey(key("[", { metaKey: true, shiftKey: true }))).toBe("previous");
		expect(macSessionKey(key("{", { metaKey: true, shiftKey: true }))).toBe("previous");
		expect(macSessionKey(key("]", { metaKey: true, shiftKey: true }))).toBe("next");
		expect(macSessionKey(key("}", { metaKey: true, shiftKey: true }))).toBe("next");
		expect(macSessionKey(key("x", { metaKey: true, shiftKey: true }))).toBeNull();
	});

	test("without Cmd and Shift, or with Ctrl, nothing moves", () => {
		expect(macSessionKey(key("[", { shiftKey: true }))).toBeNull();
		expect(macSessionKey(key("[", { metaKey: true }))).toBeNull();
		expect(macSessionKey(key("[", { metaKey: true, shiftKey: true, ctrlKey: true }))).toBeNull();
	});
});

describe("otherSessionKey", () => {
	test("Ctrl+PageUp and Ctrl+PageDown move", () => {
		expect(otherSessionKey(key("PageUp", { ctrlKey: true }))).toBe("previous");
		expect(otherSessionKey(key("PageDown", { ctrlKey: true }))).toBe("next");
		expect(otherSessionKey(key("Home", { ctrlKey: true }))).toBeNull();
	});

	test("without Ctrl, or with Shift or Meta, nothing moves", () => {
		expect(otherSessionKey(key("PageUp"))).toBeNull();
		expect(otherSessionKey(key("PageUp", { ctrlKey: true, shiftKey: true }))).toBeNull();
		expect(otherSessionKey(key("PageUp", { ctrlKey: true, metaKey: true }))).toBeNull();
	});
});

describe("pendingPromptWords", () => {
	test("a running agent waiting for its prompt or review says so", () => {
		expect(pendingPromptWords({ state: { kind: "running" }, prompt: { state: "pending" } })).toBe("Waiting to send the prompt");
		expect(pendingPromptWords({ state: { kind: "running" }, prompt: { state: "pending", what: "review" } })).toBe("Waiting to paste the review");
	});

	test("nothing while it waits on the person, once sent, without a prompt, or once ended", () => {
		expect(pendingPromptWords({ state: { kind: "running" }, prompt: { state: "pending" }, status: status("blocked") })).toBeNull();
		expect(pendingPromptWords({ state: { kind: "running" }, prompt: { state: "sent" } })).toBeNull();
		expect(pendingPromptWords({ state: { kind: "running" } })).toBeNull();
		expect(pendingPromptWords({ state: exited(0), prompt: { state: "pending" } })).toBeNull();
	});
});

describe("markedStateWords", () => {
	test("a plain terminal has no status mark, so no words here", () => {
		expect(markedStateWords({ ...agent(), kind: "terminal" })).toBeNull();
	});

	test("a crash names how it ended, the session's or its agent's", () => {
		expect(markedStateWords(agent({ state: exited(3) }))).toBe("Crashed. Exited with code 3");
		expect(markedStateWords({ ...agent({ endedAgent: ended(3) }), kind: "terminal" })).toBe("Crashed. Exited with code 3");
		expect(markedStateWords({ ...agent({ endedSetup: { command: "timber open --setup", exitCode: 1, signal: null } }), kind: "terminal" })).toBe("Crashed. Exited with code 1");
	});

	test("another status is said as the session's state", () => {
		expect(markedStateWords(agent({ status: status("blocked", { kind: "permission" }) }))).toBe("Needs you: approval");
	});
});

describe("chipStatusParts", () => {
	test("a running session with a mark says its status and message", () => {
		const blocked = agent({ status: status("blocked", { kind: "permission", message: "approve Write: src/a.ts" }) });
		expect(chipStatusParts(blocked.state, blocked, undefined, false)).toEqual(["Needs you: approval", "approve Write: src/a.ts"]);
	});

	test("a running agent that never reported says nothing more", () => {
		const quiet = agent();
		expect(chipStatusParts(quiet.state, quiet, undefined, false)).toEqual([]);
	});

	test("a shell that took over from an agent, with no report of its own, does not repeat the agent's end", () => {
		const shell = { ...agent({ endedAgent: ended(3) }), kind: "terminal" as const };
		expect(chipStatusParts(shell.state, shell, ended(3), false)).toEqual([]);
	});

	test("a crash says whether it was seen", () => {
		const crashed = agent({ state: exited(3) });
		expect(chipStatusParts(crashed.state, crashed, undefined, false)).toEqual(["Crashed. Exited with code 3"]);
		expect(chipStatusParts(crashed.state, crashed, undefined, true)).toEqual(["Crashed, seen. Exited with code 3"]);
	});

	test("an ended session without a mark says how it ended, and a running one without status nothing", () => {
		expect(chipStatusParts(exited(0), null, undefined, false)).toEqual(["Exited with code 0"]);
		expect(chipStatusParts({ kind: "running" }, null, undefined, false)).toEqual([]);
	});
});

describe("a Terminal chip with a typed agent", () => {
	const terminal = (more: Partial<TerminalSession> = {}) =>
		({ kind: "terminal" as const, name: "Terminal 2", shell: "/usr/bin/zsh", state: { kind: "running" } as TerminalSession["state"], status: null as TerminalSession["status"], typed: { program: "claude" as const, executable: "claude" }, ...more });

	test("shows the agent's mark and says which agent runs", () => {
		expect(chipBrand(terminal())).toBe("claude");
		expect(typedAgentName(terminal())).toBe("Claude Code");
		expect(describeSessionChip(terminal(), false)).toBe("Terminal, zsh, running Claude Code");
		expect(describeSessionChip(terminal(), true)).toBe("Terminal, zsh, running Claude Code. New output since you last looked");
	});

	test("a rename changes nothing about the mark or the words for the agent", () => {
		const renamed = terminal({ name: "scratch" });
		expect(chipBrand(renamed)).toBe("claude");
		expect(describeSessionChip(renamed, false)).toBe("Terminal, zsh, running Claude Code");
	});

	test("a plain terminal and an ended one have no mark and no agent", () => {
		const { typed: _none, ...plain } = terminal();
		expect(chipBrand(plain)).toBeNull();
		expect(typedAgentName(plain)).toBeNull();
		expect(describeSessionChip(plain, false)).toBe("Terminal, zsh");
		const over = terminal({ state: exited(0) });
		expect(chipBrand(over)).toBeNull();
		expect(typedAgentName(over)).toBeNull();
		expect(describeSessionChip(over, false)).toBe("Terminal, zsh. Exited with code 0");
	});
});
