import { describe, expect, test } from "bun:test";
import { emptyChanges } from "../src/mainview/store/changes-read";
import { type ChangesHost, createChangesView, discardFilesPlan, indexWritePlan, shownDiscardPlan, shownIndexCommand } from "../src/mainview/store/changes-view";
import type { AppState, ChangesView } from "../src/mainview/store/state";
import { COMMIT_ARGUMENTS, COMMIT_COMMAND_LINE, type CommitResult, type CommitRequest } from "../src/shared/commit-staged";
import type { DiscardRequest } from "../src/shared/discard-files";
import type { FileChange, FileChangeTarget } from "../src/shared/file-changes";
import type { IndexWriteRequest, IndexWriteResult } from "../src/shared/index-writes";

/*
 * The Changes view module on its own: a fake engine whose writes and reads
 * answer only when a test lets them, and plain state, with no component and
 * no timers.
 */

const REPO = "/repo";
const W = "w";
const OTHER = "other";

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

type ListRead = { worktree: string; answer: ReturnType<typeof gate<readonly FileChange[] | null>> };

/** A fake engine and store around the module: writes wait for the test; list reads answer at once unless held. */
function setup(files: readonly FileChange[], options: { hasCommit?: boolean; filter?: string } = {}) {
	const state: Pick<AppState, "changes" | "commitRuns" | "changeFilters" | "repositories"> = {
		changes: { ...emptyChanges(REPO, W), files, compared: "uncommitted", hasCommit: options.hasCommit ?? true },
		commitRuns: {},
		changeFilters: options.filter === undefined ? {} : { [W]: options.filter },
		repositories: [{ path: REPO, worktrees: [{ id: W, path: "/repo/w" }, { id: OTHER, path: "/repo/other" }] }] as unknown as AppState["repositories"],
	};
	const sent: { kind: string; request: IndexWriteRequest | DiscardRequest | CommitRequest }[] = [];
	const writes: ReturnType<typeof gate<unknown>>[] = [];
	const write = <R>(kind: string) => (request: IndexWriteRequest | DiscardRequest | CommitRequest): Promise<R> => {
		sent.push({ kind, request });
		const answer = gate<unknown>();
		writes.push(answer);
		return answer.promise as Promise<R>;
	};
	// What the disk lists now: a read answers with it.
	let disk = files;
	let hold = false;
	let reread = true;
	const held: ListRead[] = [];
	const settled: { worktree: string; moved: readonly string[] }[] = [];
	let updates = 0;
	const host: ChangesHost = {
		engine: {
			stageFiles: write("stage"),
			unstageFiles: write("unstage"),
			discardFiles: write("discard"),
			commitStaged: write("commit"),
		},
		state: () => state,
		update: patch => {
			updates += 1;
			Object.assign(state, patch);
		},
		readAgain: (_repository, worktreeId) => (reread ? readList(worktreeId) : Promise.resolve()),
		unheard: what => `No answer about ${what}.`,
	};
	const module = createChangesView(host);

	/** One read of the list as the store does it: a failed read (null) settles nothing. */
	async function readList(worktreeId: string, answer?: ReturnType<typeof gate<readonly FileChange[] | null>>): Promise<void> {
		const read = module.startListRead(worktreeId);
		let listed: readonly FileChange[] | null;
		if (answer) listed = await answer.promise;
		else if (hold) {
			const waiting = gate<readonly FileChange[] | null>();
			held.push({ worktree: worktreeId, answer: waiting });
			listed = await waiting.promise;
		} else listed = disk;
		if (!read.current() || listed === null) return;
		const { moved, settledWrites } = read.settle(listed);
		settled.push({ worktree: worktreeId, moved });
		state.changes = { ...state.changes!, files: listed, settledWrites };
	}

	return {
		state,
		module,
		sent,
		settled,
		readList,
		held,
		updates: () => updates,
		/** Answer the oldest write still waiting. */
		answerWrite: (result: unknown) => writes.shift()!.open(result),
		setDisk: (next: readonly FileChange[]) => {
			disk = next;
		},
		holdReads: (on: boolean) => {
			hold = on;
		},
		/** Whether the write's own read of the list runs, as it does unless the worktree left the list. */
		rereads: (on: boolean) => {
			reread = on;
		},
	};
}

const tick = async () => {
	for (let round = 0; round < 5; round += 1) await Promise.resolve();
};
const WRITTEN: IndexWriteResult = { outcome: "written", command: "git add -- a.ts" };

describe("the latest read wins", () => {
	test("a read of the list is no longer current once a newer one starts, or once the view shows another worktree", () => {
		const { module, state } = setup([]);
		const first = module.startListRead(W);
		const second = module.startListRead(W);
		expect(first.current()).toBe(false);
		expect(second.current()).toBe(true);
		state.changes = emptyChanges(REPO, OTHER);
		expect(second.current()).toBe(false);
	});

	test("a read of a diff is no longer current once a newer one starts", () => {
		const { module } = setup([]);
		const first = module.startDiffRead();
		const second = module.startDiffRead();
		expect(first()).toBe(false);
		expect(second()).toBe(true);
	});
});

describe("a write settles at the first read of the list that starts after it ended", () => {
	const a = change("unstaged", "a.ts");
	const b = change("unstaged", "b.ts");
	const stagedA = change("staged", "a.ts");

	test("a read that starts and answers during the write moves nothing; the write's own read moves the file and the keyboard", async () => {
		const t = setup([a, b]);
		const writing = t.module.writeIndex("stage", [a]);
		expect(t.state.changes!.writing).toBe(true);
		// The watcher reads while Git still runs.
		await t.readList(W);
		expect(t.settled).toEqual([{ worktree: W, moved: [] }]);
		expect(t.state.changes!.settledWrites).toBe(0);
		t.setDisk([stagedA, b]);
		t.answerWrite(WRITTEN);
		expect(await writing).toEqual(WRITTEN);
		expect(t.settled[1]).toEqual({ worktree: W, moved: ["a.ts"] });
		expect(t.state.changes!.settledWrites).toBe(1);
		expect(t.state.changes!.writing).toBe(false);
		expect(t.module.takeKeyboard()).toEqual(target(stagedA));
		expect(t.module.takeKeyboard()).toBeNull();
		// A later read with nothing written moves nothing.
		await t.readList(W);
		expect(t.settled[2]).toEqual({ worktree: W, moved: [] });
		expect(t.state.changes!.settledWrites).toBe(1);
	});

	test("a647bb2: a read that started during the write and answers after it does not take the move; the watcher's read after the write does", async () => {
		const t = setup([a, b]);
		const writing = t.module.writeIndex("stage", [a]);
		// The watcher starts a read during the write; it answers late, with the list as it was.
		const early = gate<readonly FileChange[] | null>();
		const during = t.readList(W, early);
		t.setDisk([stagedA, b]);
		// The write's own read is held, and the watcher reads again after the write ended and wins.
		t.holdReads(true);
		t.answerWrite(WRITTEN);
		await tick();
		expect(t.held.length).toBe(1);
		const watcherAfter = gate<readonly FileChange[] | null>();
		const after = t.readList(W, watcherAfter);
		early.open([a, b]);
		await during;
		expect(t.settled).toEqual([]);
		watcherAfter.open([stagedA, b]);
		await after;
		expect(t.settled).toEqual([{ worktree: W, moved: ["a.ts"] }]);
		expect(t.module.takeKeyboard()).toEqual(target(stagedA));
		// The write's own read answers last: no longer current, it changes nothing.
		t.held[0]!.answer.open([stagedA, b]);
		await writing;
		expect(t.settled.length).toBe(1);
		expect(t.state.changes!.settledWrites).toBe(1);
	});

	test("a read that started before the write ended takes no move, even when no read after it replaced it", async () => {
		const t = setup([a, b]);
		t.rereads(false);
		const writing = t.module.writeIndex("stage", [a]);
		const early = gate<readonly FileChange[] | null>();
		const during = t.readList(W, early);
		t.answerWrite(WRITTEN);
		await writing;
		early.open([a, b]);
		await during;
		expect(t.settled).toEqual([{ worktree: W, moved: [] }]);
		expect(t.module.takeKeyboard()).toBeNull();
		t.setDisk([stagedA, b]);
		await t.readList(W);
		expect(t.settled[1]).toEqual({ worktree: W, moved: ["a.ts"] });
	});

	test("a failed read after the write leaves the move for the next read", async () => {
		const t = setup([a, b]);
		t.holdReads(true);
		const writing = t.module.writeIndex("stage", [a]);
		t.answerWrite(WRITTEN);
		await tick();
		t.held[0]!.answer.open(null);
		await writing;
		expect(t.settled).toEqual([]);
		t.holdReads(false);
		t.setDisk([stagedA, b]);
		await t.readList(W);
		expect(t.settled).toEqual([{ worktree: W, moved: ["a.ts"] }]);
	});

	test("unstaging a rename moves its old path too", async () => {
		const renamed = change("staged", "new.ts", "old.ts");
		const t = setup([renamed]);
		const writing = t.module.writeIndex("unstage", [renamed]);
		t.answerWrite(WRITTEN);
		await writing;
		expect(t.settled[0]!.moved).toEqual(["new.ts", "old.ts"]);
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
		t.holdReads(true);
		const writing = t.module.writeIndex("stage", [a]);
		t.state.changes = emptyChanges(REPO, OTHER);
		t.answerWrite(WRITTEN);
		await tick();
		// The write's own read is for its worktree, which no longer shows.
		t.held[0]!.answer.open([stagedA, b]);
		await writing;
		t.holdReads(false);
		await t.readList(OTHER);
		t.state.changes = { ...emptyChanges(REPO, W), files: [a, b], compared: "uncommitted" };
		t.setDisk([stagedA, b]);
		await t.readList(W);
		expect(t.settled.at(-1)).toEqual({ worktree: W, moved: ["a.ts"] });
		expect(t.module.takeKeyboard()).toBeNull();
	});

	test("a read of another worktree's list drops a keyboard target not yet taken", async () => {
		const t = setup([a, b]);
		const writing = t.module.writeIndex("stage", [a]);
		t.setDisk([stagedA, b]);
		t.answerWrite(WRITTEN);
		await writing;
		t.module.startListRead(OTHER);
		expect(t.module.takeKeyboard()).toBeNull();
	});

	test("a new write drops the keyboard target of the last one until it settles", async () => {
		const t = setup([a, b]);
		const first = t.module.writeIndex("stage", [a]);
		t.setDisk([stagedA, b]);
		t.answerWrite(WRITTEN);
		await first;
		t.holdReads(true);
		const second = t.module.writeIndex("stage", [b]);
		t.answerWrite(WRITTEN);
		await tick();
		expect(t.module.takeKeyboard()).toBeNull();
		t.held[0]!.answer.open([stagedA, change("staged", "b.ts")]);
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
		expect(t.settled).toEqual([{ worktree: W, moved: [] }]);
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
		expect(t.settled).toEqual([]);
	});
});
