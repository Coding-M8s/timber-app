import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorktreeFiles } from "../src/bun/worktree-files";
import { MAX_IMAGE_BYTES } from "../src/shared/image-files";
import type { Repository } from "../src/shared/model";
import type { OutsideFileRequest, WorktreeFileRequest } from "../src/shared/worktree-files";
import { windows } from "./support/runtime";
import { fingerprint, git } from "./support/timber";

/**
 * Reading a picture for the File tab (`readImageFile`), over a real
 * temporary repository: by what the file holds, under every rule of the
 * text reads, and with nothing written.
 */

let root: string;
let primary: string;
let linked: string;
let outsideFolder: string;

/** The opening bytes of a PNG, which say it is one. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR42mPQb/z+HhmQ5ADF/A/lEZscsgAAAABJRU5ErkJggg==", "base64");
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><script>alert(1)</script></svg>\n`;

const listed = (): Repository => ({
	path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [primary, linked].map(path => ({
		id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	})),
});

const files = () => createWorktreeFiles({ findRepository: async path => path === primary ? listed() : null });
const inWorktree = (path: string): WorktreeFileRequest => ({ repository: primary, worktree: linked, path });
const image = (request: WorktreeFileRequest | OutsideFileRequest) => files().readImage(request);

// The tree has links and a pipe, which Windows makes only with extra rights, or not at all.
describe.skipIf(windows)("reading a picture from a real repository", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-images-")));
		primary = join(root, "sample");
		linked = join(root, "sample-worktrees", "feat x");
		outsideFolder = join(root, "scratchpad");
		mkdirSync(outsideFolder);
		writeFileSync(join(outsideFolder, "dark-AB.png"), PNG);
		git(root, "init", "--initial-branch=main", primary);
		writeFileSync(join(primary, "logo.png"), PNG);
		git(primary, "add", "--all");
		git(primary, "commit", "-m", "Logo");
		git(primary, "worktree", "add", "-b", "feat/x", linked);

		writeFileSync(join(linked, "shot.txt"), PNG);
		writeFileSync(join(linked, "badge.svg"), SVG);
		writeFileSync(join(linked, "fake.png"), "not a picture\n");
		writeFileSync(join(linked, "trace.bin"), "\u0000\u0001\u0002");
		writeFileSync(join(linked, "huge.png"), Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]));
		symlinkSync(join(outsideFolder, "dark-AB.png"), join(linked, "escape.png"));
		Bun.spawnSync(["mkfifo", join(linked, "pipe.png")]);
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("reads a tracked image whole, and the text read names its kind", async () => {
		expect(await image(inWorktree("logo.png"))).toEqual({ outcome: "read", path: "logo.png", content: { kind: "image", type: "png", bytes: PNG.length, data: PNG.toString("base64") } });
		expect(await files().read(inWorktree("logo.png"))).toEqual({ outcome: "read", path: "logo.png", content: { kind: "binary" }, image: "png" });
	});

	test("goes by what a file holds, not by its name", async () => {
		expect(await image(inWorktree("shot.txt"))).toMatchObject({ outcome: "read", content: { kind: "image", type: "png" } });
		expect(await image(inWorktree("fake.png"))).toEqual({ outcome: "read", path: "fake.png", content: { kind: "text", text: "not a picture\n", lines: 1 } });
		expect(await image(inWorktree("trace.bin"))).toEqual({ outcome: "read", path: "trace.bin", content: { kind: "binary" } });
		// The text read of a file that is no picture names no kind of image.
		expect(await files().read(inWorktree("fake.png"))).toEqual({ outcome: "read", path: "fake.png", content: { kind: "text", text: "not a picture\n", lines: 1 } });
	});

	test("reads an SVG as a picture, script and all, as bytes only", async () => {
		expect(await image(inWorktree("badge.svg"))).toEqual({ outcome: "read", path: "badge.svg", content: { kind: "image", type: "svg", bytes: SVG.length, data: Buffer.from(SVG).toString("base64") } });
		expect(await files().read(inWorktree("badge.svg"))).toMatchObject({ outcome: "read", content: { kind: "text" }, image: "svg" });
	});

	test("does not read an image over the limit past its start", async () => {
		expect(await image(inWorktree("huge.png"))).toEqual({ outcome: "read", path: "huge.png", content: { kind: "image", type: "png", bytes: PNG.length + MAX_IMAGE_BYTES, data: null } });
	});

	test("reads an image outside every worktree by its complete path, and refuses one that is not complete", async () => {
		const full = join(outsideFolder, "dark-AB.png");
		expect(await image({ path: full })).toEqual({ outcome: "read", path: full, content: { kind: "image", type: "png", bytes: PNG.length, data: PNG.toString("base64") } });
		expect(await image({ path: "scratchpad/dark-AB.png" })).toMatchObject({ outcome: "failed" });
	});

	test("keeps every rule of the text read: a link out, a missing file, a folder, a pipe, a path that steps out, an unlisted worktree", async () => {
		expect(await image(inWorktree("escape.png"))).toMatchObject({ outcome: "outside", target: join(outsideFolder, "dark-AB.png") });
		expect(await image(inWorktree("gone.png"))).toMatchObject({ outcome: "missing" });
		expect(await image({ path: join(outsideFolder, "gone.png") })).toMatchObject({ outcome: "missing" });
		expect(await image({ path: outsideFolder })).toMatchObject({ outcome: "not-a-file", message: `${outsideFolder} is a folder, not a file.` });
		expect(await image(inWorktree("pipe.png"))).toMatchObject({ outcome: "not-a-file" });
		expect(await image(inWorktree("../scratchpad/dark-AB.png"))).toMatchObject({ outcome: "outside" });
		expect(await image({ repository: primary, worktree: join(root, "elsewhere"), path: "logo.png" })).toMatchObject({ outcome: "not-listed" });
		expect(await image(null as unknown as OutsideFileRequest)).toMatchObject({ outcome: "failed" });
	});

	test("writes nothing: every file and ref is as it was", async () => {
		const before = [fingerprint(linked), fingerprint(primary), fingerprint(outsideFolder)];
		const index = readFileSync(join(primary, ".git", "index"));
		const refs = git(primary, "for-each-ref");
		for (const path of ["logo.png", "shot.txt", "badge.svg", "fake.png", "trace.bin", "huge.png", "escape.png", "gone.png", "pipe.png"]) await image(inWorktree(path));
		await image({ path: join(outsideFolder, "dark-AB.png") });
		expect([fingerprint(linked), fingerprint(primary), fingerprint(outsideFolder)]).toEqual(before);
		expect(readFileSync(join(primary, ".git", "index"))).toEqual(index);
		expect(git(primary, "for-each-ref")).toBe(refs);
	});
});
