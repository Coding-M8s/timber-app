import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { linkSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPhoneFileSaves } from "../src/bun/phone-file-saves";
import { type ShownFiles, createShownFiles } from "../src/bun/shown-files";
import { createWorktreeFiles } from "../src/bun/worktree-files";
import type { WatchDirectory } from "../src/bun/repository-watcher";
import type { Repository } from "../src/shared/model";
import { textDigest } from "../src/shared/phone/file-saves";
import { type Schedule, scheduleWithTimer } from "../src/shared/schedule";
import type { ShownFile, ShownFileNews } from "../src/shared/shown-files";
import { windows } from "./support/runtime";
import { fingerprint, git } from "./support/timber";

/*
 * The watch of the shown files' folders (issue 923), on real folders with the
 * app's own watch. Only whether the file system hears every change is
 * pretended, so the tests run on any Linux file system.
 */

let root: string;
let repository: string;
let outside: string;
let opened: ShownFiles[] = [];

/** Wait until `found` says yes, or fail after a while. */
async function until(found: () => boolean, what: string): Promise<void> {
	const end = Date.now() + 3000;
	while (!found()) {
		if (Date.now() > end) throw new Error(`Never heard ${what}.`);
		await Bun.sleep(10);
	}
}

const LOOK_AGAIN = 40;

/** The real clock, but each look once more waits until `fire`: a test decides when it runs. */
function lookByHand() {
	let waiting: (() => void)[] = [];
	const schedule: Schedule = (task, milliseconds) => {
		if (milliseconds !== LOOK_AGAIN) return scheduleWithTimer(task, milliseconds);
		let on = true;
		waiting.push(() => {
			if (on) task();
		});
		return () => {
			on = false;
		};
	};
	const fire = () => {
		const now = waiting;
		waiting = [];
		for (const run of now) run();
	};
	return { schedule, fire };
}

/** A watch called by hand: `event` is what the folder's watch hears. */
function pretendWatch() {
	const handle = { event: (_name: string | null) => {} };
	const watchDirectory: WatchDirectory = (_folder, _recursive, onEvent) => {
		handle.event = onEvent;
		return { close: () => {} };
	};
	return { handle, watchDirectory };
}

function watcher(hears = true, maxFolders?: number, watchDirectory?: WatchDirectory, schedule?: Schedule) {
	const news: ShownFileNews[] = [];
	const warnings: string[] = [];
	const shown = createShownFiles({
		onNews: each => news.push(each),
		hearsEveryChange: async () => hears,
		quietMilliseconds: 20,
		mostMilliseconds: 100,
		lookAgainMilliseconds: LOOK_AGAIN,
		warn: message => warnings.push(message),
		...(maxFolders === undefined ? {} : { maxFolders }),
		...(watchDirectory === undefined ? {} : { watchDirectory }),
		...(schedule === undefined ? {} : { schedule }),
	});
	opened.push(shown);
	const of = (file: ShownFile) => news.filter(each => JSON.stringify(each.file) === JSON.stringify(file)).map(each => each.news);
	return { shown, news, warnings, of, changes: (file: ShownFile) => of(file).filter(each => each === "changed").length };
}

const outsideFile = (name: string): ShownFile => ({ path: join(outside, name) });

// Links, and a removed folder heard, are not known on Windows.
describe.skipIf(windows)("watching the folders of the files in tabs", () => {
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

	test("a file outside every worktree is covered, and a write, a save by rename, a delete, and making it again are heard", async () => {
		const file = outsideFile("plan.md");
		writeFileSync(file.path, "one\n");
		const { shown, of, changes } = watcher();
		await shown.watch({ ask: 1, files: [file] });
		expect(of(file)).toEqual(["covered"]);

		writeFileSync(file.path, "two\n");
		await until(() => changes(file) === 1, "a write");
		// As an editor saves: a new file beside it, renamed over it.
		writeFileSync(join(outside, ".plan.md.swp"), "three\n");
		renameSync(join(outside, ".plan.md.swp"), file.path);
		await until(() => changes(file) === 2, "a save by rename");
		unlinkSync(file.path);
		await until(() => changes(file) === 3, "a delete");
		writeFileSync(file.path, "four\n");
		await until(() => changes(file) === 4, "the file made again");
	});

	test("an ignored file of a worktree is covered and heard, and watching writes nothing", async () => {
		writeFileSync(join(repository, "src", "debug.log"), "noise\n");
		const file: ShownFile = { repository, worktree: repository, path: "src/debug.log" };
		// Git's own status refreshes the index: taken first, so the fingerprint is of the folder as it stays.
		const status = git(repository, "status", "--porcelain");
		const before = fingerprint(repository);
		const { shown, of, changes } = watcher();
		await shown.watch({ ask: 1, files: [file] });
		expect(of(file)).toEqual(["covered"]);
		expect(fingerprint(repository)).toBe(before);

		writeFileSync(join(repository, "src", "debug.log"), "more noise\n");
		await until(() => changes(file) === 1, "a write to an ignored file");
		expect(git(repository, "status", "--porcelain")).toBe(status);
		// Past the look once more after the change, which only takes an lstat: nothing more is told or written.
		const written = fingerprint(repository);
		await Bun.sleep(150);
		expect(changes(file)).toBe(1);
		expect(fingerprint(repository)).toBe(written);
	});

	test("another file in the same folder is not news of the shown one", async () => {
		const file = outsideFile("quiet.md");
		writeFileSync(file.path, "quiet\n");
		const { shown, news } = watcher();
		await shown.watch({ ask: 1, files: [file] });
		writeFileSync(join(outside, "other.md"), "loud\n");
		await Bun.sleep(200);
		expect(news.map(each => each.news)).toEqual(["covered"]);
	});

	test("two tabs of one file make one watched file", async () => {
		const file = outsideFile("twice.md");
		writeFileSync(file.path, "once\n");
		const { shown, news } = watcher();
		await shown.watch({ ask: 1, files: [file, { ...file }] });
		expect(news).toEqual([{ ask: 1, file, news: "covered" }]);
	});

	test("a file system not known to hear every change is watched, not unwatched, and changes are still told", async () => {
		const file = outsideFile("network.md");
		writeFileSync(file.path, "far\n");
		const { shown, of, changes } = watcher(false);
		await shown.watch({ ask: 1, files: [file] });
		expect(of(file)).toEqual(["watched"]);
		writeFileSync(file.path, "farther\n");
		await until(() => changes(file) === 1, "a write");
		// Its watch runs: nothing says unwatched, so the window's check that finds the change asks nothing more (issue 1016).
		expect(new Set(of(file))).toEqual(new Set(["watched", "changed"]));
		await shown.watch({ ask: 2, files: [file] });
		expect(of(file).at(-1)).toBe("watched");
	});

	test("a file whose folder is missing, and paths that break the rules, are unwatched and watch nothing", async () => {
		const missing = outsideFile("nowhere/plan.md");
		const relative: ShownFile = { path: "notes/plan.md" };
		const stepsOut: ShownFile = { repository, worktree: repository, path: "../notes/plan.md" };
		const { shown, news, warnings } = watcher();
		await shown.watch({ ask: 1, files: [missing, relative, stepsOut] });
		expect(news.map(each => each.news)).toEqual(["unwatched", "unwatched", "unwatched"]);
		expect(warnings).toEqual([]);
	});

	test("a file reached through a link, or with another name, is watched, not covered", async () => {
		mkdirSync(join(root, "real"));
		writeFileSync(join(root, "real", "target.md"), "target\n");
		symlinkSync(join(root, "real"), join(outside, "linked-folder"));
		symlinkSync(join(root, "real", "target.md"), join(outside, "linked.md"));
		writeFileSync(join(outside, "one-name.md"), "one\n");
		linkSync(join(outside, "one-name.md"), join(root, "real", "two-names.md"));
		const throughFolder = outsideFile("linked-folder/target.md");
		const link = outsideFile("linked.md");
		const hardLink = outsideFile("one-name.md");
		const { shown, of } = watcher();
		await shown.watch({ ask: 1, files: [throughFolder, link, hardLink] });
		expect([of(throughFolder), of(link), of(hardLink)]).toEqual([["watched"], ["watched"], ["watched"]]);
	});

	test("a removed folder makes its files unwatched and changed, and asking again once it is back covers them", async () => {
		const folder = join(outside, "build");
		mkdirSync(folder);
		const file = outsideFile("build/report.md");
		writeFileSync(file.path, "first\n");
		const { shown, of, changes } = watcher();
		await shown.watch({ ask: 1, files: [file] });
		rmSync(folder, { recursive: true });
		await until(() => of(file).includes("unwatched"), "the folder removed");
		const heard = changes(file);
		expect(heard).toBeGreaterThan(0);

		mkdirSync(folder);
		writeFileSync(file.path, "second\n");
		await Bun.sleep(150);
		// The old watch heard nothing of the new folder.
		expect(changes(file)).toBe(heard);
		await shown.watch({ ask: 2, files: [file] });
		expect(of(file).at(-1)).toBe("covered");
		writeFileSync(file.path, "third\n");
		await until(() => changes(file) === heard + 1, "a write in the folder made again");
	});

	test("a file only watched whose folder is removed turns unwatched and changed, and asking again once it is back watches it again", async () => {
		const folder = join(outside, "share");
		mkdirSync(folder);
		const file = outsideFile("share/report.md");
		writeFileSync(file.path, "first\n");
		const { shown, of, changes } = watcher(false);
		await shown.watch({ ask: 1, files: [file] });
		expect(of(file)).toEqual(["watched"]);
		rmSync(folder, { recursive: true });
		// No watch runs now: the window's next check that finds a change asks again (issue 1016).
		await until(() => of(file).includes("unwatched"), "the folder removed");
		const heard = changes(file);

		mkdirSync(folder);
		writeFileSync(file.path, "second\n");
		await shown.watch({ ask: 2, files: [file] });
		expect(of(file).at(-1)).toBe("watched");
		writeFileSync(file.path, "third\n");
		await until(() => changes(file) > heard, "a write in the folder made again");
	});

	test("watching nothing ends every watch, and nothing more is told", async () => {
		const file = outsideFile("closed.md");
		writeFileSync(file.path, "open\n");
		const { shown, news } = watcher();
		await shown.watch({ ask: 1, files: [file] });
		await shown.watch({ ask: 2, files: [] });
		const told = news.length;
		writeFileSync(file.path, "closed\n");
		await Bun.sleep(200);
		expect(news.length).toBe(told);
	});

	test("a newer ask wins over an older one still starting", async () => {
		const first = outsideFile("first.md");
		const second = outsideFile("second.md");
		writeFileSync(first.path, "1\n");
		writeFileSync(second.path, "2\n");
		const { shown, news } = watcher();
		await Promise.all([shown.watch({ ask: 1, files: [first] }), shown.watch({ ask: 2, files: [second] })]);
		expect(news).toEqual([{ ask: 2, file: second, news: "covered" }]);
		writeFileSync(first.path, "one\n");
		await Bun.sleep(200);
		expect(news.length).toBe(1);
	});

	test("past the most folders, the files of the rest are unwatched", async () => {
		mkdirSync(join(outside, "a"));
		mkdirSync(join(outside, "b"));
		const inA = outsideFile("a/x.md");
		const alsoInA = outsideFile("a/y.md");
		const inB = outsideFile("b/x.md");
		const { shown, of } = watcher(true, 1);
		await shown.watch({ ask: 1, files: [inA, inB, alsoInA] });
		expect([of(inA), of(alsoInA), of(inB)]).toEqual([["covered"], ["covered"], ["unwatched"]]);
	});

	test("a folder above renamed away and made again is watched again at the next ask", async () => {
		mkdirSync(join(outside, "above", "below"), { recursive: true });
		const file = outsideFile("above/below/moved.md");
		writeFileSync(file.path, "one\n");
		const { shown, of, changes } = watcher();
		await shown.watch({ ask: 1, files: [file] });
		renameSync(join(outside, "above"), join(outside, "above-moved"));
		mkdirSync(join(outside, "above", "below"), { recursive: true });
		writeFileSync(file.path, "two\n");
		await Bun.sleep(150);
		// Nothing tells the old watch: the window's timed check finds the change and asks again.
		expect(changes(file)).toBe(0);
		await shown.watch({ ask: 2, files: [file] });
		expect(of(file)).toEqual(["covered", "covered"]);
		writeFileSync(file.path, "three\n");
		await until(() => changes(file) === 1, "a write in the folder made again");
	});

	test("a folder that cannot be watched is unwatched, and told once however often it is asked for", async () => {
		const file = outsideFile("refused.md");
		const refuse: WatchDirectory = () => {
			throw Object.assign(new Error("no more watches"), { code: "ENOSPC" });
		};
		const { shown, of, warnings } = watcher(true, undefined, refuse);
		await shown.watch({ ask: 1, files: [file] });
		await shown.watch({ ask: 2, files: [file] });
		expect(of(file)).toEqual(["unwatched", "unwatched"]);
		expect(warnings.length).toBe(1);
	});

	test("a watch that breaks makes its files unwatched and changed, and a report on its way is called off at close", async () => {
		const file = outsideFile("broken.md");
		let fail: (error: unknown) => void = () => {};
		let event: (name: string | null) => void = () => {};
		const pretend: WatchDirectory = (_folder, _recursive, onEvent, onError) => {
			event = onEvent;
			fail = onError;
			return { close: () => {} };
		};
		const { shown, of, warnings } = watcher(true, undefined, pretend);
		await shown.watch({ ask: 1, files: [file] });
		fail(new Error("gone"));
		expect(of(file)).toEqual(["covered", "unwatched", "changed"]);
		expect(warnings.length).toBe(1);
		await shown.watch({ ask: 2, files: [file] });
		event("broken.md");
		shown.close();
		await Bun.sleep(150);
		expect(of(file)).toEqual(["covered", "unwatched", "changed", "covered"]);
	});

	test("a missing file made as a link, or as another name of a file, turns watched, then changed", async () => {
		writeFileSync(join(root, "link-target.md"), "target\n");
		writeFileSync(join(outside, "first-name.md"), "first\n");
		const symlinked = outsideFile("later-link.md");
		const hardLinked = outsideFile("later-name.md");
		const { shown, of } = watcher();
		await shown.watch({ ask: 1, files: [symlinked, hardLinked] });
		expect([of(symlinked), of(hardLinked)]).toEqual([["covered"], ["covered"]]);

		symlinkSync(join(root, "link-target.md"), symlinked.path);
		linkSync(join(outside, "first-name.md"), hardLinked.path);
		await until(() => of(symlinked).includes("changed") && of(hardLinked).includes("changed"), "the links made");
		expect(of(symlinked).slice(0, 3)).toEqual(["covered", "watched", "changed"]);
		expect(of(hardLinked).slice(0, 3)).toEqual(["covered", "watched", "changed"]);
	});

	test("a plain file replaced by a link turns watched, then changed", async () => {
		writeFileSync(join(root, "replacement.md"), "elsewhere\n");
		const file = outsideFile("replaced.md");
		writeFileSync(file.path, "plain\n");
		const { shown, of } = watcher();
		await shown.watch({ ask: 1, files: [file] });
		expect(of(file)).toEqual(["covered"]);

		symlinkSync(join(root, "replacement.md"), join(outside, ".replaced.md.link"));
		renameSync(join(outside, ".replaced.md.link"), file.path);
		await until(() => of(file).includes("changed"), "the link renamed over it");
		expect(of(file).slice(0, 3)).toEqual(["covered", "watched", "changed"]);
		expect(of(file).filter(each => each === "watched").length).toBe(1);
	});

	test("a change whose event is dropped is told at the look once more, and a file left alone is told once", async () => {
		const file = outsideFile("dropped.md");
		writeFileSync(file.path, "one\n");
		const { handle, watchDirectory } = pretendWatch();
		const looks = lookByHand();
		const { shown, of, changes } = watcher(true, undefined, watchDirectory, looks.schedule);
		await shown.watch({ ask: 1, files: [file] });
		writeFileSync(file.path, "two\n");
		handle.event("dropped.md");
		await until(() => changes(file) === 1, "the first change");
		// The second write's event is dropped, as Bun can drop one while it handles the one before.
		writeFileSync(file.path, "three, longer\n");
		looks.fire();
		await until(() => changes(file) === 2, "the change with no event");
		// Its own look once more finds nothing new.
		looks.fire();
		await Bun.sleep(50);
		expect(of(file)).toEqual(["covered", "changed", "changed"]);
	});

	test("close and an empty ask call off a look once more on its way", async () => {
		const file = outsideFile("called-off.md");
		writeFileSync(file.path, "one\n");
		for (const end of ["close", "empty ask"] as const) {
			const { handle, watchDirectory } = pretendWatch();
			const looks = lookByHand();
			const { shown, changes } = watcher(true, undefined, watchDirectory, looks.schedule);
			await shown.watch({ ask: 1, files: [file] });
			handle.event("called-off.md");
			await until(() => changes(file) === 1, "the change");
			if (end === "close") shown.close();
			else await shown.watch({ ask: 2, files: [] });
			writeFileSync(file.path, `after ${end}\n`);
			looks.fire();
			await Bun.sleep(50);
			expect(changes(file)).toBe(1);
		}
	});

	test("an entry that is not a file is left out, and the rest are watched", async () => {
		const file = outsideFile("kept.md");
		const { shown, news } = watcher();
		await shown.watch({ ask: 1, files: [null, 7, file] as unknown as ShownFile[] });
		expect(news).toEqual([{ ask: 1, file, news: "covered" }]);
	});
	test("a file saved from a phone is news of the same file shown on the desktop, so its tab reads it again (issue 823)", async () => {
		writeFileSync(join(repository, "src", "phone.ts"), "export {};\n");
		const file: ShownFile = { repository, worktree: repository, path: "src/phone.ts" };
		const { shown, of, changes } = watcher();
		await shown.watch({ ask: 1, files: [file] });
		expect(of(file)).toEqual(["covered"]);

		// The phone's save as the main process makes it: the bridge's saves over the desktop's own worktree files.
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
		await until(() => changes(file) === 1, "the phone's save");
	});
});
