import { type ChordKeys, matchesChord, shortcutChord } from "../shared/shortcuts";
import { MAX_QUICK_OPEN_FILES, type WorktreeFilesResult } from "../shared/worktree-file-list";
import { QUICK_OPEN_LIMIT, type QuickOpenRow, recentFirst } from "./find-files";
import { worktreeLabel } from "./format";
import { type AppState, type FilePlace, type TerminalPathChoice, selectedWorktree } from "./store/state";

/**
 * Quick open without React: a box over every file of the selected
 * worktree, opened by a shortcut. What it lists for a query, in what order,
 * where the query's letters fell, the line a query ending in `:line` goes
 * to, and when the shortcut is taken. Choosing a file opens it in the File
 * tab (`openFile` in the store). Pure, so it can be tested without a window.
 */

// Finding files by name lives in ./find-files.ts, which the phone page shares; these are quick open's own names for it.
export { QUICK_OPEN_LIMIT, type QuickOpenRow, findFiles } from "./find-files";

export const QUICK_OPEN_LABEL = "Quick open";
/** Its row in the command palette. */
export const QUICK_OPEN_PALETTE_LABEL = "Quick open a file";
export const QUICK_OPEN_KEYWORDS = ["go to file", "find file", "open file", "search files", "fuzzy"];
export const QUICK_OPEN_PLACEHOLDER = "Search files by name, and add :line to go to a line";

/** Its name, as the box is labelled, when it offers the files a terminal link could mean. */
export const QUICK_OPEN_CHOICE_LABEL = "Choose a file";

/**
 * The box's label and the words in its empty search box: quick open's own,
 * or, for the files a path clicked in a terminal could mean, which they are.
 */
export function quickOpenWords(choice: TerminalPathChoice | undefined): { label: string; placeholder: string } {
	if (choice === undefined) return { label: QUICK_OPEN_LABEL, placeholder: QUICK_OPEN_PLACEHOLDER };
	return { label: QUICK_OPEN_CHOICE_LABEL, placeholder: `${choice.files.length} files end in ${choice.path}. Pick one, or type to narrow them` };
}

/** Where a picked file opens: at the query's line when it names one, else at the clicked link's. */
export function quickOpenPlace(queryAt: FilePlace | null, choice: TerminalPathChoice | undefined): FilePlace | null {
	return queryAt ?? choice?.at ?? null;
}

/** The files a choice offers, as quick open's listing. */
export function choiceList(choice: TerminalPathChoice): WorktreeFilesResult {
	return { outcome: "listed", files: choice.files, complete: true };
}

/** A query as typed: the letters to look for, and the place to open at when it ends in `:line` or `:line:column`. */
export interface QuickOpenQuery {
	search: string;
	at: FilePlace | null;
}

/**
 * The letters to look for and the place to open at, from a query such as
 * `store.ts:120` or `store.ts:120:5`. A line or column of 0 is no place,
 * though it is still left out of the search.
 */
export function parseQuickOpenQuery(query: string): QuickOpenQuery {
	const trimmed = query.trim();
	const found = /^(.*?):(\d+)(?::(\d*))?$/.exec(trimmed);
	if (!found) return { search: trimmed, at: null };
	const line = Number(found[2]);
	const column = found[3] === undefined || found[3] === "" ? null : Number(found[3]);
	const at = line >= 1 ? { line, column: column !== null && column >= 1 ? column : null } : null;
	return { search: found[1]!.trim(), at };
}

/** The files as they stand while quick open is open: still being listed, or the main process's answer. */
export type QuickOpenList = { outcome: "listing" } | WorktreeFilesResult;

export interface QuickOpenModel {
	rows: QuickOpenRow[];
	/** How many rows at the top are headed as opened lately: only with nothing typed. */
	recentRows: number;
	/** Where the highlighted file opens, from a query ending in `:line`. */
	at: FilePlace | null;
	/** What shows in place of rows, or null when there are rows. */
	empty: string | null;
	/** A note under the list, such as that some files are not searched; null when there is none. */
	note: string | null;
}

/** The heading over the rest of the files, under the ones opened lately. */
export const OTHER_FILES_HEADING = "Other files";

/** What quick open shows for the files as they stand and a query, in a worktree named `worktree`, with `recent` the files opened there lately. */
export function quickOpenModel(list: QuickOpenList, query: string, worktree: string, recent: readonly string[] = []): QuickOpenModel {
	const { search, at } = parseQuickOpenQuery(query);
	const none = { rows: [], recentRows: 0, at, note: null };
	if (list.outcome === "listing") return { ...none, empty: `Listing the files of ${worktree}...` };
	if (list.outcome !== "listed") return { ...none, empty: list.message };
	const rows = recentFirst(list.files, recent, search, QUICK_OPEN_LIMIT);
	const recentRows = search === "" ? rows.filter(row => recent.includes(row.path)).length : 0;
	let empty: string | null = null;
	if (list.files.length === 0) empty = `${worktree} has no files.`;
	else if (rows.length === 0) empty = `No files match "${search}".`;
	const note = list.complete ? null : `Only the first ${MAX_QUICK_OPEN_FILES.toLocaleString("en-US")} files are searched.`;
	return { rows, recentRows, at, empty, note };
}

/** A row's classes: highlighted or not, and dimmed when Git ignores the file. */
export function quickOpenRowClass(row: QuickOpenRow, active: boolean): string {
	return ["palette-row", "quick-open-row", ...(active ? ["active"] : []), ...(row.ignored ? ["ignored"] : [])].join(" ");
}

/** The line under the list for the highlighted file: what Enter does. */
export function describeQuickOpenRow(row: QuickOpenRow | undefined, at: FilePlace | null): string {
	if (row === undefined) return "";
	if (at === null) return `Enter opens ${row.path}.`;
	return `Enter opens ${row.path} at line ${at.line}${at.column === null ? "" : `, column ${at.column}`}.`;
}

/** The keys the footer names. */
export function quickOpenKeys(): { keys: string; words: string }[] {
	return [
		{ keys: "Enter", words: "open" },
		{ keys: ":line", words: "go to a line" },
	];
}

/** Whether quick open lists the files Git ignores: as the Files view does, by Settings, Layout, Show ignored files. */
export function quickOpenShowsIgnored(state: Pick<AppState, "preferences">): boolean {
	return state.preferences.showIgnoredFiles;
}

/**
 * Whether the app takes this key from the page, and from a terminal's
 * program, to open or close quick open: the chord as set, Ctrl+P until
 * another is, with a worktree selected whose folder is there and no other
 * dialog or the quit question open, or with quick open open, which the key
 * closes. Otherwise the key goes on as if the app had none, so a shell
 * keeps Ctrl+P then.
 */
export function takesQuickOpenKey(event: ChordKeys, state: AppState, mac: boolean): boolean {
	if (!matchesChord(event, shortcutChord(state.preferences.shortcuts, "quick-open"), mac)) return false;
	if (state.quitRequest !== null) return false;
	if (state.dialog?.kind === "quick-open") return true;
	return state.dialog === null && quickOpenBlockedReason(state) === null;
}

/** Why quick open cannot open now, or null when it can: no worktree selected, or its folder is missing. */
export function quickOpenBlockedReason(state: AppState): string | null {
	const selection = selectedWorktree(state);
	if (selection === null) return "Select a worktree first.";
	if (!selection.worktree.pathExists) return `The folder of ${worktreeLabel(selection.worktree)} is missing.`;
	return null;
}
