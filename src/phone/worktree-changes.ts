import type { Comparison, FileChangeTarget, FileChangesRequest, FileChangesResult } from "../shared/file-changes";
import type { PhoneEngine } from "../shared/phone/methods";
import { baseFellBack, compareView } from "./changes-compare";
import type { ReadChanges } from "./commit-plan";
import { type PlaceKeeper, type SpotKeeper, openedPart, spotKeeper } from "./places";
import { type Read, type ReadOutcome, createReadQueue } from "./read-queue";

/** The slice of PhoneEngine the Changes tab needs: reading both lists and watching edits. */
export type ChangesEngine = Pick<PhoneEngine, "readFileChanges" | "watchWorktree" | "onWorktreeEdited">;

export interface WorktreeChangesOptions {
	engine: ChangesEngine;
	repository: string;
	worktree: string;
	place: PlaceKeeper;
	startDiff: FileChangeTarget | null;
	active: boolean;
	reloadTick: number;
}

export interface ChangesSyncInput {
	engine: ChangesEngine;
	active: boolean;
	connected: boolean;
	reloadTick: number;
}

export interface ChangesSnapshot {
	/** Request for the comparison the shown list answered, or what was asked while unread. Stable while unchanged. */
	request: FileChangesRequest;
	/** The read of the shown comparison, never a fell-back Base answer shown as Base. */
	read: Read<FileChangesResult>;
	/** The comparison whose list is shown. */
	shown: Comparison;
	/** Why Base is not shown although it was chosen, or null. */
	unavailable: string | null;
	/** The last good Uncommitted list (`outcome: "read"`), kept through failed, waiting, or reconnected reloads for Commit. */
	commitRead: ReadChanges | null;
	/** The diff open on the Changes tab, or null while closed. It stays while another tab is shown: the caller draws it only on Changes. */
	opened: FileChangeTarget | null;
	/** Whether the open diff was restored from the saved place. */
	restored: boolean;
	/** Where the Changes list is scrolled to. */
	spot: SpotKeeper;
	/** Where the open diff is scrolled to, or null when no diff is open. Kept while another tab is shown, as `opened` is. */
	diffSpot: SpotKeeper | null;
}

export interface PhoneWorktreeChanges {
	snapshot: () => ChangesSnapshot;
	subscribe: (listener: () => void) => () => void;
	sync: (next: ChangesSyncInput) => void;
	load: () => void;
	choose: (comparison: Comparison) => void;
	openDiff: (target: FileChangeTarget) => void;
	closeDiff: () => void;
	diffGone: () => void;
	dispose: () => void;
}

interface OpenedDiff {
	target: FileChangeTarget;
	restored: boolean;
}

interface Watching {
	engine: ChangesEngine;
	stop: () => void;
}

const unread = (): Read<FileChangesResult> => ({ result: null, problem: null, reading: true });

const sameDiff = (one: FileChangeTarget | null, other: FileChangeTarget): boolean =>
	one !== null && one.area === other.area && one.path === other.path;

const comparedIn = (answer: FileChangesResult | null, asked: Comparison): Comparison =>
	answer?.outcome === "read" ? answer.compared : asked;

const ignore = () => undefined;

const callWatch = (target: ChangesEngine, place: { repository: string; worktree: string } | null): Promise<void> => {
	try {
		return target.watchWorktree(place).then(ignore, ignore);
	} catch {
		return Promise.resolve();
	}
};

const clearStuckReading = (read: Read<FileChangesResult>): Read<FileChangesResult> =>
	(read.result !== null || read.problem !== null) && read.reading ? { ...read, reading: false } : read;

const fieldsOf = (snap: ChangesSnapshot): readonly unknown[] => [
	snap.request,
	snap.read.result,
	snap.read.problem,
	snap.read.reading,
	snap.shown,
	snap.unavailable,
	snap.commitRead,
	snap.opened,
	snap.restored,
	snap.diffSpot,
];

const sameSnapshot = (a: ChangesSnapshot, b: ChangesSnapshot): boolean => {
	const left = fieldsOf(a);
	const right = fieldsOf(b);
	return left.every((value, index) => value === right[index]);
};

const shouldLoadOnSync = (nextActive: boolean, wasStarted: boolean, wasActive: boolean, engineChanged: boolean): boolean =>
	nextActive && (!wasStarted || !wasActive || engineChanged);

/**
 * The phone's Changes tab state for one open worktree, with no React: the chosen comparison, both reads
 * (Base and Uncommitted) through `createReadQueue`, Base fall-back re-reads, the reload tick, the watch
 * lifecycle, the open or restored diff with its `place` and `spot` updates, and the last good Uncommitted
 * list for Commit.
 *
 * The list is read when the tab opens, and again, quietly, when the desktop says a file of the worktree was
 * edited and with every reload of the workspace while it is open. Base and Uncommitted are two reads, each
 * keeping its own answer and problem, and only the one that is shown is read (issue 816); the Commit screen
 * always uses the Uncommitted one. While the tab is open and the phone is connected the desktop is asked to
 * watch the worktree (issue 867); that is asked again on a new connection, since the desktop forgets with
 * the socket, and a watch that could not start still reads.
 *
 * Construction starts no read and no watch, so it is safe during server rendering; `sync` drives reads and
 * watching, and `dispose` stops them and may be followed by `sync` again under React StrictMode.
 */
export function createWorktreeChanges(options: WorktreeChangesOptions): PhoneWorktreeChanges {
	const { repository, worktree, place } = options;
	const spot = spotKeeper(place, "changes");
	const requests: Record<Comparison, FileChangesRequest> = {
		uncommitted: { repository, worktree, compare: "uncommitted" },
		base: { repository, worktree, compare: "base" },
	};
	const makeDiffSpot = (target: FileChangeTarget): SpotKeeper =>
		spotKeeper(place, "diff", () => sameDiff(place.now().diff, target));

	let engine = options.engine;
	let active = options.active;
	let seenTick = options.reloadTick;
	let started = false;
	let disposed = false;
	let engineGen = 0;
	let watchGen = 0;
	let watching: Watching | null = null;

	let chosen: Comparison = place.now().compare;
	let uncommitted: Read<FileChangesResult> = unread();
	let base: Read<FileChangesResult> = unread();
	let lastUncommitted: ReadChanges | null = null;
	/** The diff that is open, and whether the app came back to it by itself: then, if it is gone, the list shows and nothing is said. */
	let diff: OpenedDiff | null = options.startDiff === null ? null : { target: options.startDiff, restored: true };
	let currentDiffSpot: SpotKeeper | null = diff === null ? null : makeDiffSpot(diff.target);

	const listeners = new Set<() => void>();
	const viewOf = () => compareView(chosen, base, uncommitted);

	const buildSnapshot = (): ChangesSnapshot => {
		const view = viewOf();
		// What the list was compared with is what its answer says, since Base can fall back, or what was asked while there is none.
		const compared = comparedIn(view.read.result, view.shown);
		return {
			// The same request object while the comparison is: an open diff is not read again because the list was.
			request: requests[compared],
			read: view.read,
			shown: view.shown,
			unavailable: view.unavailable,
			commitRead: lastUncommitted,
			opened: diff?.target ?? null,
			restored: diff?.restored ?? false,
			spot,
			diffSpot: currentDiffSpot,
		};
	};

	let current = buildSnapshot();
	const emit = (): void => {
		const next = buildSnapshot();
		if (sameSnapshot(current, next)) return;
		current = next;
		for (const listener of listeners) listener();
	};

	const onReadEnded = (target: Comparison, outcome: ReadOutcome<FileChangesResult>, reading: boolean): void => {
		const beforeShown = viewOf().shown;
		if (target === "uncommitted") {
			uncommitted = { ...uncommitted, ...outcome, reading };
			if (outcome.problem === null && outcome.result.outcome === "read") lastUncommitted = outcome.result;
		} else {
			base = { ...base, ...outcome, reading };
			// When Base falls back while shown, switch to Uncommitted and read it so the screen never hangs reading.
			if (active && beforeShown === "base" && viewOf().shown === "uncommitted") startRead("uncommitted", false);
		}
		emit();
	};

	const makeQueues = (target: ChangesEngine, gen: number) => {
		const alive = () => !disposed && gen === engineGen;
		const queueFor = (compare: Comparison) => createReadQueue<FileChangesResult>({
			run: () => target.readFileChanges(requests[compare]),
			alive,
			ended: (outcome, reading) => onReadEnded(compare, outcome, reading),
		});
		return { uncommitted: queueFor("uncommitted"), base: queueFor("base") };
	};

	let queues = makeQueues(engine, engineGen);

	const startRead = (target: Comparison, quiet: boolean): void => {
		if (disposed) return;
		if (!quiet) {
			if (target === "uncommitted") uncommitted = { ...uncommitted, reading: true };
			else base = { ...base, reading: true };
		}
		queues[target](quiet);
	};

	const load = (): void => {
		startRead(viewOf().shown, false);
		emit();
	};

	const loadQuiet = (): void => {
		startRead(viewOf().shown, true);
	};

	const stopWatch = (): void => {
		if (watching === null) return;
		const previous = watching;
		watching = null;
		watchGen += 1;
		previous.stop();
		void callWatch(previous.engine, null);
	};

	const startWatch = (target: ChangesEngine): void => {
		watchGen += 1;
		const mine = watchGen;
		// The listener reads whatever is shown then, so choosing the other comparison does not end the watch and start it again.
		const stop = target.onWorktreeEdited(edited => {
			if (edited.repository === repository && edited.worktree === worktree) loadQuiet();
		});
		watching = { engine: target, stop };
		// Read once the watch runs so an edit before it started is not missed; one that could not start still reads.
		void callWatch(target, { repository, worktree }).then(() => {
			if (!disposed && watchGen === mine && watching !== null) loadQuiet();
		});
	};

	const adoptEngine = (nextEngine: ChangesEngine): void => {
		stopWatch();
		engine = nextEngine;
		engineGen += 1;
		queues = makeQueues(engine, engineGen);
		uncommitted = clearStuckReading(uncommitted);
		base = clearStuckReading(base);
	};

	const syncWatch = (wantWatch: boolean, nextEngine: ChangesEngine): void => {
		if (!wantWatch) stopWatch();
		else if (watching === null) startWatch(nextEngine);
	};

	const sync = (next: ChangesSyncInput): void => {
		const wasStarted = started;
		const wasActive = active;
		const engineChanged = next.engine !== engine;
		if (engineChanged || disposed) adoptEngine(next.engine);
		disposed = false;
		started = true;
		active = next.active;
		// A tick that changes while another tab is shown is still noted, so the read is not made late.
		const tickChanged = wasStarted && !Object.is(next.reloadTick, seenTick);
		seenTick = next.reloadTick;

		syncWatch(next.active && next.connected, next.engine);
		if (shouldLoadOnSync(next.active, wasStarted, wasActive, engineChanged)) startRead(viewOf().shown, false);
		else if (next.active && tickChanged) startRead(viewOf().shown, true);
		emit();
	};

	const choose = (comparison: Comparison): void => {
		const before = viewOf();
		if (comparison === before.shown && comparison === chosen) return;
		// The list starts at its top, and a diff of the other list is not this one's.
		spot.set(null);
		place.change({ compare: comparison, diff: null });
		diff = null;
		currentDiffSpot = null;
		chosen = comparison;
		// Only a Base answer that fell back is forgotten and read again here, so it is never taken for the new one.
		if (comparison === "base" && baseFellBack(base.result)) base = unread();
		const after = viewOf();
		if (active && after.shown !== before.shown) startRead(after.shown, false);
		emit();
	};

	const openDiff = (target: FileChangeTarget): void => {
		place.change(openedPart(place.now(), { diff: target }));
		diff = { target, restored: false };
		currentDiffSpot = makeDiffSpot(target);
		emit();
	};

	const closeDiff = (): void => {
		diff = null;
		currentDiffSpot = null;
		emit();
	};

	const diffGone = (): void => {
		place.change({ diff: null });
		diff = null;
		currentDiffSpot = null;
		if (active) startRead(viewOf().shown, false);
		emit();
	};

	const dispose = (): void => {
		stopWatch();
		watchGen += 1;
		engineGen += 1;
		started = false;
		disposed = true;
	};

	const subscribe = (listener: () => void): (() => void) => {
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	};

	return {
		snapshot: () => current,
		subscribe,
		sync,
		load,
		choose,
		openDiff,
		closeDiff,
		diffGone,
		dispose,
	};
}
