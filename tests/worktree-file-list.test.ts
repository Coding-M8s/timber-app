import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorktreeFileList } from "../src/bun/worktree-file-list";
import type { Repository } from "../src/shared/model";
import { MAX_QUICK_OPEN_FILES, type WorktreeFilesResult, listedFiles, pathsOfListing, trackedOfStage } from "../src/shared/worktree-file-list";
import { windows } from "./support/runtime";
import { fingerprint, git } from "./support/timber";

/**
 * Listing every file of a worktree for quick open: the pure rules, and the
 * main process's side over a real repository, which must leave files,
 * refs, worktrees, status, and the index as they were.
 */

describe("the rules for a listing", () => {
	test("splits ls-files output on NUL, drops a piece cut short, a nested repository's folder, and a path that steps out", () => {
		expect(pathsOfListing("a.ts\0src/b c.ts\0-n\0nested/\0../out\0cut-sh")).toEqual(["a.ts", "src/b c.ts", "-n"]);
		expect(pathsOfListing("")).toEqual([]);
	});

	test("reads tracked paths from --stage output, without submodules, each once though conflicted", () => {
		const stage = [
			"100644 1111111111111111111111111111111111111111 0\tREADME.md",
			"160000 2222222222222222222222222222222222222222 0\tvendor/lib",
			"100644 3333333333333333333333333333333333333333 1\tsrc/clash.ts",
			"100644 4444444444444444444444444444444444444444 2\tsrc/clash.ts",
			"100644 5555555555555555555555555555555555555555 3\tsrc/clash.ts",
			"120000 6666666666666666666666666666666666666666 0\tlink",
		].map(line => `${line}\0`).join("");
		expect(trackedOfStage(stage)).toEqual(["README.md", "src/clash.ts", "link"]);
	});

	test("lists the files Git does not ignore first, each once, sorted, then the ignored ones", () => {
		expect(listedFiles(["src/b.ts", "a.ts", "a.ts"], ["node_modules/x.js", "a.ts"], false)).toEqual({
			files: [{ path: "a.ts", ignored: false }, { path: "src/b.ts", ignored: false }, { path: "node_modules/x.js", ignored: true }],
			complete: true,
		});
	});

	test("lists at most MAX_QUICK_OPEN_FILES, the ignored ones left out first, and says it is not complete", () => {
		const kept = Array.from({ length: MAX_QUICK_OPEN_FILES - 1 }, (_, index) => `src/${String(index).padStart(6, "0")}.ts`);
		const { files, complete } = listedFiles(kept, ["node_modules/a.js", "node_modules/b.js"], false);
		expect(files.length).toBe(MAX_QUICK_OPEN_FILES);
		expect(files.at(-1)).toEqual({ path: "node_modules/a.js", ignored: true });
		expect(complete).toBe(false);
		expect(listedFiles(["a"], [], true).complete).toBe(false);
	});
});

let root: string;
let primary: string;
let linked: string;

const listedRepository = (paths: string[]): Repository => ({
	path: primary, name: "sample", available: true, failure: null,
	setup: "repository",
	fallbackBase: null,
	worktrees: paths.map(path => ({
		id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	})),
});

const fileList = () => createWorktreeFileList({ findRepository: async path => path === primary ? listedRepository([primary, linked]) : null });
const list = (ignored: boolean, worktree = linked): Promise<WorktreeFilesResult> => fileList().list({ repository: primary, worktree, ignored });
const paths = (result: WorktreeFilesResult) => result.outcome === "listed" ? result.files.map(file => `${file.path}${file.ignored ? " (ignored)" : ""}`) : result;

// The tree has a link, which Windows makes only with extra rights.
describe.skipIf(windows)("listing a worktree's files from a real repository", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-file-list-")));
		primary = join(root, "sample");
		linked = join(root, "sample-worktrees", "feat x");
		git(root, "init", "--initial-branch=main", primary);
		mkdirSync(join(primary, "src"));
		writeFileSync(join(primary, ".gitignore"), "node_modules/\n*.log\n");
		writeFileSync(join(primary, "src", "app.ts"), "export {};\n");
		writeFileSync(join(primary, "src", "gone.ts"), "export {};\n");
		writeFileSync(join(primary, "src", "kept.log"), "tracked though ignored\n");
		writeFileSync(join(primary, "README.md"), "hello\n");
		git(primary, "add", "--all");
		git(primary, "add", "--force", "src/kept.log");
		git(primary, "commit", "-m", "Files");
		git(primary, "worktree", "add", "-b", "feat/x", linked);

		// What an agent leaves behind: untracked files, a deleted one, ignored output, a nested repository, and a link.
		writeFileSync(join(linked, "notes one.txt"), "untracked\n");
		writeFileSync(join(linked, "-n"), "a name like an option\n");
		unlinkSync(join(linked, "src", "gone.ts"));
		mkdirSync(join(linked, "node_modules", "left-pad"), { recursive: true });
		writeFileSync(join(linked, "node_modules", "left-pad", "index.js"), "module.exports = 1;\n");
		writeFileSync(join(linked, "src", "debug.log"), "noise\n");
		git(linked, "init", "--initial-branch=main", "nested");
		writeFileSync(join(linked, "nested", "inner.ts"), "export {};\n");
		symlinkSync("src", join(linked, "src-link"));
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("lists tracked files still there and untracked ones, without ignored, deleted, or nested repository files", async () => {
		expect(paths(await list(false))).toEqual(["-n", ".gitignore", "README.md", "notes one.txt", "src-link", "src/app.ts", "src/kept.log"]);
	});

	test("lists ignored files after the others when asked, marked, and a tracked file matching a pattern is not ignored", async () => {
		expect(paths(await list(true))).toEqual([
			"-n", ".gitignore", "README.md", "notes one.txt", "src-link", "src/app.ts", "src/kept.log",
			"node_modules/left-pad/index.js (ignored)", "src/debug.log (ignored)",
		]);
		const result = await list(true);
		expect(result.outcome === "listed" && result.complete).toBe(true);
	});

	test("lists the primary checkout too", async () => {
		expect(paths(await list(false, primary))).toEqual([".gitignore", "README.md", "src/app.ts", "src/gone.ts", "src/kept.log"]);
	});

	test("refuses a worktree Timber does not list, and a repository not in the app's list", async () => {
		expect((await list(false, join(root, "elsewhere"))).outcome).toBe("not-listed");
		const other = await createWorktreeFileList({ findRepository: async () => null }).list({ repository: join(root, "none"), worktree: linked, ignored: false });
		expect(other.outcome).toBe("not-listed");
	});

	test("says why when Git cannot run", async () => {
		const result = await createWorktreeFileList({ findRepository: async () => listedRepository([primary, linked]), git: join(root, "no-git-here") }).list({ repository: primary, worktree: linked, ignored: false });
		expect(result.outcome).toBe("failed");
		expect(result.outcome === "failed" && result.message).toEndWith("The files were not listed.");
	});

	test("leaves files, refs, worktrees, status, and the index as they were", async () => {
		const before = [fingerprint(linked), fingerprint(primary)];
		await list(false);
		await list(true);
		await list(true, primary);
		expect([fingerprint(linked), fingerprint(primary)]).toEqual(before);
	});
});
