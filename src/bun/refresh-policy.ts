import { type Attention, type AttendedWorktree, assumedAttention, sameAttention } from "../shared/attention";
import { type Schedule, scheduleWithTimer } from "../shared/schedule";
import type { FirstLook } from "./first-look";
import type { ReadStamp } from "./worktree-stamp";

/**
 * How often the selected worktree (when no watch covers it), and one busy
 * worktree in turn, is checked for edits that leave Git's own files alone.
 * With the window hidden and a phone connected the window's own watch is off
 * (`editPlaceOf`), so this fallback check stays.
 */
export const POLL_MILLISECONDS = 4000;
/** A check is never repeated sooner than this many times its own duration, so a slow status cannot keep the machine busy. */
const POLL_BACKOFF = 10;
/**
 * A stamp that has not answered after this long counts as not read, so one
 * stuck read, as on a hanging network folder, cannot hold up later checks and
 * announcements.
 */
export const STAMP_LIMIT_MILLISECONDS = 10_000;
/** Getting the focus back refreshes at most once in this long, so switching windows quickly costs one refresh. */
export const RETURN_MILLISECONDS = 2000;

export interface RefreshPolicyOptions {
	/** Tell the window that a repository changed, by its primary checkout. */
	announce: (path: string) => void;
	readStamp: ReadStamp;
	/**
	 * The first check of a newly selected worktree, which also says whether the
	 * listing the window shows of it is out of date (see ./first-look.ts). It
	 * runs whether or not a watch owns the worktree. Without it, the first
	 * check reads the stamp alone, and only when no watch owns the worktree.
	 */
	readFirst?: FirstLook;
	/** Called when the window comes back, to start watches that could not start before. */
	onReturn?: () => void;
	schedule?: Schedule;
	now?: () => number;
	pollMilliseconds?: number;
	returnMilliseconds?: number;
	stampLimitMilliseconds?: number;
}

/**
 * Decides when the window hears that a repository changed.
 *
 * - A change from the watcher is passed on while the window shows. While it
 *   is hidden, changed repositories are only noted, and are passed on once
 *   when it shows again.
 * - While the window shows and no watch of `worktree-edits.ts` owns the
 *   selected worktree (`watched`), the selected worktree is checked (see
 *   ./worktree-stamp.ts) every few seconds, and a different answer is passed
 *   on as a change of its repository. While `worktree-edits.ts` watches it,
 *   that watch owns both events and the timed check (see ./covered-watch.ts).
 *   Nothing is checked while it is hidden.
 * - While the window shows, the worktrees where an agent's turn runs
 *   (`Attention.busy`, issue 559) are checked too, one at a time in turn on
 *   a timer of their own, so the editing mark on their rows keeps up when
 *   they are not selected. Each check of one is paced by its own duration,
 *   as the selected one's is. They stay on a timer because most agents
 *   report only the start and end of a turn, so no event says a file was
 *   edited (issue 730), and it runs only while an agent works.
 * - Getting the focus back passes on a change of the selected worktree's
 *   repository, for edits made elsewhere in the meantime.
 * - A newly selected worktree's first check (`readFirst`) compares its files
 *   with the listing the window shows of it, and passes on a change of its
 *   repository when they differ, since an edit made while it was not
 *   selected reached no watcher (issue 1369). It runs while a watch owns the
 *   worktree too, as that watch takes its own baseline. An unchanged
 *   worktree starts no listing.
 *
 * Before the selected worktree's repository is announced, its stamp is read
 * again. So a reload always reads data at least as new as the stamp, and the
 * next check does not announce the same change twice.
 */
export interface RefreshPolicy {
	/** The watcher saw a change in this repository. */
	changed(path: string): void;
	/** The window says how it is. Safe to call with the same value again. */
	attend(attention: Attention): void;
	/** Whether `worktree-edits.ts` currently watches this worktree (and owns its timed check). */
	watched(place: { repository: string; worktree: string }, active: boolean): void;
	stop(): void;
}

const keyOf = (worktree: { repository: string; worktree: string } | null) => worktree === null ? null : `${worktree.repository}\0${worktree.worktree}`;

export function createRefreshPolicy(options: RefreshPolicyOptions): RefreshPolicy {
	const {
		announce,
		readStamp,
		readFirst,
		onReturn = () => {},
		schedule = scheduleWithTimer,
		now = Date.now,
		pollMilliseconds = POLL_MILLISECONDS,
		returnMilliseconds = RETURN_MILLISECONDS,
		stampLimitMilliseconds = STAMP_LIMIT_MILLISECONDS,
	} = options;

	let attention = assumedAttention;
	let stopped = false;
	/** Repositories that changed while the window was hidden. */
	const missed = new Set<string>();
	/** The last stamp of the selected worktree, by its key. */
	let baseline: { key: string; stamp: string | null } | null = null;
	let cancelPoll: (() => void) | null = null;
	/** How many checks of the selected worktree are under way or wait their turn. */
	let checks = 0;
	/** When the last check may be repeated, by its own duration. */
	let restedAt = Number.NEGATIVE_INFINITY;
	/** The worktrees `worktree-edits.ts` watches (and checks on its own timer), by key. */
	const watchedKeys = new Set<string>();
	let lastReturn = Number.NEGATIVE_INFINITY;
	/** The last stamp of each busy worktree, by its key. A worktree that leaves `busy` is forgotten. */
	const busyStamps = new Map<string, string>();
	let cancelBusy: (() => void) | null = null;
	/** Which busy worktree the next check reads, counted round the list. */
	let busyTurn = 0;
	/**
	 * The stamp each worktree's out-of-date listing was announced with, by key.
	 * A difference that one more listing does not mend, as when Timber and Git
	 * name a file apart, is announced once for the same stamp, so selecting the
	 * worktree again starts no listing until its files change.
	 */
	const staleAnnounced = new Map<string, string>();
	/** Whether a busy worktree's check is under way. */
	let busyReading = false;

	// Stamps are read one at a time, so a check and an announcement never race for the baseline.
	let queue: Promise<void> = Promise.resolve();
	function inTurn(task: () => Promise<void>): Promise<void> {
		const run = queue.then(task);
		queue = run.catch(() => {});
		return queue;
	}

	/**
	 * The baseline after a read. A stamp that could not be read keeps the last
	 * one of the same worktree, so a change across a failed check is still seen.
	 */
	function nextBaseline(read: { key: string; stamp: string | null }): { key: string; stamp: string | null } {
		return read.stamp === null && baseline?.key === read.key ? baseline : read;
	}

	/** A worktree's stamp, or null when it failed or did not answer in time. */
	const readLimited = (worktree: AttendedWorktree) => limited(() => readStamp(worktree));

	/** What a read answers, or null when it failed or did not answer in time. */
	async function limited<T>(read: () => Promise<T | null>): Promise<T | null> {
		let cancelLimit = () => {};
		try {
			return await Promise.race([
				read(),
				new Promise<null>(resolve => {
					cancelLimit = schedule(() => resolve(null), stampLimitMilliseconds);
				}),
			]);
		} catch {
			return null;
		} finally {
			cancelLimit();
		}
	}

	async function readBaseline(): Promise<{ key: string; stamp: string | null } | null> {
		const read = await readSelected(readLimited);
		return read && { key: read.key, stamp: read.answer };
	}

	/** One read of the selected worktree, or null when nothing is selected or the selection moved while Git answered. */
	async function readSelected<T>(read: (worktree: AttendedWorktree) => Promise<T>): Promise<{ key: string; answer: T } | null> {
		const selected = attention.selected;
		const key = keyOf(selected);
		if (selected === null || key === null) return null;
		const answer = await read(selected);
		// The selection moved while Git answered: the answer is about a worktree no longer selected.
		if (keyOf(attention.selected) !== key) return null;
		return { key, answer };
	}

	function report(paths: Iterable<string>): void {
		const unique = [...new Set(paths)];
		const selected = attention.selected?.repository;
		for (const path of unique) {
			if (path !== selected) announce(path);
		}
		if (selected === undefined || !unique.includes(selected)) return;
		const selectedKey = keyOf(attention.selected);
		// While a covered watch owns the selected worktree, it refreshes its own baseline before reporting.
		if (selectedKey !== null && watchedKeys.has(selectedKey)) {
			announce(selected);
			return;
		}
		void inTurn(async () => {
			const read = await readBaseline();
			if (stopped) return;
			if (read) baseline = nextBaseline(read);
			announce(selected);
		});
	}

	function selectedIsWatched(): boolean {
		const key = keyOf(attention.selected);
		return key !== null && watchedKeys.has(key);
	}

	/** Take a new selection's first look at once, whether or not a watch owns it. */
	function firstLook(announced: readonly string[]): void {
		cancelPoll?.();
		cancelPoll = null;
		const selected = attention.selected;
		if (!checking() || selected === null || (readFirst === undefined && selectedIsWatched())) return;
		const quiet = announced.includes(selected.repository);
		// Not on the timer: a watch that starts before the timer fires must not cancel it.
		check(true, quiet);
	}

	function startPoll(delay: number): void {
		cancelPoll?.();
		cancelPoll = null;
		if (stopped || !attention.visible || attention.selected === null || selectedIsWatched()) return;
		cancelPoll = schedule(check, delay);
	}

	/** How long until the last check may be repeated. */
	const rest = () => Math.max(0, restedAt - now());

	async function readSelectedOnce(): Promise<void> {
		if (stopped || !attention.visible || attention.selected === null || selectedIsWatched()) return;
		const selected = attention.selected;
		const started = now();
		const read = await readBaseline();
		restedAt = now() + (now() - started) * POLL_BACKOFF;
		if (stopped || read === null || !attention.visible || selectedIsWatched()) return;
		const before = baseline?.key === read.key ? baseline.stamp : null;
		baseline = nextBaseline(read);
		if (before !== null && read.stamp !== null && read.stamp !== before) announce(selected.repository);
	}

	/**
	 * The first check of a new selection: the baseline, unless a watch owns
	 * the worktree, and its repository announced when the listing the window
	 * shows of it is out of date. `quiet` when this attention announced that
	 * repository already.
	 */
	async function lookFirst(look: FirstLook, quiet: boolean): Promise<void> {
		const selected = attention.selected;
		if (!checking() || selected === null) return;
		const started = now();
		const read = await readSelected(async worktree => await limited(() => look(worktree)) ?? { stamp: null, stale: false });
		// Moved on, hidden, or stopped while Git answered: nothing is announced or kept, so the next look tells again.
		restedAt = now() + (now() - started) * POLL_BACKOFF;
		if (!checking() || read === null) return;
		if (!selectedIsWatched()) baseline = nextBaseline({ key: read.key, stamp: read.answer.stamp });
		const { stamp, stale } = read.answer;
		if (stamp !== null) followStale(read.key, stale ? stamp : null, quiet ? null : selected.repository);
	}

	/** Announce a worktree's out-of-date listing once for its stamp (`stale`, null when it is up to date), unless `repository` is null. */
	function followStale(key: string, stale: string | null, repository: string | null): void {
		if (stale === null) staleAnnounced.delete(key);
		else if (staleAnnounced.get(key) !== stale) {
			staleAnnounced.set(key, stale);
			if (repository !== null) announce(repository);
		}
	}

	/** Whether the window shows and checks may run. */
	const checking = () => !stopped && attention.visible;

	function check(first = false, quiet = false): void {
		cancelPoll = null;
		if (!first && selectedIsWatched()) return;
		checks++;
		const look = first ? readFirst : undefined;
		void inTurn(look ? () => lookFirst(look, quiet) : readSelectedOnce).then(() => {
			checks--;
			// Another check follows already, of a new selection: it starts the next poll.
			if (checks > 0 || cancelPoll !== null) return;
			startPoll(Math.max(pollMilliseconds, rest()));
		});
	}

	/** The busy worktrees the selected one's checks do not cover already. */
	function busyList(): AttendedWorktree[] {
		const selected = keyOf(attention.selected);
		return (attention.busy ?? []).filter(worktree => keyOf(worktree) !== selected);
	}

	function startBusyPoll(delay: number): void {
		cancelBusy?.();
		cancelBusy = null;
		if (stopped || !attention.visible || busyList().length === 0) return;
		cancelBusy = schedule(checkBusy, delay);
	}

	/**
	 * Check the next busy worktree: its first stamp is only the baseline, and
	 * a different one later is passed on as a change of its repository. A
	 * stamp that could not be read keeps the last one.
	 */
	function checkBusy(): void {
		cancelBusy = null;
		busyReading = true;
		let next = pollMilliseconds;
		void inTurn(async () => {
			const list = busyList();
			if (stopped || !attention.visible || list.length === 0) return;
			const started = now();
			await readBusy(list[busyTurn++ % list.length]!);
			next = Math.max(pollMilliseconds, (now() - started) * POLL_BACKOFF);
		}).then(() => {
			busyReading = false;
			// Paced by how long the read took, even when the attention changed meanwhile.
			if (cancelBusy === null) startBusyPoll(next);
		});
	}

	/** Whether a worktree is still busy and checked here: it may have left the list, or been selected, while Git answered. */
	function stillBusy(key: string): boolean {
		return !stopped && attention.visible && busyList().some(candidate => keyOf(candidate) === key);
	}

	/** Read one busy worktree's stamp, keep it, and announce its repository when it changed since the last one read. */
	async function readBusy(worktree: AttendedWorktree): Promise<void> {
		const key = keyOf(worktree)!;
		const stamp = await readLimited(worktree);
		if (stamp === null || !stillBusy(key)) return;
		const before = busyStamps.get(key);
		busyStamps.set(key, stamp);
		if (before !== undefined && stamp !== before) announce(worktree.repository);
	}

	/** Stop checking the selected and busy worktrees until they are asked for again. */
	function stopChecks(): void {
		cancelPoll?.();
		cancelPoll = null;
		cancelBusy?.();
		cancelBusy = null;
	}

	/** Forget the stamps of worktrees no longer busy, and check the busy ones while the window shows. */
	function followBusy(): void {
		const kept = new Set(busyList().map(keyOf));
		for (const key of [...busyStamps.keys()]) if (!kept.has(key)) busyStamps.delete(key);
		// A check under way starts the next one itself, paced by how long it took.
		if (cancelBusy === null && !busyReading) startBusyPoll(0);
	}

	function returnPaths(shown: boolean, focused: boolean, selected: AttendedWorktree | null): string[] {
		if ((shown || focused) && now() - lastReturn >= returnMilliseconds) {
			lastReturn = now();
			onReturn();
			return selected ? [selected.repository] : [];
		}
		// A brief hide/show releases and recreates the window's covered watch with a new baseline,
		// so announce the selected repository once to catch edits made while hidden.
		return shown && selected ? [selected.repository] : [];
	}

	return {
		changed(path) {
			if (stopped) return;
			if (attention.visible) report([path]);
			else missed.add(path);
		},

		attend(next) {
			if (stopped || sameAttention(attention, next)) return;
			const previous = attention;
			attention = next;
			if (!next.visible) {
				stopChecks();
				return;
			}
			const shown = !previous.visible;
			const focused = next.focused && !previous.focused;
			const moved = keyOf(previous.selected) !== keyOf(next.selected);
			if (moved) {
				baseline = null;
				// This was about the worktree selected before.
				restedAt = Number.NEGATIVE_INFINITY;
			}

			const paths = [...missed, ...returnPaths(shown, focused, next.selected)];
			missed.clear();
			report(paths);

			// A new selection takes its first look at once: the baseline for later checks, and its repository is
			// announced when the listing the window shows of it is out of date. Otherwise a check under way starts the next one itself.
			if (moved) firstLook(paths);
			else if (checks === 0 && (shown || cancelPoll === null)) startPoll(pollMilliseconds);
			followBusy();
		},

		watched(place, active) {
			const key = keyOf(place)!;
			if (watchedKeys.has(key) === active) return;
			if (active) watchedKeys.add(key);
			else watchedKeys.delete(key);
			if (stopped || !attention.visible || key !== keyOf(attention.selected)) return;
			if (active) {
				cancelPoll?.();
				cancelPoll = null;
			} else {
				// Falling back to polling: start from a fresh baseline after the watch ended.
				baseline = null;
				startPoll(0);
			}
		},

		stop() {
			stopped = true;
			stopChecks();
			busyStamps.clear();
			staleAnnounced.clear();
			missed.clear();
		},
	};
}
