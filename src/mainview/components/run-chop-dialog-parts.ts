import { rowAfterKey } from "../palette";
import type { RunChopRow, runChopListKey } from "../run-chop-format";
import type { Selection } from "../store/state";

/** The chop whose text is being edited for one run. */
export interface Editing {
	row: RunChopRow;
	text: string;
	tried: boolean;
}

/** What a key in the search box does: run, edit, change the filter, move the highlight, or nothing (the box keeps the key). */
export type RunChopListStep = { kind: "run" } | { kind: "edit" } | { kind: "filter"; back: boolean } | { kind: "move"; index: number } | null;

/**
 * What a key pressed in the search box does, from the action the key names
 * (`runChopListKey`), the key, the query, and the list. Pure, so the box's
 * keys can be tested without a window.
 */
export function runChopListStep(action: ReturnType<typeof runChopListKey>, key: string, query: string, count: number, current: number): RunChopListStep {
	if (action === "run" || action === "edit") return { kind: action };
	if (action === "next-filter" || action === "previous-filter") return { kind: "filter", back: action === "previous-filter" };
	// Home and End move the caret in the box until the box is empty, then they move the list.
	if ((key === "Home" || key === "End") && query !== "") return null;
	const index = rowAfterKey(count, current, key);
	return index === null ? null : { kind: "move", index };
}

/** Where a chop runs: the listed repository and the selected worktree, or null while either is missing. */
export function runChopPlace(repository: string | null, selection: Selection | null): { repository: string; worktree: string } | null {
	return repository === null || selection === null ? null : { repository, worktree: selection.worktree };
}

/** The text an edited run sends: undefined while unchanged, so it is the chop as saved and runs as it would from the list. */
export function editedRunText(editing: Pick<Editing, "row" | "text">): string | undefined {
	return editing.text === editing.row.chop.text ? undefined : editing.text;
}

/** What the edit box says once a run of blank text was tried, or null. */
export function editProblem(editing: Editing): string | null {
	if (!editing.tried || editing.text.trim() !== "") return null;
	return editing.row.chop.kind === "command" ? "Type the command." : "Type the prompt.";
}
