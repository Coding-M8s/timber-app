import type { Engine } from "../../shared/engine";
import { messageOf } from "../../shared/error-message";
import { type ReportDecision, type ReviewLookup, type ReviewRecord, decisionProblem, ownEntry } from "../../shared/review-artifact";
import { LOST_DECISION, NOT_SAVED_AFTER_SYNC, sameDecision, savedAlready } from "../review-artifact-format";
import { type ReviewPlace, reviewPlaceIn } from "../review-place";
import { latestReads } from "./latest-read";
import type { AppState, PendingDecision, ReviewTab } from "./state";

/**
 * The Review tab's reads, decisions, and syncs (issue 662), apart from the
 * store so they can be read whole. Timber does every write: a decision is
 * `timber __app-review decide`, which saves it on the local ref and pushes,
 * and a sync is `timber __app-review sync`. The app keeps only what Timber
 * answered and the decisions still waiting for it.
 *
 * - Decisions of one worktree run one at a time, in the order they were
 *   made: Timber records each by moving the local ref, so two at once would
 *   race. A decision shows at once and stays marked until Timber answers.
 *   The main process takes turns too, for the window and the phones together.
 * - Only the latest read or sync of a worktree is shown; an older answer
 *   that arrives late is dropped.
 * - A Timber without `__app-review` is noted once, and nothing more is asked
 *   of it until the Timber in use changes (`forgetSupport`).
 *
 * The phone's Review tab runs on this too (issue 1520, src/phone/review-state.ts),
 * so it holds only the parts of the window's state named here.
 */
/** What of the window's state the review reads and writes. The phone holds only this. */
export type ReviewTabsState = Pick<AppState, "reviewTabs" | "reviewUnsupported" | "reviewTextHeld" | "selection">;

export interface ReviewTabsDeps {
	engine: Pick<Engine, "readReview" | "decideReview" | "syncReview" | "readReviewRound" | "readReviewShot">;
	state: () => ReviewTabsState;
	update: (patch: Partial<ReviewTabsState>) => void;
	/** The person's review login for a repository, as Timber named it on a decision, to remember across runs. */
	rememberLogin: (repository: string, login: string) => void;
	showToast: (text: string, problem?: boolean) => void;
	/** Show the Review tab of a worktree, when it is still the selected one: a review link opens on it (issue 676). */
	showTab?: (worktreeId: string) => void;
	/**
	 * Whether a decision's error says it was sent and never answered, so it may
	 * have been saved, as a phone that loses its connection can tell. Absent, as
	 * in the window, every error is worded as one that may have.
	 */
	isLost?: (error: unknown) => boolean;
	now?: () => number;
}

export interface ReviewTabs {
	/** Read a worktree's review with no network, and sync it once when background fetching is on and it was not synced yet this run. */
	look(repository: string, worktreeId: string, path: string, branch: string | null, background: boolean): Promise<void>;
	/** Fetch, merge, and push: Fetch, Push decisions, and Retry. `quiet` for one nobody pressed: its failure shows only on the sync bar. */
	sync(worktreeId: string, quiet?: boolean): Promise<void>;
	/**
	 * The person opened the worktree's Review tab (issue 896): sync it quietly,
	 * with background fetching on or off, unless a sync of it runs or one
	 * succeeded less than `OPEN_SYNC_FRESH_MS` ago. The copy already read shows meanwhile.
	 */
	opened(worktreeId: string): void;
	/** After a fetch of a repository ended: sync the shown worktree's review when it has one. */
	fetched(repository: string): void;
	/**
	 * The listing says the worktree's branch has round `round`, newer than
	 * its tab shows (issue 731): read it, and sync once more when the read
	 * does not bring it and background fetching is on, as the round may be on
	 * the review remote only. Once per round, so a round Timber cannot bring
	 * is not asked for again and again.
	 */
	catchUp(worktreeId: string, round: number, background: boolean): Promise<void>;
	/**
	 * Another device recorded a decision or synced in this worktree (issue 1520):
	 * read its review again, with no network. While a decision or sync of this
	 * one runs, its own answer shows instead, and the read follows when that
	 * brought none.
	 */
	changed(repository: string, path: string): void;
	/** Record the person's own decision. Never throws. */
	decide(worktreeId: string, decision: ReportDecision): string | null;
	/** Run a decision that failed again. */
	retry(worktreeId: string, slug: string): void;
	/** Show a round: the latest takes decisions; an older one is read from the ref, read-only. */
	showRound(worktreeId: string, round: number): Promise<void>;
	/** The bytes of a shot, as a data URL, or why not. */
	readShot(worktreeId: string, name: string): Promise<{ ok: true; url: string } | { ok: false; message: string }>;
	/** The Timber in use changed: ask the next one again. */
	forgetSupport(): void;
	/**
	 * Open a worktree's review at a round, for a review link (issue 676): read
	 * it, then sync it, showing the Review tab and the round as soon as either
	 * brings them, so the local copy shows offline. Answers the rounds the
	 * review has once both ended, or null when there is none.
	 */
	open(repository: string, worktreeId: string, path: string, branch: string, round: number): Promise<number[] | null>;
	/**
	 * Show a worktree's Review tab at its latest round, for a click on its row's
	 * new-round chip (issue 745): at once when its review was read, else as
	 * soon as a read or sync of it brings a round. A round on the review remote
	 * only comes with a sync, so with background fetching on one follows a read
	 * that brought none. Nothing shows when neither brings a round, or the
	 * current one fails.
	 */
	reveal(repository: string, worktreeId: string, path: string, branch: string, background: boolean): Promise<void>;
	/**
	 * A field of a worktree's Review tab holds text typed and not saved yet
	 * (issue 951): `leave` saves it, as leaving the field does. Answers the
	 * release, for once the text is saved or dropped.
	 */
	holdText(worktreeId: string, leave: () => void): () => void;
	/** Save the typed text the fields of one worktree, or of every one, hold: before another round shows, and before quitting. */
	leaveText(worktreeId?: string): void;
	/** The worktrees whose fields hold typed text not saved yet. */
	heldIn(): string[];
	/**
	 * Where the person left off in a round of the worktree's review (issue
	 * 1175), for the panel to keep up to date: at the top for a round, or a
	 * branch, other than the one last shown. Not in the state, so a scroll
	 * draws nothing again.
	 */
	place(worktreeId: string, branch: string, round: number): ReviewPlace;
}

/** How long a review synced with success counts as fresh, so opening its tab again does not fetch it. */
export const OPEN_SYNC_FRESH_MS = 30_000;

const emptyTab = (repository: string, path: string, branch: string): ReviewTab => ({ repository, path, branch, record: null, problem: null, syncing: false, syncFailure: null, syncedAt: null, round: null, pending: {} });
const sameTab = (tab: ReviewTab, repository: string, path: string, branch: string): boolean =>
	tab.repository === repository && tab.path === path && tab.branch === branch;

export function createReviewTabs(deps: ReviewTabsDeps): ReviewTabs {
	const { engine, state, update, showToast } = deps;
	const now = deps.now ?? Date.now;
	/** The latest read or sync of each worktree; only its answer shows. */
	const reads = latestReads<string>();
	/** The decisions waiting to run, in order, by worktree, and whether one runs. */
	const queues = new Map<string, ReportDecision[]>();
	const running = new Set<string>();
	/** Worktrees whose review another device changed while this one was writing, to read once it is done. */
	const stale = new Set<string>();
	/** Worktrees synced once this run on their own, after the first look. */
	const lookedOnce = new Set<string>();
	/** The sync running for each worktree, which a second ask waits for rather than starting another. */
	const syncs = new Map<string, Promise<void>>();
	/** Worktrees whose running sync was started or joined by `opened`, so a `look` following the select waits instead of dropping its answer. */
	const opening = new Set<string>();
	/** When each worktree's latest sync that succeeded ended. */
	const syncedOk = new Map<string, number>();
	/**
	 * What a review link asked for, by worktree: the round, and whether the
	 * tab was shown yet. The tab is shown once and the round picked once, so a
	 * later answer never pulls the person back from where they went since.
	 */
	const wanted = new Map<string, { round: number; tabShown: boolean }>();
	/** The latest listed round each worktree's tab was brought up to, by `catchUp`. */
	const caughtUp = new Map<string, number>();
	/**
	 * Worktrees whose Review tab shows once a round is read, by `reveal`, until
	 * its reads end. The current answer with a round shows it, whoever asked:
	 * a read the selection started may take the place of reveal's own.
	 */
	const revealing = new Set<string>();

	/** Where the person left off in each worktree's review, while the app runs. */
	const places = new Map<string, ReviewPlace>();

	/** The fields holding typed text, by worktree, each with what saves it. */
	const held = new Map<string, Set<() => void>>();
	const countHeld = () => update({ reviewTextHeld: [...held.values()].reduce((count, leaves) => count + leaves.size, 0) });

	function holdText(worktreeId: string, leave: () => void): () => void {
		const leaves = held.get(worktreeId) ?? new Set();
		held.set(worktreeId, leaves.add(leave));
		countHeld();
		return () => {
			if (!leaves.delete(leave)) return;
			if (leaves.size === 0 && held.get(worktreeId) === leaves) held.delete(worktreeId);
			countHeld();
		};
	}

	function leaveText(worktreeId?: string): void {
		const leaves = worktreeId === undefined ? [...held.values()].flatMap(set => [...set]) : [...held.get(worktreeId) ?? []];
		for (const leave of leaves) leave();
	}

	const tab = (worktreeId: string): ReviewTab | undefined => state().reviewTabs[worktreeId];
	const change = (worktreeId: string, patch: Partial<ReviewTab>) => {
		const current = tab(worktreeId);
		if (current) update({ reviewTabs: { ...state().reviewTabs, [worktreeId]: { ...current, ...patch } } });
	};
	const withPending = (worktreeId: string, slug: string, pending: PendingDecision | null) => {
		const current = tab(worktreeId);
		if (!current) return;
		const { [slug]: _gone, ...rest } = current.pending;
		change(worktreeId, { pending: pending === null ? rest : { ...rest, [slug]: pending } });
	};

	/** A record Timber answered: kept, and the person's login remembered when Timber named it. */
	const show = (worktreeId: string, record: ReviewRecord, patch: Partial<ReviewTab> = {}) => {
		const current = tab(worktreeId);
		if (!current) return;
		if (record.me !== null) deps.rememberLogin(current.repository, record.me.login);
		change(worktreeId, { record, problem: null, round: olderStill(current, record), ...pushedSince(current, record), ...patch });
		dropSaved(worktreeId);
		showWanted(worktreeId, record);
		if (record.round !== null && revealing.delete(worktreeId)) deps.showTab?.(worktreeId);
	};

	/** The older round being read, while the record still has it. A sync on a branch with no review answers synced with no round: that is none. */
	const olderStill = ({ round }: ReviewTab, record: ReviewRecord): ReviewTab["round"] =>
		round !== null && record.rounds.includes(round.round) && round.round !== record.round ? round : null;

	/** Unpushed decisions that the remote has by now, as after a push from the other device, leave no failure to retry. */
	const pushedSince = (before: ReviewTab, record: ReviewRecord): Partial<ReviewTab> =>
		before.record?.shared === false && record.shared ? { syncFailure: null } : {};

	/** A decision whose answer was lost goes once the record shows it was saved. */
	const dropSaved = (worktreeId: string) => {
		const current = tab(worktreeId);
		if (!current?.record) return;
		for (const [slug, waiting] of Object.entries(current.pending)) {
			if (waiting.lost && savedAlready(current.record, waiting.decision)) withPending(worktreeId, slug, null);
		}
	};

	/** The slugs whose answer was lost, so far. */
	const lostIn = (worktreeId: string): string[] => Object.entries(tab(worktreeId)?.pending ?? {}).filter(([, waiting]) => waiting.lost).map(([slug]) => slug);

	/** A sync started after an answer was lost takes its turn behind that decision: one its record lacks was not saved. */
	const settleLost = (worktreeId: string, slugs: readonly string[]) => {
		for (const slug of slugs) {
			const waiting = tab(worktreeId)?.pending;
			const entry = waiting ? ownEntry(waiting, slug) : undefined;
			if (entry?.lost) withPending(worktreeId, slug, { decision: entry.decision, state: "failed", message: NOT_SAVED_AFTER_SYNC });
		}
	};

	/** Read again after another device's change that nothing of this one's has shown. */
	const readStale = (worktreeId: string) => {
		if (!running.has(worktreeId) && !syncs.has(worktreeId) && stale.delete(worktreeId)) void read(worktreeId);
	};

	/** A review link waits for this worktree: once its review has a round, the tab shows, at the round asked for when there is one. */
	const showWanted = (worktreeId: string, record: ReviewRecord) => {
		const asked = wanted.get(worktreeId);
		if (asked === undefined || record.round === null) return;
		if (!asked.tabShown) {
			asked.tabShown = true;
			deps.showTab?.(worktreeId);
		}
		// A round not there yet may come with the sync; once there, it is picked and the link asks no more.
		if (!record.rounds.includes(asked.round)) return;
		wanted.delete(worktreeId);
		if (asked.round !== record.round) void showRound(worktreeId, asked.round);
	};

	/** An answer that is not a record: a Timber without the command stops every Review tab until another Timber is found. */
	const failed = (answer: Exclude<ReviewLookup, { ok: true }>): string => {
		if (answer.reason === null && answer.unsupported) update({ reviewUnsupported: true });
		return answer.message;
	};

	const ask = async (worktreeId: string, run: () => Promise<ReviewLookup>, what: string): Promise<{ answer: ReviewLookup; current: boolean }> => {
		const reading = reads.begin(worktreeId);
		let answer: ReviewLookup;
		try {
			answer = await run();
		} catch (error) {
			answer = { ok: false, reason: null, message: `The app did not hear back about ${what}: ${messageOf(error)}`, unsupported: false };
		}
		return { answer, current: reading.latest() };
	};

	async function read(worktreeId: string): Promise<void> {
		const current = tab(worktreeId);
		if (!current || state().reviewUnsupported) return;
		const { answer, current: latest } = await ask(worktreeId, () => engine.readReview({ repository: current.repository, worktree: current.path }), "the review");
		if (!latest) return;
		if (answer.ok) return show(worktreeId, answer.record);
		revealing.delete(worktreeId);
		// A branch Timber refuses, such as a detached HEAD or one with no remote, simply has no review: no tab, no toast.
		change(worktreeId, { problem: failed(answer), ...(answer.reason === "refused" ? { record: null } : {}) });
	}

	function sync(worktreeId: string, quiet = false): Promise<void> {
		const already = syncs.get(worktreeId);
		if (already) return already;
		const current = tab(worktreeId);
		if (!current || current.syncing || state().reviewUnsupported) return Promise.resolve();
		const run = syncOnce(worktreeId, current, quiet).finally(() => {
			if (syncs.get(worktreeId) === run) {
				syncs.delete(worktreeId);
				opening.delete(worktreeId);
				readStale(worktreeId);
			}
		});
		syncs.set(worktreeId, run);
		return run;
	}

	async function syncOnce(worktreeId: string, current: ReviewTab, quiet: boolean): Promise<void> {
		change(worktreeId, { syncing: true });
		const lost = lostIn(worktreeId);
		const { answer, current: latest } = await ask(worktreeId, () => engine.syncReview({ repository: current.repository, worktree: current.path }), "the sync");
		const still = tab(worktreeId);
		if (!still || !sameTab(still, current.repository, current.path, current.branch)) return;
		if (answer.ok) {
			const at = now();
			if (latest) {
				syncedOk.set(worktreeId, at);
				stale.delete(worktreeId);
				show(worktreeId, answer.record, { syncing: false, syncFailure: null, syncedAt: at });
				settleLost(worktreeId, lost);
			} else change(worktreeId, { syncing: false, syncFailure: null, syncedAt: at });
			return;
		}
		syncedOk.delete(worktreeId);
		const message = failed(answer);
		change(worktreeId, { syncing: false, syncFailure: message });
		if (!quiet) showToast(`The review was not synced: ${message}`, true);
		// The local copy may still be there to show.
		if (latest && answer.reason !== null) void read(worktreeId);
	}

	/** Run the worktree's waiting decisions, one at a time. */
	async function drain(worktreeId: string): Promise<void> {
		if (running.has(worktreeId)) return;
		running.add(worktreeId);
		try {
			for (let decision = queues.get(worktreeId)?.shift(); decision !== undefined; decision = queues.get(worktreeId)?.shift()) await runDecision(worktreeId, decision);
		} finally {
			running.delete(worktreeId);
			readStale(worktreeId);
		}
	}

	/** Timber's answer to a decision, or why there is none, and whether it was sent and never answered. */
	async function askDecision({ repository, path }: ReviewTab, decision: ReportDecision): Promise<{ answer: ReviewLookup; lost: boolean }> {
		try {
			return { answer: await engine.decideReview({ repository, worktree: path, decision }), lost: false };
		} catch (error) {
			const lost = deps.isLost?.(error) ?? false;
			const unheard = `The app did not hear back about the decision: ${messageOf(error)}. It may have been saved: sync to see.`;
			const told = lost ? LOST_DECISION : messageOf(error);
			return { answer: { ok: false, reason: null, message: deps.isLost ? told : unheard, unsupported: false }, lost };
		}
	}

	async function runDecision(worktreeId: string, decision: ReportDecision): Promise<void> {
		const current = tab(worktreeId);
		if (!current) return;
		const { answer, lost } = await askDecision(current, decision);
		const waiting = (() => { const shown = tab(worktreeId); return shown ? ownEntry(shown.pending, decision.slug) : undefined; })();
		// A newer decision on the same slug is waiting: this one's answer leaves it alone.
		const superseded = waiting !== undefined && !sameDecision(waiting.decision, decision);
		if (answer.ok) {
			if (!superseded) withPending(worktreeId, decision.slug, null);
			// Newer than any read or sync still running: theirs, from before this decision, is dropped.
			reads.begin(worktreeId);
			stale.delete(worktreeId);
			// Saved but not pushed: Timber kept it locally and says why on the sync bar.
			const offline = answer.record.shared ? null : answer.record.warnings.find(warning => warning.includes("saved locally")) ?? "The remote could not be reached.";
			show(worktreeId, answer.record, { syncFailure: offline, ...(offline === null ? { syncedAt: now() } : {}) });
			return;
		}
		const message = failed(answer);
		if (!superseded) withPending(worktreeId, decision.slug, { decision, state: "failed", message, ...(lost ? { lost } : {}) });
		showToast(lost ? message : `The decision was not saved: ${message}`, true);
	}

	function decide(worktreeId: string, decision: ReportDecision): string | null {
		const current = tab(worktreeId);
		if (!current?.record) return "There is no review to decide on.";
		if (current.round !== null) return "Older rounds are read-only. Decide on the latest round.";
		const problem = decisionProblem(decision, current.record.review);
		if (problem !== null) return problem;
		withPending(worktreeId, decision.slug, { decision, state: "saving", message: null });
		const queue = queues.get(worktreeId) ?? [];
		// Only the newest decision on a slug still waiting needs to run.
		queues.set(worktreeId, [...queue.filter(waiting => waiting.slug !== decision.slug), decision]);
		void drain(worktreeId);
		return null;
	}

	async function showRound(worktreeId: string, round: number): Promise<void> {
		const current = tab(worktreeId);
		const record = current?.record;
		if (!current || !record?.commit || !record.rounds.includes(round)) return;
		// Text typed on the latest round is saved before an older one, which takes no decisions, shows.
		leaveText(worktreeId);
		if (round === record.round) {
			change(worktreeId, { round: null });
			return;
		}
		const shown = { round, state: "reading" } as const;
		change(worktreeId, { round: shown });
		let answer: Awaited<ReturnType<Engine["readReviewRound"]>>;
		try {
			answer = await engine.readReviewRound({ repository: current.repository, worktree: current.path, commit: record.commit, round });
		} catch (error) {
			answer = { ok: false, message: `The app did not hear back about round ${round}: ${messageOf(error)}` };
		}
		// The person picked another round meanwhile.
		if (tab(worktreeId)?.round !== shown) return;
		change(worktreeId, { round: answer.ok ? { round, state: "read", review: answer.review } : { round, state: "failed", message: answer.message } });
	}

	/** The worktree's tab, started afresh when it was of another branch or place. */
	function tabFor(repository: string, worktreeId: string, path: string, branch: string): void {
		const current = tab(worktreeId);
		if (current && sameTab(current, repository, path, branch)) return;
		// Decisions waiting for another branch's review are not run against this one.
		queues.delete(worktreeId);
		syncedOk.delete(worktreeId);
		opening.delete(worktreeId);
		update({ reviewTabs: { ...state().reviewTabs, [worktreeId]: emptyTab(repository, path, branch) } });
	}

	return {
		holdText,
		leaveText,
		heldIn: () => [...held.keys()],
		place(worktreeId, branch, round) {
			const place = reviewPlaceIn(places.get(worktreeId), branch, round);
			places.set(worktreeId, place);
			return place;
		},
		async look(repository, worktreeId, path, branch, background) {
			if (state().reviewUnsupported) return;
			if (branch === null) {
				// A detached HEAD has no branch, so no review: the tab goes, with whatever waited for it.
				queues.delete(worktreeId);
				syncedOk.delete(worktreeId);
				opening.delete(worktreeId);
				if (tab(worktreeId)) {
					const { [worktreeId]: _gone, ...rest } = state().reviewTabs;
					update({ reviewTabs: rest });
				}
				return;
			}
			tabFor(repository, worktreeId, path, branch);
			// With background fetching on, a worktree shown for the first time this run is brought up to date once, after a first read.
			const first = background && !lookedOnce.has(worktreeId);
			if (first) lookedOnce.add(worktreeId);
			if (opening.has(worktreeId)) {
				await syncs.get(worktreeId);
				return;
			}
			await read(worktreeId);
			if (first) await sync(worktreeId, true);
		},
		sync,
		changed(repository, path) {
			for (const [worktreeId, shown] of Object.entries(state().reviewTabs)) {
				if (shown.repository !== repository || shown.path !== path) continue;
				stale.add(worktreeId);
				readStale(worktreeId);
			}
		},
		opened(worktreeId) {
			const last = syncedOk.get(worktreeId);
			if (last !== undefined && now() - last < OPEN_SYNC_FRESH_MS) return;
			void sync(worktreeId, true);
			if (syncs.has(worktreeId)) opening.add(worktreeId);
		},
		fetched(repository) {
			const selected = state().selection;
			if (selected === null || selected.repository !== repository) return;
			// A branch with no review yet is synced too, so a round published since shows.
			if (tab(selected.worktree)) void sync(selected.worktree, true);
		},
		async catchUp(worktreeId, round, background) {
			const behind = () => (tab(worktreeId)?.record?.round ?? 0) < round;
			if (state().reviewUnsupported || !tab(worktreeId) || !behind() || (caughtUp.get(worktreeId) ?? 0) >= round) return;
			caughtUp.set(worktreeId, round);
			await read(worktreeId);
			if (background && behind()) await sync(worktreeId, true);
		},
		decide,
		retry(worktreeId, slug) {
			const shown = tab(worktreeId);
			const waiting = shown ? ownEntry(shown.pending, slug) : undefined;
			if (waiting?.state !== "failed") return;
			withPending(worktreeId, slug, null);
			decide(worktreeId, waiting.decision);
		},
		showRound,
		async readShot(worktreeId, name) {
			const current = tab(worktreeId);
			const record = current?.record;
			if (!current || !record?.commit || record.round === null) return { ok: false, message: "There is no review to read it from." };
			const round = current.round?.round ?? record.round;
			try {
				return await engine.readReviewShot({ repository: current.repository, worktree: current.path, commit: record.commit, round, name });
			} catch (error) {
				return { ok: false, message: `The app did not hear back about ${name}: ${messageOf(error)}` };
			}
		},
		forgetSupport() {
			if (state().reviewUnsupported) update({ reviewUnsupported: false });
		},
		async open(repository, worktreeId, path, branch, round) {
			if (state().reviewUnsupported) return null;
			tabFor(repository, worktreeId, path, branch);
			// The sync below is this look's: selecting the worktree does not sync it again.
			lookedOnce.add(worktreeId);
			const asked = { round, tabShown: false };
			wanted.set(worktreeId, asked);
			try {
				const shown = tab(worktreeId)?.record;
				// What was read already shows at once.
				if (shown) showWanted(worktreeId, shown);
				const already = syncs.get(worktreeId);
				if (already) {
					// A sync already running is this one's sync; a read after it shows what it brought, as its own answer may be dropped.
					await already;
					// It ran quietly, but the person asked now: its failure is said.
					const failure = tab(worktreeId)?.syncFailure;
					if (failure) showToast(`The review was not synced: ${failure}`, true);
					await read(worktreeId);
				} else {
					await read(worktreeId);
					// Not quiet: the person asked, so a failure says so.
					await sync(worktreeId);
				}
			} finally {
				// A later link for the same worktree keeps its own.
				if (wanted.get(worktreeId) === asked) wanted.delete(worktreeId);
			}
			const record = tab(worktreeId)?.record;
			return record && record.round !== null ? [...record.rounds] : null;
		},
		async reveal(repository, worktreeId, path, branch, background) {
			if (state().reviewUnsupported) return;
			tabFor(repository, worktreeId, path, branch);
			const current = tab(worktreeId);
			if (current?.record?.round != null) {
				// The latest round, not an older one picked before.
				if (current.round !== null) change(worktreeId, { round: null });
				deps.showTab?.(worktreeId);
				return;
			}
			revealing.add(worktreeId);
			try {
				await read(worktreeId);
				// No round yet: the round may be on the review remote only, or another read's answer may have taken the place of this one.
				// With background fetching on, a sync brings it, as the catch-up does; else a read once more is the newest.
				if (revealing.has(worktreeId)) await (background ? sync(worktreeId, true) : read(worktreeId));
			} finally {
				// A round that comes later, from a fetch, does not pull the tab over.
				revealing.delete(worktreeId);
			}
		},
	};
}
