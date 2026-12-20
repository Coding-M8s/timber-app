import { describe, expect, test } from "bun:test";
import { createFileTree } from "../src/mainview/store/file-tree";
import type { AppState } from "../src/mainview/store/state";
import type { FileChange, FileChangesRequest, FileChangesResult } from "../src/shared/file-changes";
import type { Repository, Worktree } from "../src/shared/model";
import { defaultPreferences } from "../src/shared/preferences";
import type { FolderEntry, WorktreeFolderRequest, WorktreeFolderResult, WorktreeFolderWatch } from "../src/shared/worktree-folders";

/*
 * The file tree module on its own: a fake engine whose folder lists and
 * marks answer at once unless a test holds them, and plain state, with no
 * store or component. Each update runs the module's `follow`, as the store's
 * does.
 */

const REPO = "/repo";
const OTHER_REPO = "/other";

/** Let every answer already given land. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const worktree = (id: string, path: string, pathExists = true) => ({ id, path, pathExists }) as Worktree;
const repository = (path: string, worktrees: Worktree[]) => ({ path, worktrees }) as Repository;
const entry = (path: string, kind: "file" | "folder" = "file"): FolderEntry => ({ name: path.split("/").at(-1)!, path, kind, ignored: false });
const changed = (path: string): FileChange => ({ area: "unstaged", kind: "modified", path, previousPath: null, added: 1, removed: 0, version: "" });

type FolderAnswer = (request: WorktreeFolderRequest) => WorktreeFolderResult;

function setup() {
	const w = worktree("w", "/repo/w");
	const other = worktree("o", "/repo/o");
	const state: Pick<AppState, "fileTree" | "repositories" | "preferences"> = {
		fileTree: { trees: {} },
		repositories: [repository(REPO, [w, other])],
		preferences: { ...defaultPreferences(), showIgnoredFiles: false },
	};
	const view = { panel: true, selected: w as Worktree | null, attending: true };
	const lists: WorktreeFolderRequest[] = [];
	const markReads: FileChangesRequest[] = [];
	const watches: (WorktreeFolderWatch | null)[] = [];
	let watchFails = false;
	let updates = 0;
	// What each folder holds, by worktree path and folder.
	const folders = new Map<string, FolderAnswer>();
	let changes: FileChange[] = [];
	let marksFail = false;
	const held: { lists: (() => void)[]; marks: (() => void)[] } = { lists: [], marks: [] };
	const hold = { lists: false, marks: false };

	function answer<T>(holding: boolean, queue: (() => void)[], value: () => T): Promise<T> {
		if (!holding) return Promise.resolve(value());
		return new Promise<T>(resolve => queue.push(() => resolve(value())));
	}

	const module = createFileTree({
		engine: {
			listWorktreeFolder: request => {
				lists.push(request);
				return answer(hold.lists, held.lists, () => (folders.get(`${request.worktree}:${request.folder}`) ?? (() => ({ outcome: "listed", folder: request.folder, entries: [], more: 0 })))(request));
			},
			readFileChanges: request => {
				markReads.push(request);
				return answer<FileChangesResult>(hold.marks, held.marks, () => (marksFail
					? { outcome: "failed", message: "Git is busy" } as FileChangesResult
					: { outcome: "read", files: changes, more: false, compared: "uncommitted", base: { kind: "none" }, hasCommit: true, operation: null, detached: false } as unknown as FileChangesResult));
			},
			watchWorktreeFolders: watch => {
				if (watchFails) throw new Error("the bridge is not up");
				watches.push(structuredClone(watch));
			},
		},
		state: () => state,
		shown: () => {
			if (!view.panel || view.selected === null) return null;
			const found = state.repositories.find(each => each.worktrees.includes(view.selected!));
			return found ? { repository: found, worktree: view.selected } : null;
		},
		attending: () => view.attending,
		update: patch => {
			updates += 1;
			Object.assign(state, patch);
			module.follow();
		},
	});

	return {
		module, state, view, lists, markReads, watches, folders, w, other,
		setChanges: (files: FileChange[]) => void (changes = files),
		failMarks: (fails: boolean) => void (marksFail = fails),
		failWatch: (fails: boolean) => void (watchFails = fails),
		hold,
		/** Let held answers go, oldest first unless said. */
		release: (kind: "lists" | "marks", newestFirst = false) => {
			const going = held[kind].splice(0);
			for (const go of newestFirst ? going.reverse() : going) go();
		},
		updates: () => updates,
		tree: (id = "w") => state.fileTree.trees[id],
		/** Change the state from outside the module, as the store does. */
		change: (patch: Partial<AppState>) => {
			Object.assign(state, patch);
			module.follow();
		},
		listed: () => lists.map(request => `${request.worktree}:${request.folder}`),
	};
}

describe("following the Files panel", () => {
	test("the first look reads the worktree's own folder and its marks, and watches it", async () => {
		const t = setup();
		t.folders.set("/repo/w:", request => ({ outcome: "listed", folder: request.folder, entries: [entry("src", "folder"), entry("README.md")], more: 0 }));
		t.setChanges([changed("README.md")]);
		t.module.follow();
		await settle();
		expect(t.listed()).toEqual(["/repo/w:"]);
		expect(t.lists[0]).toMatchObject({ repository: REPO, ignored: false });
		expect(t.markReads).toEqual([{ repository: REPO, worktree: "/repo/w", compare: "uncommitted" }]);
		expect(t.tree()?.listings[""]?.entries?.map(each => each.path)).toEqual(["src", "README.md"]);
		expect(t.tree()?.marks?.files).toEqual({ "README.md": "modified" });
		expect(t.watches).toEqual([{ repository: REPO, worktree: "/repo/w", folders: [""] }]);
	});

	test("does nothing while the store does not attend", () => {
		const t = setup();
		t.view.attending = false;
		t.module.follow();
		expect(t.lists).toEqual([]);
		expect(t.watches).toEqual([]);
		expect(t.tree()).toBeUndefined();
	});

	test("the panel hidden watches nothing, and shown again reads what shows again, marks only for a newly listed worktree", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		t.module.toggle("w", "src", true);
		await settle();
		t.view.panel = false;
		t.module.follow();
		expect(t.watches.at(-1)).toBeNull();
		t.view.panel = true;
		t.module.follow();
		await settle();
		expect(t.listed()).toEqual(["/repo/w:", "/repo/w:src", "/repo/w:", "/repo/w:src"]);
		// Hidden forgets the marked worktree, so it is read again on the way back.
		expect(t.markReads).toHaveLength(2);
		expect(t.watches.at(-1)).toEqual({ repository: REPO, worktree: "/repo/w", folders: ["", "src"] });
	});

	test("a worktree whose folder is gone watches nothing, and reads again once it is back", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		const gone = worktree("w", "/repo/w", false);
		t.view.selected = gone;
		t.change({ repositories: [repository(REPO, [gone])] });
		expect(t.watches.at(-1)).toBeNull();
		expect(t.lists).toHaveLength(1);
		const back = worktree("w", "/repo/w");
		t.view.selected = back;
		t.change({ repositories: [repository(REPO, [back])] });
		await settle();
		expect(t.lists).toHaveLength(2);
		expect(t.markReads).toHaveLength(2);
	});

	test("another worktree, and back, reads what shows again", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		t.view.selected = t.other;
		t.module.follow();
		await settle();
		t.view.selected = t.w;
		t.module.follow();
		await settle();
		expect(t.listed()).toEqual(["/repo/w:", "/repo/o:", "/repo/w:"]);
		expect(t.watches.map(watch => watch?.worktree)).toEqual(["/repo/w", "/repo/o", "/repo/w"]);
	});

	test("Show ignored files changed reads what shows again, with ignored entries", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		t.change({ preferences: { ...t.state.preferences, showIgnoredFiles: true } });
		await settle();
		expect(t.lists.map(request => request.ignored)).toEqual([false, true]);
	});

	test("the same worktree listed as a new object reads its marks again, the same object does not", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		t.module.follow();
		expect(t.markReads).toHaveLength(1);
		const again = worktree("w", "/repo/w");
		t.view.selected = again;
		t.change({ repositories: [repository(REPO, [again, t.other])] });
		await settle();
		expect(t.markReads).toHaveLength(2);
		// The folders are not read again: the tree is the same worktree's.
		expect(t.listed()).toEqual(["/repo/w:"]);
	});

	test("the same identity at another path starts a new tree", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		t.module.toggle("w", "src", true);
		await settle();
		t.hold.lists = true;
		t.module.readFolder("w", "src");
		const moved = worktree("w", "/repo/moved");
		t.view.selected = moved;
		t.change({ repositories: [repository(REPO, [moved, t.other])] });
		t.release("lists");
		await settle();
		expect(t.tree()).toMatchObject({ worktree: "/repo/moved", expanded: [] });
		expect(Object.keys(t.tree()!.listings)).toEqual([""]);
		expect(t.watches.at(-1)).toEqual({ repository: REPO, worktree: "/repo/moved", folders: [""] });
	});

	test("a tree of a worktree that left the list is forgotten", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		t.view.selected = null;
		t.change({ repositories: [repository(REPO, [t.other])] });
		expect(t.state.fileTree.trees).toEqual({});
	});

	test("with nothing shown, the first look tells the engine to watch nothing, once", () => {
		const t = setup();
		t.view.panel = false;
		t.module.follow();
		t.module.follow();
		expect(t.watches).toEqual([null]);
		expect(t.lists).toEqual([]);
	});

	test("the engine is told the watch only when it changes, and again after it could not be", async () => {
		const t = setup();
		t.failWatch(true);
		t.module.follow();
		await settle();
		expect(t.watches).toEqual([]);
		t.failWatch(false);
		t.module.follow();
		t.module.follow();
		expect(t.watches).toEqual([{ repository: REPO, worktree: "/repo/w", folders: [""] }]);
	});
});

describe("reading folders", () => {
	test("opening a folder reads it and widens the watch; opening it again does nothing", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		const before = t.updates();
		t.module.toggle("w", "src", true);
		await settle();
		expect(t.listed()).toEqual(["/repo/w:", "/repo/w:src"]);
		expect(t.watches.at(-1)?.folders).toEqual(["", "src"]);
		const after = t.updates();
		expect(after).toBeGreaterThan(before);
		t.module.toggle("w", "src", true);
		expect(t.updates()).toBe(after);
		expect(t.lists).toHaveLength(2);
	});

	test("closing a folder reads nothing and narrows the watch; Collapse all closes every folder", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		t.module.toggle("w", "src", true);
		t.module.toggle("w", "docs", true);
		await settle();
		t.module.toggle("w", "docs", false);
		expect(t.watches.at(-1)?.folders).toEqual(["", "src"]);
		t.module.closeAll("w");
		expect(t.tree()?.expanded).toEqual([]);
		expect(t.watches.at(-1)?.folders).toEqual([""]);
		expect(t.lists).toHaveLength(3);
	});

	test("only the latest answer for a folder lands", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		t.folders.set("/repo/w:", request => ({ outcome: "listed", folder: request.folder, entries: [entry(`answer-${t.lists.indexOf(request)}`)], more: 0 }));
		t.hold.lists = true;
		void t.module.readFolder("w", "");
		void t.module.readFolder("w", "");
		// The newer read answers first, then the older one, which is dropped.
		t.release("lists", true);
		await settle();
		expect(t.tree()?.listings[""]).toMatchObject({ reading: false, entries: [entry("answer-2")] });
		expect(t.lists).toHaveLength(3);
	});

	test("an answer for a tree of another worktree at that identity is dropped", async () => {
		const t = setup();
		t.folders.set("/repo/w:", request => ({ outcome: "listed", folder: request.folder, entries: [entry("old.txt")], more: 0 }));
		t.module.follow();
		await settle();
		t.hold.lists = true;
		void t.module.readFolder("w", "");
		// Another tree at that identity, its own folder listed, with no new read of it.
		const replaced = { repository: REPO, worktree: "/repo/moved", expanded: [], listings: { "": { entries: [entry("new.txt")], more: 0, reading: false, failure: null } } };
		t.state.fileTree = { trees: { w: replaced } };
		t.release("lists");
		await settle();
		expect(t.tree()).toEqual(replaced);
	});

	test("an answer for a folder closed meanwhile is dropped", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		t.hold.lists = true;
		t.module.toggle("w", "src", true);
		t.module.toggle("w", "src", false);
		t.release("lists");
		await settle();
		expect(t.tree()?.listings.src).toBeUndefined();
	});

	test("a folder that went away closes; the worktree's own folder says why", async () => {
		const t = setup();
		t.folders.set("/repo/w:", request => ({ outcome: "missing", folder: request.folder, message: "The folder is gone." }));
		t.folders.set("/repo/w:src", request => ({ outcome: "missing", folder: request.folder, message: "gone" }));
		t.module.follow();
		await settle();
		t.module.toggle("w", "src", true);
		await settle();
		expect(t.tree()?.expanded).toEqual([]);
		expect(t.tree()?.listings[""]).toMatchObject({ failure: "The folder is gone.", reading: false });
	});

	test("a failed read says why and keeps what showed", async () => {
		const t = setup();
		t.folders.set("/repo/w:", request => ({ outcome: "listed", folder: request.folder, entries: [entry("a.txt")], more: 2 }));
		t.module.follow();
		await settle();
		t.folders.set("/repo/w:", () => ({ outcome: "failed", message: "Git is busy" }));
		t.module.readShownFolders("w");
		await settle();
		expect(t.tree()?.listings[""]).toEqual({ entries: [entry("a.txt")], more: 2, reading: false, failure: "Git is busy" });
	});

	test("a new file opens the folders on its way and reads them and the marks, only in the tree it was made in", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		t.module.showNewFile("w", "/repo/elsewhere", "src/lib/new.ts");
		expect(t.lists).toHaveLength(1);
		t.module.showNewFile("w", "/repo/w", "src/lib/new.ts");
		await settle();
		expect(t.tree()?.expanded).toEqual(["src", "src/lib"]);
		expect(t.listed().slice(1)).toEqual(["/repo/w:", "/repo/w:src", "/repo/w:src/lib"]);
		expect(t.markReads).toHaveLength(2);
	});
});

describe("news from the engine", () => {
	test("a change in a folder that shows reads it and the marks; one that does not show reads only the marks", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		t.module.heard({ repository: REPO, worktree: "/repo/w", folder: "" });
		await settle();
		t.module.heard({ repository: REPO, worktree: "/repo/w", folder: "hidden" });
		await settle();
		expect(t.listed()).toEqual(["/repo/w:", "/repo/w:"]);
		expect(t.markReads).toHaveLength(3);
	});

	test("a change in another worktree, or while nothing is watched, is ignored", async () => {
		const t = setup();
		t.module.heard({ repository: REPO, worktree: "/repo/w", folder: "" });
		t.module.follow();
		await settle();
		t.module.heard({ repository: REPO, worktree: "/repo/o", folder: "" });
		await settle();
		expect(t.lists).toHaveLength(1);
		expect(t.markReads).toHaveLength(1);
	});

	test("a change of the shown worktree's repository reads what shows again; another repository's does not", async () => {
		const t = setup();
		t.module.follow();
		await settle();
		t.module.repositoryChanged(OTHER_REPO);
		expect(t.lists).toHaveLength(1);
		t.module.repositoryChanged(REPO);
		expect(t.lists).toHaveLength(2);
	});
});

describe("the marks", () => {
	test("one read at a time per worktree, with one more after it when asked meanwhile", async () => {
		const t = setup();
		t.hold.marks = true;
		t.module.follow();
		t.module.heard({ repository: REPO, worktree: "/repo/w", folder: "x" });
		t.module.heard({ repository: REPO, worktree: "/repo/w", folder: "x" });
		expect(t.markReads).toHaveLength(1);
		t.release("marks");
		await settle();
		expect(t.markReads).toHaveLength(2);
		t.release("marks");
		await settle();
		expect(t.markReads).toHaveLength(2);
	});

	test("a failed read keeps the last marks, and the same marks again change nothing", async () => {
		const t = setup();
		t.setChanges([changed("a.txt")]);
		t.module.follow();
		await settle();
		const marks = t.tree()?.marks;
		expect(marks?.files).toEqual({ "a.txt": "modified" });
		t.failMarks(true);
		t.module.heard({ repository: REPO, worktree: "/repo/w", folder: "x" });
		await settle();
		expect(t.tree()?.marks).toBe(marks);
		t.failMarks(false);
		const before = t.updates();
		t.module.heard({ repository: REPO, worktree: "/repo/w", folder: "x" });
		await settle();
		expect(t.updates()).toBe(before);
	});

	test("an answer for a tree replaced meanwhile is dropped", async () => {
		const t = setup();
		t.setChanges([changed("a.txt")]);
		t.hold.marks = true;
		t.module.follow();
		const moved = worktree("w", "/repo/moved");
		t.view.selected = moved;
		t.change({ repositories: [repository(REPO, [moved, t.other])] });
		t.release("marks");
		await settle();
		// The first answer, with a change, was for the old path: dropped.
		expect(t.tree()?.marks).toBeUndefined();
		expect(t.markReads.map(request => request.worktree)).toEqual(["/repo/w", "/repo/moved"]);
		// The second, read after it for the new path, lands.
		t.setChanges([]);
		t.release("marks");
		await settle();
		expect(t.tree()?.marks?.files).toEqual({});
	});
});
