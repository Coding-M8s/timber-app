import type { TimberFailure, Worktree } from "../../shared/model";
import { DEFAULT_DONE_OPTIONS, type DoneOptions, type DonePreview, type DonePreviewRequest, type DonePreviewResult, type DoneReviewOption, previewMatchesOptions } from "../../shared/timber-done";
import { CLEAN_UP_PREVIEWS_AT_ONCE, OVER_LIMIT_REASON, describeReadyWarning, lossOf } from "../clean-up-format";
import { BEING_REMOVED_ALREADY, CLEAN_UP_LIMIT } from "../../shared/removals";
import { DONE_EXPIRED_NOTE } from "../done-format";
import { type Schedule, scheduleWithTimer } from "../../shared/schedule";

/**
 * Where one candidate of Clean up merged stands in the dialog. `review` is
 * what its preview was asked to do with the branch's review (issue 1183).
 */
export type CleanUpRow = { worktree: Worktree; review: DoneReviewOption } & (
	/** Timber has been asked for its preview and has not answered yet. */
	| { kind: "loading" }
	/**
	 * Remove removes it, approving this preview. `warning` is what its row
	 * adds about commits. `loss` says which files or commits would be deleted
	 * with it, only in a session that `keepsLoss`; null otherwise.
	 */
	| { kind: "ready"; id: string; preview: DonePreview; warning: string | null; loss: string | null }
	/**
	 * It is left alone, for the reason given. `failure` is Timber's answer
	 * when the preview failed. Its own Done dialog can still remove it.
	 */
	| { kind: "skipped"; reason: string; failure: TimberFailure | null }
);

export interface CleanUpSessionState {
	rows: readonly CleanUpRow[];
	/**
	 * The paths of the worktrees whose box was unticked. Every other Ready row
	 * is ticked, so a row that turns Ready later, or again after Preview
	 * again, starts ticked unless it was unticked before.
	 */
	unticked: ReadonlySet<string>;
	/**
	 * Whether "Delete my reviews for everyone" is on (issue 1183), or null
	 * when no previewed candidate has a review it could delete, so there is
	 * no switch.
	 */
	deletesReviews: boolean | null;
}

/** One worktree to remove, with the preview its removal approves. */
export interface CleanUpItem {
	worktree: Worktree;
	preview: string;
	shown: DonePreview;
}

export interface CleanUpSessionDependencies {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktrees whose pull request merged, in the order of the list (`mergedCandidates`). */
	candidates: readonly Worktree[];
	preview(request: DonePreviewRequest): Promise<DonePreviewResult>;
	/** The worktree at this registered path as the list has it now, or null once it left the list. */
	current(path: string): Worktree | null;
	/** Whether a removal of the worktree at this path runs or waits right now. */
	beingRemoved(path: string): boolean;
	/** Start the removals, one at a time, in the background (`cleanUp` in ./removals.ts). */
	apply(items: readonly CleanUpItem[]): void;
	/**
	 * How many candidates it previews at most, the first ones in the list;
	 * the rest are Skipped as over the limit. `CLEAN_UP_LIMIT` by default. A
	 * dialog for a group shares that limit among its repositories (issue 690).
	 */
	limit?: number;
	/**
	 * Whether a worktree whose removal would delete files or commits is Ready,
	 * with the loss on its row, instead of Skipped: for picked worktrees
	 * (issue 849), whose one confirm lists each loss. A state in which the
	 * loss cannot be said is skipped either way. False by default.
	 */
	keepsLoss?: boolean;
	/** The paths whose rows start unticked, such as the agent worktrees nested under picked rows. None by default. */
	unticked?: readonly string[];
	/** Why a candidate past the limit is skipped. `OVER_LIMIT_REASON`, of Clean up merged, by default. */
	overLimitReason?: string;
	/**
	 * What becomes of a worktree's review while the switch is on
	 * (`cleanUpReviewOf` in ../components/done-dialog-parts.ts). Every review
	 * is kept without it.
	 */
	reviewOf?: (worktree: Worktree) => DoneReviewOption;
	/**
	 * What a removal would lose, so its row is not plainly Ready. Clean up
	 * merged's `lossOf` without it; finishing a landing has its own, since a
	 * landed branch's commits are on main (issue 1552).
	 */
	lossOf?: (preview: DonePreview, worktree: Worktree) => { kind: "loss" | "unknown"; reason: string } | null;
	/** How the session waits for a preview to expire. Tests pass their own clock. */
	schedule?: Schedule;
	/** The time in Unix milliseconds. */
	now?: () => number;
}

/**
 * What an open Clean up merged dialog knows: one preview per candidate, with
 * Timber's default options and the review option of its row, sorted into Ready and Skipped. It keeps the Done
 * dialog's promises for every row on its own.
 *
 * - An older preview never replaces a newer one: every round of questions
 *   takes a ticket, and answers to an earlier one are dropped.
 * - A preview that expires takes its row out of Ready at once, and Remove
 *   checks the time again, so an expired preview is never approved.
 * - Nothing is removed before `remove`, and `remove` approves only the
 *   ticked Ready rows, each with its own preview. An unticked row's preview
 *   is never approved, and it simply expires.
 */
export interface CleanUpSession {
	getState(): CleanUpSessionState;
	subscribe(listener: () => void): () => void;
	/** Ask for every preview. Also restarts a session that was stopped. */
	start(): void;
	/** The dialog is gone: answers that arrive from now on are dropped. */
	stop(): void;
	/** Ask for every preview again. */
	refresh(): void;
	/**
	 * Turn "Delete my reviews for everyone" on or off, and ask for every
	 * preview again, so what is approved is what the switch says. False, with
	 * nothing asked, when there is no switch or it is there already.
	 */
	setDeletesReviews(on: boolean): boolean;
	/** Tick or untick the Ready row of the worktree at this path. Any other row is left as it is. */
	tick(path: string, ticked: boolean): void;
	/**
	 * Tick every row, or untick every one. Unticking covers the rows still
	 * loading too, so a row that turns Ready after Select none arrives
	 * unticked. Ticking forgets every earlier untick.
	 */
	tickAll(ticked: boolean): void;
	/**
	 * Tick or untick the rows at these paths, whether they are Ready yet or
	 * not, so one that turns Ready later keeps the choice.
	 */
	tickMany(paths: readonly string[], ticked: boolean): void;
	/**
	 * Start removing every ticked row that is Ready right now, checked once
	 * more against the clock and the list. Running sessions never hold a row
	 * back: a worktree's sessions end once Timber reports it removed. False,
	 * with nothing started, when there is none.
	 */
	remove(): boolean;
}

/** The rows Remove could remove, ticked or not. */
export function readyRows(state: CleanUpSessionState): Extract<CleanUpRow, { kind: "ready" }>[] {
	return state.rows.filter((row): row is Extract<CleanUpRow, { kind: "ready" }> => row.kind === "ready");
}

/** The rows Remove would remove: the Ready rows that are ticked. */
export function tickedRows(state: CleanUpSessionState): Extract<CleanUpRow, { kind: "ready" }>[] {
	return readyRows(state).filter(row => !state.unticked.has(row.worktree.path));
}

/** The rows that were previewed, or are being: every row but those over the limit. */
export function previewedRows(state: CleanUpSessionState): CleanUpRow[] {
	return state.rows.filter(row => row.kind !== "skipped" || row.reason !== OVER_LIMIT_REASON);
}

/** A preview handed to a session in place of the store's, which waits its turn (`sharePreviews`). */
export interface SharedPreviews {
	preview(request: DonePreviewRequest): Promise<DonePreviewResult>;
	/** Answer every preview still waiting its turn as failed, without asking Timber. For a dialog that closed. */
	clear(): void;
	/** The same for the previews of one repository only, by its path. For a section that dropped out. */
	drop(repository: string): void;
}

/**
 * Let several sessions share `atOnce` previews running at a time, as one
 * session runs its own (issue 690). The rest wait their turn in the order
 * asked.
 */
export function sharePreviews(preview: (request: DonePreviewRequest) => Promise<DonePreviewResult>, atOnce: number = CLEAN_UP_PREVIEWS_AT_ONCE): SharedPreviews {
	let running = 0;
	type Turn = { request: DonePreviewRequest; resolve: (result: DonePreviewResult) => void; reject: (error: unknown) => void };
	const waiting: Turn[] = [];
	const run = ({ request, resolve, reject }: Turn): void => {
		running++;
		// A preview that throws, even before it returns a promise, throws to its session, which skips its row with the reason.
		void Promise.resolve().then(() => preview(request)).then(resolve, reject).finally(() => {
			running--;
			const next = waiting.shift();
			if (next) run(next);
		});
	};
	const answerWaiting = (which: (turn: Turn) => boolean): void => {
		const answered = waiting.filter(which);
		waiting.splice(0, waiting.length, ...waiting.filter(turn => !which(turn)));
		for (const { resolve } of answered) resolve({ outcome: "failed", failure: { command: null, diagnostic: "The dialog closed before Timber was asked.", output: null } });
	};
	return {
		preview: request => new Promise((resolve, reject) => {
			const turn = { request, resolve, reject };
			if (running < atOnce) run(turn);
			else waiting.push(turn);
		}),
		clear: () => answerWaiting(() => true),
		drop: repository => answerWaiting(turn => turn.request.repository === repository),
	};
}

const skipped = (worktree: Worktree, review: DoneReviewOption, reason: string, failure: TimberFailure | null = null): CleanUpRow => ({ worktree, review, kind: "skipped", reason, failure });
/** The options a row is previewed with: Timber's defaults, and what becomes of its review. */
export const cleanUpOptions = (review: DoneReviewOption): DoneOptions => ({ ...DEFAULT_DONE_OPTIONS, review });
const OTHER_OPTIONS_REASON = "The preview that arrived is for other options than were asked for. It was not used.";
const OTHER_BRANCH_REASON = "It is on another branch than the list says, so whose review would be deleted is not known. Refresh the list and preview again.";
const GONE_REASON = "It is no longer in the list.";

export function createCleanUpSession(dependencies: CleanUpSessionDependencies): CleanUpSession {
	const { repository, schedule = scheduleWithTimer, now = Date.now, limit = CLEAN_UP_LIMIT, keepsLoss = false, reviewOf = () => "keep", lossOf: lossIn = lossOf } = dependencies;
	const previewed = dependencies.candidates.slice(0, limit);
	const over = dependencies.candidates.slice(limit).map(worktree => skipped(worktree, "keep", dependencies.overLimitReason ?? OVER_LIMIT_REASON));
	const offersReviews = previewed.some(worktree => reviewOf(worktree) !== "keep");
	const loadingRow = (worktree: Worktree, on: boolean | null): CleanUpRow => ({ worktree, review: on === true ? reviewOf(worktree) : "keep", kind: "loading" });
	let state: CleanUpSessionState = {
		rows: [...previewed.map(worktree => loadingRow(worktree, offersReviews)), ...over],
		unticked: new Set(dependencies.unticked),
		deletesReviews: offersReviews ? true : null,
	};
	const listeners = new Set<() => void>();
	let ticket = 0;
	const timers: (() => void)[] = [];

	function update(rows: readonly CleanUpRow[], unticked: ReadonlySet<string> = state.unticked): void {
		state = { ...state, rows, unticked };
		for (const listener of [...listeners]) listener();
	}

	function setRow(path: string, row: CleanUpRow): void {
		update(state.rows.map(candidate => candidate.worktree.path === path ? row : candidate));
	}

	function forgetTimers(): void {
		for (const cancel of timers.splice(0)) cancel();
	}

	/** Why a worktree is left alone before Timber is even asked, or null. */
	function blocked(worktree: Worktree): string | null {
		if (dependencies.beingRemoved(worktree.path)) return BEING_REMOVED_ALREADY;
		return null;
	}

	function classify({ worktree: snapshot, review }: CleanUpRow, result: DonePreviewResult): CleanUpRow {
		const worktree = dependencies.current(snapshot.path);
		if (!worktree) return skipped(snapshot, review, GONE_REASON);
		if (result.outcome === "failed") return skipped(worktree, review, "Timber gave no preview.", result.failure);
		// A preview for other options than were asked for is not one to approve.
		if (!previewMatchesOptions(result.preview, cleanUpOptions(review))) return skipped(worktree, review, OTHER_OPTIONS_REASON);
		// Who opened the pull request was read for the branch the list had, and Timber checks no author when told to delete.
		if (review !== "keep" && result.preview.worktree.branch !== snapshot.branch) return skipped(worktree, review, OTHER_BRANCH_REASON);
		if (result.preview.expiresAt <= now()) return skipped(worktree, review, DONE_EXPIRED_NOTE);
		const reason = blocked(worktree);
		return reason === null ? readyUnlessLost(worktree, review, result.id, result.preview) : skipped(worktree, review, reason);
	}

	/** Ready with the preview, unless what it would lose skips it: anything lost, or only what cannot be said when the session `keepsLoss`. */
	function readyUnlessLost(worktree: Worktree, review: DoneReviewOption, id: string, preview: DonePreview): CleanUpRow {
		const loss = lossIn(preview, worktree);
		if (loss !== null && (loss.kind === "unknown" || !keepsLoss)) return skipped(worktree, review, loss.reason);
		return { worktree, review, kind: "ready", id, preview, warning: describeReadyWarning(preview, worktree), loss: loss?.reason ?? null };
	}

	function expire(path: string, id: string): void {
		const row = state.rows.find(candidate => candidate.worktree.path === path);
		if (row?.kind === "ready" && row.id === id) setRow(path, skipped(row.worktree, row.review, DONE_EXPIRED_NOTE));
	}

	function ask(): void {
		const mine = ++ticket;
		forgetTimers();
		update([...previewed.map((snapshot): CleanUpRow => {
			const worktree = dependencies.current(snapshot.path) ?? snapshot;
			const row = loadingRow(worktree, state.deletesReviews);
			const reason = blocked(worktree);
			return reason === null ? row : skipped(worktree, row.review, reason);
		}), ...over]);
		// Previews only read, and each is its own process, so a few are asked for at a time.
		const waiting = state.rows.filter(row => row.kind === "loading");
		const next = (): void => {
			const asked = waiting.shift();
			if (!asked || mine !== ticket) return;
			const { path } = asked.worktree;
			void dependencies.preview({ repository, path, options: cleanUpOptions(asked.review) }).then(
				result => result,
				(error: unknown): DonePreviewResult => ({ outcome: "failed", failure: { command: null, diagnostic: error instanceof Error ? error.message : String(error), output: null } }),
			).then(result => {
				if (mine !== ticket) return;
				const row = classify(asked, result);
				setRow(path, row);
				if (row.kind === "ready") {
					const { id } = row;
					timers.push(schedule(() => expire(path, id), row.preview.expiresAt - now()));
				}
				next();
			});
		};
		for (let started = 0; started < CLEAN_UP_PREVIEWS_AT_ONCE; started++) next();
	}

	return {
		getState: () => state,
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		start: ask,
		stop() {
			ticket++;
			forgetTimers();
		},
		refresh: ask,
		setDeletesReviews(on) {
			if (state.deletesReviews === null || state.deletesReviews === on) return false;
			state = { ...state, deletesReviews: on };
			ask();
			return true;
		},
		tick(path, ticked) {
			if (!readyRows(state).some(row => row.worktree.path === path) || state.unticked.has(path) !== ticked) return;
			const unticked = new Set(state.unticked);
			if (ticked) unticked.delete(path);
			else unticked.add(path);
			update(state.rows, unticked);
		},
		tickAll(ticked) {
			update(state.rows, ticked ? new Set() : new Set([...state.unticked, ...state.rows.map(row => row.worktree.path)]));
		},
		tickMany(paths, ticked) {
			const unticked = new Set(state.unticked);
			for (const path of paths) {
				if (ticked) unticked.delete(path);
				else unticked.add(path);
			}
			update(state.rows, unticked);
		},
		remove() {
			const items: CleanUpItem[] = [];
			const rows = state.rows.map((row): CleanUpRow => {
				if (row.kind !== "ready") return row;
				// The timer may be late, for example after the computer slept, and the list moves on meanwhile.
				if (row.preview.expiresAt <= now()) return skipped(row.worktree, row.review, DONE_EXPIRED_NOTE);
				const worktree = dependencies.current(row.worktree.path);
				if (!worktree) return skipped(row.worktree, row.review, GONE_REASON);
				const reason = blocked(worktree);
				if (reason !== null) return skipped(worktree, row.review, reason);
				if (!state.unticked.has(row.worktree.path)) items.push({ worktree, preview: row.id, shown: row.preview });
				return row;
			});
			if (rows.some((row, index) => row !== state.rows[index])) update(rows);
			if (items.length === 0) return false;
			ticket++;
			forgetTimers();
			dependencies.apply(items);
			return true;
		},
	};
}
