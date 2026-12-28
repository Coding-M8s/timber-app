import { type FileChange, type FileChangeTarget, type FileChangesResult, sameFileChange } from "../../shared/file-changes";
import { firstEntry } from "../changes-format";
import { changeEditable } from "../diff-draft";
import { listedOnly } from "../file-view-format";
import type { AppState, ChangesView, DiffTab } from "./state";

/** The changes of a worktree before its first list is read. */
export function emptyChanges(repository: string, worktree: string): ChangesView {
	return { repository, worktree, files: null, more: false, compared: null, base: null, problem: null, hasCommit: true, operation: null, detached: false, writing: false, settledWrites: 0, writeProblem: null, selected: null, diff: null, unchanged: null };
}

/** What a list of changed files that was read comes to. */
export interface ChangesAfterRead {
	next: ChangesView;
	/** The file a diff tab now shows, or null. */
	selected: FileChangeTarget | null;
	/** The entry of a diff tab's file in the new list, if it is still changed. */
	kept: FileChange | undefined;
}

/**
 * The changes view once a list was read. `open` is a diff tab whose diff is read,
 * `moved` the paths of the last stage or unstage this read is the first
 * after, and `settledWrites` the count of writes settled with this read.
 * `held` says the tab holds unsaved edits (`holdsDraft` in ../diff-draft.ts).
 */
export function changesAfterRead(view: ChangesView, answer: Extract<FileChangesResult, { outcome: "read" }>, open: Pick<DiffTab, "file"> | undefined, moved: readonly string[], settledWrites: number, held = false): ChangesAfterRead {
	const wanted = open?.file ?? null;
	// A file just staged or unstaged keeps its diff tab, now on its new group's entry.
	const kept = wanted === null ? undefined : keptEntry(answer.files, wanted, moved, held);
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

/**
 * The entry a diff tab's file has in a list read again: the same, or its new
 * group's after a stage or unstage. One with unsaved edits follows its file
 * to another group whoever moved it, while it can be edited there.
 */
function keptEntry(files: readonly FileChange[], wanted: FileChangeTarget, moved: readonly string[], held: boolean): FileChange | undefined {
	const same = files.find(file => sameFileChange(file, wanted));
	if (same !== undefined) return same;
	if (moved.includes(wanted.path)) return firstEntry(files, wanted.path);
	return held ? firstEntry(files.filter(file => changeEditable(file, "uncommitted") && file.area !== "base"), wanted.path) : undefined;
}

/**
 * The diff tabs of a worktree after its list was read again: each moved to
 * the entry its file has now, and those whose file is no longer listed, or
 * that would show a file another tab shows, closed. One that is no longer
 * listed stays as it is while `held` says it holds unsaved edits. `diffs` is
 * undefined when nothing changes.
 */
export function diffTabsAfterRead(all: Readonly<Record<string, DiffTab>>, worktreeId: string, files: readonly FileChange[], moved: readonly string[], held: (tab: DiffTab) => boolean = () => false): { diffs?: Readonly<Record<string, DiffTab>>; closed: string[] } {
	const diffs: Record<string, DiffTab> = { ...all };
	const closed: string[] = [];
	const shown = new Set<string>();
	let changed = false;
	for (const tab of Object.values(all)) {
		if (tab.worktree !== worktreeId) continue;
		const kept = keptEntry(files, tab.file, moved, held(tab));
		if (!kept && held(tab)) continue;
		const key = kept && JSON.stringify([kept.area, kept.path, kept.previousPath ?? null]);
		if (!kept || shown.has(key!)) {
			delete diffs[tab.id];
			closed.push(tab.id);
			changed = true;
			continue;
		}
		shown.add(key!);
		if (sameFileChange(tab.file, kept)) continue;
		diffs[tab.id] = { ...tab, file: { area: kept.area, path: kept.path, previousPath: kept.previousPath } };
		changed = true;
	}
	return changed ? { diffs, closed } : { closed };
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
