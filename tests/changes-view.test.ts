import { describe, expect, test } from "bun:test";
import { emptyChanges } from "../src/mainview/store/changes-read";
import { type ChangesHost, createChangesView, discardFilesPlan, indexWritePlan, shownDiscardPlan, shownIndexCommand } from "../src/mainview/store/changes-view";
import type { ChangesView, DiffTab } from "../src/mainview/store/state";
import { COMMIT_ARGUMENTS, COMMIT_COMMAND_LINE, type CommitResult, type CommitRequest } from "../src/shared/commit-staged";
import type { FinishOperationRequest, ResolveConflictRequest } from "../src/shared/conflicts";
import type { DiscardRequest } from "../src/shared/discard-files";
import type { FileChange, FileChangesRequest, FileChangesResult, FileChangeTarget, FileDiffRequest, FileDiffResult } from "../src/shared/file-changes";
import type { IndexWriteRequest, IndexWriteResult } from "../src/shared/index-writes";
import { defaultLayout } from "../src/shared/layout";
import type { ReviewNote } from "../src/shared/review";

/*
 * The Changes view module on its own: a fake engine whose writes, list
 * reads, and diff reads answer only when a test lets them, and plain state,
 * with no store, component, or timers. A diff tab on a file shows what a
 * read settled: it follows the file to its new entry only when the read
 * took the write's move.
 */

const REPO = "/repo";
const W = "w";
const OTHER = "other";
const TAB = "tab";

const change = (area: FileChange["area"], path: string, previousPath: string | null = null): FileChange =>
	({ area, kind: previousPath === null ? "modified" : "renamed", path, previousPath, added: null, removed: null, version: "" }) as FileChange;
const target = (file: FileChangeTarget): FileChangeTarget => ({ area: file.area, path: file.path, previousPath: file.previousPath });

/** A promise the test resolves when it chooses. */
function gate<T>() {
	let open!: (value: T) => void;
	const promise = new Promise<T>(resolve => {
		open = resolve;
	});
	return { promise, open };
}

const listedAs = (files: readonly FileChange[], hasCommit = true): FileChangesResult =>
	({ outcome: "read", files: [...files], more: false, compared: "uncommitted", base: { usable: false, reason: "No base." }, hasCommit, operation: null, detached: false });
const BINARY: FileDiffResult = { outcome: "read", file: null, diff: { kind: "binary" } };

type WriteRequest = IndexWriteRequest | DiscardRequest | CommitRequest | ResolveConflictRequest | FinishOperationRequest;

type HostState = ReturnType<ChangesHost["state"]>;

/** A fake engine and store around the module: writes wait for the test; list and diff reads answer at once unless held. */
function setup(files: readonly FileChange[], options: { hasCommit?: boolean; filter?: string } = {}) {
	const hasCommit = options.hasCommit ?? true;
	const state: HostState = {
		changes: { ...emptyChanges(REPO, W), files, compared: "uncommitted", hasCommit },
		commitRuns: {},
		changeFilters: options.filter === undefined ? {} : { [W]: options.filter },
		repositories: [{ path: REPO, worktrees: [{ id: W, path: "/repo/w" }, { id: OTHER, path: "/repo/other" }] }] as unknown as HostState["repositories"],
		layout: defaultLayout(),
		diffs: {},
		files: {},
		shownDocs: {},
		viewed: {},
		reviews: {},
	};
	const sent: { kind: string; request: WriteRequest }[] = [];
	const writes: ReturnType<typeof gate<unknown>>[] = [];
	const write = <R>(kind: string) => (request: WriteRequest): Promise<R> => {
		sent.push({ kind, request });
		const answer = gate<unknown>();
		writes.push(answer);
		return answer.promise as Promise<R>;
	};
	// What the disk lists now: a read answers with it.
	let disk = files;
	let holdLists = false;
	let holdDiffs = false;
	const lists: FileChangesRequest[] = [];
	const heldLists: ReturnType<typeof gate<FileChangesResult>>[] = [];
	const diffReads: FileDiffRequest[] = [];
	const heldDiffs: ReturnType<typeof gate<FileDiffResult>>[] = [];
	const tracked: string[] = [];
	const closed: string[] = [];
	let updates = 0;
	const host: ChangesHost = {
		engine: {
			readFileChanges: request => {
				lists.push(request);
				if (!holdLists) return Promise.resolve(listedAs(disk, hasCommit));
				const answer = gate<FileChangesResult>();
				heldLists.push(answer);
				return answer.promise;
			},
			readFileDiff: request => {
				diffReads.push(request);
				if (!holdDiffs) return Promise.resolve(BINARY);
				const answer = gate<FileDiffResult>();
				heldDiffs.push(answer);
				return answer.promise;
			},
			readWorktreeFile: () => Promise.reject(new Error("not read")),
			stageFiles: write("stage"),
			unstageFiles: write("unstage"),
			stashFiles: () => Promise.resolve({ outcome: "refused", message: "Nothing was stashed." }),
			stashAction: () => Promise.resolve({ outcome: "refused", message: "Nothing was changed." }),
			discardFiles: write("discard"),
			commitStaged: write("commit"),
			resolveConflict: write("resolve"),
			finishOperation: write("finish"),
		},
		state: () => state,
		update: patch => {
			updates += 1;
			Object.assign(state, patch);
		},
		// Operations are the store's: this one only records them, and never updates.
		track: async (operation, task) => {
			tracked.push(operation.kind);
			await task();
		},
		visibleTabs: () => [],
		closedDocs: ids => {
			closed.push(...ids);
			return {};
		},
		unheard: what => `No answer about ${what}.`,
	};
	const module = createChangesView(host);

	return {
		state,
		module,
		sent,
		lists,
		heldLists,
		diffReads,
		heldDiffs,
		tracked,
		closed,
		updates: () => updates,
		/** A read the file watch starts: it follows a reload the person did not ask for. */
		watch: (worktreeId = W) => module.read(REPO, worktreeId, { follows: true }),
		/** Answer the oldest write still waiting. */
		answerWrite: (result: unknown) => writes.shift()!.open(result),
		setDisk: (next: readonly FileChange[]) => {
			disk = next;
		},
		holdLists: (on: boolean) => {
			holdLists = on;
		},
		holdDiffs: (on: boolean) => {
			holdDiffs = on;
		},
		/** Open a diff tab on `file`, shown in its worktree. */
		tabOn: (file: FileChangeTarget, id = TAB, worktree = W) => {
			state.diffs = { ...state.diffs, [id]: { id, worktree, file: target(file), preview: false } };
			state.shownDocs = { ...state.shownDocs, [worktree]: id };
		},
		/** The file of a diff tab, or null once it closed. */
		tabFile: (id = TAB): DiffTab["file"] | null => state.diffs[id]?.file ?? null,
		/** Take the worktree out of the list, as when it is removed, or back in. */
		listed: (on: boolean) => {
			state.repositories = [{ path: REPO, worktrees: on ? [{ id: W, path: "/repo/w" }, { id: OTHER, path: "/repo/other" }] : [{ id: OTHER, path: "/repo/other" }] }] as unknown as HostState["repositories"];
		},
	};
}

const tick = async () => {
	for (let round = 0; round < 5; round += 1) await Promise.resolve();
};
const WRITTEN: IndexWriteResult = { outcome: "written", command: "git add -- a.ts" };

describe("reading the list", () => {
	const a = change("unstaged", "a.ts");
	const b = change("unstaged", "b.ts");

	test("an older answer that comes after a newer one changes nothing", async () => {
		const t = setup([]);
		t.holdLists(true);
		const first = t.module.read(REPO, W);
		const second = t.module.read(REPO, W);
		t.heldLists[1]!.open(listedAs([b]));
		await second;
		t.heldLists[0]!.open(listedAs([a]));
		await first;
		expect(t.state.changes!.files).toEqual([b]);
	});

	test("another worktree starts afresh, and a late answer for the first one changes nothing", async () => {
		const t = setup([a]);
		t.holdLists(true);
		const first = t.module.read(REPO, W);
		const other = t.module.read(REPO, OTHER);
		expect(t.state.changes).toMatchObject({ worktree: OTHER, files: null, selected: null });
		t.heldLists[0]!.open(listedAs([b]));
		await first;
		expect(t.state.changes).toMatchObject({ worktree: OTHER, files: null });
		t.heldLists[1]!.open(listedAs([]));
		await other;
		expect(t.state.changes).toMatchObject({ worktree: OTHER, files: [] });
	});

	test("a worktree no longer listed is not read", async () => {
		const t = setup([a]);
		t.listed(false);
		await t.module.read(REPO, W);
		expect(t.lists).toEqual([]);
	});

	test("a failed read keeps the last good list beside the reason, until a read works", async () => {
		const t = setup([a]);
		t.holdLists(true);
		const failing = t.module.read(REPO, W);
		t.heldLists[0]!.open({ outcome: "failed", message: "Git is busy" });
		await failing;
		expect(t.state.changes).toMatchObject({ problem: "Git is busy", files: [a] });
		t.holdLists(false);
		await t.module.read(REPO, W);
		expect(t.state.changes!.problem).toBeNull();
	});

	test("the same answer again makes no update, so nothing is drawn again", async () => {
		const t = setup([a, b]);
		await t.watch();
		const before = t.updates();
		await t.watch();
		expect(t.updates()).toBe(before);
	});

	test("a read the file watch started is not an operation; the person's own reads are", async () => {
		const t = setup([a]);
		await t.watch();
		expect(t.tracked).toEqual([]);
		await t.module.read(REPO, W);
		expect(t.tracked).toEqual(["read-changes"]);
		// After the person's own reload, the read that follows it shows too, once.
		t.module.askedFor(REPO);
		await t.watch();
		await t.watch();
		expect(t.tracked).toEqual(["read-changes", "read-changes"]);
	});

	test("asks for the comparison chosen for the worktree", async () => {
		const t = setup([a]);
		t.state.layout = { ...t.state.layout, baseChanges: [W] };
		await t.module.read(REPO, W);
		expect(t.lists.map(request => [request.worktree, request.compare])).toEqual([["/repo/w", "base"]]);
	});

	test("a diff tab follows its file, closes once the file is no longer listed, and only its diff is read", async () => {
		const t = setup([a, b]);
		t.tabOn(b);
		await t.module.read(REPO, W);
		expect(t.state.changes!.selected).toEqual(target(b));
		expect(t.diffReads.map(request => request.file.path)).toEqual(["b.ts"]);
		expect(t.state.changes!.diff).toEqual(BINARY);
		expect(t.tracked).toEqual(["read-changes", "read-diff"]);
		t.setDisk([a]);
		await t.module.read(REPO, W);
		expect(t.tabFile()).toBeNull();
		expect(t.closed).toEqual([TAB]);
		expect(t.state.changes).toMatchObject({ selected: null, diff: null });
	});

	test("a viewed file whose version changed is no longer viewed", async () => {
		const t = setup([a, b]);
		t.state.viewed = { [W]: { [`uncommitted\0unstaged\0a.ts\0`]: "", [`uncommitted\0unstaged\0b.ts\0`]: "" } };
		t.setDisk([{ ...a, version: "new" }, b]);
		await t.module.read(REPO, W);
		expect(Object.keys(t.state.viewed[W]!)).toEqual([`uncommitted\0unstaged\0b.ts\0`]);
	});

	test("reading afresh empties the list first and keeps the writes settled", async () => {
		const t = setup([a]);
		t.state.changes = { ...t.state.changes!, settledWrites: 3 };
		t.holdLists(true);
		const reading = t.module.readAfresh(REPO, W, { shownDocs: {} });
		expect(t.state.changes).toMatchObject({ files: null, compared: null, selected: null, settledWrites: 3 });
		t.heldLists[0]!.open(listedAs([a]));
		await reading;
		expect(t.state.changes).toMatchObject({ files: [a], settledWrites: 3 });
		// Nothing for a worktree the view does not show.
		await t.module.readAfresh(REPO, OTHER);
		expect(t.lists.length).toBe(1);
	});
});

describe("reading a diff", () => {
	const a = change("unstaged", "a.ts");
	const b = change("unstaged", "b.ts");

	test("an older diff that answers after a newer one, or once another worktree shows, changes nothing", async () => {
		const t = setup([a, b]);
		t.holdDiffs(true);
		const first = t.module.selectFile(a);
		const second = t.module.selectFile(b);
		t.heldDiffs[1]!.open(BINARY);
		await second;
		t.heldDiffs[0]!.open({ outcome: "failed", message: "old" });
		await first;
		expect(t.state.changes).toMatchObject({ selected: target(b), diff: BINARY });
		const late = t.module.selectFile(a);
		t.state.changes = emptyChanges(REPO, OTHER);
		t.heldDiffs[2]!.open(BINARY);
		await late;
		expect(t.state.changes).toMatchObject({ worktree: OTHER, diff: null });
	});

	test("the file selected with its diff is not read again; null drops the selection, each in one update", async () => {
		const t = setup([a]);
		await t.module.selectFile(a);
		const before = t.updates();
		await t.module.selectFile(a, { shownDocs: { [W]: TAB } });
		expect(t.diffReads.length).toBe(1);
		expect(t.updates()).toBe(before + 1);
		expect(t.state.shownDocs).toEqual({ [W]: TAB });
		await t.module.selectFile(null, { shownDocs: {} });
		expect(t.updates()).toBe(before + 2);
		expect(t.state.changes).toMatchObject({ selected: null, diff: null, unchanged: null });
		expect(t.state.shownDocs).toEqual({});
	});

	test("a diff read again marks a note outdated whose lines changed, even when another diff shows by then", async () => {
		// A deleted file has nothing on disk to read beside its diff, so the diff alone judges its notes.
		const gone = { ...change("unstaged", "gone.ts"), kind: "deleted" } as FileChange;
		const t = setup([gone, b]);
		const note = { id: "n", comparison: "uncommitted", file: target(gone), lines: [{ kind: "removed", oldLine: 3, newLine: null, text: "x" }], text: "Why?", outdated: false } as unknown as ReviewNote;
		t.state.reviews = { [W]: [note] };
		t.holdDiffs(true);
		const first = t.module.selectFile(gone);
		const second = t.module.selectFile(b);
		t.heldDiffs[0]!.open({ outcome: "read", file: gone, diff: { kind: "text", sections: [] } } as unknown as FileDiffResult);
		await first;
		expect(t.state.reviews[W]![0]!.outdated).toBe(true);
		t.heldDiffs[1]!.open(BINARY);
		await second;
	});
});

describe("checking notes for a review", () => {
	const gone = { ...change("unstaged", "gone.ts"), kind: "deleted" } as FileChange;
	const note = (comparison: string) => ({ id: comparison, comparison, file: target(gone), lines: [{ kind: "removed", oldLine: 3, newLine: null, text: "x" }], text: "Why?", outdated: false }) as unknown as ReviewNote;
	const TEXT = { outcome: "read", file: gone, diff: { kind: "text", sections: [] } } as unknown as FileDiffResult;

	test("reads the noted file's diff in the note's comparison and marks the note outdated", async () => {
		const t = setup([gone]);
		t.state.reviews = { [W]: [note("uncommitted"), note("base")] };
		t.holdDiffs(true);
		const checking = t.module.checkNotes(REPO, W, "base", gone);
		t.heldDiffs[0]!.open(TEXT);
		await checking;
		expect(t.diffReads.map(request => [request.worktree, request.compare, request.file.path])).toEqual([["/repo/w", "base", "gone.ts"]]);
		expect(t.state.reviews[W]!.map(each => each.outdated)).toEqual([false, true]);
	});

	test("a diff that cannot judge the note leaves it as it was, and an unlisted worktree reads nothing", async () => {
		const t = setup([gone]);
		t.state.reviews = { [W]: [note("uncommitted")] };
		t.holdDiffs(true);
		const checking = t.module.checkNotes(REPO, W, "uncommitted", gone);
		t.heldDiffs[0]!.open({ outcome: "failed", message: "no" });
		await checking;
		expect(t.state.reviews[W]![0]!.outdated).toBe(false);
		t.listed(false);
		await t.module.checkNotes(REPO, W, "uncommitted", gone);
		expect(t.diffReads.length).toBe(1);
	});
});

describe("a write settles at the first read of the list that starts after it ended", () => {
	const a = change("unstaged", "a.ts");
	const b = change("unstaged", "b.ts");
	const stagedA = change("staged", "a.ts");

	test("a read that starts and answers during the write moves nothing; the write's own read moves the file and the keyboard", async () => {
		const t = setup([a, b]);
		t.tabOn(a);
		const writing = t.module.writeIndex("stage", [a]);
		expect(t.state.changes!.writing).toBe(true);
		// The watcher reads while Git still runs.
		await t.watch();
		expect(t.tabFile()).toEqual(target(a));
		expect(t.state.changes!.settledWrites).toBe(0);
		t.setDisk([stagedA, b]);
		t.answerWrite(WRITTEN);
		expect(await writing).toEqual(WRITTEN);
		expect(t.tabFile()).toEqual(target(stagedA));
		expect(t.state.changes!.selected).toEqual(target(stagedA));
		expect(t.state.changes!.settledWrites).toBe(1);
		expect(t.state.changes!.writing).toBe(false);
		expect(t.module.takeKeyboard()).toEqual(target(stagedA));
		expect(t.module.takeKeyboard()).toBeNull();
		// The write's own read is the person's: it shows.
		expect(t.tracked.filter(kind => kind === "read-changes")).toEqual(["read-changes"]);
		// A later read with nothing written moves nothing.
		await t.watch();
		expect(t.state.changes!.settledWrites).toBe(1);
	});

	test("a647bb2: a read that started during the write and answers after it does not take the move; the watcher's read after the write does", async () => {
		const t = setup([a, b]);
		t.tabOn(a);
		t.holdLists(true);
		const writing = t.module.writeIndex("stage", [a]);
		// The watcher starts a read during the write; it answers late, with the list as it was.
		const during = t.watch();
		t.answerWrite(WRITTEN);
		await tick();
		// The write's own read is held, and the watcher reads again after the write ended and wins.
		expect(t.heldLists.length).toBe(2);
		const after = t.watch();
		t.heldLists[0]!.open(listedAs([a, b]));
		await during;
		expect(t.state.changes!.settledWrites).toBe(0);
		expect(t.tabFile()).toEqual(target(a));
		t.heldLists[2]!.open(listedAs([stagedA, b]));
		await after;
		expect(t.state.changes!.settledWrites).toBe(1);
		expect(t.tabFile()).toEqual(target(stagedA));
		expect(t.module.takeKeyboard()).toEqual(target(stagedA));
		// The write's own read answers last: no longer current, it changes nothing.
		t.heldLists[1]!.open(listedAs([stagedA, b]));
		await writing;
		expect(t.state.changes!.settledWrites).toBe(1);
		expect(t.tabFile()).toEqual(target(stagedA));
	});

	test("a read that started before the write ended takes no move, even when no read after it replaced it", async () => {
		const t = setup([a, b]);
		t.tabOn(a);
		t.holdLists(true);
		const writing = t.module.writeIndex("stage", [a]);
		const during = t.watch();
		// The worktree leaves the list, so the write's own read does not run.
		t.listed(false);
		t.answerWrite(WRITTEN);
		await writing;
		expect(t.heldLists.length).toBe(1);
		t.heldLists[0]!.open(listedAs([stagedA, b]));
		await during;
		expect(t.state.changes!.settledWrites).toBe(0);
		expect(t.tabFile()).toBeNull();
		expect(t.module.takeKeyboard()).toBeNull();
		t.listed(true);
		t.holdLists(false);
		t.tabOn(a);
		t.setDisk([stagedA, b]);
		await t.watch();
		expect(t.state.changes!.settledWrites).toBe(1);
		expect(t.tabFile()).toEqual(target(stagedA));
	});

	test("a failed read after the write leaves the move for the next read", async () => {
		const t = setup([a, b]);
		t.tabOn(a);
		t.holdLists(true);
		const writing = t.module.writeIndex("stage", [a]);
		t.answerWrite(WRITTEN);
		await tick();
		t.heldLists[0]!.open({ outcome: "failed", message: "Git is busy" });
		await writing;
		expect(t.state.changes!.settledWrites).toBe(0);
		expect(t.tabFile()).toEqual(target(a));
		t.holdLists(false);
		t.setDisk([stagedA, b]);
		await t.watch();
		expect(t.state.changes!.settledWrites).toBe(1);
		expect(t.tabFile()).toEqual(target(stagedA));
	});

	test("unstaging a rename moves its old path too", async () => {
		const renamed = change("staged", "new.ts", "old.ts");
		const t = setup([renamed]);
		t.tabOn(renamed);
		// A tab on the old path, of another group, follows it as well.
		t.tabOn(change("staged", "old.ts"), "old");
		t.state.shownDocs = { [W]: TAB };
		const writing = t.module.writeIndex("unstage", [renamed]);
		t.setDisk([change("unstaged", "old.ts"), change("untracked", "new.ts")]);
		t.answerWrite(WRITTEN);
		await writing;
		expect(t.tabFile()).toEqual(target(change("untracked", "new.ts")));
		expect(t.tabFile("old")).toEqual(target(change("unstaged", "old.ts")));
	});

	test("a write Git failed still settles, says why, and the keyboard returns to the file", async () => {
		const t = setup([a, b]);
		const writing = t.module.writeIndex("stage", [a]);
		t.answerWrite({ outcome: "failed", command: "git add -- a.ts", message: "index.lock exists" });
		await writing;
		expect(t.state.changes!.writeProblem).toEqual({ action: "stage", command: "git add -- a.ts", message: "index.lock exists" });
		expect(t.state.changes!.settledWrites).toBe(1);
		expect(t.module.takeKeyboard()).toEqual(target(a));
	});

	test("a write the engine did not answer fails with the command shown, and the next that works clears the alert", async () => {
		const t = setup([a, b]);
		t.state.changes = { ...t.state.changes!, writeProblem: { action: "stage", command: null, message: "earlier" } };
		const failing = t.module.writeIndex("stage", [a]);
		t.answerWrite(Promise.reject(new Error("gone")));
		expect(await failing).toEqual({ outcome: "failed", command: "git add -- a.ts", message: "No answer about staging." });
		const working = t.module.writeIndex("stage", [a]);
		t.answerWrite(WRITTEN);
		await working;
		expect(t.state.changes!.writeProblem).toBeNull();
	});

	test("the keyboard follows only in the worktree of the write; its files still move on return", async () => {
		const t = setup([a, b]);
		t.holdLists(true);
		const writing = t.module.writeIndex("stage", [a]);
		t.answerWrite(WRITTEN);
		await tick();
		// Another worktree shows while the write's own read is on its way, which then changes nothing.
		const other = t.module.read(REPO, OTHER);
		t.heldLists[0]!.open(listedAs([stagedA, b]));
		await writing;
		t.heldLists[1]!.open(listedAs([]));
		await other;
		expect(t.state.changes).toMatchObject({ worktree: OTHER, files: [] });
		t.holdLists(false);
		t.tabOn(a);
		t.setDisk([stagedA, b]);
		await t.module.read(REPO, W);
		expect(t.state.changes!.settledWrites).toBe(1);
		expect(t.tabFile()).toEqual(target(stagedA));
		expect(t.module.takeKeyboard()).toBeNull();
	});

	test("a read of another worktree's list drops a keyboard target not yet taken", async () => {
		const t = setup([a, b]);
		const writing = t.module.writeIndex("stage", [a]);
		t.setDisk([stagedA, b]);
		t.answerWrite(WRITTEN);
		await writing;
		await t.module.read(REPO, OTHER);
		await t.module.read(REPO, W);
		expect(t.module.takeKeyboard()).toBeNull();
	});

	test("a new write drops the keyboard target of the last one until it settles", async () => {
		const t = setup([a, b]);
		const first = t.module.writeIndex("stage", [a]);
		t.setDisk([stagedA, b]);
		t.answerWrite(WRITTEN);
		await first;
		t.holdLists(true);
		const second = t.module.writeIndex("stage", [b]);
		t.answerWrite(WRITTEN);
		await tick();
		expect(t.module.takeKeyboard()).toBeNull();
		t.heldLists[0]!.open(listedAs([stagedA, change("staged", "b.ts")]));
		await second;
		expect(t.module.takeKeyboard()).toEqual(target(change("staged", "b.ts")));
	});

	test("a keyboard target is not taken for another worktree", async () => {
		const t = setup([a, b]);
		const writing = t.module.writeIndex("stage", [a]);
		t.setDisk([stagedA, b]);
		t.answerWrite(WRITTEN);
		await writing;
		t.state.changes = emptyChanges(REPO, OTHER);
		expect(t.module.takeKeyboard()).toBeNull();
	});
});

describe("where the keyboard goes after a discard", () => {
	const a = change("unstaged", "a.ts");
	const b = change("unstaged", "b.ts");
	const c = change("unstaged", "c.ts");

	test("to the file that took the discarded one's place", async () => {
		const t = setup([a, b, c]);
		const heard: string[][] = [];
		const discarding = t.module.discardFiles([b], (path, paths) => heard.push([path, ...paths]));
		t.setDisk([a, c]);
		t.answerWrite({ outcome: "written", command: "git restore -- b.ts" });
		expect((await discarding)?.outcome).toBe("written");
		expect(heard).toEqual([["/repo/w", "b.ts"]]);
		expect(t.module.takeKeyboard()).toEqual(target(c));
	});

	test("through the filter: a file the filter hides is not where the keyboard goes", async () => {
		const shown1 = change("unstaged", "src/one.ts");
		const shown2 = change("unstaged", "src/two.ts");
		const hidden = change("unstaged", "docs/two.md");
		const t = setup([hidden, shown1, shown2], { filter: "src/" });
		// The first file shown takes the place of the one discarded, not the hidden one before it.
		const discarding = t.module.discardFiles([shown1], () => {});
		t.setDisk([hidden, shown2]);
		t.answerWrite({ outcome: "written", command: "git restore -- src/one.ts" });
		await discarding;
		expect(t.module.takeKeyboard()).toEqual(target(shown2));
	});

	test("a failed discard keeps the alert of an earlier stage, and its files are not said to be discarded", async () => {
		const t = setup([a, b]);
		t.state.changes = { ...t.state.changes!, writeProblem: { action: "stage", command: null, message: "earlier" } };
		const heard: string[] = [];
		const discarding = t.module.discardFiles([a], path => heard.push(path));
		t.answerWrite({ outcome: "failed", command: "git restore -- a.ts", message: "no" });
		await discarding;
		expect(heard).toEqual([]);
		expect(t.state.changes!.writeProblem?.message).toBe("earlier");
	});
});

describe("one command for the tooltip and the request", () => {
	const a = change("unstaged", "a.ts");
	const staged = change("staged", "b.ts");
	const renamed = change("staged", "new.ts", "old.ts");

	for (const hasCommit of [true, false]) {
		test(`a stage or unstage sends the command the tooltip shows${hasCommit ? "" : ", before the first commit"}`, async () => {
			for (const [action, files] of [["stage", [a]], ["unstage", [staged, renamed]]] as const) {
				const t = setup([a, staged, renamed], { hasCommit });
				const writing = t.module.writeIndex(action, files);
				t.answerWrite(WRITTEN);
				await writing;
				expect(t.sent.map(sent => sent.request.shown)).toEqual([shownIndexCommand({ hasCommit }, action, files).args]);
				expect(indexWritePlan(t.state.changes, action, files)?.command).toEqual(shownIndexCommand({ hasCommit }, action, files));
			}
		});
	}

	test("a discard sends the command its tooltip and the dialog show", async () => {
		const t = setup([a, staged]);
		const discarding = t.module.discardFiles([staged], () => {});
		t.answerWrite({ outcome: "written", command: "" });
		await discarding;
		const planned = shownDiscardPlan(t.state.changes, [staged]);
		expect(planned.ok).toBe(true);
		expect(t.sent.map(sent => sent.request.shown)).toEqual([planned.ok ? planned.command.args : []]);
	});

	test("nothing is sent outside Uncommitted, for a file not listed or in a group that does not take the action, or while a write runs", async () => {
		const t = setup([a, staged]);
		expect(indexWritePlan(t.state.changes, "unstage", [a])).toBeNull();
		expect(indexWritePlan(t.state.changes, "stage", [change("unstaged", "nowhere.ts")])).toBeNull();
		expect(indexWritePlan(t.state.changes, "stage", [])).toBeNull();
		expect(indexWritePlan({ ...t.state.changes!, compared: "base" } as ChangesView, "stage", [a])).toBeNull();
		expect(discardFilesPlan(t.state.changes, [change("conflicted", "c.ts")])).toBeNull();
		expect(await t.module.writeIndex("unstage", [a])).toBeNull();
		t.state.commitRuns = { [W]: { running: true, problem: null, committed: null } };
		expect(await t.module.writeIndex("stage", [a])).toBeNull();
		expect(await t.module.discardFiles([a], () => {})).toBeNull();
		expect(t.sent).toEqual([]);
	});

	test("a discard no command fits is refused before anything runs", async () => {
		const many = Array.from({ length: 3000 }, (_, index) => change("untracked", `untracked/${"x".repeat(20)}-${index}.txt`));
		const t = setup(many);
		expect((await t.module.discardFiles(many, () => {}))?.outcome).toBe("refused");
		expect(t.sent).toEqual([]);
		expect(t.state.changes!.writing).toBe(false);
	});

	test("starting a write forgets the worktree's last commit in the same update", async () => {
		const t = setup([a]);
		t.state.commitRuns = { [W]: { running: false, problem: null, committed: { commit: "abc", short: "abc" } } };
		const before = t.updates();
		const writing = t.module.writeIndex("stage", [a]);
		expect(t.updates()).toBe(before + 1);
		expect(t.state.commitRuns[W]?.committed).toBeNull();
		expect(t.state.changes!.writing).toBe(true);
		t.answerWrite(WRITTEN);
		await writing;
	});
});

describe("committing through the same path", () => {
	const staged = change("staged", "a.ts");
	const COMMITTED: CommitResult = { outcome: "committed", command: COMMIT_COMMAND_LINE, commit: "0123456789abcdef", short: "0123456" };

	test("the result is heard before the list and the repository are read again; nothing moves and the keyboard stays", async () => {
		const t = setup([staged]);
		const order: string[] = [];
		const committing = t.module.commitStaged(REPO, W, "/repo/w", "Message", result => order.push(`ended ${result.outcome}`), async () => {
			order.push("reload");
		});
		expect(t.sent.map(sent => [sent.kind, sent.request.shown])).toEqual([["commit", [...COMMIT_ARGUMENTS]]]);
		t.setDisk([]);
		t.answerWrite(COMMITTED);
		expect(await committing).toEqual(COMMITTED);
		expect(order).toEqual(["ended committed", "reload"]);
		expect(t.lists.length).toBe(1);
		expect(t.state.changes!.files).toEqual([]);
		expect(t.state.changes!.settledWrites).toBe(0);
		expect(t.module.takeKeyboard()).toBeNull();
	});

	test("a commit that ends while another worktree shows reads only the repository", async () => {
		const t = setup([staged]);
		let reloaded = 0;
		const committing = t.module.commitStaged(REPO, W, "/repo/w", "Message", () => {}, async () => {
			reloaded += 1;
		});
		t.state.changes = emptyChanges(REPO, OTHER);
		t.answerWrite(Promise.reject(new Error("gone")));
		expect(await committing).toEqual({ outcome: "failed", command: COMMIT_COMMAND_LINE, message: "No answer about the commit." });
		expect(reloaded).toBe(1);
		expect(t.lists).toEqual([]);
	});
});

describe("conflict actions", () => {
	const conflicted = change("conflicted", "c.ts");
	const resolve: ResolveConflictRequest = { repository: REPO, worktree: "/repo/w", path: "c.ts", side: "ours", version: "", shown: [["checkout", "--ours", "--", "c.ts"], ["add", "--", "c.ts"]] };
	const finish: FinishOperationRequest = { repository: REPO, worktree: "/repo/w", operation: "rebase", action: "continue", shown: ["rebase", "--continue"] };
	const run = () => {
		let reloads = 0;
		return { reload: async () => void (reloads += 1), reloads: () => reloads };
	};

	test("a kept side is sent, then the list and the repository are read, and the keyboard follows the file", async () => {
		const t = setup([conflicted]);
		const r = run();
		const writing = t.module.resolveConflict(resolve, r.reload);
		expect(t.state.changes!.writing).toBe(true);
		const staged = change("staged", "c.ts");
		t.setDisk([staged]);
		t.answerWrite({ outcome: "written", command: "git add -- c.ts" });
		expect((await writing)?.outcome).toBe("written");
		expect(t.sent).toEqual([{ kind: "resolve", request: resolve }]);
		expect([t.lists.length, r.reloads(), t.state.changes!.writing]).toEqual([1, 1, false]);
		expect(t.module.takeKeyboard()).toEqual(target(staged));
	});

	test("Continue that stops again is sent and both are read", async () => {
		const t = setup([change("staged", "c.ts")]);
		const r = run();
		const writing = t.module.finishOperation(finish, r.reload);
		t.answerWrite({ outcome: "stopped", command: "git rebase --continue", conflicts: 1, message: "" });
		expect((await writing)?.outcome).toBe("stopped");
		expect([t.lists.length, r.reloads(), t.state.changes!.writing]).toEqual([1, 1, false]);
	});

	test("nothing is sent for another worktree, for Base, or while another write runs", async () => {
		const t = setup([conflicted, change("unstaged", "a.ts")]);
		const r = run();
		expect(await t.module.resolveConflict({ ...resolve, worktree: "/repo/other" }, r.reload)).toBeNull();
		expect(await t.module.finishOperation({ ...finish, repository: "/else" }, r.reload)).toBeNull();
		t.state.changes = { ...t.state.changes!, compared: "base" };
		expect(await t.module.resolveConflict(resolve, r.reload)).toBeNull();
		t.state.changes = { ...t.state.changes!, compared: "uncommitted" };
		void t.module.writeIndex("stage", [change("unstaged", "a.ts")]);
		expect(await t.module.finishOperation(finish, r.reload)).toBeNull();
		expect(t.sent.map(sent => sent.kind)).toEqual(["stage"]);
	});

	test("an engine that does not answer is a failure with the commands shown", async () => {
		const t = setup([conflicted]);
		const r = run();
		const writing = t.module.resolveConflict(resolve, r.reload);
		t.answerWrite(Promise.reject(new Error("gone")));
		expect(await writing).toEqual({ outcome: "failed", command: "git checkout --ours -- c.ts, then git add -- c.ts", message: "No answer about the choice." });
		const finishing = t.module.finishOperation(finish, r.reload);
		t.answerWrite(Promise.reject(new Error("gone")));
		expect(await finishing).toEqual({ outcome: "failed", command: "git rebase --continue", message: "No answer about the continue." });
		expect(t.state.changes!.writing).toBe(false);
	});
});
