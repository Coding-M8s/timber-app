import { describe, expect, test } from "bun:test";
import { rebaseFailureWords } from "../src/mainview/components/rebase-dialog-parts";
import {
	REBASE_FAILED_NOTE, REBASE_FAILED_TITLE, REBASE_NOT_RUN_TITLE, REBASE_REFUSED_NOTE, REBASE_REFUSED_TITLE, RESOLVE_BLOCKED, rebaseResolveCommandFor, resolveNoteBlocked,
} from "../src/mainview/rebase-format";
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
