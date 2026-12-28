import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { subfolderIn, subfolderOf } from "../src/bun/worktree-subfolder";
import { isSubfolder, parseSavedSessions, serializeSavedSessions } from "../src/shared/saved-sessions";

/** Where in its worktree a typed agent ran, and whether that folder can be started in again (issue 953). Real folders. */

const CLAUDE = "0b6f1c1e-7a52-4f0e-9d53-2f1f6f0c7a11";
let root: string;
let worktree: string;

beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-subfolder-")));
	worktree = join(root, "work");
	mkdirSync(join(worktree, "packages", "app"), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("subfolderOf", () => {
	test("gives the worktree itself as empty, a folder inside it with slashes, and anything outside as null", () => {
		expect(subfolderOf(worktree, worktree)).toBe("");
		expect(subfolderOf(worktree, join(worktree, "packages", "app"))).toBe("packages/app");
		expect(subfolderOf(worktree, root)).toBeNull();
		expect(subfolderOf(worktree, `${worktree}-other`)).toBeNull();
		expect(subfolderOf(worktree, "/")).toBeNull();
	});

	test("follows links, so a link inside that leads outside is outside", () => {
		mkdirSync(join(root, "elsewhere"));
		symlinkSync(join(root, "elsewhere"), join(worktree, "out"), "junction");
		expect(subfolderOf(worktree, join(worktree, "out"))).toBeNull();
	});
});

describe("subfolderIn", () => {
	test("gives the full path of a folder still inside the worktree", () => {
		expect(subfolderIn(worktree, "packages/app")).toBe(join(worktree, "packages", "app"));
	});

	test("refuses one that is gone, a file, outside through a link, or not trusted", () => {
		writeFileSync(join(worktree, "file"), "");
		mkdirSync(join(root, "elsewhere"));
		symlinkSync(join(root, "elsewhere"), join(worktree, "out"), "junction");
		for (const subfolder of ["gone", "file", "out", "../work", "packages/../..", "/etc", ""]) expect(subfolderIn(worktree, subfolder)).toBeNull();
	});
});

describe("a saved typed agent's subfolder", () => {
	test("is read back as it was written", () => {
		const saved = { worktrees: { w: { shown: 0, sessions: [{ kind: "terminal" as const, typed: { program: "claude" as const, executable: "claude", conversation: CLAUDE, cwd: "packages/app" } }] } } };
		expect(parseSavedSessions(serializeSavedSessions(saved))).toEqual({ ok: true, saved });
	});

	test("one that cannot be trusted leaves the typed agent out, so the chip comes back as a shell", () => {
		for (const cwd of ["", "/abs", "../up", "a/../b", "a//b", "./a", "a\\b", "a\nb", 7]) {
			const read = parseSavedSessions(JSON.stringify({ version: 1, worktrees: { w: { shown: 0, sessions: [{ kind: "terminal", typed: { program: "claude", executable: "claude", conversation: CLAUDE, cwd } }] } } }));
			expect(read).toEqual({ ok: true, saved: { worktrees: { w: { shown: 0, sessions: [{ kind: "terminal" }] } } } });
		}
		expect(isSubfolder("a".repeat(5000))).toBe(false);
	});
});
