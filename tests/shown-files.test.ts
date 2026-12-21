import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { linkSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WatchCoverage } from "../src/bun/covered-watch";
import { createPhoneFileSaves } from "../src/bun/phone-file-saves";
import type { WatchDirectory } from "../src/bun/repository-watcher";
import { type ShownFiles, createShownFiles } from "../src/bun/shown-files";
import { createWorktreeFiles } from "../src/bun/worktree-files";
import type { Repository } from "../src/shared/model";
import { textDigest } from "../src/shared/phone/file-saves";
import type { Schedule } from "../src/shared/schedule";
import type { ShownFile, ShownFileNews } from "../src/shared/shown-files";
import { windows } from "./support/runtime";
import { fingerprint, git } from "./support/timber";

/*
 * What belongs to shown-files.ts (issues 923, 1016, 1017, and 1041): links and
 * `nlink`, symlink targets, path rules, the folder cap, removed and replaced
 * folders, ask ordering, and phone saves. Debounce, `hearsEveryChange`, watch
 * breaking, look-again, and timed checks are tested in tests/covered-watch.test.ts.
 */

let root: string;
let repository: string;
let outside: string;
let opened: ShownFiles[] = [];

async function until(found: () => boolean, what: string): Promise<void> {
	const end = Date.now() + 3000;
	while (!found()) {
		if (Date.now() > end) throw new Error(`Never heard ${what}.`);
		await Bun.sleep(10);
	}
}

const keyOf = (file: ShownFile) => JSON.stringify(file);

function fakeClock() {
	let time = 0;
	const tasks: { at: number; task: () => void; off: boolean }[] = [];
	const schedule: Schedule = (task, after) => {
		const entry = { at: time + after, task, off: false };
		tasks.push(entry);
		return () => {
			entry.off = true;
		};
	};
	const advance = async (milliseconds: number) => {
		const end = time + milliseconds;
		for (;;) {
			const next = tasks.filter(entry => !entry.off && entry.at <= end).sort((a, b) => a.at - b.at)[0];
			if (!next) break;
			time = Math.max(time, next.at);
			next.off = true;
			next.task();
			for (let i = 0; i < 16; i++) await Promise.resolve();
			await Bun.sleep(5);
		}
		time = Math.max(time, end);
		await Bun.sleep(5);
	};
	/** How long until each task that still waits, the soonest first. */
	const waits = () => tasks.filter(entry => !entry.off).map(entry => entry.at - time).sort((a, b) => a - b);
	return { schedule, now: () => time, advance, waits };
}

function watcher(hears = true, maxFolders?: number, watchDirectory?: WatchDirectory, clock?: { schedule: Schedule; now: () => number }) {
	const news: ShownFileNews[] = [];
	const warnings: string[] = [];
	const coverage = new Map<string, WatchCoverage[]>();
	const shown = createShownFiles({
		onNews: each => news.push(each),
		onCoverage: (file, state) => {
			const list = coverage.get(keyOf(file)) ?? [];
			list.push(state);
			coverage.set(keyOf(file), list);
		},
		hearsEveryChange: async () => hears,
		quietMilliseconds: 20,
		mostMilliseconds: 100,
		lookAgainMilliseconds: 40,
		warn: message => warnings.push(message),
		...(maxFolders === undefined ? {} : { maxFolders }),
		...(watchDirectory === undefined ? {} : { watchDirectory }),
		...(clock === undefined ? {} : { schedule: clock.schedule, now: clock.now }),
	});
	opened.push(shown);
	const changes = (file: ShownFile) => news.filter(each => keyOf(each.file) === keyOf(file)).length;
	const states = (file: ShownFile) => coverage.get(keyOf(file)) ?? [];
	const current = (file: ShownFile) => states(file).at(-1) ?? "unwatched";
	return { shown, news, warnings, changes, states, current };
}

const outsideFile = (name: string): ShownFile => ({ path: join(outside, name) });

describe.skipIf(windows)("shown-files: links, nlink, path rules, caps, and folders", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-shown-")));
		repository = join(root, "sample");
		outside = join(root, "notes");
		mkdirSync(outside);
		git(root, "init", "--initial-branch=main", repository);
		writeFileSync(join(repository, ".gitignore"), "*.log\n");
		mkdirSync(join(repository, "src"));
		writeFileSync(join(repository, "src", "app.ts"), "export {};\n");
		git(repository, "add", "--all");
		git(repository, "commit", "-m", "Files");
	});

	afterEach(() => {
		for (const shown of opened) shown.close();
		opened = [];
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("a file outside every worktree is covered, and a write, rename-save, delete, and recreate are heard", async () => {
		const file = outsideFile("plan.md");
		writeFileSync(file.path, "one\n");
		const { shown, current, changes } = watcher();
		await shown.watch({ ask: 1, files: [file] });
		expect(current(file)).toBe("covered");
		const start = changes(file);

		writeFileSync(file.path, "two\n");
		await until(() => changes(file) > start, "a write");
		const afterWrite = changes(file);
		writeFileSync(join(outside, ".plan.md.swp"), "three\n");
		renameSync(join(outside, ".plan.md.swp"), file.path);
		await until(() => changes(file) > afterWrite, "a save by rename");
		const afterRename = changes(file);
		unlinkSync(file.path);
		await until(() => changes(file) > afterRename, "a delete");
		const afterDelete = changes(file);
		writeFileSync(file.path, "four\n");
		await until(() => changes(file) > afterDelete, "the file made again");
	});

	test("an ignored file of a worktree is covered and heard, and watching writes nothing", async () => {
		writeFileSync(join(repository, "src", "debug.log"), "noise\n");
		const file: ShownFile = { repository, worktree: repository, path: "src/debug.log" };
		const status = git(repository, "status", "--porcelain");
		const before = fingerprint(repository);
		const clock = fakeClock();
		const { shown, current, changes } = watcher(true, undefined, undefined, clock);
		await shown.watch({ ask: 1, files: [file] });
		await clock.advance(0);
		expect(current(file)).toBe("covered");
		expect(fingerprint(repository)).toBe(before);
		const start = changes(file);

		writeFileSync(join(repository, "src", "debug.log"), "more noise\n");
		await Bun.sleep(20);
		await clock.advance(30);
		await until(() => changes(file) === start + 1, "a write to an ignored file");
		expect(git(repository, "status", "--porcelain")).toBe(status);
		const written = fingerprint(repository);
		await clock.advance(150);
		expect(changes(file)).toBe(start + 1);
		expect(fingerprint(repository)).toBe(written);
	});

	test("another file in the same folder is not news of the shown one, and two tabs make one watch", async () => {
		const file = outsideFile("quiet.md");
		writeFileSync(file.path, "quiet\n");
		const { shown, news, states } = watcher();
		await shown.watch({ ask: 1, files: [file, { ...file }] });
		expect(states(file)).toEqual(["covered"]);
		const afterOpen = news.length;
		writeFileSync(join(outside, "other.md"), "loud\n");
		await Bun.sleep(200);
		expect(news.length).toBe(afterOpen);
	});

	test("a file whose folder is missing is unwatched with no warning, and invalid paths are skipped", async () => {
		const missing = outsideFile("nowhere/plan.md");
		const relative: ShownFile = { path: "notes/plan.md" };
		const stepsOut: ShownFile = { repository, worktree: repository, path: "../notes/plan.md" };
		const { shown, current, warnings } = watcher();
		await shown.watch({ ask: 1, files: [missing, relative, stepsOut] });
		expect(current(missing)).toBe("unwatched");
		expect(current(relative)).toBe("unwatched");
		expect(current(stepsOut)).toBe("unwatched");
		expect(warnings).toEqual([]);
	});

	test("a file reached through a link, or with another name (nlink > 1), is watched, not covered", async () => {
		mkdirSync(join(root, "real"));
		writeFileSync(join(root, "real", "target.md"), "target\n");
		symlinkSync(join(root, "real"), join(outside, "linked-folder"));
		symlinkSync(join(root, "real", "target.md"), join(outside, "linked.md"));
		writeFileSync(join(outside, "one-name.md"), "one\n");
		linkSync(join(outside, "one-name.md"), join(root, "real", "two-names.md"));
		const throughFolder = outsideFile("linked-folder/target.md");
		const link = outsideFile("linked.md");
		const hardLink = outsideFile("one-name.md");
		const { shown, current } = watcher();
		await shown.watch({ ask: 1, files: [throughFolder, link, hardLink] });
		expect([current(throughFolder), current(link), current(hardLink)]).toEqual(["watched", "watched", "watched"]);
	});

	test("a missing folder becomes covered once created, without a second watch ask", async () => {
		const missingDir = join(outside, "later-dir");
		const file = outsideFile("later-dir/plan.md");
		const clock = fakeClock();
		const { shown, current, changes } = watcher(true, undefined, undefined, clock);
		await shown.watch({ ask: 1, files: [file] });
		expect(current(file)).toBe("unwatched");
		const start = changes(file);

		mkdirSync(missingDir);
		writeFileSync(file.path, "appeared\n");
		await clock.advance(2000);
		await until(() => current(file) === "covered", "missing folder watched on retry");
		expect(changes(file)).toBeGreaterThan(start);
	});

	test("editing a symlink's target in another folder is caught by the timed check", async () => {
		mkdirSync(join(root, "sym-target-dir"));
		const target = join(root, "sym-target-dir", "real.md");
		writeFileSync(target, "one\n");
		const linkPath = join(outside, "points-elsewhere.md");
		symlinkSync(target, linkPath);
		const file: ShownFile = { path: linkPath };
		const clock = fakeClock();
		const { shown, current, changes } = watcher(true, undefined, undefined, clock);
		await shown.watch({ ask: 1, files: [file] });
		expect(current(file)).toBe("watched");
		const start = changes(file);

		writeFileSync(target, "two, updated\n");
		await clock.advance(2000);
		expect(changes(file)).toBeGreaterThan(start);
		expect(current(file)).toBe("watched");
	});

	test("a missing file made as a link, or as another name, drops from covered to watched and reports changed", async () => {
		writeFileSync(join(root, "link-target.md"), "target\n");
		writeFileSync(join(outside, "first-name.md"), "first\n");
		const symlinked = outsideFile("later-link.md");
		const hardLinked = outsideFile("later-name.md");
		const { shown, current, changes } = watcher();
		await shown.watch({ ask: 1, files: [symlinked, hardLinked] });
		expect([current(symlinked), current(hardLinked)]).toEqual(["covered", "covered"]);
		const [symStart, hardStart] = [changes(symlinked), changes(hardLinked)];

		symlinkSync(join(root, "link-target.md"), symlinked.path);
		linkSync(join(outside, "first-name.md"), hardLinked.path);
		await until(() => current(symlinked) === "watched" && current(hardLinked) === "watched", "the links detected");
		expect(changes(symlinked)).toBeGreaterThan(symStart);
		expect(changes(hardLinked)).toBeGreaterThan(hardStart);
	});

	test("a plain file replaced by a link drops from covered to watched and reports changed", async () => {
		writeFileSync(join(root, "replacement.md"), "elsewhere\n");
		const file = outsideFile("replaced.md");
		writeFileSync(file.path, "plain\n");
		const { shown, current, changes } = watcher();
		await shown.watch({ ask: 1, files: [file] });
		expect(current(file)).toBe("covered");
		const start = changes(file);

		symlinkSync(join(root, "replacement.md"), join(outside, ".replaced.md.link"));
		renameSync(join(outside, ".replaced.md.link"), file.path);
		await until(() => current(file) === "watched", "the link renamed over it");
		expect(changes(file)).toBeGreaterThan(start);
	});

	test("a removed folder drops to unwatched and reports changed, and asking again once back covers it", async () => {
		const folder = join(outside, "build");
		mkdirSync(folder);
		const file = outsideFile("build/report.md");
		writeFileSync(file.path, "first\n");
		const { shown, current, changes } = watcher();
		await shown.watch({ ask: 1, files: [file] });
		rmSync(folder, { recursive: true });
		await until(() => current(file) === "unwatched", "the folder removed");
		const heard = changes(file);
		expect(heard).toBeGreaterThan(0);

		mkdirSync(folder);
		writeFileSync(file.path, "second\n");
		await shown.watch({ ask: 2, files: [file] });
		expect(current(file)).toBe("covered");
		writeFileSync(file.path, "third\n");
		await until(() => changes(file) > heard, "a write in the folder made again");
	});

	test("a newer ask wins over an older one still starting, and watching nothing ends every watch", async () => {
		const first = outsideFile("first.md");
		const second = outsideFile("second.md");
		writeFileSync(first.path, "1\n");
		writeFileSync(second.path, "2\n");
		const { shown, current, news } = watcher();
		await Promise.all([shown.watch({ ask: 1, files: [first] }), shown.watch({ ask: 2, files: [second] })]);
		expect(current(second)).toBe("covered");
		expect(current(first)).toBe("unwatched");

		writeFileSync(first.path, "one\n");
		await Bun.sleep(150);
		expect(news.filter(each => keyOf(each.file) === keyOf(first))).toEqual([]);

		await shown.watch({ ask: 3, files: [] });
		const told = news.length;
		writeFileSync(second.path, "two\n");
		await Bun.sleep(150);
		expect(news.length).toBe(told);
	});

	test("past the most folders, the files of the rest are unwatched", async () => {
		mkdirSync(join(outside, "a"));
		mkdirSync(join(outside, "b"));
		const inA = outsideFile("a/x.md");
		const alsoInA = outsideFile("a/y.md");
		const inB = outsideFile("b/x.md");
		const { shown, current } = watcher(true, 1);
		await shown.watch({ ask: 1, files: [inA, inB, alsoInA] });
		expect([current(inA), current(alsoInA), current(inB)]).toEqual(["covered", "covered", "unwatched"]);
	});

	test("a folder above renamed away and made again is watched again at the next ask", async () => {
		mkdirSync(join(outside, "above", "below"), { recursive: true });
		const file = outsideFile("above/below/moved.md");
		writeFileSync(file.path, "one\n");
		const clock = fakeClock();
		const { shown, current, changes } = watcher(true, undefined, undefined, clock);
		await shown.watch({ ask: 1, files: [file] });
		await clock.advance(0);
		// The check made as the watch starts reads the real file, in its own time. It is over once only the next one waits, 30 seconds away for a covered file.
		await until(() => JSON.stringify(clock.waits()) === "[30000]", "the end of the first check");
		const start = changes(file);
		renameSync(join(outside, "above"), join(outside, "above-moved"));
		mkdirSync(join(outside, "above", "below"), { recursive: true });
		writeFileSync(file.path, "two\n");
		await clock.advance(150);
		expect(changes(file)).toBe(start);

		await shown.watch({ ask: 2, files: [file] });
		expect(current(file)).toBe("covered");
		writeFileSync(file.path, "three\n");
		await clock.advance(200);
		expect(changes(file)).toBeGreaterThan(start);
	});

	test("a folder that cannot be watched warns once however often it is asked for", async () => {
		const file = outsideFile("refused.md");
		const refuse: WatchDirectory = () => {
			throw Object.assign(new Error("no more watches"), { code: "ENOSPC" });
		};
		const { shown, current, warnings } = watcher(true, undefined, refuse);
		await shown.watch({ ask: 1, files: [file] });
		await shown.watch({ ask: 2, files: [file] });
		expect(current(file)).toBe("unwatched");
		expect(warnings.length).toBe(1);
	});

	test("a file saved from a phone is news of the same file shown on the desktop (issue 823)", async () => {
		writeFileSync(join(repository, "src", "phone.ts"), "export {};\n");
		const file: ShownFile = { repository, worktree: repository, path: "src/phone.ts" };
		const { shown, current, changes } = watcher();
		await shown.watch({ ask: 1, files: [file] });
		expect(current(file)).toBe("covered");
		const start = changes(file);

		const listed: Repository = {
			path: repository, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
			worktrees: [{
				id: repository, path: repository, canonicalPath: repository, branch: "main", head: null, primary: true, detached: false, locked: false, prunable: false,
				pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
			}],
		};
		const saves = createPhoneFileSaves({
			allowed: () => true,
			files: createWorktreeFiles({ findRepository: async path => path === repository ? listed : null }),
			onSaved: () => {},
		});
		const owner = {};
		const bytes = new TextEncoder().encode("export const fromPhone = 1;\n");
		const { id } = saves.start(owner, { repository, worktree: repository, path: "src/phone.ts", size: bytes.length, base: textDigest("export {};\n") });
		saves.part(owner, { id, offset: 0, bytes });
		expect(await saves.finish(owner, id, () => true)).toMatchObject({ outcome: "saved", path: "src/phone.ts" });
		await until(() => changes(file) > start, "the phone's save");
	});
});
