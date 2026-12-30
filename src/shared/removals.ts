/**
 * Removals of worktrees that the desktop runs while nobody waits for them
 * (issue 1346): the phone's Clean up merged, which the desktop removes one at
 * a time, and what the window and the phones hear of each other's removals so
 * that no worktree is removed twice.
 */

import type { ReviewLeft } from "./timber-done";

/** A worktree that waits to be removed or is being removed. */
export interface RemovalRow {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path. */
	path: string;
	status: "waiting" | "removing";
}

/** The status of the worktree at this path among `rows`, or null when it neither waits nor is being removed. */
export const removalOf = (rows: readonly RemovalRow[], repository: string, path: string): RemovalRow["status"] | null =>
	rows.find(row => row.repository === repository && row.path === path)?.status ?? null;

/** How one press of Remove on a phone ended. */
export interface EndedRemovals {
	id: string;
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The repository's name in the list when Remove was pressed. */
	name: string;
	removed: number;
	/** Each worktree that was not removed, by its name in the list, with why. */
	failures: { label: string; problem: string }[];
	/** Each review that was to be deleted and was not, or whose ref in the repository was left behind, by its worktree's name in the list. */
	reviews: ReviewLeft[];
}

/** What a phone is told: every removal that waits or runs, and the ends of its own that it has not dismissed. */
export interface PhoneRemovals {
	active: RemovalRow[];
	ended: EndedRemovals[];
}

/** One press of Remove: the ticked worktrees, each with the preview the person saw. */
export interface StartRemovals {
	repository: string;
	worktrees: { path: string; preview: string }[];
}

/** Whether the desktop took the removals. Refused, none was started. */
export type StartRemovalsResult = { outcome: "started" } | { outcome: "refused"; message: string };

/** The calls the bridge answers itself for a phone's removals. */
export interface PhoneRemovalCalls {
	/** Remove these worktrees one at a time on the desktop, which goes on when the phone is locked or gone. Answers once they wait. */
	startRemovals(request: StartRemovals): Promise<StartRemovalsResult>;
	readRemovals(): Promise<PhoneRemovals>;
	/** The person read an end: it is not told again. */
	dismissRemovals(id: string): Promise<void>;
	onRemovalsChanged(listener: (state: PhoneRemovals) => void): () => void;
}

/** How many worktrees one run of Clean up merged previews and removes (issue 690). Why this many: `HELD_PREVIEWS` in src/bun/done.ts. */
export const CLEAN_UP_LIMIT = 32;

/** Why a second removal of a worktree is refused. */
export const BEING_REMOVED_ALREADY = "Timber is removing this worktree already.";

/** Said to a phone whose start or send is refused for a worktree that waits to be removed or is being removed (issue 1623). */
export const removalRefusal = (nothing: "started" | "sent") => `${BEING_REMOVED_ALREADY} Nothing was ${nothing}.`;
