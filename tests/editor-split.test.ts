import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { earlyExitResult, openTarget } from "../src/bun/editor";

const worktree = mkdtempSync(join(tmpdir(), "timber-editor-split-"));
writeFileSync(join(worktree, "README.md"), "hello\n");
afterAll(() => rmSync(worktree, { recursive: true, force: true }));

describe("the parts of opening an editor", () => {
	test("the target is the worktree, or a file in it that is there", () => {
		expect(openTarget({ repository: worktree, worktree })).toEqual({ ok: true, path: worktree });
		expect(openTarget({ repository: worktree, worktree, file: "README.md" })).toEqual({ ok: true, path: join(worktree, "README.md") });
	});

	test("a missing file, or one outside the worktree, starts no editor", () => {
		expect(openTarget({ repository: worktree, worktree, file: "gone.md" })).toEqual({ ok: false, result: { outcome: "failed", command: null, message: `There is no file at ${join(worktree, "gone.md")}. No editor was started.` } });
		const outside = openTarget({ repository: worktree, worktree, file: "../x" });
		expect(outside.ok).toBe(false);
		if (!outside.ok) expect(outside.result).toMatchObject({ outcome: "failed", command: null, message: expect.stringMatching(/ No editor was started\.$/) });
	});

	test("an editor still running, or that handed over with 0, opened", () => {
		expect(earlyExitResult(null, "zed /w")).toEqual({ outcome: "opened", command: "zed /w" });
		expect(earlyExitResult({ code: 0, signal: null }, "zed /w")).toEqual({ outcome: "opened", command: "zed /w" });
	});

	test("an editor that stopped right away with an error failed", () => {
		expect(earlyExitResult({ code: 2, signal: null }, "zed /w")).toEqual({ outcome: "failed", command: "zed /w", message: "The editor exited with code 2 right after it started. Try the command in a terminal to see why." });
		expect(earlyExitResult({ code: null, signal: "SIGKILL" }, "zed /w")).toMatchObject({ message: "The editor was stopped by SIGKILL right after it started. Try the command in a terminal to see why." });
		expect(earlyExitResult({ code: null, signal: null }, "zed /w")).toMatchObject({ message: "The editor was stopped by a signal right after it started. Try the command in a terminal to see why." });
	});
});
