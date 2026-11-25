import { type FileChange, type FileChangeTarget, type FileChangesResult, sameFileChange } from "../../shared/file-changes";
import { movedEntry } from "../changes-format";
import { listedOnly } from "../file-view-format";
import type { AppState, ChangesView, DiffTab } from "./state";

/** The changes of a worktree before its first list is read. */
export function emptyChanges(repository: string, worktree: string): ChangesView {
	return { repository, worktree, files: null, more: false, compared: null, base: null, problem: null, hasCommit: true, operation: null, detached: false, writing: false, settledWrites: 0, writeProblem: null, selected: null, diff: null, unchanged: null };
}

/** What a list of changed files that was read comes to. */
export interface ChangesAfterRead {
	next: ChangesView;
	/** The file the diff tab now shows, or null. */
	selected: FileChangeTarget | null;
	/** The entry of the diff tab's file in the new list, if it is still changed. */
	kept: FileChange | undefined;
}

/**
 * The changes view once a list was read. `open` is the worktree's diff tab,
 * `moved` the paths of the last stage or unstage this read is the first
 * after, and `settledWrites` the count of writes settled with this read.
 */
export function changesAfterRead(view: ChangesView, answer: Extract<FileChangesResult, { outcome: "read" }>, open: DiffTab | undefined, moved: readonly string[], settledWrites: number): ChangesAfterRead {
	const wanted = open?.file ?? null;
	// A file just staged or unstaged keeps its diff tab, now on its new group's entry.
	const kept = wanted === null ? undefined : answer.files.find(file => sameFileChange(file, wanted)) ?? (moved.includes(wanted.path) ? movedEntry(answer.files, wanted.path) : undefined);
	const selected = kept ? { area: kept.area, path: kept.path, previousPath: kept.previousPath } : null;
	// The same file keeps its diff on screen until the new one answers, so it does not flicker.
	const sameComparison = view.compared === answer.compared;
	const keptDiff = kept && view.selected !== null && sameFileChange(view.selected, kept) && sameComparison ? view.diff : null;
	const next: ChangesView = { ...view, files: answer.files, more: answer.more, compared: answer.compared, base: answer.base, hasCommit: answer.hasCommit, operation: answer.operation, detached: answer.detached, settledWrites, problem: null, selected, diff: keptDiff, unchanged: keptDiff === null ? null : view.unchanged };
	return { next, selected, kept };
}

/** Whether two plain values hold the same data. */
export function sameJson(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

/** `next`, keeping the list on screen when it holds the same files: its rows, and so the keyboard and scroll, are not drawn again. */
export function keptList(view: ChangesView, next: ChangesView): ChangesView {
	return view.files !== null && next.files !== view.files && sameJson(view.files, next.files) ? { ...next, files: view.files } : next;
}

/** Whether a read came to the view already shown, so nothing needs to change on screen. */
export function readChangedNothing(view: ChangesView, next: ChangesView): boolean {
	const sameSelection = next.selected === null ? view.selected === null : view.selected !== null && sameFileChange(view.selected, next.selected);
	return next.files === view.files && view.problem === null && next.settledWrites === view.settledWrites && sameSelection
		&& next.more === view.more && next.compared === view.compared && next.hasCommit === view.hasCommit && next.detached === view.detached
		&& sameJson(next.operation, view.operation) && sameJson(next.base, view.base) && next.diff === view.diff && next.unchanged === view.unchanged;
}

/** The diff tabs with a worktree's tab moved to the entry its file has now, or nothing to change. */
export function retargetedDiffs(diffs: Readonly<Record<string, DiffTab>>, worktreeId: string, open: DiffTab | undefined, selected: FileChangeTarget | null): { diffs?: Readonly<Record<string, DiffTab>> } {
	return open && selected !== null && !sameFileChange(open.file, selected) ? { diffs: { ...diffs, [worktreeId]: { ...open, file: selected } } } : {};
}

/** Viewed marks and filters of worktrees that left the list, dropped; null when there are none. */
export function unlistedDropped(state: Pick<AppState, "repositories" | "viewed" | "changeFilters">): Pick<Partial<AppState>, "viewed" | "changeFilters"> | null {
	if (Object.keys(state.viewed).length === 0 && Object.keys(state.changeFilters).length === 0) return null;
	const listed = new Set(state.repositories.flatMap(repository => repository.worktrees.map(worktree => worktree.id)));
	const viewed = listedOnly(state.viewed, listed);
	const changeFilters = listedOnly(state.changeFilters, listed);
	if (!viewed && !changeFilters) return null;
	return { ...(viewed ? { viewed } : {}), ...(changeFilters ? { changeFilters } : {}) };
}
