import { NO_MERGED_REASON, PULL_REQUESTS_UNREAD_REASON, cleanUpUnavailableReason, mergedCandidates } from "../mainview/clean-up-format";
import { DONE_EXPIRED_NOTE } from "../mainview/done-format";
import { type CleanUpItem, type CleanUpSession, type CleanUpSessionState, createCleanUpSession, readyRows } from "../mainview/store/clean-up-session";
import type { Repository, Worktree } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import type { PhonePermissions } from "../shared/phone/settings";
import type { PullRequestList } from "../shared/pull-requests";
import type { Schedule } from "../shared/schedule";
import { unsavedOnPhone } from "../shared/unsaved-text";
import { doneOff, runApply } from "./done-format";
import { isWriteUnknown } from "./socket-engine";
import { type HeldDrafts, heldEdits } from "./use-held-edits";

/**
 * The phone's Clean up merged (issue 1263), without React. The rows, their
 * previews, and what is Ready or Skipped are the desktop's own
 * (`createCleanUpSession`), and each removal is the phone's Done. No rule about
 * what may be removed is here: this only decides when a removal may still be
 * sent, one at a time.
 */

export const CLEAN_UP_NOT_CONNECTED = "Not connected to Timber, so nothing can be removed.";

/** As the desktop's session says it of a worktree that left the list. */
const GONE_REASON = "It is no longer in the list.";

/** Why the Clean up merged row of a repository's sheet is off, or null. Permissions not known yet do not turn it off, as for Done. */
export function cleanUpOff(repository: Repository, pullRequests: PullRequestList | undefined, permissions: PhonePermissions | null, connected: boolean): string | null {
	if (!connected) return CLEAN_UP_NOT_CONNECTED;
	return doneOff(permissions) ?? cleanUpUnavailableReason(repository, pullRequests);
}

/** What the sheet reads from the page: the engine while it is connected, else null, and the repository as the list has it now. */
export interface CleanUpWorld {
	engine: Pick<PhoneEngine, "previewDone" | "applyDone"> | null;
	repository: Repository;
	pullRequests: PullRequestList | undefined;
}

/** What was read of a repository. */
type Listed = Pick<CleanUpWorld, "repository" | "pullRequests">;

/** Whether both the list and the pull requests were read again since `before`. A folder that is missing now has no pull requests to read. */
const readSince = (before: Listed, now: Listed): boolean => now.repository !== before.repository && (!now.repository.available || (now.pullRequests !== undefined && now.pullRequests !== before.pullRequests));

/** How one worktree sent to Remove stands. `unheard` got no answer, so it may still have run. */
export type RunStatus =
	| { kind: "waiting" | "removing" | "removed" | "not-started" }
	| { kind: "failed" | "unheard"; problem: string };

export interface RunRow {
	worktree: Worktree;
	status: RunStatus;
}

/** One press of Remove: every worktree it sent, in order. */
export interface CleanUpRun {
	rows: readonly RunRow[];
	running: boolean;
}

/** What the sheet shows below the last run's report. */
export type CleanUpStanding =
	| { kind: "choosing"; session: CleanUpSessionState }
	/** The list is being read again, so no row can be made yet. */
	| { kind: "reading" }
	/** No row can be made. `readAgain` when reading the list again could change that. */
	| { kind: "unavailable"; reason: string; readAgain: boolean }
	/** A run has the sheet, or ran to its end: nothing below its report. */
	| { kind: "running" | "ended" };

export interface CleanUpSnapshot {
	run: CleanUpRun | null;
	standing: CleanUpStanding;
}

export interface CleanUpOptions {
	drafts: HeldDrafts;
	/** Something the snapshot holds changed. */
	changed: () => void;
	/** Whether the page is out of sight, as when the phone is locked. */
	hidden: () => boolean;
	/** A run ended: read the repository and its pull requests again. */
	onRan: () => void;
	now?: () => number;
	/** How a preview's expiry is waited for. Tests pass their own clock. */
	schedule?: Schedule;
}

/**
 * The plain core of one Clean up merged sheet.
 *
 * - Previews belong to one engine. When the connection goes they are dropped,
 *   and another engine's rows are made only once it has read both the list and
 *   the pull requests again, so nothing is previewed from the old list.
 * - A run stops for good once the connection goes, a removal gets no answer,
 *   the page goes out of sight, or the sheet closes. The removal already sent
 *   is waited for, and no other starts. Previews are then asked for again, and Remove pressed again.
 */
export function createPhoneCleanUp({ drafts, changed, hidden, onRan, now = Date.now, schedule }: CleanUpOptions) {
	let world: CleanUpWorld | null = null;
	/** The engine the list below was read from. */
	let engine: CleanUpWorld["engine"] = null;
	/** The list and pull requests of that engine, and those of the one before it until this one has read its own. */
	let seen: Listed | null = null;
	let stale: Listed | null = null;
	let session: CleanUpSession | null = null;
	let run: CleanUpRun | null = null;
	let ended = false;
	let stop = false;
	let disposed = false;
	let unticked: ReadonlySet<string> = new Set();
	const removed = new Set<string>();
	/** The paths the last press leaves out, since their rows said why. */
	let left: ReadonlySet<string> = new Set();

	const tell = () => {
		if (!disposed) changed();
	};
	const listed = (path: string) => world?.repository.worktrees.find(worktree => worktree.path === path) ?? null;
	const editsIn = (path: string): string | null => unsavedOnPhone(heldEdits(drafts, world!.repository.path, [path]).flatMap(held => held.files));
	const candidates = () => mergedCandidates(world!.repository, world!.pullRequests).filter(worktree => !removed.has(worktree.path));
	const unavailable = () => cleanUpUnavailableReason(world!.repository, world!.pullRequests) ?? (candidates().length === 0 ? NO_MERGED_REASON : null);

	function drop(): void {
		if (session === null) return;
		unticked = session.getState().unticked;
		session.stop();
		session = null;
	}

	/** The sheet has its rows, or a run has it, or it is gone: no rows are to be made. */
	const taken = () => disposed || ended || session !== null || run?.running === true;
	/** The engine to ask for previews, or null while the list is still read or the page is out of sight. */
	const askable = () => stale === null && !hidden() ? world?.engine ?? null : null;

	/** Makes the rows and asks for their previews, once everything they need is there. */
	function open(): void {
		const bound = askable();
		if (taken() || bound === null || unavailable() !== null) return;
		const made = createCleanUpSession({
			repository: world!.repository.path,
			candidates: candidates(),
			preview: request => bound.previewDone(request),
			current: listed,
			beingRemoved: () => false,
			apply: items => {
				const sent = items.filter(item => !left.has(item.worktree.path));
				// All that had not expired at the press may be rows that were left out: then there is no run.
				if (sent.length > 0) void start(sent, bound);
			},
			unticked: [...unticked],
			now,
			...(schedule === undefined ? {} : { schedule }),
		});
		session = made;
		made.subscribe(tell);
		made.start();
	}

	/** Keeps the list of the engine that answers now, and takes none from before it for its own. */
	function follow({ engine: now, repository, pullRequests }: CleanUpWorld): void {
		if (now === null) return;
		if (now !== engine) {
			if (engine !== null) stale = seen;
			engine = now;
		}
		if (stale !== null && readSince(stale, { repository, pullRequests })) stale = null;
		if (stale === null) seen = { repository, pullRequests };
	}

	async function removeOne(item: CleanUpItem, bound: NonNullable<CleanUpWorld["engine"]>): Promise<RunStatus> {
		const { path } = item.worktree;
		const refused = listed(path) === null ? GONE_REASON : editsIn(path) ?? (item.shown.expiresAt <= now() ? DONE_EXPIRED_NOTE : null);
		if (refused !== null) return { kind: "failed", problem: refused };
		const end = await runApply(bound, world!.repository.path, path, item.preview);
		if (end.outcome === "removed") {
			removed.add(path);
			return { kind: "removed" };
		}
		if (!isWriteUnknown(end.problem)) return { kind: "failed", problem: end.problem };
		// It may still run, and the page may not have heard yet that the connection went: nothing more is sent.
		stop = true;
		return { kind: "unheard", problem: end.problem };
	}

	async function start(items: readonly CleanUpItem[], bound: NonNullable<CleanUpWorld["engine"]>): Promise<void> {
		drop();
		stop = false;
		let rows: readonly RunRow[] = items.map(item => ({ worktree: item.worktree, status: { kind: "waiting" } }));
		const show = (running: boolean) => {
			run = { rows, running };
			tell();
		};
		const set = (index: number, status: RunStatus) => {
			rows = rows.map((row, at) => at === index ? { ...row, status } : row);
		};
		show(true);
		for (const [index, item] of items.entries()) {
			// Asked before each one: a flag, so a page hidden and shown again during one removal still stops.
			if (stop || hidden()) {
				stop = true;
				rows = rows.map((row, at) => at < index ? row : { ...row, status: { kind: "not-started" } });
				break;
			}
			set(index, { kind: "removing" });
			show(true);
			set(index, await removeOne(item, bound));
		}
		ended = !stop && !hidden();
		show(false);
		onRan();
		open();
		tell();
	}

	return {
		read(): CleanUpSnapshot {
			const standing = ((): CleanUpStanding => {
				if (run?.running) return { kind: "running" };
				if (ended) return { kind: "ended" };
				if (session !== null) return { kind: "choosing", session: session.getState() };
				if (world === null) return { kind: "reading" };
				if (world.engine === null) return { kind: "unavailable", reason: CLEAN_UP_NOT_CONNECTED, readAgain: false };
				const reason = stale === null ? unavailable() : null;
				return reason === null ? { kind: "reading" } : { kind: "unavailable", reason, readAgain: reason === PULL_REQUESTS_UNREAD_REASON };
			})();
			return { run, standing };
		},
		/** The page as it is drawn now. */
		look(next: CleanUpWorld): void {
			const before = world;
			world = next;
			if (before !== null && next.engine !== before.engine) {
				stop = true;
				drop();
			}
			follow(next);
			open();
			tell();
		},
		/** The page went out of sight: no further removal starts. */
		interrupt(): void {
			stop = true;
		},
		/** The page is in front again. */
		shown(): void {
			open();
			tell();
		},
		tick: (path: string, ticked: boolean): void => session?.tick(path, ticked),
		tickAll: (ticked: boolean): void => session?.tickAll(ticked),
		refresh: (): void => session?.refresh(),
		/** Why the row of this worktree cannot be removed from this phone, or null. */
		blocked: (path: string): string | null => world === null ? null : editsIn(path),
		/** Removes the ticked Ready rows but those in `blocked`, one at a time. Nothing while a preview is still asked for. */
		remove(blocked: ReadonlySet<string>): void {
			if (session === null) return;
			const state = session.getState();
			if (state.rows.some(row => row.kind === "loading")) return;
			if (!readyRows(state).some(row => !state.unticked.has(row.worktree.path) && !blocked.has(row.worktree.path))) return;
			left = blocked;
			session.remove();
		},
		/** The sheet is drawn, also again after `dispose`. */
		start(): void {
			disposed = false;
		},
		/** The sheet is gone: nothing more starts, and nothing is heard. */
		dispose(): void {
			disposed = true;
			stop = true;
			drop();
		},
	};
}
