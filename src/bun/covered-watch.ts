import { messageOf } from "../shared/error-message";
import { type Schedule, scheduleWithTimer } from "../shared/schedule";
import { hearsEveryChange } from "./local-file-system";
import { type DirectoryWatch, type WatchDirectory, watchWithNode } from "./repository-watcher";

/** An event is reported once nothing more happened for this long. */
export const WATCH_QUIET_MILLISECONDS = 100;
/** An event is reported at most this long after the first in a burst. */
export const WATCH_MOST_MILLISECONDS = 500;
/** A stamp read that has not answered after this long counts as not read. */
export const WATCH_STAMP_LIMIT_MILLISECONDS = 10_000;
/** A timed check waits at least this many times its own duration before repeating. */
const WATCH_BACKOFF = 10;

/**
 * How well a watch covers its target:
 * - covered: the watch runs, every file system reports local changes, and the target is complete.
 * - watched: the watch runs, but may miss a change (a file system not known to report every change, or an incomplete target).
 * - unwatched: no watch runs for the target.
 */
export type WatchCoverage = "covered" | "watched" | "unwatched";

export interface CoveredWatchWaits {
	/** Quiet period after the last event before reporting. */
	quietMilliseconds?: number;
	/** Maximum delay after the first event in a burst before reporting. */
	mostMilliseconds?: number;
	/** Timed stamp check interval while not covered. */
	uncoveredMilliseconds: number;
	/** Timed stamp check interval while covered. */
	coveredMilliseconds: number;
	/** How long after a reported change the stamp is checked once more, in case the watch dropped an event. */
	lookAgainMilliseconds?: number;
	/** Time limit for a single stamp read. */
	stampLimitMilliseconds?: number;
	/** Backoff multiplier on a stamp check's own duration. */
	backoff?: number;
}

export interface CoveredWatchContext {
	/** Open a watch owned by this module. On runtime error, warns, closes it, drops coverage to unwatched, and calls `onError`. */
	watch(directory: string, onEvent: (name: string | null) => void, onError?: (error: unknown) => void): DirectoryWatch;
	/** Close a watch opened through `watch`. */
	unwatch(watch: DirectoryWatch): void;
	/** Record a relevant watch event, starting or resetting the quiet and most debounce. */
	bump(): void;
	/** Signal that the watch died outside `onError` (for example, its folder's inode changed). */
	broken(notify?: boolean): void;
	/** Drop coverage to watched immediately without closing watches (for example, when a listing failed or was capped). */
	degraded(): void;
	/** Aborted when this watch closes or restarts. */
	readonly signal: AbortSignal;
	/** True once this generation has been closed or superseded by a restart. */
	readonly closed: boolean;
}

export interface CoveredWatchFlushResult {
	changed: boolean;
	watching: boolean;
	complete: boolean;
}

export interface CoveredWatchStart {
	/** True when the required watch(es) run; false means unwatched. */
	watching: boolean;
	/** Paths whose file systems must report every local change for coverage. */
	hearsPaths: readonly string[];
	/** Target-specific completeness (e.g. plain file, or whole uncapped listing with no submodules). */
	complete: boolean;
	/** When true, run one flush immediately before coverage is settled (e.g. to verify folders just watched). */
	verify?: boolean;
	/** Optional debounced burst handler. When omitted, every bumped burst counts as changed. */
	flush?: () => Promise<CoveredWatchFlushResult>;
}

export interface CoveredWatchTarget {
	start(context: CoveredWatchContext): Promise<CoveredWatchStart>;
	close?(): void;
}

export interface CoveredWatchOptions {
	target: CoveredWatchTarget;
	/** Read a short stamp of the target, or null when it could not be read. */
	readStamp: () => Promise<string | null>;
	/** Called when a watch event, a broken watch, or a timed stamp check finds a change. */
	onChanged: () => void;
	waits: CoveredWatchWaits;
	/** Called whenever the coverage state changes. */
	onCoverage?: (coverage: WatchCoverage) => void;
	watchDirectory?: WatchDirectory;
	hearsEveryChange?: (path: string) => Promise<boolean>;
	schedule?: Schedule;
	now?: () => number;
	warn?: (message: string) => void;
}

export interface CoveredWatch {
	/** Resolves once the initial start (and any immediate verification flush) completes. */
	readonly ready: Promise<void>;
	/** Current coverage state. */
	coverage(): WatchCoverage;
	/** Restart the target: re-run `start`, re-check `hearsEveryChange`, and re-evaluate coverage. */
	restart(): Promise<void>;
	/** Stop every watch, timer, and pending report. */
	close(): void;
}

function computeCoverage(watching: boolean, hearsOk: boolean, complete: boolean): WatchCoverage {
	if (!watching) return "unwatched";
	return hearsOk && complete ? "covered" : "watched";
}

function shouldRestartOnMissedChange(
	coverage: WatchCoverage,
	wasCatchUp: boolean,
	hasPendingDebounce: boolean,
	isFlushing: boolean,
): boolean {
	if (hasPendingDebounce || isFlushing) return false;
	return coverage === "unwatched" || (coverage === "covered" && !wasCatchUp);
}

function nextCoverageAfterStart(settled: boolean, watching: boolean, hearsOk: boolean, complete: boolean): WatchCoverage {
	if (settled) return computeCoverage(watching, hearsOk, complete);
	return watching ? "watched" : "unwatched";
}

function isStillActive(closed: boolean, gen: number, currentGen: number): boolean {
	return !closed && gen === currentGen;
}

async function readWithLimit(
	readStamp: () => Promise<string | null>,
	schedule: Schedule,
	limitMilliseconds: number,
	signal: AbortSignal,
): Promise<string | null> {
	if (signal.aborted) return null;
	let cancelLimit = () => {};
	let onAbort = () => {};
	try {
		return await Promise.race([
			readStamp(),
			new Promise<null>(resolve => {
				cancelLimit = schedule(() => resolve(null), limitMilliseconds);
				onAbort = () => resolve(null);
				signal.addEventListener("abort", onAbort, { once: true });
			}),
		]);
	} catch {
		return null;
	} finally {
		signal.removeEventListener("abort", onAbort);
		cancelLimit();
	}
}

async function allHears(paths: readonly string[], check: (path: string) => Promise<boolean>): Promise<boolean> {
	if (paths.length === 0) return false;
	for (const path of paths) {
		try {
			if (!(await check(path))) return false;
		} catch {
			return false;
		}
	}
	return true;
}

/**
 * Watches one target and keeps it covered: owns the watch handles, the file
 * system check (`hearsEveryChange`), the quiet/most debounce, the three-state
 * coverage (`covered`, `watched`, `unwatched`), the optional look-again check
 * for dropped events, and the timed stamp check (with timeout and backoff).
 */
export function coveredWatch(options: CoveredWatchOptions): CoveredWatch {
	const {
		target,
		readStamp,
		onChanged,
		waits,
		onCoverage = () => {},
		watchDirectory = watchWithNode,
		hearsEveryChange: hears = hearsEveryChange,
		schedule = scheduleWithTimer,
		now = Date.now,
		warn = message => console.warn(message),
	} = options;
	const quietMilliseconds = waits.quietMilliseconds ?? WATCH_QUIET_MILLISECONDS;
	const mostMilliseconds = waits.mostMilliseconds ?? WATCH_MOST_MILLISECONDS;
	const stampLimitMilliseconds = waits.stampLimitMilliseconds ?? WATCH_STAMP_LIMIT_MILLISECONDS;
	const backoff = waits.backoff ?? WATCH_BACKOFF;
	const lookAgainMilliseconds = waits.lookAgainMilliseconds;

	let closed = false;
	let generation = 0;
	let abort = new AbortController();
	const handles = new Set<DirectoryWatch>();

	let watching = false;
	let hearsOk = false;
	let complete = false;
	let currentCoverage: WatchCoverage = "unwatched";
	let flushHandler: CoveredWatchStart["flush"] | undefined;

	let starting = false;
	let flushingGen: number | null = null;
	let checkingGen: number | null = null;
	let due = false;
	let recheck = false;
	let catchUpCheck = false;

	const isFlushing = () => flushingGen === generation;
	const isChecking = () => checkingGen === generation;

	let baseline: string | null = null;
	let restedAt = Number.NEGATIVE_INFINITY;

	let cancelQuiet: (() => void) | null = null;
	let cancelMost: (() => void) | null = null;
	let cancelLook: (() => void) | null = null;
	let cancelCheck: (() => void) | null = null;
	let lookTurn = 0;

	let queue: Promise<void> = Promise.resolve();
	function inTurn<T>(task: () => Promise<T>): Promise<T> {
		const run = queue.then(task);
		queue = run.then(() => undefined, () => undefined);
		return run;
	}

	const rest = () => Math.max(0, restedAt - now());
	const currentPace = () => (currentCoverage === "covered" ? waits.coveredMilliseconds : waits.uncoveredMilliseconds);

	function clearDebounce(): void {
		cancelQuiet?.();
		cancelMost?.();
		cancelQuiet = null;
		cancelMost = null;
	}

	function clearLook(): void {
		cancelLook?.();
		cancelLook = null;
		lookTurn++;
	}

	function clearCheck(): void {
		cancelCheck?.();
		cancelCheck = null;
	}

	function closeHandles(): void {
		for (const watch of [...handles]) watch.close();
		handles.clear();
	}

	function scheduleCheck(delay: number): void {
		clearCheck();
		if (closed || isChecking()) return;
		cancelCheck = schedule(() => void runCheck(), delay);
	}

	function setCoverage(next: WatchCoverage): void {
		if (currentCoverage === next) return;
		const previous = currentCoverage;
		currentCoverage = next;
		onCoverage(next);
		if (closed || starting) return;
		if (next === "covered" || previous === "covered") {
			if (next === "covered") catchUpCheck = true;
			if (isChecking()) recheck = true;
			else scheduleCheck(rest());
		} else {
			scheduleCheck(Math.max(currentPace(), rest()));
		}
	}

	function updateCoverageFromFacts(): void {
		setCoverage(computeCoverage(watching, hearsOk, complete));
	}

	function scheduleLook(): void {
		clearLook();
		if (closed || lookAgainMilliseconds === undefined) return;
		const turn = lookTurn;
		const gen = generation;
		cancelLook = schedule(() => {
			cancelLook = null;
			void runLook(gen, turn);
		}, lookAgainMilliseconds);
	}

	async function runLook(gen: number, turn: number): Promise<void> {
		const moved = await inTurn(async () => {
			if (!isStillActive(closed, gen, generation) || turn !== lookTurn) return false;
			const stamp = await readWithLimit(readStamp, schedule, stampLimitMilliseconds, abort.signal);
			if (!isStillActive(closed, gen, generation) || turn !== lookTurn || stamp === null) return false;
			if (stamp === baseline) return false;
			baseline = stamp;
			return true;
		});
		if (!moved || !isStillActive(closed, gen, generation) || turn !== lookTurn) return;
		onChanged();
		if (!isStillActive(closed, gen, generation) || turn !== lookTurn) return;
		scheduleLook();
	}

	function markBroken(gen: number, notify: boolean): void {
		if (!isStillActive(closed, gen, generation)) return;
		closeHandles();
		clearDebounce();
		clearLook();
		watching = false;
		catchUpCheck = false;
		setCoverage("unwatched");
		if (notify) onChanged();
		if (!isStillActive(closed, gen, generation)) return;
		scheduleCheck(Math.max(currentPace(), rest()));
	}

	function handleWatchError(gen: number, directory: string, handle: DirectoryWatch | undefined, error: unknown, onError?: (error: unknown) => void): void {
		if (!isStillActive(closed, gen, generation)) return;
		warn(`Stopped watching ${directory}: ${messageOf(error)}`);
		if (handle) {
			handle.close();
			handles.delete(handle);
		}
		onError?.(error);
		if (!isStillActive(closed, gen, generation)) return;
		if (handles.size === 0) {
			watching = false;
			catchUpCheck = false;
			setCoverage("unwatched");
		} else {
			complete = false;
			catchUpCheck = false;
			setCoverage("watched");
		}
	}

	function makeContext(gen: number, signal: AbortSignal): CoveredWatchContext {
		return {
			watch(directory, onEvent, onError) {
				let handle: DirectoryWatch | undefined;
				handle = watchDirectory(
					directory,
					false,
					name => {
						if (isStillActive(closed, gen, generation)) onEvent(name);
					},
					error => handleWatchError(gen, directory, handle, error, onError),
				);
				handles.add(handle);
				return handle;
			},
			unwatch(watch) {
				handles.delete(watch);
				watch.close();
			},
			bump() {
				if (closed || gen !== generation) return;
				clearLook();
				cancelQuiet?.();
				cancelQuiet = schedule(() => fireDue(gen), quietMilliseconds);
				cancelMost ??= schedule(() => fireDue(gen), mostMilliseconds);
			},
			broken(notify = true) {
				markBroken(gen, notify);
			},
			degraded() {
				if (closed || gen !== generation) return;
				complete = false;
				setCoverage(watching ? "watched" : "unwatched");
			},
			get signal() {
				return signal;
			},
			get closed() {
				return closed || gen !== generation;
			},
		};
	}

	function fireDue(gen: number): void {
		clearDebounce();
		if (!isStillActive(closed, gen, generation)) return;
		if (starting || isFlushing()) {
			due = true;
			return;
		}
		void flush(gen);
	}

	async function refreshBaseline(gen: number): Promise<void> {
		await inTurn(async () => {
			if (!isStillActive(closed, gen, generation)) return;
			const stamp = await readWithLimit(readStamp, schedule, stampLimitMilliseconds, abort.signal);
			if (isStillActive(closed, gen, generation) && stamp !== null) baseline = stamp;
		});
	}

	function afterFlush(gen: number): void {
		if (flushingGen === gen) flushingGen = null;
		if (!isStillActive(closed, gen, generation)) return;
		if (due) {
			due = false;
			void flush(gen);
			return;
		}
		if (cancelQuiet === null) {
			updateCoverageFromFacts();
			if (cancelCheck === null && !isChecking()) scheduleCheck(Math.max(currentPace(), rest()));
		}
	}

	async function runFlushOutcome(gen: number): Promise<void> {
		const outcome = flushHandler ? await flushHandler() : { changed: true, watching, complete };
		if (!isStillActive(closed, gen, generation)) return;
		watching = outcome.watching;
		complete = outcome.complete;
		if (!outcome.changed) return;
		await refreshBaseline(gen);
		if (!isStillActive(closed, gen, generation)) return;
		onChanged();
		if (!isStillActive(closed, gen, generation)) return;
		scheduleLook();
	}

	async function flush(gen: number): Promise<void> {
		flushingGen = gen;
		try {
			await runFlushOutcome(gen);
		} catch (error) {
			warn(`Could not handle a watch event: ${messageOf(error)}`);
		} finally {
			afterFlush(gen);
		}
	}

	async function readChangedStamp(gen: number): Promise<boolean> {
		if (!isStillActive(closed, gen, generation)) return false;
		const started = now();
		const stamp = await readWithLimit(readStamp, schedule, stampLimitMilliseconds, abort.signal);
		const ended = now();
		restedAt = ended + (ended - started) * backoff;
		if (!isStillActive(closed, gen, generation) || stamp === null) return false;
		if (baseline === null) {
			baseline = stamp;
			return false;
		}
		if (stamp === baseline) return false;
		baseline = stamp;
		return true;
	}

	function afterCheckChange(gen: number, covBefore: WatchCoverage, wasCatchUp: boolean): boolean {
		onChanged();
		if (!isStillActive(closed, gen, generation)) return true;
		if (!shouldRestartOnMissedChange(covBefore, wasCatchUp, cancelQuiet !== null, isFlushing())) return false;
		if (checkingGen === gen) checkingGen = null;
		void startGeneration();
		return true;
	}

	function finishCheck(gen: number): void {
		if (checkingGen === gen) checkingGen = null;
		if (!isStillActive(closed, gen, generation)) return;
		const again = recheck;
		recheck = false;
		if (!starting) scheduleCheck(Math.max(again ? 0 : currentPace(), rest()));
	}

	async function runCheck(): Promise<void> {
		clearCheck();
		if (closed || isChecking()) return;
		const gen = generation;
		checkingGen = gen;
		const covBefore = currentCoverage;
		const wasCatchUp = catchUpCheck;
		catchUpCheck = false;
		let restarted = false;
		try {
			const changed = await inTurn(() => readChangedStamp(gen));
			if (changed && isStillActive(closed, gen, generation)) {
				restarted = afterCheckChange(gen, covBefore, wasCatchUp);
			}
		} finally {
			if (!restarted) finishCheck(gen);
		}
	}

	async function ensureInitialBaseline(gen: number): Promise<void> {
		if (baseline !== null) return;
		const started = now();
		const initial = await inTurn(() => readWithLimit(readStamp, schedule, stampLimitMilliseconds, abort.signal));
		const ended = now();
		if (isStillActive(closed, gen, generation)) {
			restedAt = ended + (ended - started) * backoff;
			if (initial !== null) baseline = initial;
		}
	}

	function settleAfterStart(next: WatchCoverage): void {
		if (next !== currentCoverage) {
			currentCoverage = next;
			if (next === "covered") catchUpCheck = true;
			onCoverage(next);
			if (closed) return;
		} else if (next === "covered") {
			catchUpCheck = true;
		}
		if (next === "covered" && !isChecking() && !isFlushing() && !due) {
			scheduleCheck(rest());
		} else if (cancelCheck === null && !isChecking()) {
			scheduleCheck(Math.max(currentPace(), rest()));
		}
	}

	async function finishStart(gen: number, started: CoveredWatchStart): Promise<void> {
		const ok = started.watching && await allHears(started.hearsPaths, hears);
		if (!isStillActive(closed, gen, generation)) return;
		watching = started.watching;
		complete = started.complete;
		hearsOk = ok;
		flushHandler = started.flush;
		starting = false;
		if (due || (started.verify && ok && started.complete)) {
			due = false;
			clearDebounce();
			await flush(gen);
			if (!isStillActive(closed, gen, generation)) return;
		}
		const settled = cancelQuiet === null && !isFlushing() && !due;
		settleAfterStart(nextCoverageAfterStart(settled, watching, hearsOk, complete));
	}

	function failStart(gen: number, error: unknown): void {
		if (!isStillActive(closed, gen, generation)) return;
		watching = false;
		hearsOk = false;
		complete = false;
		starting = false;
		catchUpCheck = false;
		setCoverage("unwatched");
		warn(`Could not start watch: ${messageOf(error)}`);
		scheduleCheck(Math.max(currentPace(), rest()));
	}

	function resetForStart(): { gen: number; signal: AbortSignal } {
		const gen = ++generation;
		abort.abort();
		abort = new AbortController();
		closeHandles();
		clearDebounce();
		clearLook();
		clearCheck();
		due = false;
		recheck = false;
		catchUpCheck = false;
		flushHandler = undefined;
		checkingGen = null;
		flushingGen = null;
		starting = true;
		return { gen, signal: abort.signal };
	}

	async function startGeneration(): Promise<void> {
		if (closed) return;
		const { gen, signal } = resetForStart();
		try {
			// Take an initial baseline only when we have none yet, so edits made during a restart are still caught.
			await ensureInitialBaseline(gen);
			if (!isStillActive(closed, gen, generation)) return;
			const started = await target.start(makeContext(gen, signal));
			if (!isStillActive(closed, gen, generation)) return;
			await finishStart(gen, started);
		} catch (error) {
			failStart(gen, error);
		} finally {
			if (gen === generation) starting = false;
		}
	}

	const ready = startGeneration();

	return {
		ready,
		coverage: () => currentCoverage,
		restart: () => startGeneration(),
		close() {
			if (closed) return;
			closed = true;
			generation++;
			abort.abort();
			clearDebounce();
			clearLook();
			clearCheck();
			closeHandles();
			target.close?.();
			watching = false;
			if (currentCoverage !== "unwatched") {
				currentCoverage = "unwatched";
				onCoverage("unwatched");
			}
		},
	};
}
