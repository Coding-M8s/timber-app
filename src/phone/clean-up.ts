import { NO_MERGED_REASON, PULL_REQUESTS_UNREAD_REASON, cleanUpUnavailableReason, mergedCandidates } from "../mainview/clean-up-format";
import { type CleanUpSession, type CleanUpSessionState, createCleanUpSession, readyRows } from "../mainview/store/clean-up-session";
import type { Repository, Worktree } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import type { PhonePermissions } from "../shared/phone/settings";
import { type PullRequestList, pullRequestOf } from "../shared/pull-requests";
import type { StartRemovals } from "../shared/removals";
import type { Schedule } from "../shared/schedule";
import { reviewOptionFor } from "../shared/timber-done";
import { unsavedOnPhone } from "../shared/unsaved-text";
import { doneOff } from "./done-format";
import { type HeldDrafts, heldEdits } from "./use-held-edits";

/**
 * The phone's Clean up merged (issue 1263), without React. The rows, their
 * previews, and what is Ready or Skipped are the desktop's own
 * (`createCleanUpSession`), with its "Delete my reviews for everyone" switch,
 * only ever for the person's own merged pull requests (issue 1531). Remove
 * hands the ticked rows to the desktop, which removes them one at a time
 * (issue 1346, src/bun/removals.ts). No rule about what may be removed is here.
 */

export const CLEAN_UP_NOT_CONNECTED = "Not connected to Timber, so nothing can be removed.";

/** Why Clean up merged of a repository is off, or null. Permissions not known yet do not turn it off, as for Done. */
export function cleanUpOff(repository: Repository, pullRequests: PullRequestList | undefined, permissions: PhonePermissions | null, connected: boolean): string | null {
	if (!connected) return CLEAN_UP_NOT_CONNECTED;
	return doneOff(permissions) ?? cleanUpUnavailableReason(repository, pullRequests);
}

/** The merged worktrees of the repository that no removal has: what the header's button counts, as the desktop's does. */
export function cleanUpCandidates(repository: Repository, pullRequests: PullRequestList | undefined, held: ReadonlySet<string>): Worktree[] {
	return mergedCandidates(repository, pullRequests).filter(worktree => !held.has(worktree.path));
}

/** What the sheet reads from the page: the engine while it is connected, else null, and the repository as the list has it now. */
export interface CleanUpWorld {
	engine: Pick<PhoneEngine, "previewDone"> | null;
	repository: Repository;
	pullRequests: PullRequestList | undefined;
	/** The paths of the worktrees that wait to be removed or are being removed, by anyone. */
	held: ReadonlySet<string>;
}

/** What was read of a repository. */
type Listed = Pick<CleanUpWorld, "repository" | "pullRequests">;

/** Whether both the list and the pull requests were read again since `before`. A folder that is missing now has no pull requests to read. */
const readSince = (before: Listed, now: Listed): boolean => now.repository !== before.repository && (!now.repository.available || (now.pullRequests !== undefined && now.pullRequests !== before.pullRequests));

/** What the sheet shows. */
export type CleanUpStanding =
	| { kind: "choosing"; session: CleanUpSessionState }
	/** The list is being read again, so no row can be made yet. */
	| { kind: "reading" }
	/** No row can be made. `readAgain` when reading the list again could change that. */
	| { kind: "unavailable"; reason: string; readAgain: boolean };

export interface CleanUpOptions {
	drafts: HeldDrafts;
	/** Something the standing holds changed. */
	changed: () => void;
	/** Hand the ticked worktrees to the desktop. */
	send: (request: StartRemovals) => void;
	now?: () => number;
	/** How a preview's expiry is waited for. Tests pass their own clock. */
	schedule?: Schedule;
}

/**
 * The plain core of one Clean up merged sheet. Previews belong to one engine.
 * When the connection goes they are dropped, and another engine's rows are
 * made only once it has read both the list and the pull requests again, so
 * nothing is previewed from the old list.
 */
export function createPhoneCleanUp({ drafts, changed, send, now = Date.now, schedule }: CleanUpOptions) {
	let world: CleanUpWorld | null = null;
	/** The engine the list below was read from. */
	let engine: CleanUpWorld["engine"] = null;
	/** The list and pull requests of that engine, and those of the one before it until this one has read its own. */
	let seen: Listed | null = null;
	let stale: Listed | null = null;
	let session: CleanUpSession | null = null;
	/** The removals were sent: the sheet is closing, and no rows are made again. */
	let sent = false;
	let disposed = false;
	let unticked: ReadonlySet<string> = new Set();
	/** The person turned "Delete my reviews for everyone" off, which rows made again keep. */
	let reviewsOff = false;
	/** The paths the last press leaves out, since their rows said why. */
	let left: ReadonlySet<string> = new Set();

	const tell = () => {
		if (!disposed) changed();
	};
	const listed = (path: string) => world?.repository.worktrees.find(worktree => worktree.path === path) ?? null;
	const editsIn = (path: string): string | null => unsavedOnPhone(heldEdits(drafts, world!.repository.path, [path]).flatMap(held => held.files));
	const candidates = () => cleanUpCandidates(world!.repository, world!.pullRequests, world!.held);
	const unavailable = () => cleanUpUnavailableReason(world!.repository, world!.pullRequests) ?? (candidates().length === 0 ? NO_MERGED_REASON : null);

	function drop(): void {
		if (session === null) return;
		const state = session.getState();
		const { deletesReviews } = state;
		unticked = state.unticked;
		// Null: these rows had no switch, so nothing was chosen on them.
		if (deletesReviews !== null) reviewsOff = !deletesReviews;
		session.stop();
		session = null;
	}

	/** The engine whose previews rows can be made with now, or null: none while the sheet is gone or has its rows, or has sent them. */
	function ready(): CleanUpWorld["engine"] {
		if (disposed || sent || session !== null || stale !== null || world === null) return null;
		return unavailable() === null ? world.engine : null;
	}

	/** Makes the rows and asks for their previews, once everything they need is there. */
	function open(): void {
		const bound = ready();
		if (bound === null) return;
		const pullRequests = world!.pullRequests;
		const made = createCleanUpSession({
			repository: world!.repository.path,
			candidates: candidates(),
			preview: request => bound.previewDone(request),
			current: listed,
			beingRemoved: path => world!.held.has(path),
			apply: items => {
				const worktrees = items.filter(item => !left.has(item.worktree.path)).map(item => ({ path: item.worktree.path, preview: item.preview }));
				// All that had not expired at the press may be rows that were left out: then nothing is sent.
				if (worktrees.length === 0) return;
				sent = true;
				send({ repository: world!.repository.path, worktrees });
			},
			unticked: [...unticked],
			// Never "Always" on a phone, so no review of a pull request that has not merged is deleted here.
			reviewOf: worktree => reviewOptionFor(pullRequestOf(pullRequests, worktree.path), worktree.branch, false),
			now,
			...(schedule === undefined ? {} : { schedule }),
		});
		session = made;
		made.subscribe(tell);
		// Turning the switch off asks for the previews itself.
		if (!(reviewsOff && made.setDeletesReviews(false))) made.start();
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

	return {
		read(): CleanUpStanding {
			if (session !== null) return { kind: "choosing", session: session.getState() };
			if (world === null) return { kind: "reading" };
			if (world.engine === null) return { kind: "unavailable", reason: CLEAN_UP_NOT_CONNECTED, readAgain: false };
			const reason = stale === null ? unavailable() : null;
			return reason === null ? { kind: "reading" } : { kind: "unavailable", reason, readAgain: reason === PULL_REQUESTS_UNREAD_REASON };
		},
		/** The page as it is drawn now. */
		look(next: CleanUpWorld): void {
			const before = world;
			world = next;
			if (before !== null && next.engine !== before.engine) drop();
			follow(next);
			open();
			tell();
		},
		tick: (path: string, ticked: boolean): void => session?.tick(path, ticked),
		tickAll: (ticked: boolean): void => session?.tickAll(ticked),
		deleteReviews: (on: boolean): void => void session?.setDeletesReviews(on),
		refresh: (): void => session?.refresh(),
		/** Why the row of this worktree cannot be removed from this phone, or null. */
		blocked: (path: string): string | null => world === null ? null : editsIn(path),
		/**
		 * Sends the ticked Ready rows but those in `blocked`. Nothing while a preview is still asked for. A worktree that
		 * got unsaved edits since its row drew is left out too. True once they were sent: the sheet closes.
		 */
		remove(blocked: ReadonlySet<string>): boolean {
			if (session === null || sent) return false;
			const state = session.getState();
			if (state.rows.some(row => row.kind === "loading")) return false;
			left = new Set([...blocked, ...readyRows(state).map(row => row.worktree.path).filter(path => editsIn(path) !== null)]);
			if (!readyRows(state).some(row => !state.unticked.has(row.worktree.path) && !left.has(row.worktree.path))) return false;
			session.remove();
			return sent;
		},
		/** The sheet is drawn, also again after `dispose`. */
		start(): void {
			disposed = false;
		},
		/** The sheet is gone: nothing is heard. */
		dispose(): void {
			disposed = true;
			drop();
		},
	};
}
