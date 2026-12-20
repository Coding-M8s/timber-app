import { describe, expect, test } from "bun:test";
import { FILE_CHECK_MILLISECONDS, type FileViewerHost, createFileViewer } from "../src/mainview/store/file-viewer";
import { newFileView } from "../src/mainview/store/open-file";
import type { AppState, FileView } from "../src/mainview/store/state";
import { COVERED_FILE_CHECK_MILLISECONDS, type ShownFileNews, type ShownFileWatch } from "../src/shared/shown-files";
import type { OutsideFileRequest, WorktreeFileRequest, WorktreeFileResult, WorktreeFileWriteRequest, WorktreeFileWriteResult } from "../src/shared/worktree-files";

/*
 * The file viewer module on its own: a fake engine whose reads, stamps, and
 * saves answer at once unless a test holds them, a fake clock, and plain
 * state, with no component.
 */

const REPO = "/repo";
const W = "w";
const OTHER = "other";
const OUTSIDE = "/elsewhere/notes.txt";

/** A promise the test resolves when it chooses. */
function gate<T>() {
	let open!: (value: T) => void;
	const promise = new Promise<T>(resolve => {
		open = resolve;
	});
	return { promise, open };
}

/** Let every answer already given land. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const textResult = (path: string, text: string): WorktreeFileResult => ({ outcome: "read", path, content: { kind: "text", text, lines: text.split("\n").length } });
const textOf = (view: FileView | undefined) => (view?.result?.outcome === "read" && view.result.content.kind === "text" ? view.result.content.text : null);

/** What is on the pretend disk at a path: text, or a link that leads out. */
type OnDisk = { text: string } | { link: string };

function setup() {
	const worktreePaths: Record<string, string> = { [W]: "/repo/w", [OTHER]: "/repo/other" };
	// Each worktree's file tab has the worktree's id as its tab id here, and shows in its Workspace tab.
	const state: Pick<AppState, "files" | "shownDocs"> = { files: {}, shownDocs: {} };
	// The worktree whose Workspace tab is on screen, or null while another tab or a board covers it.
	const shown: { workspace: string | null } = { workspace: W };
	// The pretend disk, by worktree path and path, and outside every worktree by complete path.
	const disk = new Map<string, OnDisk>();
	const keyOf = (request: WorktreeFileRequest | OutsideFileRequest) => ("worktree" in request ? `${request.worktree}:${request.path}` : request.path);
	const stampOf = (key: string) => JSON.stringify(disk.get(key) ?? null);
	let holdReads = false;
	const heldReads: (() => void)[] = [];
	let holdStamps = false;
	const heldStamps: (() => void)[] = [];
	let holdSaves = false;
	let saveUnheard = false;
	const heldSaves: (() => void)[] = [];
	const reads: string[] = [];
	const stamps: string[] = [];
	const saves: WorktreeFileWriteRequest[] = [];
	const reloads: string[] = [];
	let stampsRunning = 0;
	let mostStampsRunning = 0;
	const timers: { task: () => void; milliseconds: number; cancelled: boolean }[] = [];
	// What the module asked the main process to watch, oldest first.
	const watches: ShownFileWatch[] = [];
	// Whether the window is watched, and whether the bridge to the main process throws, as before it is up.
	const watching = { window: true, fails: false };
	// The tabs the panes of worktree `W` show, besides its own file tab.
	const paneTabs: string[] = [];
	// The clock, which stands still unless each stamp is said to take some time.
	const clock = { time: 0, perStamp: 0 };

	/** Answer now, or once the test lets held answers go: what the disk holds then. */
	function answer<T>(hold: boolean, held: (() => void)[], value: () => T): Promise<T> {
		if (!hold) return Promise.resolve(value());
		const waiting = gate<T>();
		held.push(() => waiting.open(value()));
		return waiting.promise;
	}

	function readAt(key: string, path: string): WorktreeFileResult {
		const found = disk.get(key);
		if (found === undefined) return { outcome: "missing", path, message: `${path} is missing.` };
		if ("link" in found) return { outcome: "outside", path, message: `${path} leads out.`, target: found.link };
		return textResult(path, found.text);
	}

	const host: FileViewerHost = {
		engine: {
			readWorktreeFile: request => {
				reads.push(keyOf(request));
				return answer(holdReads, heldReads, () => readAt(keyOf(request), request.path));
			},
			readFileOutside: request => {
				reads.push(keyOf(request));
				return answer(holdReads, heldReads, () => readAt(keyOf(request), request.path));
			},
			readImageFile: () => Promise.reject(new Error("no pictures here")),
			readFileStamp: async request => {
				stamps.push(keyOf(request));
				clock.time += clock.perStamp;
				stampsRunning += 1;
				mostStampsRunning = Math.max(mostStampsRunning, stampsRunning);
				const stamp = await answer(holdStamps, heldStamps, () => stampOf(keyOf(request)));
				stampsRunning -= 1;
				return stamp;
			},
			watchShownFiles: watch => {
				if (watching.fails) throw new Error("the bridge is not up");
				watches.push(structuredClone(watch));
			},
			writeWorktreeFile: request => {
				saves.push(request);
				if (saveUnheard) return Promise.reject(new Error("the bridge is down"));
				return answer<WorktreeFileWriteResult>(holdSaves, heldSaves, () => {
					disk.set(`${request.worktree}:${request.path}`, { text: request.text });
					return { outcome: "saved", path: request.path, content: { kind: "text", text: request.text, lines: request.text.split("\n").length } };
				});
			},
		},
		state: () => state,
		update: patch => {
			Object.assign(state, patch);
			module.follow();
		},
		schedule: (task, milliseconds) => {
			const timer = { task, milliseconds, cancelled: false };
			timers.push(timer);
			return () => {
				timer.cancelled = true;
			};
		},
		watching: () => watching.window,
		// Time stands still: no check takes any, so none waits after another.
		now: () => clock.time,
		workspaceShown: () => shown.workspace,
		visibleTabs: id => (id === W ? paneTabs : []),
		reloadRepository: path => reloads.push(path),
		unheard: what => `No answer about ${what}.`,
	};
	const module = createFileViewer(host);

	return {
		state,
		shown,
		module,
		reads,
		stamps,
		saves,
		reloads,
		timers,
		watches,
		watching,
		clock,
		/** Show the file tab `id` of worktree `W` in a pane too, with the file `path`, read as `W`'s is. */
		async showInPane(id: string, path: string) {
			const view = { ...newFileView({ id, worktree: W, preview: false, repository: REPO, worktreePath: worktreePaths[W]!, path, wanted: path, outside: false, place: null }) };
			paneTabs.push(id);
			host.update({ files: { ...state.files, [id]: view } });
			await module.read(id);
			await settle();
		},
		/** News of the shown file of worktree `W` for the last ask, as the main process tells it. */
		news(news: ShownFileNews["news"], ask = watches.at(-1)?.ask ?? 0) {
			module.heard({ ask, file: { repository: REPO, worktree: worktreePaths[W]!, path: "notes.txt" }, news });
		},
		mostStampsRunning: () => mostStampsRunning,
		view: (worktreeId = W) => state.files[worktreeId],
		write(worktreeId: string, path: string, onDisk: OnDisk | null) {
			const key = `${worktreePaths[worktreeId]}:${path}`;
			if (onDisk === null) disk.delete(key);
			else disk.set(key, onDisk);
		},
		writeOutside(path: string, text: string) {
			disk.set(path, { text });
		},
		/** Open `path` in a worktree, as the store's `openFile` does, and read it. */
		async open(worktreeId: string, path: string) {
			const view = newFileView({ id: worktreeId, worktree: worktreeId, preview: false, repository: REPO, worktreePath: worktreePaths[worktreeId]!, path, wanted: path, outside: false, place: null });
			host.update({ files: { ...state.files, [worktreeId]: view }, shownDocs: { ...state.shownDocs, [worktreeId]: worktreeId } });
			await module.read(worktreeId);
			await settle();
		},
		holdReads(hold: boolean) {
			holdReads = hold;
			if (!hold) for (const release of heldReads.splice(0)) release();
		},
		holdStamps(hold: boolean) {
			holdStamps = hold;
			if (!hold) for (const release of heldStamps.splice(0)) release();
		},
		/** Whether the engine answers a save. */
		hearSaves(heard: boolean) {
			saveUnheard = !heard;
		},
		holdSaves(hold: boolean) {
			holdSaves = hold;
			if (!hold) for (const release of heldSaves.splice(0)) release();
		},
		/** Run the latest check the module asked the clock for, unless it was called off. */
		async tick() {
			const timer = timers.at(-1);
			if (timer && !timer.cancelled) {
				timer.cancelled = true;
				timer.task();
			}
			await settle();
		},
	};
}

describe("a late read over a draft", () => {
	test("a read that began before the first edit keeps the draft and the text it started from, and says the disk changed (274a187)", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		viewer.shown.workspace = null;
		await viewer.open(W, "notes.txt");
		viewer.holdReads(true);
		const late = viewer.module.read(W);
		await settle();
		// An agent writes the file while the person starts typing.
		viewer.write(W, "notes.txt", { text: "agent" });
		viewer.module.change(W, { mode: "edit", draft: "first, edited" });
		viewer.holdReads(false);
		await late;
		expect(viewer.view()?.draft).toBe("first, edited");
		expect(textOf(viewer.view())).toBe("first");
		expect(viewer.view()?.diskChange).toBe("changed");
		// A save checks against the text the edits started from, so the agent's text is not written over unasked.
		await viewer.module.save(W);
		expect(viewer.saves.at(-1)?.expected).toBe("first");
	});

	test("a read that began before a save does not land over the save's answer", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		viewer.shown.workspace = null;
		await viewer.open(W, "notes.txt");
		viewer.module.change(W, { mode: "edit", draft: "saved text" });
		viewer.holdReads(true);
		const late = viewer.module.read(W);
		await settle();
		expect(await viewer.module.save(W)).toBe(true);
		expect(viewer.view()?.saving).toBe(false);
		// The read answers only after the save ended, with the file as it was before the write.
		viewer.write(W, "notes.txt", { text: "first" });
		viewer.holdReads(false);
		await late;
		expect(textOf(viewer.view())).toBe("saved text");
		expect(viewer.view()?.draft).toBe("saved text");
		expect(viewer.reloads).toEqual([REPO]);
	});
	test("a read that began while a save ran does not land over the save's answer", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		viewer.shown.workspace = null;
		await viewer.open(W, "notes.txt");
		viewer.module.change(W, { mode: "edit", draft: "saved text" });
		viewer.holdSaves(true);
		const saved = viewer.module.save(W);
		await settle();
		// A read begins while the write is under way, and finds the file as it was before it.
		viewer.holdReads(true);
		const late = viewer.module.read(W);
		await settle();
		viewer.holdSaves(false);
		expect(await saved).toBe(true);
		viewer.write(W, "notes.txt", { text: "first" });
		viewer.holdReads(false);
		await late;
		expect(textOf(viewer.view())).toBe("saved text");
		expect(viewer.view()?.draft).toBe("saved text");
	});
});

describe("a link that leads out", () => {
	test("unsaved edits stay on the file, and the disk is said to have changed (5d4a528)", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		viewer.writeOutside(OUTSIDE, "outside text");
		viewer.shown.workspace = null;
		await viewer.open(W, "notes.txt");
		viewer.module.change(W, { mode: "edit", draft: "first, edited" });
		const memory = viewer.module.editMemory(W, "notes.txt");
		viewer.write(W, "notes.txt", { link: OUTSIDE });
		await viewer.module.read(W);
		expect(viewer.view()).toMatchObject({ path: "notes.txt", outside: false, draft: "first, edited", diskChange: "changed" });
		expect(memory.forgotten).toBe(false);
	});

	test("with nothing unsaved, its target shows read-only in its place, and the editor's memory goes", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		viewer.writeOutside(OUTSIDE, "outside text");
		viewer.shown.workspace = null;
		await viewer.open(W, "notes.txt");
		viewer.module.change(W, { mode: "edit", draft: "first" });
		const memory = viewer.module.editMemory(W, "notes.txt");
		viewer.write(W, "notes.txt", { link: OUTSIDE });
		await viewer.module.read(W);
		expect(viewer.view()).toMatchObject({ path: OUTSIDE, outside: true, draft: null, diskChange: null });
		expect(textOf(viewer.view())).toBe("outside text");
		expect(memory.forgotten).toBe(true);
		// The memory asked for again is a new one, for a new editor.
		expect(viewer.module.editMemory(W, OUTSIDE)).not.toBe(memory);
	});
});

describe("the disk check", () => {
	test("the shown file is checked at once, a file just read is not read again, and a new stamp reads it", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		await viewer.open(W, "notes.txt");
		// Shown: checked at once, and the stamp the read took says nothing changed since.
		expect(viewer.stamps.filter(key => key === "/repo/w:notes.txt").length).toBe(2);
		expect(viewer.reads).toEqual(["/repo/w:notes.txt"]);
		expect(viewer.timers.at(-1)?.milliseconds).toBe(FILE_CHECK_MILLISECONDS);
		// Nothing changed: the next check reads nothing.
		await viewer.tick();
		expect(viewer.reads.length).toBe(1);
		viewer.write(W, "notes.txt", { text: "agent" });
		await viewer.tick();
		expect(viewer.reads.length).toBe(2);
		expect(textOf(viewer.view())).toBe("agent");
	});

	test("a stamp heard while a save runs reads nothing, and the check after the save does", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		await viewer.open(W, "notes.txt");
		viewer.module.change(W, { mode: "edit", draft: "mine" });
		viewer.holdSaves(true);
		const saved = viewer.module.save(W);
		await settle();
		// The write is under way: the disk already holds something new, and the check hears it.
		viewer.write(W, "notes.txt", { text: "half" });
		await viewer.tick();
		expect(viewer.reads.length).toBe(1);
		viewer.holdSaves(false);
		expect(await saved).toBe(true);
		expect(textOf(viewer.view())).toBe("mine");
		// The stamp heard while saving was not kept, so the next check reads the saved file, which changes nothing shown.
		await viewer.tick();
		expect(viewer.reads.length).toBe(2);
		expect(textOf(viewer.view())).toBe("mine");
	});

	test("another file that shows while a check runs is checked once that check ends, never two at once", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		viewer.write(OTHER, "plan.md", { text: "plan" });
		viewer.shown.workspace = null;
		await viewer.open(W, "notes.txt");
		await viewer.open(OTHER, "plan.md");
		viewer.holdStamps(true);
		viewer.shown.workspace = W;
		viewer.module.follow();
		await settle();
		expect(viewer.stamps.at(-1)).toBe("/repo/w:notes.txt");
		// The other worktree shows while the check of the first file runs.
		viewer.shown.workspace = OTHER;
		viewer.module.follow();
		await settle();
		expect(viewer.stamps.at(-1)).toBe("/repo/w:notes.txt");
		viewer.holdStamps(false);
		await settle();
		// Checked at once, not after the clock.
		expect(viewer.stamps.at(-1)).toBe("/repo/other:plan.md");
		expect(viewer.mostStampsRunning()).toBe(1);
	});

	test("a save that wrote nothing forgets the stamp, so the next check reads again", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		await viewer.open(W, "notes.txt");
		viewer.module.change(W, { mode: "edit", draft: "mine" });
		viewer.hearSaves(false);
		expect(await viewer.module.save(W)).toBe(false);
		expect(viewer.view()?.saveProblem?.message).toContain("It may or may not have been saved.");
		expect(viewer.reloads).toEqual([]);
		// The stamp did not change, yet the next check reads, since a read dropped while the save ran may have had news.
		await viewer.tick();
		expect(viewer.reads.length).toBe(2);
	});
});

describe("the watch of the shown files (issue 923)", () => {
	const notes = { repository: REPO, worktree: "/repo/w", path: "notes.txt" };

	test("a window with nothing shown says so once, so the watches of a window loaded before end", () => {
		const viewer = setup();
		viewer.shown.workspace = null;
		viewer.module.follow();
		viewer.module.follow();
		expect(viewer.watches).toEqual([{ ask: 1, files: [] }]);
	});

	test("a watch the main process could not be asked for is asked for again on the next change, with a new number", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		viewer.watching.fails = true;
		await viewer.open(W, "notes.txt");
		expect(viewer.watches).toEqual([]);
		viewer.watching.fails = false;
		viewer.module.follow();
		viewer.module.follow();
		expect(viewer.watches.map(watch => watch.files)).toEqual([[notes]]);
		expect(viewer.watches[0]!.ask).toBeGreaterThan(1);
	});

	test("the shown file is watched, and no longer once its tab closes, the Workspace tab is covered, or the window hides", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		await viewer.open(W, "notes.txt");
		expect(viewer.watches.at(-1)?.files).toEqual([notes]);
		viewer.shown.workspace = null;
		viewer.module.follow();
		expect(viewer.watches.at(-1)?.files).toEqual([]);
		viewer.shown.workspace = W;
		viewer.module.follow();
		expect(viewer.watches.at(-1)?.files).toEqual([notes]);
		viewer.watching.window = false;
		viewer.module.follow();
		expect(viewer.watches.at(-1)?.files).toEqual([]);
		viewer.watching.window = true;
		viewer.module.follow();
		expect(viewer.watches.at(-1)?.files).toEqual([notes]);
		const { [W]: _closed, ...rest } = viewer.state.files;
		viewer.state.files = rest;
		viewer.module.follow();
		expect(viewer.watches.at(-1)?.files).toEqual([]);
		// Each ask has a new number, from the first, of nothing, before the file showed.
		expect(viewer.watches.map(watch => watch.ask)).toEqual([1, 2, 3, 4, 5, 6, 7]);
	});

	test("a covered file is checked at once, then only every 30 seconds, and a change heard reads it with no wait", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		await viewer.open(W, "notes.txt");
		const stamps = viewer.stamps.length;
		viewer.news("covered");
		await settle();
		// Checked once, for a change made before the watch ran.
		expect(viewer.stamps.length).toBe(stamps + 1);
		expect(viewer.timers.at(-1)?.milliseconds).toBe(COVERED_FILE_CHECK_MILLISECONDS);
		viewer.write(W, "notes.txt", { text: "agent" });
		viewer.news("changed");
		await settle();
		expect(textOf(viewer.view())).toBe("agent");
		expect(viewer.reads.length).toBe(2);
		expect(viewer.timers.at(-1)?.milliseconds).toBe(COVERED_FILE_CHECK_MILLISECONDS);
	});

	test("news of a file written all the time waits ten times as long as the last check took", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		await viewer.open(W, "notes.txt");
		viewer.clock.perStamp = 50;
		viewer.news("covered");
		await settle();
		const stamps = viewer.stamps.length;
		viewer.news("changed");
		await settle();
		// The check took 50 ms: the next one waits 500 ms after it, not at once.
		expect(viewer.stamps.length).toBe(stamps);
		expect(viewer.timers.at(-1)?.milliseconds).toBe(500);
		await viewer.tick();
		expect(viewer.stamps.length).toBe(stamps + 1);
	});

	test("news that comes while a check runs waits as long after it as news between checks does", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		await viewer.open(W, "notes.txt");
		viewer.news("covered");
		await settle();
		viewer.clock.perStamp = 50;
		viewer.holdStamps(true);
		await viewer.tick();
		const stamps = viewer.stamps.length;
		viewer.news("changed");
		viewer.holdStamps(false);
		await settle();
		expect(viewer.stamps.length).toBe(stamps);
		expect(viewer.timers.at(-1)?.milliseconds).toBe(500);
	});

	test("a change to a covered file that no watch told of asks for the watch again, as after a folder above it was renamed", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		await viewer.open(W, "notes.txt");
		viewer.news("covered");
		await settle();
		const asked = viewer.watches.length;
		viewer.write(W, "notes.txt", { text: "heard" });
		viewer.news("changed");
		await settle();
		expect(viewer.watches.length).toBe(asked);
		viewer.write(W, "notes.txt", { text: "not heard" });
		await viewer.tick();
		expect(textOf(viewer.view())).toBe("not heard");
		expect(viewer.watches.length).toBe(asked + 1);
	});

	test("a change heard to a file two tabs show asks for no new watch", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		await viewer.open(W, "notes.txt");
		await viewer.showInPane("pane", "notes.txt");
		// One file, however many tabs show it.
		expect(viewer.watches.at(-1)?.files).toEqual([notes]);
		viewer.news("covered");
		await settle();
		const asked = viewer.watches.length;
		viewer.write(W, "notes.txt", { text: "agent" });
		viewer.news("changed");
		await settle();
		expect(textOf(viewer.view())).toBe("agent");
		expect(textOf(viewer.state.files.pane)).toBe("agent");
		expect(viewer.watches.length).toBe(asked);
	});

	test("an uncovered file goes back to the 2 second check, and news of an older ask is dropped", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		await viewer.open(W, "notes.txt");
		viewer.news("covered");
		await settle();
		viewer.news("uncovered");
		await settle();
		expect(viewer.timers.at(-1)?.milliseconds).toBe(FILE_CHECK_MILLISECONDS);
		const stamps = viewer.stamps.length;
		viewer.news("covered", 0);
		await settle();
		expect(viewer.stamps.length).toBe(stamps);
		expect(viewer.timers.at(-1)?.milliseconds).toBe(FILE_CHECK_MILLISECONDS);
	});

	test("a change the timed check finds on an uncovered file asks for the watch again, since its folder may be back", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		await viewer.open(W, "notes.txt");
		viewer.news("uncovered");
		await settle();
		const asked = viewer.watches.length;
		await viewer.tick();
		expect(viewer.watches.length).toBe(asked);
		viewer.write(W, "notes.txt", { text: "made again" });
		await viewer.tick();
		expect(textOf(viewer.view())).toBe("made again");
		expect(viewer.watches.length).toBe(asked + 1);
		expect(viewer.watches.at(-1)?.files).toEqual([notes]);
	});

	test("a covered file saved here is read back when the save answers, not at the next timed check", async () => {
		const viewer = setup();
		viewer.write(W, "notes.txt", { text: "first" });
		await viewer.open(W, "notes.txt");
		viewer.news("covered");
		await settle();
		viewer.module.change(W, { mode: "edit", draft: "mine" });
		viewer.holdSaves(true);
		const saved = viewer.module.save(W);
		await settle();
		// The watch heard the write while it ran: that check takes no stamp.
		viewer.news("changed");
		await settle();
		const reads = viewer.reads.length;
		viewer.holdSaves(false);
		expect(await saved).toBe(true);
		await settle();
		// The check after the save finds the new stamp and reads the file, as it is on disk now.
		expect(viewer.reads.length).toBe(reads + 1);
		expect(viewer.timers.at(-1)?.milliseconds).toBe(COVERED_FILE_CHECK_MILLISECONDS);
	});
});
