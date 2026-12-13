import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileChanges } from "../src/bun/file-changes";
import type { ChangeArea, ChangedFileTextResult, Comparison } from "../src/shared/file-changes";
import type { Repository, SavedBase } from "../src/shared/model";
import { MAX_FILE_BYTES } from "../src/shared/worktree-files";
import { windows } from "./support/runtime";
import { fingerprint, git } from "./support/timber";

let root: string;
let primary: string;
let feat: string;
let outside: string;
let base: SavedBase | null;

/** The repository as the app's list would answer: the primary checkout and, unless `unlisted`, the linked worktree with its saved base. */
const listed = (unlisted = false): Repository => ({
	path: primary, name: "sample", available: true, failure: null,
	setup: "repository",
	fallbackBase: null,
	worktrees: [primary, ...(unlisted ? [] : [feat])].map(path => ({
		id: path, path, canonicalPath: path, branch: path === primary ? "main" : "feat", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known" as const, modified: [], untracked: [] }, base: path === feat ? base : null, issue: null, sync: null, baseCounts: null,
	})),
});

const changes = (unlisted = false) => createFileChanges({ findRepository: async path => (path === primary ? listed(unlisted) : null) });

async function ask(path: string, area: ChangeArea, compare: Comparison = "uncommitted", options: { unlisted?: boolean; worktree?: string } = {}): Promise<ChangedFileTextResult> {
	return changes(options.unlisted).readChangedFile({ repository: primary, worktree: options.worktree ?? feat, compare, file: { area, path, previousPath: null } });
}

const write = (name: string, text: string) => writeFileSync(join(feat, name), text);

describe.skipIf(windows)("reading the text of a changed file", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-changed-file-")));
		primary = join(root, "sample");
		feat = join(root, "sample-worktrees", "feat");
		outside = join(root, "outside.txt");
		base = { kind: "assigned", ref: "refs/heads/main" };
		writeFileSync(outside, "outside secret\n");
		git(root, "init", "--initial-branch=main", primary);
		const files: Record<string, string> = {
			"a.txt": "a1\na2\na3\n", "b.txt": "b1\nb2\n", "c.txt": "c1\nc2\n", "clean.txt": "clean\n", "gone.txt": "gone\n",
			"bin.dat": "plain\n", "big.txt": "small\n", "base.txt": "base1\nbase2\nbase3\n", ".gitignore": ".env\n",
		};
		for (const [name, text] of Object.entries(files)) writeFileSync(join(primary, name), text);
		symlinkSync("clean.txt", join(primary, "lnk-in"));
		symlinkSync("clean.txt", join(primary, "lnk-out"));
		git(primary, "add", "--all");
		git(primary, "commit", "-m", "Files");
		git(primary, "worktree", "add", "-b", "feat", feat);
		// A change committed on the branch, so it is listed only against the base.
		write("base.txt", "base1\nBASE2\nbase3\n");
		git(feat, "commit", "-am", "Branch change");

		write("a.txt", "a1\nA2\na3\n");
		write("b.txt", "b1\nB2\n");
		git(feat, "add", "b.txt");
		write("c.txt", "c1\nC2\n");
		git(feat, "add", "c.txt");
		write("c.txt", "c1\nC2\nC3\n");
		unlinkSync(join(feat, "gone.txt"));
		write("bin.dat", "\u0000\u0001binary");
		write("big.txt", "x".repeat(MAX_FILE_BYTES + 1));
		unlinkSync(join(feat, "lnk-in"));
		symlinkSync(".env", join(feat, "lnk-in"));
		unlinkSync(join(feat, "lnk-out"));
		symlinkSync(outside, join(feat, "lnk-out"));
		write("new.txt", "untracked\n");
		write(".env", "SECRET=1\n");
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("answers the text on disk of an unstaged, a staged, and a base-area file", async () => {
		expect(await ask("a.txt", "unstaged")).toEqual({ outcome: "read", text: "a1\nA2\na3\n" });
		expect(await ask("b.txt", "staged")).toEqual({ outcome: "read", text: "b1\nB2\n" });
		expect(await ask("base.txt", "base", "base")).toEqual({ outcome: "read", text: "base1\nBASE2\nbase3\n" });
		expect(await ask("a.txt", "base", "base")).toEqual({ outcome: "read", text: "a1\nA2\na3\n" });
	});

	test("a file is answered only in the comparison and area it is listed in", async () => {
		expect(await ask("a.txt", "unstaged", "base")).toMatchObject({ outcome: "unavailable" });
		expect(await ask("a.txt", "base", "uncommitted")).toMatchObject({ outcome: "unavailable" });
		expect(await ask("a.txt", "staged")).toMatchObject({ outcome: "unavailable" });
		expect(await ask("base.txt", "unstaged")).toMatchObject({ outcome: "unavailable" });
	});

	test("refuses an unchanged, an untracked, and a deleted file", async () => {
		expect(await ask("clean.txt", "unstaged")).toMatchObject({ outcome: "unavailable" });
		expect(await ask("new.txt", "untracked")).toMatchObject({ outcome: "unavailable" });
		expect(await ask("new.txt", "untracked", "base")).toMatchObject({ outcome: "unavailable" });
		expect(await ask("gone.txt", "unstaged")).toMatchObject({ outcome: "unavailable" });
	});

	test("refuses a staged file that also has unstaged edits, and answers the unstaged one", async () => {
		expect(await ask("c.txt", "staged")).toMatchObject({ outcome: "unavailable" });
		expect(await ask("c.txt", "unstaged")).toEqual({ outcome: "read", text: "c1\nC2\nC3\n" });
	});

	test("refuses an ignored file, a path out of the worktree, and an absolute path, with no text", async () => {
		for (const [path, area] of [[".env", "unstaged"], [".env", "untracked"], ["../outside.txt", "unstaged"], [outside, "unstaged"], ["a.txt/../../outside.txt", "unstaged"]] as const) {
			const answer = await ask(path, area);
			expect(answer.outcome).not.toBe("read");
			expect(JSON.stringify(answer)).not.toContain("secret");
			expect(JSON.stringify(answer)).not.toContain("SECRET");
		}
	});

	test("refuses a changed link, to a file outside the worktree or inside it", async () => {
		for (const path of ["lnk-out", "lnk-in"]) {
			const answer = await ask(path, "unstaged");
			expect(answer.outcome).toBe("unavailable");
			expect(JSON.stringify(answer)).not.toContain("secret");
			expect(JSON.stringify(answer)).not.toContain("SECRET");
		}
	});

	test("refuses a worktree Timber does not list", async () => {
		expect(await ask("a.txt", "unstaged", "uncommitted", { unlisted: true })).toMatchObject({ outcome: "not-listed" });
		expect(await ask("a.txt", "unstaged", "uncommitted", { worktree: join(root, "elsewhere") })).toMatchObject({ outcome: "not-listed" });
	});

	test("answers a binary file and one over the size limit as unavailable", async () => {
		expect(await ask("bin.dat", "unstaged")).toMatchObject({ outcome: "unavailable", message: expect.stringContaining("binary") });
		expect(await ask("big.txt", "unstaged")).toMatchObject({ outcome: "unavailable", message: expect.stringContaining("too large") });
	});

	test("answers a base-area file as unavailable when the base cannot be used", async () => {
		const saved = base;
		try {
			for (const unusable of [null, { kind: "unassigned" }, { kind: "assigned", ref: "refs/heads/missing" }] as Array<SavedBase | null>) {
				base = unusable;
				expect(await ask("base.txt", "base", "base")).toMatchObject({ outcome: "unavailable" });
				expect(await ask("a.txt", "base", "base")).toMatchObject({ outcome: "unavailable" });
				// The uncommitted comparison still answers.
				expect(await ask("a.txt", "unstaged")).toMatchObject({ outcome: "read" });
			}
		} finally {
			base = saved;
		}
	});

	test("changes no file, index, or ref", async () => {
		mkdirSync(join(feat, "d"), { recursive: true });
		const before = fingerprint(feat);
		for (const [path, area, compare] of [["a.txt", "unstaged", "uncommitted"], ["b.txt", "staged", "uncommitted"], ["base.txt", "base", "base"], ["lnk-in", "unstaged", "uncommitted"], ["big.txt", "unstaged", "uncommitted"], ["clean.txt", "unstaged", "uncommitted"]] as const) {
			await ask(path, area, compare);
		}
		expect(fingerprint(feat)).toBe(before);
		rmSync(join(feat, "d"), { recursive: true });
	});
});
