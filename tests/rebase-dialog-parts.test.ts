import { describe, expect, test } from "bun:test";
import { rebaseFailureWords } from "../src/mainview/components/rebase-dialog-parts";
import {
	REBASE_FAILED_NOTE, REBASE_FAILED_TITLE, REBASE_NOT_RUN_TITLE, REBASE_REFUSED_NOTE, REBASE_REFUSED_TITLE, RESOLVE_BLOCKED, RESOLVE_NOTE_HINT, SEND_BLOCKED, SEND_NOTE_HINT, SEND_TO_AGENT, agentWay, rebaseResolveCommandFor, resolveChoice, resolveNoteBlocked,
} from "../src/mainview/rebase-format";
import { handoffSettingsRequest } from "../src/mainview/rebase-format";
import type { RebaseWorktreeRequest } from "../src/mainview/store/state";
import { handoffMismatch } from "../src/mainview/timber-settings-format";
import { timberEndedNote } from "../src/shared/terminal";
import type { TimberSettingsReadResult, TimberValues } from "../src/shared/timber-config";
import { RESOLVE_NOTE_LIMIT, rebaseResolveArguments, resolveNoteOf } from "../src/shared/timber-rebase";

describe("the words above a rebase's failure", () => {
	test("a refusal says nothing was changed", () => {
		expect(rebaseFailureWords("refused")).toEqual({ title: REBASE_REFUSED_TITLE, note: REBASE_REFUSED_NOTE });
	});

	test("a failure says what to look at", () => {
		expect(rebaseFailureWords("failed")).toEqual({ title: REBASE_FAILED_TITLE, note: REBASE_FAILED_NOTE });
	});

	test("a rebase that did not run has no note", () => {
		expect(rebaseFailureWords("not-run")).toEqual({ title: REBASE_NOT_RUN_TITLE, note: null });
	});

	test("before any failure the title is the failed one, with no note", () => {
		expect(rebaseFailureWords(null)).toEqual({ title: REBASE_FAILED_TITLE, note: null });
	});
});

describe("the command Resolve runs (issue 718)", () => {
	const WORKTREE = "/work/my repo-worktrees/feat";
	const HOSTILE = ["it's \"quoted\"", "$(rm -rf ~)", "`touch x`", "first line\nsecond line", "-x", "--base main", "a;b && c | d > e", "$HOME %PATH% ${x}", "\\ back\\slash"];

	test("a filled note is one argument, as typed, after --resolve, and the worktree comes after --", () => {
		for (const note of HOSTILE) expect(rebaseResolveArguments(WORKTREE, note)).toEqual(["rebase", "--resolve", `--resolve-note=${note}`, "--", WORKTREE]);
	});

	test("a blank or whitespace only note leaves --resolve-note out", () => {
		for (const text of ["", " ", "\n\t  \r\n"]) {
			expect(resolveNoteOf(text)).toBeNull();
			expect(rebaseResolveCommandFor(WORKTREE, text)).toBe("timber rebase --resolve -- '/work/my repo-worktrees/feat'");
		}
	});

	test("a note is passed as typed, spaces and all, and only a note Timber refuses is not", () => {
		expect(resolveNoteOf("  keep tests  ")).toBe("  keep tests  ");
		expect(resolveNoteOf(` ${"x".repeat(RESOLVE_NOTE_LIMIT)} `)).toBe(` ${"x".repeat(RESOLVE_NOTE_LIMIT)} `);
		expect(resolveNoteOf("x".repeat(RESOLVE_NOTE_LIMIT + 1))).toBeUndefined();
		expect(resolveNoteOf("a\0b")).toBeUndefined();
		expect(resolveNoteBlocked("x".repeat(RESOLVE_NOTE_LIMIT + 1))).toBe(RESOLVE_BLOCKED.note);
		expect(resolveNoteBlocked("fine")).toBeNull();
	});

	test("the command shown quotes a hostile note whole, so it reads as the one argument Timber gets", () => {
		expect(rebaseResolveCommandFor(WORKTREE, "it's $(x)")).toBe("timber rebase --resolve '--resolve-note=it'\\''s $(x)' -- '/work/my repo-worktrees/feat'");
		expect(rebaseResolveCommandFor("/w", "Keep tests")).toBe("timber rebase --resolve '--resolve-note=Keep tests' -- /w");
	});
});

describe("the ways on with an agent (issue 1181)", () => {
	const settings = (agent: unknown): TimberSettingsReadResult => ({
		outcome: "read", command: "timber __app-config read",
		settings: { scope: "repository", path: "/r/.timber.toml", exists: true, tracked: false, revision: null, values: {}, effective: { agent } as TimberValues, credentials: {} as never },
	});
	const HANDOFF = settings({ command: "claude", resolve_handoff: "claude" });
	const shown = (ready: boolean, read: TimberSettingsReadResult | null, note = "") => agentWay(resolveChoice(ready, read), "/w", note);
	const buttons = (way: ReturnType<typeof agentWay>) => way.actions.map(({ label, blocked }) => [label, blocked]);

	test("with a handoff, Resolve then Send, each with the command it runs first, and a note for both", () => {
		const way = shown(true, HANDOFF, "Keep tests");
		expect(buttons(way)).toEqual([["Resolve with Claude Code", null], [SEND_TO_AGENT, null]]);
		expect(way.actions.map(action => action.command)).toEqual(["timber rebase --resolve '--resolve-note=Keep tests' -- /w", "timber backup create --paused-rebase --result-file <temporary file> -- /w"]);
		expect(way.actions[0]!.commandLabel).toBe("Resolve with Claude Code runs:");
		expect(way).toMatchObject({ why: null, hint: RESOLVE_NOTE_HINT });
	});

	test("with none, only Send, with why", () => {
		const way = shown(true, settings({ command: "claude" }));
		expect(buttons(way)).toEqual([[SEND_TO_AGENT, null]]);
		expect(way).toMatchObject({ why: "no-handoff", hint: SEND_NOTE_HINT });
		expect(shown(true, settings(undefined)).why).toBe("no-agent");
	});

	test("a note over Timber's limit blocks only Resolve", () => {
		const long = "x".repeat(RESOLVE_NOTE_LIMIT + 1);
		expect(shown(true, HANDOFF, long).actions.map(action => action.blocked)).toEqual([RESOLVE_BLOCKED.note, null]);
		expect(shown(true, settings({ command: "claude" }), long).actions.map(action => action.blocked)).toEqual([null]);
	});

	test("Timber not ready, or still reading, blocks both, whatever the note", () => {
		expect(shown(false, HANDOFF).actions.map(action => action.blocked)).toEqual([RESOLVE_BLOCKED.timber, SEND_BLOCKED.timber]);
		expect(shown(true, null, "x".repeat(RESOLVE_NOTE_LIMIT + 1)).actions.map(action => action.blocked)).toEqual([RESOLVE_BLOCKED.reading, RESOLVE_BLOCKED.reading]);
	});
});

describe("a handoff that does not match the coding assistant (issue 1004)", () => {
	test("another agent's handoff on a known agent names both, and the one to pick", () => {
		expect(handoffMismatch("claude", "codex")).toBe("The handoff is Codex, but the coding assistant is Claude Code. Timber hands these over the same way today, so this works; pick Claude so they match if that changes.");
		expect(handoffMismatch("/usr/local/bin/codex", "claude")).toBe("The handoff is Claude, but the coding assistant is Codex. Timber hands these over the same way today, so this works; pick Codex so they match if that changes.");
		expect(handoffMismatch("cursor-agent", "claude")).toBe("The handoff is Claude, but the coding assistant is Cursor CLI. Timber hands these over the same way today, so this works; pick Cursor so they match if that changes.");
	});

	test("Wrapper on a known agent says Timber passes no task on the command line", () => {
		expect(handoffMismatch("claude", "wrapper")).toBe("With the Wrapper handoff, Timber passes no task on the command line, so Claude Code may start with nothing to do. Pick Claude to match Claude Code.");
	});

	test("a match, a command the app does not know by name, an agent with no handoff of its own, or no handoff says nothing", () => {
		expect(handoffMismatch("claude", "claude")).toBeNull();
		expect(handoffMismatch("C:\\Tools\\codex.exe", "codex")).toBeNull();
		// The issue's own setup: a script that starts Claude Code under another name could be any wrapper.
		expect(handoffMismatch("claude-personal", "codex")).toBeNull();
		expect(handoffMismatch("/opt/bin/my-wrapper", "wrapper")).toBeNull();
		expect(handoffMismatch("gemini", "claude")).toBeNull();
		expect(handoffMismatch("claude", "")).toBeNull();
		expect(handoffMismatch("claude", "auto")).toBeNull();
		expect(handoffMismatch(undefined, "codex")).toBeNull();
		expect(handoffMismatch("claude", 7)).toBeNull();
	});

	test("the link opens Settings, Agents at the scope whose [agent] is in effect", () => {
		const back: RebaseWorktreeRequest = { kind: "rebase-worktree", repository: "/r", worktree: "w" };
		const read = (values: TimberValues): TimberSettingsReadResult => ({
			outcome: "read", command: "timber __app-config read",
			settings: { scope: "repository", path: "/r/.timber.toml", exists: true, tracked: false, revision: null, values, effective: values, credentials: {} as never },
		});
		expect(handoffSettingsRequest(read({ agent: { command: "claude", args: [], enabled: true } }), "/r", back)).toEqual({ kind: "settings", section: "agents", repository: "/r", group: "rebase-conflicts-repository", back });
		expect(handoffSettingsRequest(read({}), "/r", back)).toEqual({ kind: "settings", section: "agents", repository: "/r", group: "rebase-conflicts", back });
		expect(handoffSettingsRequest(null, "/r", back)).toEqual({ kind: "settings", section: "agents", repository: "/r", group: "rebase-conflicts", back });
	});
});

describe("what the Resolve session says in its terminal (issue 1004)", () => {
	test("at the end, how Timber ended after a reset of the input modes its agent may have left on, pointing to its message only when it failed", () => {
		const failed = timberEndedNote({ exitCode: 1, signal: null });
		expect(failed.startsWith("\x1b[?1000l")).toBe(true);
		// The alternate screen stays as it is: an agent that died on it had Timber print its message there.
		expect(failed).not.toContain("\x1b[?1047l");
		expect(failed).toEndWith("\r\n\x1b[2mTimber exited with code 1. Its message is above.\x1b[0m\r\n");
		expect(timberEndedNote({ exitCode: 0, signal: null })).toEndWith("Timber exited with code 0.\x1b[0m\r\n");
		expect(timberEndedNote({ exitCode: null, signal: "SIGKILL" })).toEndWith("Timber was stopped by SIGKILL.\x1b[0m\r\n");
	});
});
