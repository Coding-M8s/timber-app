import type { BranchSuggestion } from "../shared/model";
import { SHOWN_BRANCHES, matchBranches } from "../mainview/components/BranchField";

/**
 * Where a new worktree on the phone starts from (issue 821): a new
 * branch, with one Name that may be a name or an issue, or an existing
 * branch. Pure, so all of it is tested without a window. The issue lists,
 * their order, hints, and captions are the desktop's
 * (`createIssueSuggestions`), the branch filter is the desktop's
 * (`matchBranches`), and the commands come from the shared builders.
 */
export type StartFrom = "name" | "branch";

/** The modes of the switch, in order, as the desktop's New worktree dialog names them: New branch is chosen first. */
export const START_MODES: ReadonlyArray<{ id: StartFrom; label: string }> = [
	{ id: "name", label: "New branch" },
	{ id: "branch", label: "Existing branch" },
];

/** Said under a picked remote branch: what `timber open` does with it. */
export const REMOTE_BRANCH_NOTE = "Timber makes the local branch under its own name, without the remote's, and tracks the remote branch.";

/** The branches to list for typed text, and the words around them. */
export interface BranchRows {
	rows: BranchSuggestion[];
	/** The words under the rows when more matched than are shown, or null. */
	more: string | null;
	/** Why there are no rows, or null. */
	note: string | null;
}

/** The branches the filter text matches, at most SHOWN_BRANCHES, as the desktop lists them. `branches` is undefined while they are read, and null when they could not be. */
export function branchRows(branches: readonly BranchSuggestion[] | null | undefined, text: string): BranchRows {
	if (branches === undefined) return { rows: [], more: null, note: "Reading branches." };
	if (branches === null) return { rows: [], more: null, note: "Could not read this repository's branches." };
	if (branches.length === 0) return { rows: [], more: null, note: "This repository has no branches to open." };
	const matches = matchBranches(branches, text);
	if (matches.length === 0) return { rows: [], more: null, note: "No branch matches that text." };
	const rows = matches.slice(0, SHOWN_BRANCHES);
	return { rows, more: matches.length > rows.length ? `${matches.length - rows.length} more. Type to narrow the list.` : null, note: null };
}

/** The note a picked branch needs, or null: only a remote branch. */
export const branchNote = (branch: BranchSuggestion | null): string | null => branch?.kind === "remote" ? REMOTE_BRANCH_NOTE : null;
