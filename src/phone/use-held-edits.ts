import { useState } from "react";
import type { FileDrafts } from "./file-drafts";

/** What a sheet that removes worktrees needs of this phone's drafts (issue 823). */
export type HeldDrafts = Pick<FileDrafts, "worktreesIn" | "filesIn" | "remove">;

/** The files of one worktree with edits this phone has not saved. */
export interface HeldEdits {
	worktree: string;
	files: string[];
}

/** This phone's edits that are not saved in these worktrees, as kept now. A worktree with none is left out. */
export function heldEdits(drafts: Pick<FileDrafts, "worktreesIn" | "filesIn">, repository: string, worktrees: readonly string[]): HeldEdits[] {
	const kept = drafts.worktreesIn(repository);
	return worktrees.filter(worktree => kept.includes(worktree)).map(worktree => ({ worktree, files: drafts.filesIn({ repository, worktree }) }));
}

/**
 * The edits this phone has not saved in the worktrees a sheet takes away (Done, issue 458, and Keep, issue 920), and a
 * way to drop them there: the file of one may be deleted or renamed since, and then no screen is left to do it from.
 */
export function useHeldEdits(drafts: HeldDrafts, repository: string, worktrees: readonly string[]) {
	const [, draw] = useState(0);
	const held = heldEdits(drafts, repository, worktrees);
	return {
		held,
		/** Read again, as at a press, since another tab of this page may have kept one, and drawn with what it found. */
		look: (): HeldEdits[] => {
			draw(count => count + 1);
			return heldEdits(drafts, repository, worktrees);
		},
		/** Drops the edits that were drawn, and no others: one kept since is drawn next. */
		discard: (): void => {
			for (const { worktree, files } of held) {
				for (const path of files) drafts.remove({ repository, worktree, path });
			}
			draw(count => count + 1);
		},
	};
}
