import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorktreeFiles } from "../src/bun/worktree-files";
import type { Repository } from "../src/shared/model";
import type { WorktreeFileCreateResult } from "../src/shared/new-file";
import { windows } from "./support/runtime";
import { git } from "./support/timber";

let root: string;
let primary: string;
let linked: string;
let outside: string;

const listed = (paths: string[]): Repository => ({
	path: primary, name: "sample", available: true, failure: null,
	setup: "repository",
	fallbackBase: null,
	worktrees: paths.map(path => ({
		id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	})),
});

const files = () => createWorktreeFiles({ findRepository: async path => path === primary ? listed([primary, linked]) : null });
const create = (path: string, worktree = linked): Promise<WorktreeFileCreateResult> => files().create({ repository: primary, worktree, path });
/** Every path below a folder, folders marked with a slash, `.git` left out. */
const everything = (folder: string, prefix = ""): string[] => readdirSync(folder, { withFileTypes: true })
	.filter(entry => entry.name !== ".git")
	.flatMap(entry => {
		const path = `${prefix}${entry.name}`;
		return entry.isDirectory() ? [`${path}/`, ...everything(join(folder, entry.name), `${path}/`)] : [path];
	})
	.sort();
/** What Git can see: the refs, the index, and HEAD of both checkouts. */
const gitState = () => [git(primary, "for-each-ref"), git(primary, "rev-parse", "HEAD"), git(linked, "rev-parse", "HEAD"), readFileSync(join(primary, ".git", "index")).toString("hex")];

// The tree has links, which Windows makes only with extra rights.
describe.skipIf(windows)("making a new file in a real repository", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-create-")));
		primary = join(root, "sample");
		linked = join(root, "sample-worktrees", "feat x");
		outside = join(root, "outside");
		mkdirSync(outside);
		git(root, "init", "--initial-branch=main", primary);
		mkdirSync(join(primary, "docs"));
		writeFileSync(join(primary, "docs", "plan.md"), "# Plan\n");
		writeFileSync(join(primary, "README.md"), "# Sample\n");
		git(primary, "add", "--all");
		git(primary, "commit", "-m", "Files");
		git(primary, "worktree", "add", "-b", "feat/x", linked);
		symlinkSync(outside, join(linked, "escape"));
		symlinkSync("docs", join(linked, "docs-link"));
		symlinkSync("nowhere.md", join(linked, "dangling.md"));
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("makes an empty file and the folders missing on the way, and nothing else; Git sees one new file", async () => {
		const refs = gitState();
		const before = everything(linked);
		const status = git(linked, "status", "--porcelain", "--untracked-files=all");
		expect(await create("src/util/new.ts")).toEqual({ outcome: "created", path: "src/util/new.ts" });
		expect(readFileSync(join(linked, "src", "util", "new.ts"), "utf8")).toBe("");
		expect(everything(linked)).toEqual([...before, "src/", "src/util/", "src/util/new.ts"].sort());
		expect(gitState()).toEqual(refs);
		expect(git(linked, "status", "--porcelain", "--untracked-files=all")).toBe(`${status}?? src/util/new.ts\n`);
		rmSync(join(linked, "src"), { recursive: true });
	});

	test("makes a file in a folder that is there, and through a link that stays inside", async () => {
		expect(await create("docs/next.md")).toEqual({ outcome: "created", path: "docs/next.md" });
		expect(await create("docs-link/linked.md")).toEqual({ outcome: "created", path: "docs-link/linked.md" });
		expect(statSync(join(linked, "docs", "linked.md")).size).toBe(0);
		rmSync(join(linked, "docs", "next.md"));
		rmSync(join(linked, "docs", "linked.md"));
	});

	test("never overwrites a file, a folder, or a link, and leaves what is there as it was", async () => {
		const before = everything(linked);
		expect(await create("README.md")).toEqual({ outcome: "exists", path: "README.md", message: "README.md is there already. Nothing was made." });
		expect(readFileSync(join(linked, "README.md"), "utf8")).toBe("# Sample\n");
		expect((await create("docs")).outcome).toBe("exists");
		expect((await create("dangling.md")).outcome).toBe("exists");
		expect(everything(linked)).toEqual(before);
	});

	test("refuses a link that leads out, a file on the way, Git's folder, and a bad name, changing nothing", async () => {
		const refs = gitState();
		const before = everything(linked);
		expect(await create("escape/new.md")).toEqual({ outcome: "outside", path: "escape/new.md", message: `escape leads outside this worktree, to ${outside}. Nothing was made.` });
		expect(await create("escape/deeper/new.md")).toMatchObject({ outcome: "outside" });
		expect(readdirSync(outside)).toEqual([]);
		expect(await create("README.md/inside.md")).toEqual({ outcome: "not-a-file", path: "README.md/inside.md", message: "README.md is a file, so nothing can go in it. Nothing was made." });
		expect(await create(".git/new")).toMatchObject({ outcome: "invalid", message: "Files inside .git are Git's own, so none is made there. Nothing was made." });
		expect(await create("../up.md")).toMatchObject({ outcome: "invalid" });
		expect(await create("a/con.txt")).toMatchObject({ outcome: "invalid" });
		expect(everything(linked)).toEqual(before);
		expect(gitState()).toEqual(refs);
	});

	test("refuses a link that leads into Git's own folder", async () => {
		symlinkSync(".git", join(primary, "git-link"));
		const refs = gitState();
		expect(await create("git-link/hooks/new", primary)).toEqual({ outcome: "outside", path: "git-link/hooks/new", message: "git-link leads into .git, which is Git's own. Nothing was made." });
		expect(readdirSync(join(primary, ".git", "hooks"))).not.toContain("new");
		expect(gitState()).toEqual(refs);
		rmSync(join(primary, "git-link"));
	});

	test("refuses a worktree Timber does not list", async () => {
		expect(await create("new.md", outside)).toMatchObject({ outcome: "not-listed" });
		expect(readdirSync(outside)).toEqual([]);
	});
});
