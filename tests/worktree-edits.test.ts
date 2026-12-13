import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { readGit } from "../src/bun/read-git";
import type { WatchDirectory } from "../src/bun/repository-watcher";
import { type WatchedPlace, type WorktreeEdits, createWorktreeEdits, editPlaceOf, foldersOfListing } from "../src/bun/worktree-edits";
import type { Repository } from "../src/shared/model";
import { windows } from "./support/runtime";
import { fingerprint, git } from "./support/timber";

let root: string;
let primary: string;
let linked: string;
let place: WatchedPlace;

const listed = (): Repository => ({
	path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
	worktrees: [primary, linked].map(path => ({
		id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
		pathExists: true, changes: { kind: "known" as const, modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	})),
});
const finders = { known: async (path: string) => path === primary ? listed() : null, fresh: async (path: string) => path === primary ? listed() : null };

async function until(check: () => boolean, milliseconds = 4000): Promise<void> {
	for (let waited = 0; waited < milliseconds && !check(); waited += 10) await Bun.sleep(10);
}

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-edits-")));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

let cases = 0;
/** A repository with a tracked tree, ignore rules, and a linked worktree with untracked files and ignored output. */
function makeTree(): void {
	const base = join(root, `case-${cases++}`);
	primary = join(base, "sample");
	linked = join(base, "sample-worktrees", "feat-x");
	mkdirSync(base, { recursive: true });
	git(base, "init", "--initial-branch=main", primary);
	mkdirSync(join(primary, "src"));
	writeFileSync(join(primary, ".gitignore"), "node_modules/\n*.log\n");
	writeFileSync(join(primary, "src", "app.ts"), "export {};\n");
	writeFileSync(join(primary, "README.md"), "hello\n");
	git(primary, "add", "--all");
	git(primary, "commit", "-m", "Files");
	git(primary, "worktree", "add", "-b", "feat/x", linked);
	mkdirSync(join(linked, "docs", "deep"), { recursive: true });
	writeFileSync(join(linked, "docs", "deep", "x.md"), "# X\n");
	mkdirSync(join(linked, "node_modules", "pkg"), { recursive: true });
	writeFileSync(join(linked, "node_modules", "pkg", "index.js"), "module.exports = 1;\n");
	place = { repository: primary, worktree: linked };
}

describe("the worktree the window wants", () => {
	const selected = { repository: "/r", worktree: "/r-wt/a", id: "w1" };
	const base = { visible: true, focused: false, selected, session: null };

	test("is the selected one while the window is visible, focused or not", () => {
		expect(editPlaceOf(base)).toEqual({ repository: "/r", worktree: "/r-wt/a" });
	});

	test("is none while the window is hidden, or nothing is selected", () => {
		expect(editPlaceOf({ ...base, visible: false })).toBeNull();
		expect(editPlaceOf({ ...base, selected: null })).toBeNull();
	});
});

describe("which folders are watched", () => {
	test("the worktree's own folder, and each folder holding a listed file with its parents, shallowest first", () => {
		const listing = ["README.md", "src/app.ts", "docs/deep/x.md", "sub/"].map(entry => `${entry}\0`).join("");
		expect(foldersOfListing(listing, 100)).toEqual({ folders: ["", "docs", "src", "sub", "docs/deep"], capped: false });
	});

	test("past the cap the shallowest are kept", () => {
		const listing = ["a/b/c/f.txt", "z/f.txt", "m/f.txt"].map(entry => `${entry}\0`).join("");
		expect(foldersOfListing(listing, 4)).toEqual({ folders: ["", "a", "m", "z"], capped: true });
	});
});

/** Watches and a clock the test steps, so no real folder or time is needed to say when a report comes. */
function fakes() {
	const open = new Map<string, (name: string | null) => void>();
	const opened: { folder: string; recursive: boolean }[] = [];
	const watchDirectory: WatchDirectory = (folder, recursive, onEvent) => {
		opened.push({ folder, recursive });
		open.set(folder, onEvent);
		return { close: () => open.delete(folder) };
	};
	let now = 0;
	const tasks: { at: number; task: () => void; off: boolean }[] = [];
	const schedule = (task: () => void, after: number) => {
		const one = { at: now + after, task, off: false };
		tasks.push(one);
		return () => void (one.off = true);
	};
	const advance = (milliseconds: number) => {
		const to = now + milliseconds;
		for (;;) {
			const next = tasks.filter(one => !one.off && one.at <= to).sort((a, b) => a.at - b.at)[0];
			if (!next) break;
			now = Math.max(now, next.at);
			next.off = true;
			next.task();
		}
		now = to;
	};
	const emit = (folder: string, name: string | null) => {
		const heard = open.get(folder === "" ? linked : join(linked, folder));
		if (!heard) throw new Error(`${folder} is not watched`);
		heard(name);
	};
	/** The worktree's folders that are watched, relative to it. The Git directory is not one. */
	const watched = () => [...open.keys()].filter(folder => folder === linked || folder.startsWith(linked + sep)).map(folder => relative(linked, folder).replaceAll(sep, "/")).sort();
	/** The worktree's own Git directory, as Git names it: with slashes on Windows too. */
	const gitDirectory = () => opened.find(each => each.folder.replaceAll(sep, "/").includes("/.git/worktrees/"))!.folder;
	return { watchDirectory, schedule, advance, emit, opened, watched, open, gitDirectory };
}

function edits(extra: Partial<Parameters<typeof createWorktreeEdits>[0]> = {}) {
	const reports: WatchedPlace[] = [];
	const warnings: string[] = [];
	const fake = fakes();
	const made = createWorktreeEdits({
		find: finders, onEdited: each => void reports.push(each), watchDirectory: fake.watchDirectory, schedule: fake.schedule,
		quietMilliseconds: 100, mostMilliseconds: 500, warn: message => void warnings.push(message), ...extra,
	});
	return { ...fake, edits: made, reports, warnings };
}

let current: WorktreeEdits | null = null;
afterEach(() => {
	current?.stop();
	current = null;
});

describe("watching a worktree with fake watches and clock", () => {
	test("each folder with a listed file is watched alone, with the worktree's Git directory, and node_modules never", async () => {
		makeTree();
		const { edits: made, opened, watched, gitDirectory } = edits();
		current = made;
		await made.want("window", place);
		expect(watched()).toEqual(["", "docs", "docs/deep", "src"]);
		expect(opened.every(each => !each.recursive)).toBe(true);
		expect(gitDirectory().replaceAll(sep, "/")).toEndWith("sample/.git/worktrees/feat-x");
		expect(opened.some(each => each.folder.includes("node_modules"))).toBe(false);
	});

	test("only a worktree Timber lists in a repository of the list is watched", async () => {
		makeTree();
		const { edits: made, opened } = edits();
		current = made;
		await made.want("window", { repository: primary, worktree: join(root, "somewhere-else") });
		await made.want("phone", { repository: join(root, "not-listed"), worktree: linked });
		expect(opened).toEqual([]);
	});

	test("two owners of one worktree share its watches, and the watch goes when no owner wants it", async () => {
		makeTree();
		const { edits: made, opened, open } = edits();
		current = made;
		await made.want("window", place);
		const count = opened.length;
		await made.want("phone-1", place);
		expect(opened).toHaveLength(count);
		await made.want("window", null);
		expect(open.size).toBe(count);
		await made.want("phone-1", null);
		expect(open.size).toBe(0);
	});

	test("an owner has one worktree: asking for another lets the first go", async () => {
		makeTree();
		const { edits: made, open, watched } = edits();
		current = made;
		await made.want("window", place);
		await made.want("window", { repository: primary, worktree: primary });
		expect(watched()).toEqual([]);
		expect([...open.keys()].some(folder => folder.startsWith(linked))).toBe(false);
		expect([...open.keys()].some(folder => folder === primary)).toBe(true);
	});

	test("a newer want of one owner wins over an older one still starting", async () => {
		makeTree();
		let release!: () => void;
		const gate = new Promise<void>(resolve => (release = resolve));
		const slow = { known: async () => { await gate; return listed(); }, fresh: async () => { await gate; return listed(); } };
		const { edits: made, open } = edits({ find: slow });
		current = made;
		const older = made.want("window", place);
		const newer = made.want("window", { repository: primary, worktree: primary });
		release();
		await Promise.all([older, newer]);
		expect([...open.keys()].some(folder => folder.startsWith(linked))).toBe(false);
		expect([...open.keys()].some(folder => folder === primary)).toBe(true);
	});

	test("a burst of events is one report, after 100 ms of quiet", async () => {
		makeTree();
		const { edits: made, emit, advance, reports } = edits();
		current = made;
		await made.want("window", place);
		emit("src", "app.ts");
		advance(60);
		emit("src", "app.ts");
		emit("", "README.md");
		advance(99);
		expect(reports).toEqual([]);
		advance(1);
		await until(() => reports.length > 0);
		await Bun.sleep(50);
		expect(reports).toEqual([place]);
	});

	test("events that keep coming report at most 500 ms after the first", async () => {
		makeTree();
		const { edits: made, emit, advance, reports } = edits();
		current = made;
		await made.want("window", place);
		for (let step = 0; step < 5; step++) {
			emit("src", "app.ts");
			advance(90);
		}
		expect(reports).toEqual([]);
		emit("src", "app.ts");
		advance(50);
		await until(() => reports.length > 0);
		expect(reports).toEqual([place]);
	});

	test("a path Git ignores reports nothing, and one that is not ignored does", async () => {
		makeTree();
		const { edits: made, emit, advance, reports } = edits();
		current = made;
		await made.want("window", place);
		emit("", "debug.log");
		advance(100);
		await Bun.sleep(200);
		expect(reports).toEqual([]);
		emit("", "debug.log");
		emit("src", "app.ts");
		advance(100);
		await until(() => reports.length > 0);
		expect(reports).toEqual([place]);
	});

	test("a change of the index or HEAD in the Git directory reports at once, and another file there does not", async () => {
		makeTree();
		const { edits: made, open, advance, reports, gitDirectory } = edits();
		current = made;
		await made.want("window", place);
		const directory = gitDirectory();
		open.get(directory)!("config");
		open.get(directory)!("ORIG_HEAD");
		advance(600);
		await Bun.sleep(100);
		expect(reports).toEqual([]);
		for (const name of ["index", "HEAD", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", null]) {
			open.get(directory)!(name);
			advance(100);
			await until(() => reports.length === ["index", "HEAD", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", null].indexOf(name) + 1);
		}
		expect(reports).toHaveLength(6);
	});

	test(".git in the worktree's folder never counts", async () => {
		makeTree();
		const { edits: made, emit, advance, reports } = edits();
		current = made;
		await made.want("window", place);
		emit("", ".git");
		advance(600);
		await Bun.sleep(100);
		expect(reports).toEqual([]);
	});

	test("a Git that fails counts as not ignored, so the edit reports", async () => {
		makeTree();
		const { edits: made, emit, advance, reports } = edits({ git: join(root, "no-such-git") });
		current = made;
		await made.want("window", place);
		emit("", "debug.log");
		advance(100);
		await until(() => reports.length > 0);
		expect(reports).toEqual([place]);
	});

	test("a folder that appeared is watched, and reports once, since files may be in it already", async () => {
		makeTree();
		const { edits: made, emit, advance, reports, watched } = edits();
		current = made;
		await made.want("window", place);
		mkdirSync(join(linked, "fresh"));
		writeFileSync(join(linked, "fresh", "new.txt"), "hi\n");
		emit("", "fresh");
		advance(100);
		await until(() => reports.length > 0);
		expect(watched()).toContain("fresh");
		await Bun.sleep(50);
		expect(reports).toEqual([place]);
	});

	test("a new folder that Git ignores is not watched and reports nothing", async () => {
		makeTree();
		const { edits: made, emit, advance, reports, watched } = edits();
		current = made;
		await made.want("window", place);
		writeFileSync(join(linked, ".gitignore"), "node_modules/\n*.log\nother-modules/\n");
		mkdirSync(join(linked, "other-modules", "x"), { recursive: true });
		writeFileSync(join(linked, "other-modules", "x", "f.txt"), "ignored\n");
		emit("", "other-modules");
		advance(100);
		await Bun.sleep(300);
		expect(watched()).not.toContain("other-modules");
		expect(reports).toEqual([]);
	});

	test("a changed .gitignore lists the folders again and closes the watches of what is ignored now", async () => {
		makeTree();
		const { edits: made, emit, advance, watched } = edits();
		current = made;
		await made.want("window", place);
		expect(watched()).toContain("docs/deep");
		writeFileSync(join(linked, ".gitignore"), "node_modules/\n*.log\ndocs/\n");
		emit("", ".gitignore");
		advance(100);
		await until(() => !watched().includes("docs"));
		expect(watched()).toEqual(["", "src"]);
	});

	test("an event with no name lists the folders again and reports", async () => {
		makeTree();
		const { edits: made, emit, advance, reports } = edits();
		current = made;
		await made.want("window", place);
		emit("src", null);
		advance(100);
		await until(() => reports.length > 0);
		expect(reports).toEqual([place]);
	});

	test("events during a check make the next burst, so a second report follows the first", async () => {
		makeTree();
		const { edits: made, emit, advance, reports } = edits();
		current = made;
		await made.want("window", place);
		emit("src", "app.ts");
		advance(100);
		// The check of the first burst is running now.
		emit("", "README.md");
		advance(100);
		await until(() => reports.length === 2);
		await Bun.sleep(100);
		expect(reports).toEqual([place, place]);
	});

	test("past the cap one warning names the worktree and no file", async () => {
		makeTree();
		const { edits: made, warnings, watched } = edits({ maxFolders: 2 });
		current = made;
		await made.want("window", place);
		await made.want("phone", null);
		expect(watched()).toEqual(["", "docs"]);
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toContain(linked);
		expect(warnings[0]).not.toContain("x.md");
	});

	test("a watched folder that an event of its parent names is watched again, with those below it", async () => {
		makeTree();
		const { edits: made, emit, advance, reports, watched } = edits();
		current = made;
		await made.want("window", place);
		emit("", "docs");
		advance(100);
		await until(() => reports.length > 0);
		expect(watched()).toEqual(["", "docs", "docs/deep", "src"]);
		await Bun.sleep(50);
		// Closing and opening the watches made no event of its own.
		expect(reports).toEqual([place]);
	});

	// The stand-in Git is a shell script, which Windows does not run.
	test.skipIf(windows)("a listing that fails keeps the watches, and watches again what was just closed when it is there", async () => {
		makeTree();
		const flag = join(root, `fail-once-${cases}`);
		const script = join(root, `git-fails-once-${cases}.sh`);
		writeFileSync(script, `#!/bin/sh\nif [ "$3" = "ls-files" ] && [ -e "${flag}" ]; then rm "${flag}"; exit 1; fi\nexec git "$@"\n`);
		chmodSync(script, 0o755);
		const { edits: made, emit, advance, reports, watched } = edits({ git: script });
		current = made;
		await made.want("window", place);
		expect(watched()).toEqual(["", "docs", "docs/deep", "src"]);
		writeFileSync(flag, "");
		emit("", null);
		advance(100);
		await until(() => reports.length > 0);
		expect(existsSync(flag)).toBe(false);
		expect(watched()).toEqual(["", "docs", "docs/deep", "src"]);
		reports.length = 0;
		writeFileSync(flag, "");
		emit("", "docs");
		advance(100);
		await until(() => reports.length > 0);
		expect(existsSync(flag)).toBe(false);
		expect(watched()).toEqual(["", "docs", "docs/deep", "src"]);
	});

	test("an owner whose first want failed, asking again after another owner started the watch, still hears edits when that owner leaves", async () => {
		makeTree();
		let listedNow = false;
		const toggled = { known: async (path: string) => listedNow && path === primary ? listed() : null, fresh: async (path: string) => listedNow && path === primary ? listed() : null };
		const { edits: made, emit, advance, reports, watched } = edits({ find: toggled });
		current = made;
		await made.want("a", place);
		expect(watched()).toEqual([]);
		listedNow = true;
		await made.want("b", place);
		expect(watched()).not.toEqual([]);
		await made.want("a", place);
		await made.want("b", null);
		expect(watched()).not.toEqual([]);
		emit("src", "app.ts");
		advance(1000);
		await until(() => reports.length > 0, 1000);
		expect(reports).toEqual([place]);
	});

	test("repositories that left the list end their watches and their owners, and an owner may want the place again", async () => {
		makeTree();
		const { edits: made, emit, advance, reports, watched, open } = edits();
		current = made;
		await made.want("window", place);
		await made.want("phone", place);
		expect(watched()).not.toEqual([]);
		made.keepRepositories([primary]);
		expect(watched()).not.toEqual([]);
		made.keepRepositories([join(root, "other")]);
		expect(open.size).toBe(0);
		advance(1000);
		expect(reports).toEqual([]);
		await made.want("window", place);
		expect(watched()).not.toEqual([]);
		emit("src", "app.ts");
		advance(1000);
		await until(() => reports.length > 0, 1000);
		expect(reports).toEqual([place]);
	});

	test("stopping closes every watch and calls off every report", async () => {
		makeTree();
		const { edits: made, emit, advance, reports, open } = edits();
		await made.want("window", place);
		emit("src", "app.ts");
		made.stop();
		advance(1000);
		await Bun.sleep(50);
		expect(open.size).toBe(0);
		expect(reports).toEqual([]);
	});
});

describe.skipIf(windows)("closing a worktree stops its running Git", () => {
	test("many alternating wants and a want of nothing leave no Git running, and say nothing", async () => {
		makeTree();
		const pids = join(root, `pids-${cases}`);
		const script = join(root, `slow-git-${cases}.sh`);
		writeFileSync(script, `#!/bin/sh\necho $$ >> '${pids}'\nexec sleep 30\n`);
		chmodSync(script, 0o755);
		const { edits: made, warnings } = edits({ git: script });
		current = made;
		for (let round = 0; round < 6; round++) {
			const asking = made.want("window", place);
			await Bun.sleep(30);
			await made.want("window", null);
			await asking;
		}
		const started = existsSync(pids) ? readFileSync(pids, "utf8").split("\n").filter(line => line !== "").map(Number) : [];
		expect(started.length).toBeGreaterThan(0);
		const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
		await until(() => started.every(pid => !alive(pid)), 3000);
		expect(started.filter(alive)).toEqual([]);
		expect(warnings).toEqual([]);
	});
});

// Real folders, real watches, real timers, and real Git.
describe.skipIf(windows)("watching a real worktree", () => {
	function real() {
		makeTree();
		const reports: WatchedPlace[] = [];
		const made = createWorktreeEdits({ find: finders, onEdited: each => void reports.push(each), quietMilliseconds: 30, mostMilliseconds: 150, warn: () => {} });
		current = made;
		return { made, reports };
	}
	const settle = () => Bun.sleep(400);

	test("an edit of a tracked file reports", async () => {
		const { made, reports } = real();
		await made.want("window", place);
		writeFileSync(join(linked, "src", "app.ts"), "export const a = 1;\n");
		await until(() => reports.length > 0);
		expect(reports[0]).toEqual(place);
	});

	test("an ignored file and a write in node_modules report nothing", async () => {
		const { made, reports } = real();
		await made.want("window", place);
		writeFileSync(join(linked, "debug.log"), "noise\n");
		writeFileSync(join(linked, "node_modules", "pkg", "index.js"), "module.exports = 2;\n");
		mkdirSync(join(linked, "node_modules", "pkg", "lib"));
		await settle();
		expect(reports).toEqual([]);
	});

	test("a file in a folder that is new reports", async () => {
		const { made, reports } = real();
		await made.want("window", place);
		mkdirSync(join(linked, "fresh"));
		writeFileSync(join(linked, "fresh", "new.txt"), "hi\n");
		await until(() => reports.length > 0);
		expect(reports).toHaveLength(1);
		await settle();
		reports.length = 0;
		// The folder is watched now: another file in it reports on its own.
		writeFileSync(join(linked, "fresh", "second.txt"), "again\n");
		await until(() => reports.length > 0);
		expect(reports).toHaveLength(1);
	});

	test("staging reports, and so does a commit", async () => {
		const { made, reports } = real();
		await made.want("window", place);
		writeFileSync(join(linked, "README.md"), "changed\n");
		await until(() => reports.length > 0);
		await settle();
		reports.length = 0;
		git(linked, "add", "README.md");
		await until(() => reports.length > 0);
		expect(reports.length).toBeGreaterThan(0);
		await settle();
		reports.length = 0;
		git(linked, "commit", "-m", "Change the readme");
		await until(() => reports.length > 0);
		expect(reports.length).toBeGreaterThan(0);
	});

	test("the app's own reads report nothing, and leave files and refs intact", async () => {
		const { made, reports } = real();
		// A file whose time moved but not its text: a plain `git status` would refresh the index for it.
		const stale = join(linked, "src", "app.ts");
		const later = new Date(Date.now() + 5000);
		utimesSync(stale, later, later);
		await made.want("window", place);
		await settle();
		reports.length = 0;
		const before = fingerprint(linked);
		const status = await readGit(["-c", "core.fsmonitor=false", "status", "--porcelain"], { cwd: linked, timeoutMs: 20_000 });
		expect(status.started && status.exitCode).toBe(0);
		await readGit(["-c", "core.fsmonitor=false", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: linked, timeoutMs: 20_000 });
		await readGit(["-c", "core.fsmonitor=false", "check-ignore", "--stdin", "-z"], { cwd: linked, input: "debug.log\0", timeoutMs: 20_000 });
		await settle();
		expect(reports).toEqual([]);
		expect(fingerprint(linked)).toBe(before);
	});

	test("control: a plain git status, which may refresh the index, is heard, so the quiet of the app's reads means something", async () => {
		const { made, reports } = real();
		const stale = join(linked, "src", "app.ts");
		const later = new Date(Date.now() + 5000);
		utimesSync(stale, later, later);
		await made.want("window", place);
		await settle();
		reports.length = 0;
		const { GIT_OPTIONAL_LOCKS: _off, ...environment } = process.env;
		Bun.spawnSync(["git", "-C", linked, "status", "--porcelain"], { env: environment });
		await until(() => reports.length > 0, 2000);
		expect(reports.length).toBeGreaterThan(0);
	});

	/** A tracked folder with a nested one, committed in the linked worktree. */
	function trackLib(): void {
		mkdirSync(join(linked, "lib", "inner"), { recursive: true });
		writeFileSync(join(linked, "lib", "inner", "a.txt"), "one\n");
		writeFileSync(join(linked, "lib", "b.txt"), "b\n");
		git(linked, "add", "lib");
		git(linked, "commit", "-m", "Add lib");
	}

	test("a folder removed and restored, as by a branch switch, is heard again, nested folders too", async () => {
		const { made, reports } = real();
		trackLib();
		await made.want("window", place);
		rmSync(join(linked, "lib"), { recursive: true });
		await until(() => reports.length > 0);
		await settle();
		reports.length = 0;
		git(linked, "checkout", "--", "lib");
		await until(() => reports.length > 0);
		await settle();
		reports.length = 0;
		writeFileSync(join(linked, "lib", "inner", "a.txt"), "two\n");
		await until(() => reports.length > 0);
		expect(reports).toEqual([place]);
	});

	test("a folder removed and restored within one burst is heard again", async () => {
		const { made, reports } = real();
		trackLib();
		await made.want("window", place);
		rmSync(join(linked, "lib"), { recursive: true });
		git(linked, "checkout", "--", "lib");
		await until(() => reports.length > 0);
		await settle();
		reports.length = 0;
		writeFileSync(join(linked, "lib", "inner", "a.txt"), "three\n");
		await until(() => reports.length > 0);
		expect(reports).toEqual([place]);
		// No endless reports: it quiets down.
		await settle();
		reports.length = 0;
		await settle();
		expect(reports).toEqual([]);
	});

	test("stopped, nothing more is reported", async () => {
		const { made, reports } = real();
		await made.want("window", place);
		await made.want("window", null);
		writeFileSync(join(linked, "src", "app.ts"), "export const b = 2;\n");
		await settle();
		expect(reports).toEqual([]);
	});
});
