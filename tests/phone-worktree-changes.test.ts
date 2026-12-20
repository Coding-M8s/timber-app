import { describe, expect, test } from "bun:test";
import type { BaseComparison, Comparison, FileChange, FileChangeTarget, FileChangesRequest, FileChangesResult } from "../src/shared/file-changes";
import type { ReadChanges } from "../src/phone/commit-plan";
import { blankPlace, unkeptPlace } from "../src/phone/places";
import { type ChangesEngine, type WorktreeChangesOptions, createWorktreeChanges } from "../src/phone/worktree-changes";

interface Held<T> {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (error: Error) => void;
}

function held<T>(): Held<T> {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((ok, fail) => {
		resolve = ok;
		reject = fail;
	});
	return { promise, resolve, reject };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const REPO = "/repos/sample";
const WORKTREE = "/repos/sample-worktrees/one";
const USABLE_BASE: BaseComparison = { usable: true, ref: "origin/main", name: "origin/main", commit: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678" };
const UNUSABLE_BASE: BaseComparison = { usable: false, reason: "No base is saved for this worktree." };

const change = (path: string, area: FileChange["area"] = "unstaged"): FileChange =>
	({ area, kind: "modified", path, previousPath: null, added: 1, removed: 0, version: "1" });

const readAnswer = (compared: Comparison, files: FileChange[] = [], base: BaseComparison = USABLE_BASE): ReadChanges =>
	({ outcome: "read", files, more: false, compared, base, hasCommit: true, operation: null, detached: false });

const DIFF: FileChangeTarget = { area: "unstaged", path: "a.txt", previousPath: null };

function fakeEngine(options: { watchThrows?: boolean } = {}) {
	const reads: { request: FileChangesRequest; deferred: Held<FileChangesResult> }[] = [];
	const watches: { place: { repository: string; worktree: string } | null; deferred: Held<void> }[] = [];
	const editListeners = new Set<(place: { repository: string; worktree: string }) => void>();
	let unsubscribed = 0;

	const engine: ChangesEngine = {
		readFileChanges: request => {
			const deferred = held<FileChangesResult>();
			reads.push({ request, deferred });
			return deferred.promise;
		},
		watchWorktree: place => {
			const deferred = held<void>();
			watches.push({ place, deferred });
			if (options.watchThrows && place !== null) throw new Error("watch exploded");
			return deferred.promise;
		},
		onWorktreeEdited: listener => {
			editListeners.add(listener);
			return () => {
				if (editListeners.delete(listener)) unsubscribed += 1;
			};
		},
	};

	const emitEdit = (repository = REPO, worktree = WORKTREE) => {
		for (const listener of [...editListeners]) listener({ repository, worktree });
	};

	return {
		engine,
		reads,
		watches,
		editListeners,
		unsubscribed: () => unsubscribed,
		emitEdit,
	};
}

function makePlace(initial: Partial<ReturnType<typeof blankPlace>> = {}) {
	const place = unkeptPlace();
	if (Object.keys(initial).length > 0) place.change(initial);
	return place;
}

function create(overrides: Partial<WorktreeChangesOptions> = {}) {
	const fake = fakeEngine();
	const place = overrides.place ?? makePlace();
	const engine = overrides.engine ?? fake.engine;
	const store = createWorktreeChanges({
		engine,
		repository: REPO,
		worktree: WORKTREE,
		place,
		startDiff: null,
		active: true,
		reloadTick: 0,
		...overrides,
	});
	let notifications = 0;
	const unsubscribe = store.subscribe(() => {
		notifications += 1;
	});
	return {
		fake,
		place,
		store,
		notifications: () => notifications,
		unsubscribe,
	};
}

describe("worktree changes lifecycle and SSR safety", () => {
	test("constructor performs zero engine calls and snapshot stays referentially stable", () => {
		const { fake, store } = create();
		expect(fake.reads).toHaveLength(0);
		expect(fake.watches).toHaveLength(0);
		expect(fake.editListeners.size).toBe(0);
		const first = store.snapshot();
		expect(first.read.reading).toBe(true);
		expect(store.snapshot()).toBe(first);
		store.sync({ engine: fake.engine, active: false, connected: false, reloadTick: 0 });
		expect(store.snapshot()).toBe(first);
		expect(fake.watches).toHaveLength(0);
	});

	test("starts with the restored diff before sync, and keeps it while another tab is shown", () => {
		const active = create({ startDiff: DIFF, active: true });
		expect(active.store.snapshot().opened).toEqual(DIFF);
		expect(active.store.snapshot().restored).toBe(true);
		expect(active.store.snapshot().diffSpot).not.toBeNull();

		const inactive = create({ startDiff: DIFF, active: false });
		expect(inactive.store.snapshot().opened).toEqual(DIFF);
		expect(inactive.store.snapshot().diffSpot).not.toBeNull();
		expect(inactive.store.snapshot().restored).toBe(true);

		// Leaving the tab and coming back changes nothing the caller draws from: no render without the diff.
		const before = active.store.snapshot();
		active.store.sync({ engine: active.fake.engine, active: false, connected: false, reloadTick: 0 });
		expect(active.store.snapshot()).toBe(before);
	});

	test("StrictMode dispose then sync revives reads and watch, dropping old waiting reads", async () => {
		const { fake, store } = create();
		store.sync({ engine: fake.engine, active: true, connected: true, reloadTick: 0 });
		expect(fake.reads).toHaveLength(1);
		expect(fake.watches).toHaveLength(1);

		// Queue a second read before StrictMode cleanup.
		store.load();
		store.dispose();
		expect(fake.unsubscribed()).toBe(1);
		expect(fake.watches.at(-1)?.place).toBeNull();

		// Settle the old read after dispose: it must neither notify nor start the queued second read.
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted", [change("stale.txt")]));
		await settle();
		expect(fake.reads).toHaveLength(1);
		expect(store.snapshot().commitRead).toBeNull();

		// Remount revives the same store cleanly.
		store.sync({ engine: fake.engine, active: true, connected: true, reloadTick: 0 });
		expect(fake.reads).toHaveLength(2);
		expect(fake.watches).toHaveLength(3);
		expect(fake.watches[2]!.place).toEqual({ repository: REPO, worktree: WORKTREE });
		fake.reads[1]!.deferred.resolve(readAnswer("uncommitted", [change("fresh.txt")]));
		await settle();
		expect(store.snapshot().commitRead?.files.map(file => file.path)).toEqual(["fresh.txt"]);
	});

	test("never calls watchWorktree(null) when no watch was started", () => {
		const { fake, store } = create({ active: false });
		store.sync({ engine: fake.engine, active: false, connected: true, reloadTick: 0 });
		store.sync({ engine: fake.engine, active: true, connected: false, reloadTick: 0 });
		store.dispose();
		expect(fake.watches).toHaveLength(0);
	});
});

describe("watching edits and reconnecting", () => {
	test("an edit heard before watchWorktree resolves is not missed, and watch settle triggers a quiet read", async () => {
		const { fake, store } = create();
		store.sync({ engine: fake.engine, active: true, connected: true, reloadTick: 0 });
		expect(fake.reads).toHaveLength(1);
		expect(fake.watches).toHaveLength(1);
		expect(fake.editListeners.size).toBe(1);

		// First read finishes while watchWorktree is still pending.
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted", []));
		await settle();
		expect(store.snapshot().read.reading).toBe(false);

		// Edit arrives before watchWorktree resolves: listener is already subscribed and reads quietly.
		fake.emitEdit();
		expect(fake.reads).toHaveLength(2);
		expect(store.snapshot().read.reading).toBe(false);
		fake.reads[1]!.deferred.resolve(readAnswer("uncommitted", [change("early.txt")]));
		await settle();
		expect(store.snapshot().commitRead?.files.map(file => file.path)).toEqual(["early.txt"]);

		// When watchWorktree resolves, another quiet read runs to catch edits before the watch began.
		fake.watches[0]!.deferred.resolve();
		await settle();
		expect(fake.reads).toHaveLength(3);
		expect(store.snapshot().read.reading).toBe(false);
		fake.reads[2]!.deferred.resolve(readAnswer("uncommitted", [change("before-watch.txt")]));
		await settle();
		expect(store.snapshot().commitRead?.files.map(file => file.path)).toEqual(["before-watch.txt"]);
	});

	test("a burst of edits collapses into one extra quiet read", async () => {
		const { fake, store } = create();
		store.sync({ engine: fake.engine, active: true, connected: true, reloadTick: 0 });
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted"));
		fake.watches[0]!.deferred.resolve();
		await settle();
		fake.reads[1]!.deferred.resolve(readAnswer("uncommitted"));
		await settle();
		expect(fake.reads).toHaveLength(2);

		fake.emitEdit();
		fake.emitEdit();
		fake.emitEdit();
		expect(fake.reads).toHaveLength(3);
		fake.reads[2]!.deferred.resolve(readAnswer("uncommitted"));
		await settle();
		expect(fake.reads).toHaveLength(4);
		fake.reads[3]!.deferred.resolve(readAnswer("uncommitted"));
		await settle();
		expect(fake.reads).toHaveLength(4);
	});

	test("ignores edits for another repository or worktree", async () => {
		const { fake, store } = create();
		store.sync({ engine: fake.engine, active: true, connected: true, reloadTick: 0 });
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted"));
		fake.watches[0]!.deferred.resolve();
		await settle();
		fake.reads[1]!.deferred.resolve(readAnswer("uncommitted"));
		await settle();

		fake.emitEdit("/repos/other", WORKTREE);
		fake.emitEdit(REPO, "/repos/sample-worktrees/two");
		expect(fake.reads).toHaveLength(2);
	});

	test("watchWorktree rejection and synchronous throw still trigger one quiet read", async () => {
		const rejected = create();
		rejected.store.sync({ engine: rejected.fake.engine, active: true, connected: true, reloadTick: 0 });
		rejected.fake.reads[0]!.deferred.resolve(readAnswer("uncommitted"));
		await settle();
		rejected.fake.watches[0]!.deferred.reject(new Error("cannot watch"));
		await settle();
		expect(rejected.fake.reads).toHaveLength(2);
		expect(rejected.store.snapshot().read.reading).toBe(false);

		const thrownFake = fakeEngine({ watchThrows: true });
		const thrown = create({ engine: thrownFake.engine });
		thrown.store.sync({ engine: thrownFake.engine, active: true, connected: true, reloadTick: 0 });
		thrownFake.reads[0]!.deferred.resolve(readAnswer("uncommitted"));
		await settle();
		expect(thrownFake.reads).toHaveLength(2);
		expect(thrown.store.snapshot().read.reading).toBe(false);
	});

	test("stale watchWorktree resolution after disconnect or engine swap does not trigger a read", async () => {
		const { fake, store } = create();
		store.sync({ engine: fake.engine, active: true, connected: true, reloadTick: 0 });
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted"));
		await settle();
		expect(fake.reads).toHaveLength(1);

		store.sync({ engine: fake.engine, active: true, connected: false, reloadTick: 0 });
		expect(fake.watches.at(-1)?.place).toBeNull();
		fake.watches[0]!.deferred.resolve();
		await settle();
		expect(fake.reads).toHaveLength(1);
	});

	test("reconnect asks for the watch again, swaps engines cleanly, and drops stale reads from the old engine", async () => {
		const { fake: first, store } = create();
		store.sync({ engine: first.engine, active: true, connected: true, reloadTick: 0 });
		first.reads[0]!.deferred.resolve(readAnswer("uncommitted", [change("initial.txt")]));
		first.watches[0]!.deferred.resolve();
		await settle();
		first.reads[1]!.deferred.resolve(readAnswer("uncommitted", [change("initial.txt")]));
		await settle();

		// Disconnect stops watching on the old engine.
		store.sync({ engine: first.engine, active: true, connected: false, reloadTick: 0 });
		expect(first.unsubscribed()).toBe(1);
		expect(first.watches.at(-1)?.place).toBeNull();

		// Reconnecting with the same engine asks for the watch again without an extra loud read.
		store.sync({ engine: first.engine, active: true, connected: true, reloadTick: 0 });
		expect(first.watches.at(-1)?.place).toEqual({ repository: REPO, worktree: WORKTREE });
		expect(first.reads).toHaveLength(2);
		first.watches.at(-1)!.deferred.resolve();
		await settle();
		expect(first.reads).toHaveLength(3);

		// Reconnecting with a brand-new engine while the old engine's read is still hung drops the old read and starts fresh.
		const second = fakeEngine();
		store.sync({ engine: second.engine, active: true, connected: true, reloadTick: 0 });
		expect(first.unsubscribed()).toBe(2);
		expect(first.watches.at(-1)?.place).toBeNull();
		expect(second.watches).toHaveLength(1);
		expect(second.watches[0]!.place).toEqual({ repository: REPO, worktree: WORKTREE });
		expect(second.reads).toHaveLength(1);

		// New engine answers immediately; old engine's late answer is ignored.
		second.reads[0]!.deferred.resolve(readAnswer("uncommitted", [change("after-reconnect.txt")]));
		await settle();
		first.reads[2]!.deferred.resolve(readAnswer("uncommitted", [change("old-engine.txt")]));
		await settle();
		expect(store.snapshot().commitRead?.files.map(file => file.path)).toEqual(["after-reconnect.txt"]);
	});

	test("reloadTick changes are noted while inactive and read quietly while active", async () => {
		const { fake, store } = create({ active: false, reloadTick: 0 });
		store.sync({ engine: fake.engine, active: false, connected: false, reloadTick: 1 });
		expect(fake.reads).toHaveLength(0);

		// Opening the tab runs one loud read, not a second quiet one from the earlier tick.
		store.sync({ engine: fake.engine, active: true, connected: false, reloadTick: 1 });
		expect(fake.reads).toHaveLength(1);
		expect(store.snapshot().read.reading).toBe(true);
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted"));
		await settle();

		// While active, a new reloadTick runs a quiet read.
		store.sync({ engine: fake.engine, active: true, connected: false, reloadTick: 2 });
		expect(fake.reads).toHaveLength(2);
		expect(store.snapshot().read.reading).toBe(false);
	});
});

describe("Base and Uncommitted comparison and fall-back", () => {
	test("opening with saved Base that falls back switches to Uncommitted and reads it", async () => {
		const place = makePlace({ compare: "base" });
		const { fake, store } = create({ place });
		store.sync({ engine: fake.engine, active: true, connected: false, reloadTick: 0 });
		expect(fake.reads.map(read => read.request.compare)).toEqual(["base"]);

		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted", [change("fallback.txt")], UNUSABLE_BASE));
		await settle();
		expect(store.snapshot().shown).toBe("uncommitted");
		expect(store.snapshot().unavailable).toContain("No base is saved");
		expect(fake.reads.map(read => read.request.compare)).toEqual(["base", "uncommitted"]);
		expect(store.snapshot().read.reading).toBe(true);

		fake.reads[1]!.deferred.resolve(readAnswer("uncommitted", [change("real-uncommitted.txt")]));
		await settle();
		expect(store.snapshot().read.reading).toBe(false);
		expect(store.snapshot().read.result).toMatchObject({ outcome: "read", files: [change("real-uncommitted.txt")] });
		expect(store.snapshot().commitRead?.files.map(file => file.path)).toEqual(["real-uncommitted.txt"]);
	});

	test("choosing Base after a fall-back reads Base again once, never showing the fallback list as Base", async () => {
		const { fake, store } = create();
		store.sync({ engine: fake.engine, active: true, connected: true, reloadTick: 0 });
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted", [change("u.txt")]));
		fake.watches[0]!.deferred.resolve();
		await settle();
		fake.reads[1]!.deferred.resolve(readAnswer("uncommitted", [change("u.txt")]));
		await settle();

		// Switch to Base; desktop falls back to Uncommitted, which reads Uncommitted automatically.
		store.choose("base");
		expect(fake.watches).toHaveLength(1);
		expect(fake.reads.map(read => read.request.compare)).toEqual(["uncommitted", "uncommitted", "base"]);
		fake.reads[2]!.deferred.resolve(readAnswer("uncommitted", [change("u.txt")], UNUSABLE_BASE));
		await settle();
		expect(store.snapshot().shown).toBe("uncommitted");
		expect(store.snapshot().unavailable).not.toBeNull();
		expect(fake.reads.map(read => read.request.compare)).toEqual(["uncommitted", "uncommitted", "base", "uncommitted"]);
		fake.reads[3]!.deferred.resolve(readAnswer("uncommitted", [change("u.txt")]));
		await settle();

		// Choosing Base again re-reads Base once and hides the fallback list while reading.
		store.choose("base");
		expect(store.snapshot().shown).toBe("base");
		expect(store.snapshot().read.result).toBeNull();
		expect(store.snapshot().read.reading).toBe(true);
		expect(fake.reads.map(read => read.request.compare)).toEqual(["uncommitted", "uncommitted", "base", "uncommitted", "base"]);

		// Now Base is usable.
		fake.reads[4]!.deferred.resolve(readAnswer("base", [change("b.txt", "base")]));
		await settle();
		expect(store.snapshot().shown).toBe("base");
		expect(store.snapshot().unavailable).toBeNull();
		expect(store.snapshot().read.result).toMatchObject({ compared: "base" });
		// Base never overwrites commitRead.
		expect(store.snapshot().commitRead?.files.map(file => file.path)).toEqual(["u.txt"]);

		// Subsequent edits read Base quietly without restarting the watch.
		fake.emitEdit();
		expect(fake.reads.at(-1)?.request.compare).toBe("base");
		expect(fake.watches).toHaveLength(1);
	});

	test("choosing Base while inactive after a fall-back defers the read until active", async () => {
		const { fake, store } = create();
		store.sync({ engine: fake.engine, active: true, connected: false, reloadTick: 0 });
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted"));
		await settle();

		store.choose("base");
		fake.reads[1]!.deferred.resolve(readAnswer("uncommitted", [], UNUSABLE_BASE));
		await settle();
		expect(store.snapshot().shown).toBe("uncommitted");
		// Fallback triggered an automatic Uncommitted read.
		expect(fake.reads.map(read => read.request.compare)).toEqual(["uncommitted", "base", "uncommitted"]);
		fake.reads[2]!.deferred.resolve(readAnswer("uncommitted"));
		await settle();

		store.sync({ engine: fake.engine, active: false, connected: false, reloadTick: 0 });
		store.choose("base");
		expect(fake.reads).toHaveLength(3);
		expect(store.snapshot().shown).toBe("base");

		store.sync({ engine: fake.engine, active: true, connected: false, reloadTick: 0 });
		expect(fake.reads.map(read => read.request.compare)).toEqual(["uncommitted", "base", "uncommitted", "base"]);
	});

	test("choosing Uncommitted while showing fallback Uncommitted clears unavailable without reading again", async () => {
		const { fake, store } = create();
		store.sync({ engine: fake.engine, active: true, connected: false, reloadTick: 0 });
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted", [change("u.txt")]));
		await settle();
		store.choose("base");
		fake.reads[1]!.deferred.resolve(readAnswer("uncommitted", [change("u.txt")], UNUSABLE_BASE));
		await settle();
		expect(store.snapshot().unavailable).not.toBeNull();
		const readsAfterFallback = fake.reads.length;
		expect(readsAfterFallback).toBe(3);

		store.choose("uncommitted");
		expect(store.snapshot().shown).toBe("uncommitted");
		expect(store.snapshot().unavailable).toBeNull();
		expect(fake.reads).toHaveLength(readsAfterFallback);
	});

	test("keeps request reference identity stable across reloads of the same comparison", async () => {
		const { fake, store } = create();
		store.sync({ engine: fake.engine, active: true, connected: false, reloadTick: 0 });
		const uncommittedRequest = store.snapshot().request;
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted", [change("a.txt")]));
		await settle();
		expect(store.snapshot().request).toBe(uncommittedRequest);

		store.load();
		fake.reads[1]!.deferred.resolve(readAnswer("uncommitted", [change("b.txt")]));
		await settle();
		expect(store.snapshot().request).toBe(uncommittedRequest);

		store.choose("base");
		const baseRequest = store.snapshot().request;
		expect(baseRequest).not.toBe(uncommittedRequest);
		expect(baseRequest.compare).toBe("base");
		fake.reads[2]!.deferred.resolve(readAnswer("base", [change("c.txt", "base")]));
		await settle();
		expect(store.snapshot().request).toBe(baseRequest);
	});
});

describe("Commit list persistence and diff lifecycle", () => {
	test("Commit keeps its last good Uncommitted list through waiting, thrown, failed, not-listed, and reconnected reloads", async () => {
		const { fake, store } = create();
		store.sync({ engine: fake.engine, active: true, connected: true, reloadTick: 0 });
		const good = readAnswer("uncommitted", [change("keep.txt")]);
		fake.reads[0]!.deferred.resolve(good);
		fake.watches[0]!.deferred.resolve();
		await settle();
		fake.reads[1]!.deferred.resolve(good);
		await settle();
		expect(store.snapshot().commitRead).toBe(good);

		// Waiting reload.
		store.load();
		expect(store.snapshot().read.reading).toBe(true);
		expect(store.snapshot().commitRead).toBe(good);

		// Thrown error.
		fake.reads[2]!.deferred.reject(new Error("offline"));
		await settle();
		expect(store.snapshot().read.problem).toBe("offline");
		expect(store.snapshot().commitRead).toBe(good);

		// Failed outcome.
		store.load();
		fake.reads[3]!.deferred.resolve({ outcome: "failed", message: "git failed" });
		await settle();
		expect(store.snapshot().read.result).toEqual({ outcome: "failed", message: "git failed" });
		expect(store.snapshot().commitRead).toBe(good);

		// Not-listed outcome.
		store.load();
		fake.reads[4]!.deferred.resolve({ outcome: "not-listed", message: "gone" });
		await settle();
		expect(store.snapshot().commitRead).toBe(good);

		// Reconnect with a new engine.
		const next = fakeEngine();
		store.sync({ engine: next.engine, active: true, connected: true, reloadTick: 0 });
		expect(store.snapshot().commitRead).toBe(good);

		// A newer good read replaces it.
		const newer = readAnswer("uncommitted", [change("updated.txt")]);
		next.reads[0]!.deferred.resolve(newer);
		await settle();
		expect(store.snapshot().commitRead).toBe(newer);
	});

	test("a gone restored diff falls back quietly, clearing place.diff and reloading the list", async () => {
		const place = makePlace({ tab: "changes", showing: "diff", diff: DIFF, spots: { diff: { top: 200 } } });
		const { fake, store } = create({ place, startDiff: DIFF });
		store.sync({ engine: fake.engine, active: true, connected: false, reloadTick: 0 });
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted", [change("a.txt")]));
		await settle();
		expect(store.snapshot().opened).toEqual(DIFF);
		expect(store.snapshot().restored).toBe(true);

		store.diffGone();
		expect(store.snapshot().opened).toBeNull();
		expect(store.snapshot().restored).toBe(false);
		expect(store.snapshot().diffSpot).toBeNull();
		expect(store.snapshot().read.problem).toBeNull();
		expect(place.now().diff).toBeNull();
		expect(fake.reads).toHaveLength(2);
	});

	test("openDiff clears diff spot and sets restored false; closeDiff keeps place.diff and spot", () => {
		const place = makePlace({ tab: "changes", diff: DIFF, spots: { diff: { top: 120 } } });
		const { store } = create({ place });
		store.openDiff({ area: "unstaged", path: "b.txt", previousPath: null });
		expect(store.snapshot().opened).toEqual({ area: "unstaged", path: "b.txt", previousPath: null });
		expect(store.snapshot().restored).toBe(false);
		expect(place.now().diff).toEqual({ area: "unstaged", path: "b.txt", previousPath: null });
		expect(place.now().spots.diff).toBeUndefined();

		const keptSpot = store.snapshot().diffSpot!;
		keptSpot.set({ top: 300 });
		expect(place.now().spots.diff).toEqual({ top: 300 });

		store.closeDiff();
		expect(store.snapshot().opened).toBeNull();
		expect(store.snapshot().diffSpot).toBeNull();
		// Going back keeps the last opened diff and its spot for next entry.
		expect(place.now().diff).toEqual({ area: "unstaged", path: "b.txt", previousPath: null });
		expect(place.now().spots.diff).toEqual({ top: 300 });

		// A late write through the old spot keeper after another diff opened is ignored.
		store.openDiff(DIFF);
		keptSpot.set({ top: 999 });
		expect(place.now().spots.diff).toBeUndefined();
	});

	test("choose clears the list spot, updates place.compare, clears place.diff, and closes an open diff", async () => {
		const place = makePlace({ tab: "changes", compare: "uncommitted", diff: DIFF, spots: { changes: { top: 240 } } });
		const { fake, store } = create({ place, startDiff: DIFF });
		store.sync({ engine: fake.engine, active: true, connected: false, reloadTick: 0 });
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted", [change("a.txt")]));
		await settle();
		expect(store.snapshot().opened).toEqual(DIFF);
		expect(store.snapshot().diffSpot).not.toBeNull();

		store.choose("base");
		expect(place.now().compare).toBe("base");
		expect(place.now().spots.changes).toBeUndefined();
		expect(place.now().diff).toBeNull();
		expect(store.snapshot().opened).toBeNull();
		expect(store.snapshot().diffSpot).toBeNull();
	});

	test("load after dispose does not flip reading on with no read in flight", async () => {
		const { fake, store } = create();
		store.sync({ engine: fake.engine, active: true, connected: false, reloadTick: 0 });
		fake.reads[0]!.deferred.resolve(readAnswer("uncommitted"));
		await settle();
		expect(store.snapshot().read.reading).toBe(false);

		store.dispose();
		store.load();
		expect(fake.reads).toHaveLength(1);
		expect(store.snapshot().read.reading).toBe(false);
	});
});
