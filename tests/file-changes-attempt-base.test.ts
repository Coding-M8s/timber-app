import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileChanges } from "../src/bun/file-changes";
import type { ArenaBase } from "../src/shared/arenas";
import type { Repository, SavedBase } from "../src/shared/model";
import { windows } from "./support/runtime";
import { git } from "./support/timber";

let root: string;
let primary: string;
let attempt: string;
let base: ArenaBase;

/** The repository as the app's list answers: Timber saves no base for an attempt's worktree. */
function listed(saved: SavedBase | null, primaryBase: SavedBase | null = null): Repository {
	const worktree = (path: string, branch: string, base: SavedBase | null) => ({
		id: path, path, canonicalPath: path, branch, head: null, primary: path === primary, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known" as const, modified: [], untracked: [] }, base, issue: null, sync: null, baseCounts: null,
	});
	return { path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [worktree(primary, "main", primaryBase), worktree(attempt, "arena/demo/codex-1", saved)] };
}

/** A reader whose arena answers `pinned` for `asked` calls it counts. */
function reader(saved: SavedBase | null, pinned: ArenaBase | null | "throws", asked: string[] = [], primaryBase: SavedBase | null = null) {
	return createFileChanges({
		findRepository: async path => path === primary ? listed(saved, primaryBase) : null,
		attemptBase: async (repository, worktree) => {
			asked.push(`${repository}|${worktree}`);
			if (pinned === "throws") throw new Error("Timber failed");
			return pinned;
		},
	});
}

// Not run on Windows yet: an untracked file's diff compares it with /dev/null, as in ./file-changes.test.ts.
describe.skipIf(windows)("an arena attempt compared with its arena's base (issue 920)", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-attempt-base-")));
		primary = join(root, "sample");
		attempt = join(root, "sample-worktrees", "arena-demo-codex-1");
		git(root, "init", "--initial-branch=main", primary);
		writeFileSync(join(primary, "keep.txt"), "one\ntwo\n");
		git(primary, "add", "--all");
		git(primary, "commit", "-m", "Start");
		base = { ref: "refs/heads/main", commit: git(primary, "rev-parse", "main").trim() };
		git(primary, "worktree", "add", "-b", "arena/demo/codex-1", attempt, "main");
		writeFileSync(join(attempt, "keep.txt"), "one\nTWO\n");
		writeFileSync(join(attempt, "added.txt"), "added\n");
		git(attempt, "add", "--all");
		git(attempt, "commit", "-m", "Attempt");
		writeFileSync(join(attempt, "loose.txt"), "loose\n");
	});

	afterAll(() => rmSync(root, { recursive: true, force: true }));

	const place = () => ({ repository: primary, worktree: attempt });

	test("lists what the attempt's commits changed since the pinned base, and names that base", async () => {
		const answer = await reader({ kind: "unassigned" }, base).read({ ...place(), compare: "base" });
		if (answer.outcome !== "read") throw new Error(answer.message);
		expect(answer.compared).toBe("base");
		expect(answer.base).toEqual({ usable: true, ref: base.commit, name: base.commit.slice(0, 7), commit: base.commit });
		expect(answer.files.map(file => file.path).sort()).toEqual(["added.txt", "keep.txt", "loose.txt"]);
	});

	test("shows the diff of a committed file against that base, from the same base", async () => {
		const changes = reader(null, base);
		const list = await changes.read({ ...place(), compare: "base" });
		if (list.outcome !== "read") throw new Error(list.message);
		const file = list.files.find(candidate => candidate.path === "keep.txt")!;
		const diff = await changes.diff({ ...place(), compare: "base", file: { area: file.area, path: file.path, previousPath: file.previousPath } });
		if (diff.outcome !== "read" || diff.diff.kind !== "text") throw new Error("no text diff");
		const lines = diff.diff.sections.flatMap(section => section.hunks.flatMap(hunk => hunk.lines.map(line => `${line.kind}:${line.text}`)));
		expect(lines).toContain("added:TWO");
		expect(lines).toContain("removed:two");
	});

	test("asks only for the attempt's own folder, and an uncommitted comparison still reads", async () => {
		const asked: string[] = [];
		const answer = await reader({ kind: "unassigned" }, base, asked).read({ ...place(), compare: "uncommitted" });
		if (answer.outcome !== "read") throw new Error(answer.message);
		expect(answer.compared).toBe("uncommitted");
		expect(answer.base.usable).toBe(true);
		expect(asked).toEqual([`${primary}|${attempt}`]);
		expect(answer.files.map(file => file.path)).toEqual(["loose.txt"]);
	});

	test("never replaces a base Timber saved, one it could not use, or the primary checkout's", async () => {
		const asked: string[] = [];
		const saved = await reader({ kind: "assigned", ref: "refs/heads/main" }, base, asked).read({ ...place(), compare: "base" });
		if (saved.outcome !== "read") throw new Error(saved.message);
		expect(saved.base).toMatchObject({ usable: true, ref: "refs/heads/main", name: "main" });
		const invalid = await reader({ kind: "invalid", reason: "malformed" } as SavedBase, base, asked).read({ ...place(), compare: "base" });
		if (invalid.outcome !== "read") throw new Error(invalid.message);
		expect(invalid.base.usable).toBe(false);
		const root = await reader(null, base, asked).read({ repository: primary, worktree: primary, compare: "base" });
		if (root.outcome !== "read") throw new Error(root.message);
		expect(root.base.usable).toBe(false);
		expect(root.compared).toBe("uncommitted");
		expect(asked).toEqual([]);
	});

	test("falls back to the uncommitted comparison when the arena names no base, or fails", async () => {
		for (const pinned of [null, "throws"] as const) {
			const answer = await reader({ kind: "unassigned" }, pinned).read({ ...place(), compare: "base" });
			if (answer.outcome !== "read") throw new Error(answer.message);
			expect(answer.compared).toBe("uncommitted");
			expect(answer.base).toEqual({ usable: false, reason: "Timber has no base saved for this worktree." });
		}
	});

	test("a pinned commit that is no longer in the repository gives a reason, not a guess", async () => {
		const missing = { ref: "refs/heads/main", commit: "1".repeat(40) };
		const answer = await reader({ kind: "unassigned" }, missing).read({ ...place(), compare: "base" });
		if (answer.outcome !== "read") throw new Error(answer.message);
		expect(answer.base.usable).toBe(false);
		expect(answer.compared).toBe("uncommitted");
	});

	test("leaves the files and refs as they were", async () => {
		const before = git(attempt, "status", "--porcelain=v2", "--branch") + git(primary, "for-each-ref");
		await reader({ kind: "unassigned" }, base).read({ ...place(), compare: "base" });
		expect(git(attempt, "status", "--porcelain=v2", "--branch") + git(primary, "for-each-ref")).toBe(before);
	});
});
