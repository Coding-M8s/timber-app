import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createCommitHistory } from "../src/bun/commit-history";
import { createFileChanges } from "../src/bun/file-changes";
import { withinDiffImageCap } from "../src/bun/phone-handlers";
import { steadyResult } from "../src/phone/diff-same";
import { type DiffImageResult, type DiffImageSide, diffImageOf, diffImageSides } from "../src/shared/diff-images";
import { type ChangeArea, type Comparison, type FileChange, type FileDiffResult, unstagedOver } from "../src/shared/file-changes";
import { MAX_IMAGE_BYTES } from "../src/shared/image-files";
import type { Repository, SavedBase } from "../src/shared/model";
import { readFileImageParams } from "../src/shared/phone/changes-params";
import { MAX_PHONE_IMAGE_BYTES } from "../src/shared/phone/files-params";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { readAnswer } from "../src/shared/worktree-files";
import { windows } from "./support/runtime";
import { fingerprint, git } from "./support/timber";

/** The opening bytes of a PNG, which are all that say it is one, then what tells one picture from another. */
const picture = (name: string) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), Buffer.from(name)]);
/** A picture long enough for Git to still pair it as a rename once a little of it changed. */
const long = (end: string) => Buffer.concat([picture("long"), Buffer.from(Array.from({ length: 4000 }, (_, index) => `row ${index}\n`).join("")), Buffer.from(end)]);

const SVG = `<svg xmlns="http://www.w3.org/2000/svg"></svg>`;

describe("the sides and answers of a diff's picture", () => {
	test("an added file has the new side, a deleted one the old side, a conflict none, and any other change both", () => {
		expect((["added", "untracked"] as const).map(diffImageSides)).toEqual([["after"], ["after"]]);
		expect(diffImageSides("deleted")).toEqual(["before"]);
		expect(diffImageSides("conflicted")).toEqual([]);
		expect((["modified", "renamed", "copied", "type-changed"] as const).map(diffImageSides)).toEqual(Array(4).fill(["before", "after"]));
	});

	test("only a picture's bytes are passed on: text, SVG, and other binaries answer that they are none", () => {
		for (const bytes of [Buffer.from("secret\n"), Buffer.from(SVG), Buffer.from([0, 1, 2])]) {
			expect(diffImageOf(readAnswer("a.png", bytes, bytes.length))).toEqual({ outcome: "not-image" });
		}
	});

	test("a binary file is not put together with its unstaged edits", () => {
		const file = (area: ChangeArea, added: number | null): FileChange => ({ area, kind: "modified", path: "a", previousPath: null, added, removed: added, version: "" });
		expect(unstagedOver(file("staged", 1), [file("unstaged", 1)])).not.toBeNull();
		expect(unstagedOver(file("staged", null), [file("unstaged", 1)])).toBeNull();
		expect(unstagedOver(file("staged", 1), [file("unstaged", null)])).toBeNull();
	});
});

describe("a diff's pictures on a phone (issue 1528)", () => {
	const sized = (bytes: number): DiffImageResult => ({ outcome: "image", type: "png", bytes, data: "AAAA" });

	test("a picture between the phone's limit and the window's comes without its bytes", () => {
		expect(withinDiffImageCap(sized(MAX_PHONE_IMAGE_BYTES))).toEqual(sized(MAX_PHONE_IMAGE_BYTES));
		expect(withinDiffImageCap(sized(MAX_PHONE_IMAGE_BYTES + 1))).toEqual({ outcome: "image", type: "png", bytes: MAX_PHONE_IMAGE_BYTES + 1, data: null });
		expect(withinDiffImageCap({ outcome: "not-image" })).toEqual({ outcome: "not-image" });
	});

	test("the request is the diff's and a side, and nothing else is taken", () => {
		const file = { area: "unstaged", path: "a.png", previousPath: null };
		const request = { repository: "/r", worktree: "/w", compare: "uncommitted", file, side: "before" };
		expect(readFileImageParams({ ...request, revision: "HEAD~3", withUnstaged: true })).toEqual(request as never);
		expect(() => readFileImageParams({ ...request, side: "HEAD" })).toThrow("side");
		expect(() => readFileImageParams({ ...request, compare: "HEAD~3" })).toThrow();
		expect(() => readFileImageParams({ ...request, file: { ...file, area: "base" } })).toThrow("area");
	});

	test("a commit's picture is asked for with the commit's diff and a side, and nothing else is taken", () => {
		const request = { repository: "/r", worktree: "/w", commit: "a".repeat(40), file: { kind: "modified", path: "a.png", previousPath: null }, side: "after" };
		const asked = (params: unknown) => PHONE_METHODS.readCommitImage.params(params);
		expect(asked(request)).toEqual({ ok: true, value: request as never });
		expect(asked({ ...request, revision: "HEAD" })).toMatchObject({ ok: false, reason: expect.stringContaining("revision") });
		expect(asked({ ...request, commit: "HEAD" })).toMatchObject({ ok: false, reason: expect.stringContaining("commit") });
		expect(asked({ ...request, side: "both" })).toMatchObject({ ok: false, reason: expect.stringContaining("side") });
	});

	test("a binary file's diff read again with a new version is a new answer, so its picture is read again", () => {
		const answer = (version: string): FileDiffResult => ({ outcome: "read", file: { area: "unstaged", kind: "modified", path: "a.png", previousPath: null, added: null, removed: null, version }, diff: { kind: "binary" } });
		const first = answer("1");
		expect(steadyResult(first, answer("1"))).toBe(first);
		const rewritten = answer("2");
		expect(steadyResult(first, rewritten)).toBe(rewritten);
	});
});

// The tree has a link in place of a picture.
describe.skipIf(windows)("reading a diff's pictures from a real repository", () => {
	let root: string;
	let repository: string;
	let empty: string;
	let base: string;
	const commits: Record<"first" | "changes" | "merge", string> = { first: "", changes: "", merge: "" };
	let savedBase: SavedBase | null = null;

	const write = (folder: string, path: string, bytes: Buffer | string) => {
		mkdirSync(dirname(join(folder, path)), { recursive: true });
		writeFileSync(join(folder, path), bytes);
	};
	const commitAll = (message: string): string => {
		git(repository, "add", "--all");
		git(repository, "commit", "-m", message);
		return git(repository, "rev-parse", "HEAD").trim();
	};

	const listed = (): Repository => ({
		path: repository, name: "pictures", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [repository, empty].map(path => ({
			id: path, path, canonicalPath: path, branch: "main", head: null, primary: path === repository, detached: false, locked: false, prunable: false,
			pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: path === repository ? savedBase : null, issue: null, sync: null, baseCounts: null,
		})),
	});
	const findRepository = async (path: string) => path === repository ? listed() : null;
	const changes = () => createFileChanges({ findRepository });
	const history = () => createCommitHistory({ findRepository });

	/** The bytes an answer holds, as text, or its outcome. */
	const told = (result: DiffImageResult) => result.outcome === "image"
		? result.data === null ? `too large, ${result.bytes}` : Buffer.from(result.data, "base64").subarray(9).toString().slice(-40)
		: result.outcome;

	/** Both sides of a file as the list has it now. */
	async function sides(area: ChangeArea, path: string, compare: Comparison = "uncommitted", worktree = repository): Promise<[string, string]> {
		const list = await changes().read({ repository, worktree, compare });
		if (list.outcome !== "read") throw new Error(list.message);
		const file = list.files.find(each => each.area === area && each.path === path);
		if (!file) throw new Error(`${area} ${path} is not listed: ${list.files.map(each => `${each.area} ${each.path}`).join(", ")}`);
		const read = async (side: DiffImageSide) => told(await changes().image({ repository, worktree, compare, file: { area, path, previousPath: file.previousPath }, side }));
		return [await read("before"), await read("after")];
	}

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-pictures-")));
		repository = join(root, "pictures");
		empty = join(root, "orphan");
		git(root, "init", "--initial-branch=main", repository);
		for (const name of ["edited", "gone", "staged", "both", "back", "linked"]) write(repository, `${name}.png`, picture(`${name} committed`));
		write(repository, "old.png", long("committed"));
		write(repository, "keep.png", picture("kept, never changed"));
		write(repository, "data.bin", Buffer.from([0, 1, 2]));
		commits.first = commitAll("Pictures");
		git(repository, "switch", "-c", "side");
		write(repository, "merged.png", picture("merged from the side"));
		commitAll("On the side");
		git(repository, "switch", "main");
		write(repository, "edited.png", picture("edited in a commit"));
		write(repository, "added.png", picture("added in a commit"));
		unlinkSync(join(repository, "gone.png"));
		git(repository, "mv", "old.png", "moved.png");
		write(repository, "moved.png", long("moved in a commit"));
		commits.changes = commitAll("Change the pictures");
		git(repository, "merge", "--no-ff", "-m", "Merge", "side");
		commits.merge = git(repository, "rev-parse", "HEAD").trim();
		base = commits.first;
		savedBase = { kind: "commit", commit: base };
		git(repository, "worktree", "add", "--orphan", "-b", "orphan", empty);
		write(empty, "first.png", picture("before any commit"));
		git(empty, "add", "first.png");

		write(repository, "staged.png", picture("staged in the index"));
		write(repository, "both.png", picture("both in the index"));
		write(repository, "back.png", picture("back in the index"));
		git(repository, "add", "staged.png", "both.png", "back.png");
		write(repository, "both.png", picture("both on disk"));
		write(repository, "back.png", picture("back committed"));
		write(repository, "edited.png", picture("edited on disk"));
		unlinkSync(join(repository, "added.png"));
		write(repository, "new.png", picture("new on disk"));
		write(repository, "drawing.svg", SVG);
		write(repository, "data.bin", Buffer.from([0, 3, 4]));
		write(repository, "huge.png", Buffer.concat([picture("huge"), Buffer.alloc(MAX_IMAGE_BYTES)]));
		unlinkSync(join(repository, "linked.png"));
		symlinkSync("keep.png", join(repository, "linked.png"));
		git(repository, "mv", "moved.png", "renamed.png");
		write(repository, "renamed.png", long("renamed in the index"));
		git(repository, "add", "renamed.png");
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("an unstaged change compares the index with the disk", async () => {
		expect(await sides("unstaged", "edited.png")).toEqual(["edited in a commit", "edited on disk"]);
		expect(await sides("unstaged", "added.png")).toEqual(["added in a commit", "absent"]);
		expect(await sides("untracked", "new.png")).toEqual(["absent", "new on disk"]);
	});

	test("a staged change compares the last commit with the index, whatever is on disk", async () => {
		expect(await sides("staged", "staged.png")).toEqual(["staged committed", "staged in the index"]);
		expect(await sides("staged", "both.png")).toEqual(["both committed", "both in the index"]);
		expect(await sides("unstaged", "both.png")).toEqual(["both in the index", "both on disk"]);
		// The disk is back to the last commit: the staged diff is still there to see.
		expect(await sides("staged", "back.png")).toEqual(["back committed", "back in the index"]);
		const list = await changes().read({ repository, worktree: repository, compare: "uncommitted" });
		const both = list.outcome === "read" ? list.files.find(file => file.area === "staged" && file.path === "back.png")! : null;
		const diff = await changes().diff({ repository, worktree: repository, compare: "uncommitted", file: both!, withUnstaged: true });
		expect(diff).toMatchObject({ outcome: "read", diff: { kind: "binary" } });
		const renamed = await sides("staged", "renamed.png");
		expect(renamed.map(each => each.slice(-20))).toEqual([expect.stringContaining("moved in a commit"), expect.stringContaining("renamed in the index")]);
	});

	test("a change since the base compares the branch point with the disk", async () => {
		expect(await sides("base", "edited.png", "base")).toEqual(["edited committed", "edited on disk"]);
		expect(await sides("base", "gone.png", "base")).toEqual(["gone committed", "absent"]);
		expect(await sides("base", "merged.png", "base")).toEqual(["absent", "merged from the side"]);
		expect(await sides("untracked", "new.png", "base")).toEqual(["absent", "new on disk"]);
		// Renamed since the base: the old side is read at the name it had then.
		const [was, is] = await sides("base", "renamed.png", "base");
		expect(was).toEndWith("committed");
		expect(is).toEndWith("renamed in the index");
	});

	test("before the first commit a staged picture has only its new side", async () => {
		expect(await sides("staged", "first.png", "uncommitted", empty)).toEqual(["absent", "before any commit"]);
	});

	test("a picture over the limit comes without its bytes, and a link, an SVG, and another binary give no contents", async () => {
		expect(await sides("untracked", "huge.png")).toEqual(["absent", `too large, ${MAX_IMAGE_BYTES + picture("huge").length}`]);
		// The old side shows though the new one cannot.
		expect(await sides("unstaged", "linked.png")).toEqual(["linked committed", "failed"]);
		expect(await sides("untracked", "drawing.svg")).toEqual(["absent", "not-image"]);
		expect(await sides("unstaged", "data.bin")).toEqual(["not-image", "not-image"]);
	});

	test("a file that is not on the list, or a path out of the worktree, is not read", async () => {
		for (const path of ["keep.png", "../pictures/keep.png"]) {
			const result = await changes().image({ repository, worktree: repository, compare: "uncommitted", file: { area: "unstaged", path, previousPath: null }, side: "before" });
			expect(result.outcome).toBe("failed");
		}
	});

	test("a picture written over gets a new version, and reads as it is now", async () => {
		const version = async () => {
			const list = await changes().read({ repository, worktree: repository, compare: "uncommitted" });
			return list.outcome === "read" ? list.files.find(file => file.path === "new.png")!.version : "";
		};
		const before = await version();
		write(repository, "new.png", picture("new on disk, again"));
		expect(await version()).not.toBe(before);
		expect(await sides("untracked", "new.png")).toEqual(["absent", "new on disk, again"]);
		write(repository, "new.png", picture("new on disk"));
	});

	test("a commit's pictures are read against its first parent, and only of the files it changed", async () => {
		const read = async (commit: string, kind: "added" | "modified" | "deleted" | "renamed", path: string, previousPath: string | null = null) => {
			const one = async (side: DiffImageSide) => told(await history().image({ repository, worktree: repository, commit, file: { kind, path, previousPath }, side }));
			return [await one("before"), await one("after")];
		};
		expect(await read(commits.changes, "modified", "edited.png")).toEqual(["edited committed", "edited in a commit"]);
		expect(await read(commits.changes, "added", "added.png")).toEqual(["absent", "added in a commit"]);
		expect(await read(commits.changes, "deleted", "gone.png")).toEqual(["gone committed", "absent"]);
		const renamed = await read(commits.changes, "renamed", "moved.png", "old.png");
		expect(renamed[0]).toEndWith("committed");
		expect(renamed[1]).toEndWith("moved in a commit");
		// The first commit has no parent, and a merge is compared with its first.
		expect(await read(commits.first, "added", "edited.png")).toEqual(["absent", "edited committed"]);
		expect(await read(commits.merge, "added", "merged.png")).toEqual(["absent", "merged from the side"]);
		expect(await read(commits.changes, "modified", "keep.png")).toEqual(["failed", "failed"]);
		expect(await read(commits.changes, "modified", "gone.png")).toEqual(["failed", "failed"]);
		expect(await read("HEAD", "modified", "edited.png")).toEqual(["failed", "failed"]);
	});

	test("reading writes nothing: the files, the index, and the refs stay as they were", async () => {
		const before = fingerprint(repository);
		await sides("unstaged", "edited.png");
		await sides("staged", "both.png");
		await sides("base", "edited.png", "base");
		await history().image({ repository, worktree: repository, commit: commits.changes, file: { kind: "modified", path: "edited.png", previousPath: null }, side: "before" });
		expect(fingerprint(repository)).toBe(before);
	});
});
