import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { type Done, createDone } from "../src/bun/done";
import { createFileChanges } from "../src/bun/file-changes";
import { createGitWrites } from "../src/bun/git-writes";
import { type PhoneHandlers } from "../src/bun/phone-bridge";
import { whyNoRemoval } from "../src/bun/phone-removal";
import { createRepositoryList } from "../src/bun/repository-list";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import type { FileChange, FileChangeTarget } from "../src/shared/file-changes";
import { discardCommand } from "../src/shared/discard-files";
import type { Repository } from "../src/shared/model";
import { PHONE_METHODS, type PhoneEngineMethod } from "../src/shared/phone/methods";
import { PERMISSION_REFUSED } from "../src/shared/phone/settings";
import type { TerminalSession } from "../src/shared/terminal";
import type { DoneApplyResult, DonePreviewResult } from "../src/shared/timber-done";
import type { EngineCoreParts } from "../src/bun/engine-core";
import { type PartsOverrides, phoneTable } from "./support/engine-parts";
import { noTerminals } from "./support/phone";
import { windows } from "./support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, isolatedEnvironment, listedWorktrees, makeRepository, ready, realTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const unsavedIn = (folder: string) => `The desktop has edits in ${folder} that are not saved. Save or discard them there first.`;

/*
 * The phone's Done and Discard (issue 458) against real temporary repositories. Each request goes through the
 * allowlist's own reader first, as the bridge does, then the handler table the app builds, over the window's own
 * Done and Discard. What the bridge refuses before a handler runs (the `removal` permission) is tested in phone-bridge.test.ts;
 * here the same permission, the phone, and the desktop's unsaved text are asked again right before Timber or Git runs.
 */

const here = () => null;
const CHOICES = { base: null, review: "keep" };

/** Sends a request as the bridge does: its params must be taken first, then the handler answers, with the question whether the phone is gone. */
async function send(handlers: PhoneHandlers, method: PhoneEngineMethod, request: unknown, whyGone: () => string | null = here): Promise<unknown> {
	const checked = PHONE_METHODS[method].params(request);
	if (!checked.ok) throw new Error(`The bridge would refuse ${method}: ${"reason" in checked ? checked.reason : ""}`);
	return (handlers[method] as (params: unknown, whyGone: () => string | null) => Promise<unknown>)(checked.value, whyGone);
}

/** The terminal sessions over `sessions`, closing with `close`; nothing else of them is asked here. */
const terminalsOver = (sessions: () => TerminalSession[], close: (id: string) => Promise<void> = noTerminals.close): EngineCoreParts["terminals"] => ({
	...noTerminals,
	list: sessions,
	close,
	rename: () => null,
	sessionStarts: async () => ({ agents: [], multiplexers: [] }),
	locateAgents: async () => [],
});

/** Issue 458: what a phone's removal asks beside Done and Discard, with nothing unsaved and nothing told. */
const removalParts = {
	mayRemove: () => false,
	unsavedWorktrees: (): readonly string[] => [],
	changed: (_repository: string): void => undefined,
} satisfies PartsOverrides;

const session = (id: string, repository: string, path: string) => ({ id, kind: "shell", name: id, repository, worktree: path, path, shell: "/bin/sh" }) as unknown as TerminalSession;

describe("what is asked right before a phone's removal runs", () => {
	const held = { may: true, unsaved: [] as string[] };
	const sources = { mayRemove: () => held.may, unsavedWorktrees: () => held.unsaved };

	test("the phone first, then the permission, then the desktop's unsaved text in that worktree only", () => {
		held.unsaved = ["/r-worktrees/b"];
		expect(whyNoRemoval(sources, "/r-worktrees/a", here)).toBeNull();
		held.unsaved = ["/r-worktrees/b", "/r-worktrees/a"];
		expect(whyNoRemoval(sources, "/r-worktrees/a", here)).toBe(unsavedIn("a"));
		held.may = false;
		expect(whyNoRemoval(sources, "/r-worktrees/a", here)).toBe(PERMISSION_REFUSED.removal);
		expect(whyNoRemoval(sources, "/r-worktrees/a", () => "gone")).toBe("gone");
	});
});

describe("what happens after a phone's Done", () => {
	const sessions = [
		session("a1", "/r", "/r-worktrees/a"), session("a2", "/r", "/r-worktrees/a"),
		session("b1", "/r", "/r-worktrees/b"), session("x1", "/other", "/r-worktrees/a"), session("p1", "/r", "/r"),
	];
	const request = { repository: "/r", path: "/r-worktrees/a", preview: "p" };

	/** The table over a Done that answers `result`, recording the closes and the changes told. */
	function over(result: DoneApplyResult, stuck: string | null = null) {
		const closed: string[] = [];
		const told: string[] = [];
		const handlers = phoneTable({
			...removalParts,
			terminals: terminalsOver(() => sessions, async id => { if (id === stuck) throw new Error("stuck"); closed.push(id); }),
			done: { preview: async () => ({ outcome: "failed", failure: { command: null, diagnostic: "none", output: null } }), apply: async () => result },
			mayRemove: () => true,
			changed: repository => void told.push(repository),
		});
		return { handlers, closed, told };
	}

	test("a removed worktree closes its own sessions and no other, also when one does not close, and tells of its repository", async () => {
		const all = over({ outcome: "removed", review: null });
		expect(await send(all.handlers, "applyDone", request)).toEqual({ outcome: "removed", review: null });
		expect([all.closed, all.told]).toEqual([["a1", "a2"], ["/r"]]);
		const one = over({ outcome: "removed", review: null }, "a1");
		expect(await send(one.handlers, "applyDone", request)).toEqual({ outcome: "removed", review: null });
		expect(one.closed).toEqual(["a2"]);
	});

	test("a removal that failed closes nothing, and tells only when Timber ran, since it may have run in part", async () => {
		for (const ran of [true, false]) {
			const failed: DoneApplyResult = { outcome: "failed", ran, failure: { command: null, diagnostic: "no", output: null } };
			const w = over(failed);
			expect(await send(w.handlers, "applyDone", request)).toEqual(failed);
			expect([w.closed, w.told]).toEqual([[], ran ? ["/r"] : []]);
		}
	});
});

/** `git status --porcelain` as the person would read it. */
const status = (worktree: string) => Bun.spawnSync(["git", "-C", worktree, "status", "--porcelain", "--untracked-files=all"], { env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1" } }).stdout.toString();

/** Every file under `folder` but Git's own, with its bytes, and the refs, HEAD, the stash, and the index. */
function snapshot(folder: string): string {
	const lines: string[] = [];
	const walk = (directory: string) => {
		for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
			if (entry.name === ".git") continue;
			const path = join(directory, entry.name);
			const stats = lstatSync(path);
			if (stats.isDirectory()) {
				lines.push(`${relative(folder, path)}/`);
				walk(path);
			} else lines.push(`${relative(folder, path)} ${stats.isSymbolicLink() ? readlinkSync(path) : createHash("sha256").update(readFileSync(path)).digest("hex")}`);
		}
	};
	walk(folder);
	const plain = (...words: string[]) => Bun.spawnSync(["git", "-C", folder, ...words], { env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } }).stdout.toString();
	return [...lines, plain("for-each-ref"), plain("rev-parse", "HEAD"), plain("stash", "list"), plain("ls-files", "--stage")].join("\n");
}

const target = (area: FileChange["area"], path: string): FileChangeTarget => ({ area, path, previousPath: null });

describe.skipIf(windows)("the phone discards as the window does", () => {
	let root: string;
	let count = 0;
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-discard-")));
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	interface Sample {
		primary: string;
		linked: string;
		changes: ReturnType<typeof createFileChanges>;
		handlers: PhoneHandlers;
		/** The repositories whose write was told of. */
		told: string[];
		/** What the last question before Git runs reads, and what happens as the write looks the repository up. */
		held: { may: boolean; unsaved: string[]; onLookUp: () => void };
	}

	/** A repository with a linked worktree in the state `setUp` leaves it, with the window's Changes side and the phone's table over it. */
	function sample(setUp: (linked: string) => void): Sample {
		const name = `r${count += 1}`;
		const primary = join(root, name);
		const linked = join(root, `${name}-worktrees`, "feat x");
		git(root, "init", "--initial-branch=main", primary);
		for (const [file, text] of Object.entries({ "keep.txt": "one\n", "edited.txt": "one\n", "other.txt": "other\n" })) writeFileSync(join(primary, file), text);
		git(primary, "add", "--all");
		git(primary, "commit", "-m", "Files");
		git(primary, "worktree", "add", "-b", "feat/x", linked);
		setUp(linked);
		const listed: Repository = {
			path: primary, name, available: true, failure: null, setup: "repository", fallbackBase: null,
			worktrees: [primary, linked].map(path => ({
				id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
				pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
			})),
		};
		const told: string[] = [];
		const held: Sample["held"] = { may: true, unsaved: [], onLookUp: () => {} };
		const findRepository = async (path: string) => {
			held.onLookUp();
			return path === primary ? listed : null;
		};
		const writes = createGitWrites({ findRepository, turns: createRepositoryTurns(), onWritten: repository => void told.push(repository) });
		const changes = createFileChanges({ findRepository, writes });
		const handlers = phoneTable({
			...removalParts,
			shown: { list: async () => [listed], reload: async () => listed },
			fileChanges: changes,
			terminals: terminalsOver(() => []),
			mayRemove: () => held.may,
			unsavedWorktrees: () => held.unsaved,
		});
		return { primary, linked, changes, handlers, told, held };
	}

	const GROUPS: { group: string; files: FileChangeTarget[]; setUp: (linked: string) => void }[] = [
		{ group: "unstaged", files: [target("unstaged", "keep.txt"), target("unstaged", "edited.txt")], setUp: linked => { writeFileSync(join(linked, "keep.txt"), "two\n"); unlinkSync(join(linked, "edited.txt")); writeFileSync(join(linked, "other.txt"), "kept\n"); } },
		{ group: "staged", files: [target("staged", "keep.txt"), target("staged", "added.txt")], setUp: linked => { writeFileSync(join(linked, "keep.txt"), "two\n"); writeFileSync(join(linked, "added.txt"), "added\n"); git(linked, "add", "keep.txt", "added.txt"); writeFileSync(join(linked, "other.txt"), "kept\n"); } },
		{ group: "untracked", files: [target("untracked", "new one.txt"), target("untracked", "notes/deep.md")], setUp: linked => { writeFileSync(join(linked, "new one.txt"), "x\n"); mkdirSync(join(linked, "notes")); writeFileSync(join(linked, "notes", "deep.md"), "d\n"); writeFileSync(join(linked, "kept.txt"), "kept\n"); } },
	];

	for (const { group, files, setUp } of GROUPS) {
		test(`discarding ${group} files through the phone's handler leaves the same tree as the window's, and tells of the write once`, async () => {
			const window = sample(setUp);
			const phone = sample(setUp);
			const planned = discardCommand(files, true);
			if (!planned.ok) throw new Error(planned.message);
			const shown = planned.command.args;
			const windowAnswer = await window.changes.discard({ repository: window.primary, worktree: window.linked, files, shown });
			const phoneAnswer = await send(phone.handlers, "discardFiles", { repository: phone.primary, worktree: phone.linked, files, shown });
			expect(windowAnswer).toMatchObject({ outcome: "written" });
			expect(phoneAnswer).toEqual(windowAnswer);
			expect(status(phone.linked)).toBe(status(window.linked));
			expect(status(phone.linked)).not.toBe(status(sample(setUp).linked));
			expect(snapshot(phone.linked)).toBe(snapshot(window.linked));
			expect(phone.told).toEqual([phone.primary]);
		});
	}

	test("a shown command that differs runs nothing, and the tree and refs stay as they were", async () => {
		const phone = sample(GROUPS[0]!.setUp);
		const before = snapshot(phone.linked);
		const answer = await send(phone.handlers, "discardFiles", { repository: phone.primary, worktree: phone.linked, files: GROUPS[0]!.files, shown: ["restore", "--source=HEAD", "--", "keep.txt", "edited.txt"] });
		expect(answer).toMatchObject({ outcome: "refused" });
		expect(snapshot(phone.linked)).toBe(before);
	});

	test("files the window discarded first are refused and nothing else is touched, and so is one it staged meanwhile", async () => {
		const phone = sample(GROUPS[0]!.setUp);
		const { files } = GROUPS[0]!;
		const planned = discardCommand(files, true);
		if (!planned.ok) throw new Error(planned.message);
		const request = { repository: phone.primary, worktree: phone.linked, files, shown: planned.command.args };
		expect(await phone.changes.discard(request)).toMatchObject({ outcome: "written" });
		const before = snapshot(phone.linked);
		expect(await send(phone.handlers, "discardFiles", request)).toMatchObject({ outcome: "refused" });
		expect(snapshot(phone.linked)).toBe(before);
		writeFileSync(join(phone.linked, "keep.txt"), "staged since\n");
		git(phone.linked, "add", "keep.txt");
		const staged = snapshot(phone.linked);
		expect(await send(phone.handlers, "discardFiles", request)).toMatchObject({ outcome: "refused" });
		expect(snapshot(phone.linked)).toBe(staged);
	});

	test("a discard that waits runs nothing once the phone is gone, the permission is off, or the desktop has unsaved text in that worktree", async () => {
		const { files, setUp } = GROUPS[0]!;
		const planned = discardCommand(files, true);
		if (!planned.ok) throw new Error(planned.message);
		const ends: [string, (held: Sample["held"], linked: string, leave: () => void) => void][] = [
			["This phone is not connected.", (_held, _linked, leave) => leave()],
			[PERMISSION_REFUSED.removal, held => void (held.may = false)],
			[unsavedIn("feat x"), (held, linked) => void (held.unsaved = [linked])],
		];
		for (const [words, end] of ends) {
			const phone = sample(setUp);
			const before = snapshot(phone.linked);
			let gone: string | null = null;
			// Between the bridge's own check and the write's turn.
			phone.held.onLookUp = () => end(phone.held, phone.linked, () => void (gone = words));
			const answer = await send(phone.handlers, "discardFiles", { repository: phone.primary, worktree: phone.linked, files, shown: planned.command.args }, () => gone) as { outcome: string; message: string };
			expect(answer.outcome).toBe("refused");
			expect(answer.message).toStartWith(words);
			expect(snapshot(phone.linked)).toBe(before);
			expect(phone.told).toEqual([]);
		}
	});

	test("unsaved text in another worktree does not stop a discard", async () => {
		const phone = sample(GROUPS[0]!.setUp);
		phone.held.unsaved = [phone.primary];
		const planned = discardCommand(GROUPS[0]!.files, true);
		if (!planned.ok) throw new Error(planned.message);
		expect(await send(phone.handlers, "discardFiles", { repository: phone.primary, worktree: phone.linked, files: GROUPS[0]!.files, shown: planned.command.args })).toMatchObject({ outcome: "written" });
	});

	test("an empty request is refused by the allowlist, and a conflicted file by the window's own discard", async () => {
		const phone = sample(GROUPS[0]!.setUp);
		const before = snapshot(phone.linked);
		await expect(send(phone.handlers, "discardFiles", { repository: phone.primary, worktree: phone.linked, files: [], shown: ["restore"] })).rejects.toThrow("refuse");
		expect(await send(phone.handlers, "discardFiles", { repository: phone.primary, worktree: phone.linked, files: [target("conflicted", "keep.txt")], shown: ["restore"] })).toMatchObject({ outcome: "refused" });
		expect(snapshot(phone.linked)).toBe(before);
	});
});

describe.skipIf(windows || realTimber === null)("the phone's Done removes what its preview listed, with the installed Timber", () => {
	let work: string;
	let primary: string;
	let trees: string;
	let scratch: string;
	let environment: Record<string, string | undefined>;
	let done: Done;
	let count = 0;
	const closed: string[] = [];
	const told: string[] = [];
	const held = { may: true, unsaved: [] as string[], onLookUp: () => {} };
	let sessions: TerminalSession[] = [];
	let handlers: PhoneHandlers;

	beforeAll(async () => {
		work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-done-")));
		primary = join(work, "sample");
		trees = join(work, "sample-worktrees");
		scratch = join(work, "temporary");
		mkdirSync(scratch);
		environment = isolatedEnvironment(work);
		makeRepository(work, "sample", { "tracked.txt": "one\n", ".gitignore": "*.log\n" });
		const timber = async () => ready(realTimber!);
		const list = createRepositoryList({
			settingsFile: join(work, "config", "timber-app", "settings.json"),
			pickFolder: async () => null,
			reader: createRepositoryReader(timber, environment),
			environment: {},
			warn: () => {},
		});
		expect((await list.addFolder(primary)).outcome).toBe("added");
		done = createDone({ timber, findRepository: path => (held.onLookUp(), list.find(path)), environment, temporaryRoot: scratch });
		handlers = phoneTable({
			...removalParts,
			terminals: terminalsOver(() => sessions, async id => void closed.push(id)),
			done,
			mayRemove: () => held.may,
			unsavedWorktrees: () => held.unsaved,
			changed: repository => void told.push(repository),
		});
	});

	afterEach(() => {
		closed.length = 0;
		told.length = 0;
		Object.assign(held, { may: true, unsaved: [], onLookUp: () => {} });
		sessions = [];
		expect(readdirSync(scratch)).toEqual([]);
	});

	afterAll(() => rmSync(work, { recursive: true, force: true }));

	function tree(name: string): { path: string; branch: string } {
		const branch = `feat/${name}-${count += 1}`;
		const path = join(trees, `${name} ${count}`);
		git(primary, "worktree", "add", "-b", branch, path);
		return { path, branch };
	}
	const hasBranch = (branch: string) => git(primary, "branch", "--list", branch).trim() !== "";
	const previewOf = async (path: string, options = { keepBranch: false, keepIgnored: false }) =>
		await send(handlers, "previewDone", { repository: primary, path, options: { ...options, ...CHOICES } }) as DonePreviewResult;

	test("a preview changes nothing, and its apply removes exactly the previewed worktree and its branch, closing its sessions", async () => {
		const removed = tree("remove");
		const bystander = tree("bystander");
		writeFileSync(join(removed.path, "tracked.txt"), "two\n");
		writeFileSync(join(removed.path, "untracked.txt"), "u\n");
		writeFileSync(join(removed.path, "debug.log"), "ignored\n");
		const before = [fingerprint(removed.path), fingerprint(primary), fingerprint(bystander.path)];
		const refsBefore = git(primary, "for-each-ref");
		const previewed = await previewOf(removed.path);
		if (previewed.outcome !== "previewed") throw new Error(previewed.failure.diagnostic);
		expect(previewed.preview.worktree.path).toBe(removed.path);
		expect([fingerprint(removed.path), fingerprint(primary), fingerprint(bystander.path)]).toEqual(before);
		expect(git(primary, "for-each-ref")).toBe(refsBefore);
		expect(told).toEqual([]);

		sessions = [session("t1", primary, removed.path), session("t2", primary, bystander.path)];
		expect(await send(handlers, "applyDone", { repository: primary, path: removed.path, preview: previewed.id })).toEqual({ outcome: "removed", review: null });
		expect(existsSync(removed.path)).toBe(false);
		expect(listedWorktrees(primary)).not.toContain(removed.path);
		expect(hasBranch(removed.branch)).toBe(false);
		expect(existsSync(bystander.path)).toBe(true);
		expect(listedWorktrees(primary)).toContain(bystander.path);
		expect(hasBranch(bystander.branch)).toBe(true);
		expect(closed).toEqual(["t1"]);
		expect(told).toEqual([primary]);
	});

	test("keepBranch removes the folder and keeps the branch", async () => {
		const kept = tree("keep");
		const previewed = await previewOf(kept.path, { keepBranch: true, keepIgnored: false });
		if (previewed.outcome !== "previewed") throw new Error(previewed.failure.diagnostic);
		expect(previewed.preview.options.keepBranch).toBe(true);
		expect(await send(handlers, "applyDone", { repository: primary, path: kept.path, preview: previewed.id })).toEqual({ outcome: "removed", review: null });
		expect(existsSync(kept.path)).toBe(false);
		expect(hasBranch(kept.branch)).toBe(true);
	});

	test("a preview is used once: a second apply of it removes nothing and closes no session", async () => {
		const once = tree("twice");
		const previewed = await previewOf(once.path);
		if (previewed.outcome !== "previewed") throw new Error(previewed.failure.diagnostic);
		await send(handlers, "applyDone", { repository: primary, path: once.path, preview: previewed.id });
		closed.length = 0;
		sessions = [session("t9", primary, once.path)];
		expect(await send(handlers, "applyDone", { repository: primary, path: once.path, preview: previewed.id })).toMatchObject({ outcome: "failed", ran: false });
		expect(closed).toEqual([]);
	});

	test("a worktree the desktop removed first is refused, closes no session, and one made again at the same path is not removed under the old preview", async () => {
		const first = tree("first");
		const previewed = await previewOf(first.path);
		if (previewed.outcome !== "previewed") throw new Error(previewed.failure.diagnostic);
		// The window's own Done, with its own preview.
		const own = await done.preview({ repository: primary, path: first.path, options: { keepBranch: false, keepIgnored: false, base: null, review: "keep" } });
		if (own.outcome !== "previewed") throw new Error(own.failure.diagnostic);
		expect(await done.apply({ repository: primary, path: first.path, preview: own.id })).toMatchObject({ outcome: "removed" });
		sessions = [session("t5", primary, first.path)];
		expect(await send(handlers, "applyDone", { repository: primary, path: first.path, preview: previewed.id })).toMatchObject({ outcome: "failed", ran: false });

		const second = tree("second");
		const stale = await previewOf(second.path);
		if (stale.outcome !== "previewed") throw new Error(stale.failure.diagnostic);
		git(primary, "worktree", "remove", "--force", second.path);
		git(primary, "branch", "-D", second.branch);
		git(primary, "worktree", "add", "-b", "feat/made-since", second.path);
		writeFileSync(join(second.path, "new work.txt"), "kept\n");
		expect(await send(handlers, "applyDone", { repository: primary, path: second.path, preview: stale.id })).toMatchObject({ outcome: "failed" });
		expect(existsSync(join(second.path, "new work.txt"))).toBe(true);
		expect(hasBranch("feat/made-since")).toBe(true);
		expect(closed).toEqual([]);
	});

	test("a Done that waits runs nothing and closes nothing once the phone is gone, the permission is off, or the desktop has unsaved text there", async () => {
		const kept = tree("waits");
		const before = fingerprint(kept.path);
		sessions = [session("t6", primary, kept.path)];
		let gone: string | null = null;
		const ends: [string, () => void][] = [
			["This phone is not connected.", () => void (gone = "This phone is not connected.")],
			[PERMISSION_REFUSED.removal, () => void (held.may = false)],
			[unsavedIn(basename(kept.path)), () => void (held.unsaved = [kept.path])],
		];
		for (const [words, end] of ends) {
			const previewed = await previewOf(kept.path);
			if (previewed.outcome !== "previewed") throw new Error(previewed.failure.diagnostic);
			// Between the bridge's own check and Timber's run.
			held.onLookUp = end;
			const answer = await send(handlers, "applyDone", { repository: primary, path: kept.path, preview: previewed.id }, () => gone) as DoneApplyResult;
			if (answer.outcome !== "failed") throw new Error("It ran.");
			expect(answer.ran).toBe(false);
			expect(answer.failure.diagnostic).toBe(`${words} Nothing was run, and this preview is used up.`);
			expect([fingerprint(kept.path), closed, told]).toEqual([before, [], []]);
			gone = null;
			Object.assign(held, { may: true, unsaved: [], onLookUp: () => {} });
		}
	});

	test("a permission turned off while Done makes its files ready still stops it: it is asked as Timber starts", async () => {
		const kept = tree("last-moment");
		const before = fingerprint(kept.path);
		const previewed = await previewOf(kept.path);
		if (previewed.outcome !== "previewed") throw new Error(previewed.failure.diagnostic);
		// Off from the moment Done has its temporary folder.
		const answer = await send(handlers, "applyDone", { repository: primary, path: kept.path, preview: previewed.id }, () => (readdirSync(scratch).length > 0 ? "This phone is not connected." : null)) as DoneApplyResult;
		expect(answer).toMatchObject({ outcome: "failed", ran: false, failure: { diagnostic: "This phone is not connected. Nothing was run, and this preview is used up." } });
		expect([fingerprint(kept.path), readdirSync(scratch)]).toEqual([before, []]);
	});

	test("a path that is no worktree of the repository, or a repository not listed, previews nothing and removes nothing", async () => {
		const guarded = tree("guard");
		const refsBefore = git(primary, "for-each-ref");
		expect((await previewOf(join(work, "elsewhere"))).outcome).toBe("failed");
		const unlisted = await send(handlers, "previewDone", { repository: join(work, "nope"), path: guarded.path, options: { keepBranch: false, keepIgnored: false, ...CHOICES } }) as DonePreviewResult;
		expect(unlisted.outcome).toBe("failed");
		expect(existsSync(guarded.path)).toBe(true);
		expect(git(primary, "for-each-ref")).toBe(refsBefore);
	});

	test("a request with a base or a review choice is refused before the window's Done is called", async () => {
		const shaped = tree("shape");
		await expect(send(handlers, "previewDone", { repository: primary, path: shaped.path, options: { keepBranch: false, keepIgnored: false, base: "main", review: "delete" } })).rejects.toThrow("refuse");
		expect(existsSync(shaped.path)).toBe(true);
	});
});
