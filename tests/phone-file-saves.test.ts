import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPhoneFileSaves } from "../src/bun/phone-file-saves";
import { createWorktreeFiles } from "../src/bun/worktree-files";
import type { Repository } from "../src/shared/model";
import { type PhoneSaveResult, readFileSaveStartParams, textDigest } from "../src/shared/phone/file-saves";
import { PERMISSION_REFUSED } from "../src/shared/phone/settings";
import { MAX_FILE_BYTES, type WorktreeFileRequest } from "../src/shared/worktree-files";
import { windows } from "./support/runtime";
import { git } from "./support/timber";

/* Saving a file a phone edited (issue 823), in a real repository. */

let root: string;
let primary: string;
let linked: string;
let allowed = true;
let live = true;
const told: WorktreeFileRequest[] = [];

const listed = (): Repository => ({
	path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [primary, linked].map(path => ({
		id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	})),
});

const make = () => createPhoneFileSaves({
	allowed: () => allowed,
	files: createWorktreeFiles({ findRepository: async path => path === primary ? listed() : null }),
	onSaved: file => told.push(file),
});

const onDisk = (path: string) => readFileSync(join(linked, path), "utf8");

/** Send a text in two parts and finish, as the page does. */
async function save(path: string, text: string, base: string, { worktree = linked, before = () => {} }: { worktree?: string; before?: () => void } = {}): Promise<PhoneSaveResult> {
	const saves = make();
	const owner = {};
	const bytes = new TextEncoder().encode(text);
	const { id } = saves.start(owner, { repository: primary, worktree, path, size: bytes.length, base: textDigest(base) });
	const half = Math.floor(bytes.length / 2);
	if (half > 0) saves.part(owner, { id, offset: 0, bytes: bytes.subarray(0, half) });
	if (bytes.length > half) saves.part(owner, { id, offset: half, bytes: bytes.subarray(half) });
	before();
	return saves.finish(owner, id, () => live);
}

describe.skipIf(windows)("saving a file from a phone", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-save-")));
		primary = join(root, "sample");
		linked = join(root, "sample-worktrees", "feat-x");
		git(root, "init", "--initial-branch=main", primary);
		writeFileSync(join(primary, "notes.md"), "# Notes\n");
		git(primary, "add", "--all");
		git(primary, "commit", "-m", "Files");
		git(primary, "worktree", "add", "-b", "feat/x", linked);
		mkdirSync(join(root, "outside"));
		writeFileSync(join(root, "outside", "secret.txt"), "secret\n");
		symlinkSync(join(root, "outside", "secret.txt"), join(linked, "leak.txt"));
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));
	beforeEach(() => {
		allowed = true;
		live = true;
		told.length = 0;
		writeFileSync(join(linked, "notes.md"), "# Notes\n");
	});

	test("writes the whole text, tells the window which file, and leaves refs and the index alone", async () => {
		const state = () => [git(primary, "for-each-ref"), readFileSync(join(primary, ".git", "index")).toString("hex")];
		const before = state();
		expect(await save("notes.md", "# Notes\r\nhé ✓\r\n", "# Notes\n")).toEqual({ outcome: "saved", path: "notes.md" });
		expect(onDisk("notes.md")).toBe("# Notes\r\nhé ✓\r\n");
		expect(told).toEqual([{ repository: primary, worktree: linked, path: "notes.md" }]);
		expect(state()).toEqual(before);
	});

	test("an empty text empties the file, and a byte order mark stays", async () => {
		expect((await save("notes.md", "", "# Notes\n")).outcome).toBe("saved");
		expect(onDisk("notes.md")).toBe("");
		writeFileSync(join(linked, "bom.txt"), "﻿one\n");
		expect((await save("bom.txt", "two\n", "one\n")).outcome).toBe("saved");
		expect(readFileSync(join(linked, "bom.txt")).subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
	});

	test("is refused, with the reason and what the file holds, when it changed since it was opened", async () => {
		writeFileSync(join(linked, "notes.md"), "# Theirs\n");
		const answer = await save("notes.md", "# Mine\n", "# Notes\n");
		expect(answer).toMatchObject({ outcome: "changed", content: { kind: "text", text: "# Theirs\n" }, message: expect.stringContaining("notes.md changed on the desktop since it was opened.") });
		expect(onDisk("notes.md")).toBe("# Theirs\n");
		expect(told).toEqual([]);
	});

	test("stays inside the worktree: a link out, a path out, a missing file, and a worktree that is not listed are refused", async () => {
		const out = await save("leak.txt", "taken\n", "secret\n");
		expect(out.outcome).toBe("outside");
		expect(JSON.stringify(out)).not.toContain(join(root, "outside"));
		expect((await save("../../outside/secret.txt", "taken\n", "secret\n")).outcome).not.toBe("saved");
		expect((await save("new.txt", "x\n", "")).outcome).toBe("missing");
		expect((await save("secret.txt", "x\n", "secret\n", { worktree: join(root, "outside") })).outcome).toBe("not-listed");
		expect(readFileSync(join(root, "outside", "secret.txt"), "utf8")).toBe("secret\n");
		expect(told).toEqual([]);
	});

	test("never writes Git's own files: a path through .git in any case or with the ends Windows drops, the linked worktree's .git file, or a link that leads to it", async () => {
		const gitFile = readFileSync(join(linked, ".git"), "utf8");
		const config = readFileSync(join(primary, ".git", "config"), "utf8");
		for (const [worktree, path] of [[primary, ".git/config"], [primary, ".GIT/config"], [primary, ".git/hooks/pre-commit"], [primary, "docs/.Git/x"], [primary, ".git. /config"], [primary, "GIT~1/config"], [linked, ".git"]] as const) {
			expect(() => make().start({}, { repository: primary, worktree, path, size: 1, base: textDigest("") })).toThrow(`${path} is one of Git's own files, which a phone does not change.`);
		}
		// The path as written is plain; where it leads is checked with the file open.
		symlinkSync(".git", join(linked, "git-link"));
		try {
			expect(await save("git-link", "gitdir: /elsewhere\n", gitFile)).toEqual({ outcome: "failed", message: expect.stringContaining("git-link is one of Git's own files, which a phone does not change.") });
		} finally {
			unlinkSync(join(linked, "git-link"));
		}
		expect(readFileSync(join(linked, ".git"), "utf8")).toBe(gitFile);
		expect(readFileSync(join(primary, ".git", "config"), "utf8")).toBe(config);
		expect(told).toEqual([]);
	});

	test("nothing is written when Let phones edit files goes off, or the phone is removed, while the save is on its way", async () => {
		expect(await save("notes.md", "late\n", "# Notes\n", { before: () => void (allowed = false) })).toEqual({ outcome: "failed", message: PERMISSION_REFUSED.edit });
		allowed = true;
		expect((await save("notes.md", "late\n", "# Notes\n", { before: () => void (live = false) })).outcome).toBe("failed");
		expect(onDisk("notes.md")).toBe("# Notes\n");
	});

	test("a save cannot begin while Let phones edit files is off", () => {
		allowed = false;
		expect(() => make().start({}, { repository: primary, worktree: linked, path: "notes.md", size: 1, base: textDigest("") })).toThrow(PERMISSION_REFUSED.edit);
	});

	test("a save is its socket's own, is whole or not written, and is dropped with the socket", async () => {
		const saves = make();
		const owner = {};
		const begin = () => saves.start(owner, { repository: primary, worktree: linked, path: "notes.md", size: 4, base: textDigest("# Notes\n") }).id;
		const bytes = new TextEncoder().encode("abcd");
		const first = begin();
		expect(() => saves.part({}, { id: first, offset: 0, bytes })).toThrow("dropped");
		await expect(saves.finish(owner, first, () => true)).rejects.toThrow("Not all of the text came");
		const second = begin();
		expect(() => saves.part(owner, { id: second, offset: 2, bytes })).toThrow("does not follow");
		expect(() => saves.part(owner, { id: second, offset: 0, bytes })).toThrow("dropped");
		const third = begin();
		saves.part(owner, { id: third, offset: 0, bytes });
		saves.closed(owner);
		await expect(saves.finish(owner, third, () => true)).rejects.toThrow("dropped");
		const fourth = begin();
		saves.part(owner, { id: fourth, offset: 0, bytes: new Uint8Array([0xff, 0xfe, 0xff, 0xfe]) });
		await expect(saves.finish(owner, fourth, () => true)).rejects.toThrow("not text");
		await Bun.sleep(0);
		expect(onDisk("notes.md")).toBe("# Notes\n");
	});
});

test("the start's reader takes a listed place, a size up to the file limit, and a digest, and refuses the rest", () => {
	const good = { repository: "/r", worktree: "/w", path: "a.ts", size: 0, base: textDigest("") };
	expect(readFileSaveStartParams(good)).toEqual(good);
	for (const bad of [{ size: -1 }, { size: 1.5 }, { size: "3" }, { size: MAX_FILE_BYTES + 1 }, { base: "" }, { base: "abc" }, { repository: 3 }, { path: "" }]) {
		expect(() => readFileSaveStartParams({ ...good, ...bad })).toThrow();
	}
	expect(() => readFileSaveStartParams(null)).toThrow();
});
