import type { Repository } from "../shared/model";
import { type PhoneRemovals, type RemovalRow, removalOf } from "../shared/removals";

/**
 * What the phone holds of the desktop's removals (issue 1346), pure. A
 * worktree that left the desktop's list of them stays as it was until its
 * repository is read again, so a removed one is not shown and counted as one
 * to remove again in between.
 */

export interface HeldRemovals {
	/** What the desktop told last. */
	told: PhoneRemovals;
	/** Rows that left it, each with its repository as the page had it then. */
	left: readonly { row: RemovalRow; read: Repository | undefined }[];
}

export const NO_REMOVALS: HeldRemovals = { told: { active: [], ended: [] }, left: [] };

type Find = (path: string) => Repository | undefined;

/** Takes what the desktop tells now, and names the repositories to read again. */
export function followRemovals({ told, left }: HeldRemovals, next: PhoneRemovals, find: Find): { held: HeldRemovals; read: string[] } {
	const stillOut = (row: RemovalRow) => removalOf(next.active, row.repository, row.path) === null;
	const gone = told.active.filter(stillOut).map(row => ({ row, read: find(row.repository) }));
	return {
		held: { told: next, left: [...left.filter(({ row, read }) => stillOut(row) && find(row.repository) === read), ...gone] },
		read: [...new Set(gone.map(({ row }) => row.repository))],
	};
}

/** The rows to draw: what waits or runs, and what left while its repository was not read since. */
export function removalRows({ told, left }: HeldRemovals, find: Find): RemovalRow[] {
	return [...told.active, ...left.filter(({ row, read }) => find(row.repository) === read).map(({ row }) => row)];
}
