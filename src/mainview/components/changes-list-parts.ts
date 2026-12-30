import { type FileChange, type FileChangeTarget, sameFileChange } from "../../shared/file-changes";
import { fileDiscardable } from "../../shared/discard-files";
import { NESTED_REPOSITORY_LABEL, isNestedRepository, nestedRepositoryFolder, nestedRepositoryNotStaged } from "../../shared/nested-repository";
import type { Worktree } from "../../shared/model";
import { chosenComparison } from "../../shared/layout";
import {
	AREA_TITLES, INDEX_KEY, INDEX_KEY_NAME, KIND_LABELS, REFRESHING_CHANGES, baseUnavailable, describeComparison, describeFileCounts, describeFilterResult, fileIndexAction, fileKey,
	filterFiles, listStageAll, speakLineCounts, splitPath, totalLineCounts,
} from "../changes-format";
import { filesActions, sameAction } from "../changes-selection";
import type { IndexAction } from "../../shared/index-writes";
import { DISCARD_KEY, DISCARD_KEY_NAME } from "../discard-format";
import { WORKTREE_MENU_SHORTCUTS } from "../worktree-menu-format";
import type { AppState, ChangesView } from "../store/state";

/** "3 files in Staged": how many files a group's button acts on, and where. */
export function filesIn(count: number, area: FileChange["area"]): string {
	return `${count} ${count === 1 ? "file" : "files"} in ${AREA_TITLES[area]}`;
}

/** What one row of the list says: its path, its kind, where it came from, its group when the kind does not say it, its counts, and whether it was viewed. */
export function changeFileLabel(file: FileChange, viewed: boolean): string {
	if (isNestedRepository(file)) return `${nestedRepositoryFolder(file.path)}, ${NESTED_REPOSITORY_LABEL}, ${AREA_TITLES[file.area]}${viewed ? ", viewed" : ""}`;
	const counts = speakLineCounts(file);
	const from = file.previousPath === null ? "" : ` from ${file.previousPath}`;
	const area = AREA_TITLES[file.area] === KIND_LABELS[file.kind] ? "" : `, ${AREA_TITLES[file.area]}`;
	return `${file.path}, ${KIND_LABELS[file.kind]}${from}${area}${counts === "" ? "" : `, ${counts}`}${viewed ? ", viewed" : ""}`;
}

/** A row's tooltip: its path, a rename as where it came from and went, and for a nested repository why it has no Stage. */
function changeRowTitle(file: FileChange): string {
	if (isNestedRepository(file)) return nestedRepositoryNotStaged(file.path);
	return file.previousPath === null ? file.path : `${file.previousPath} → ${file.path}`;
}

/** Where a row stands in the list: whether it can be written, is the tab stop, shows its diff, and was viewed. */
export interface ChangeRowPlace {
	writable: boolean;
	hasCommit: boolean;
	tabStop: FileChangeTarget | null;
	selected: FileChangeTarget | null;
	viewed: boolean;
	/** Whether the file is one of several selected, or null while none are: then the open file is the marked one. */
	picked?: boolean | null;
}

/** A row's keys, as `aria-keyshortcuts` says them, or none with nothing to do to the file. */
function rowShortcuts(writable: boolean, writes: boolean, discards: boolean): string | undefined {
	return [writes && INDEX_KEY_NAME, discards && DISCARD_KEY_NAME, writable && WORKTREE_MENU_SHORTCUTS].filter(Boolean).join(" ") || undefined;
}

const fileClass = (marked: boolean, viewed: boolean) => ["change-file", marked && "selected", viewed && "viewed"].filter(Boolean).join(" ");

/** What one row of the list draws, worked out from its file alone. Pure, so the row can be tested without a window. */
export function describeChangeRow(file: FileChange, { writable, hasCommit, tabStop, selected, viewed, picked = null }: ChangeRowPlace) {
	const own = writable ? fileIndexAction(file) : null;
	const discards = writable && fileDiscardable(file, hasCommit);
	const isSelected = selected !== null && sameFileChange(selected, file);
	const nested = isNestedRepository(file);
	return {
		key: fileKey(file),
		own,
		discards,
		/** Only the file that takes the tab stop is one, with its buttons. */
		tabIndex: tabStop !== null && sameFileChange(tabStop, file) ? 0 : -1,
		viewed,
		// A nested repository is a folder: its name is the last part of the path without Git's trailing slash.
		...splitPath(nested ? nestedRepositoryFolder(file.path) : file.path),
		/** A nested repository: drawn with the folder icon the Files view gives it, and its label in place of counts. */
		nested,
		rowClass: `change-row${own === null && !discards ? "" : " writable"}`,
		fileClass: fileClass(picked ?? isSelected, viewed),
		current: isSelected ? ("true" as const) : undefined,
		label: `${changeFileLabel(file, viewed)}${picked ? ", selected" : ""}`,
		keyShortcuts: rowShortcuts(writable, own !== null, discards),
		title: changeRowTitle(file),
	};
}

export type ChangeRow = ReturnType<typeof describeChangeRow>;

/** A key on a file of the list, as much of it as the list reads. */
export type RowKey = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

/** What a key on a file does: Delete asks to discard, as the row's Discard does; Space stages or unstages, where Enter opens the diff. */
export function changeRowKey(event: RowKey, row: Pick<ChangeRow, "own" | "discards">): "discard" | "index" | null {
	if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
	if (row.discards && event.key === DISCARD_KEY) return "discard";
	return row.own === null || event.key !== INDEX_KEY ? null : "index";
}

/** The write a key on the list asks for, and which of `files`, the ones the key acts on (`keyFiles`), it takes. Null for another key, or with nothing to take. */
export function rowKeyWrite(event: RowKey, files: readonly FileChange[], hasCommit: boolean): { action: IndexAction | "discard"; files: FileChange[] } | null {
	const own = fileIndexAction(files[0]!);
	const { discard } = filesActions(files, hasCommit);
	const key = changeRowKey(event, { own, discards: discard.length > 0 });
	if (key === null) return null;
	return key === "discard" ? { action: "discard", files: discard } : { action: own!.action, files: sameAction(files, files[0]!) };
}

/** What shows where the list goes: nothing before the first read, the clean note, the filter's empty result, or the files. */
export type ChangesListing = "clean" | "no-match" | "files" | null;

/**
 * What the Changes view shows for a worktree, worked out from the state.
 * Pure, so the view's choices can be tested without a window. `overList` is
 * whether a refresh runs over a list already on screen.
 */
export function describeWorktreeChanges(state: Pick<AppState, "changes" | "layout" | "changeFilters">, worktree: Pick<Worktree, "id">, overList: boolean) {
	const view: ChangesView | null = state.changes?.worktree === worktree.id ? state.changes : null;
	const compared = view?.compared ?? chosenComparison(state.layout, worktree.id);
	const base = view?.base ?? null;
	const files = view?.files ?? null;
	const filter = state.changeFilters[worktree.id] ?? "";
	return {
		view,
		compared,
		base,
		unavailable: baseUnavailable(base),
		shown: describeComparison(compared, base),
		files,
		// The list on screen stays while it is read again, dimmed, so nothing jumps.
		dimmed: overList ? " refreshing" : "",
		filter,
		refreshNote: overList ? REFRESHING_CHANGES : "",
		/** Which comparison the list shows, once the first read answered. */
		comparedShows: view?.compared != null,
		/** The commit box, or Base's Commit…, once there is a list. */
		commitShows: view?.compared != null && files !== null,
		more: view?.more === true,
		...listedFiles(view, files, filter),
	};
}

/** The files through the filter, their counts, and what shows in the list's place. */
function listedFiles(view: ChangesView | null, files: readonly FileChange[] | null, filter: string) {
	if (files === null) return { shownFiles: null, totals: null, filterResult: "", countText: "Reading changes", listing: null, stageAll: null };
	const shownFiles = filterFiles(files, filter);
	return {
		shownFiles,
		/** The list's own Stage all, with Uncommitted only: Base is review only. */
		stageAll: view?.compared === "uncommitted" ? listStageAll(shownFiles) : null,
		/** The line counts of every file, or null when there are none to count. */
		totals: files.length > 0 ? totalLineCounts(files) : null,
		filterResult: describeFilterResult(shownFiles.length, files.length, filter),
		countText: describeFileCounts(files, view?.more ?? false),
		listing: changesListing(view, files.length, shownFiles.length),
	};
}

function changesListing(view: ChangesView | null, total: number, shown: number): ChangesListing {
	if (view === null) return null;
	if (total === 0) return "clean";
	return shown === 0 ? "no-match" : "files";
}

export type WorktreeChangesLook = ReturnType<typeof describeWorktreeChanges>;
