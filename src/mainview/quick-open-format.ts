import { type ChordKeys, matchesChord, shortcutChord } from "../shared/shortcuts";
import { type ListedFile, MAX_QUICK_OPEN_FILES, type WorktreeFilesResult } from "../shared/worktree-file-list";
import { fuzzy } from "./fuzzy";
import { worktreeLabel } from "./format";
import { type AppState, type FilePlace, type TerminalPathChoice, selectedWorktree } from "./store/state";

/**
 * Quick open without React: a box over every file of the selected
 * worktree, opened by a shortcut. What it lists for a query, in what order,
 * where the query's letters fell, the line a query ending in `:line` goes
 * to, and when the shortcut is taken. Choosing a file opens it in the File
 * tab (`openFile` in the store). Pure, so it can be tested without a window.
 */

export const QUICK_OPEN_LABEL = "Quick open";
/** Its row in the command palette. */
export const QUICK_OPEN_PALETTE_LABEL = "Quick open a file";
export const QUICK_OPEN_KEYWORDS = ["go to file", "find file", "open file", "search files", "fuzzy"];
export const QUICK_OPEN_PLACEHOLDER = "Search files by name, and add :line to go to a line";
/** At most this many files show, as in the command palette. */
export const QUICK_OPEN_LIMIT = 50;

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

/** A file the query found, with where its letters fell. */
export interface QuickOpenRow {
	path: string;
	/** The file's own name, the last part of its path. */
	name: string;
	/** The folder it is in, relative to the worktree, or "" at the top. */
	folder: string;
	ignored: boolean;
	/** Indexes into `name`, for highlighting. */
	namePositions: readonly number[];
	/** Indexes into `folder`, for highlighting. */
	folderPositions: readonly number[];
}

/** A file's name and folder from its path. */
function partsOf(path: string): { name: string; folder: string } {
	const slash = path.lastIndexOf("/");
	return slash < 0 ? { name: path, folder: "" } : { name: path.slice(slash + 1), folder: path.slice(0, slash) };
}

/** Positions into the whole path, split into the folder's and the name's. */
function split(positions: readonly number[], folder: string): { namePositions: number[]; folderPositions: number[] } {
	const start = folder === "" ? 0 : folder.length + 1;
	return {
		folderPositions: positions.filter(index => index < folder.length),
		namePositions: positions.filter(index => index >= start).map(index => index - start),
	};
}

interface Hit {
	/** 0 the file's name has the letters, 1 only its whole path has them. Lower is better. */
	tier: number;
	score: number;
	positions: number[];
}

/** How well a path matches the letters: in its name first, then anywhere in it. A query with `/` in it is about the folders too, so it is matched against the whole path. */
function hit(path: string, name: string, letters: string): Hit | null {
	if (!letters.includes("/")) {
		const inName = fuzzy(name, letters);
		if (inName) return { tier: 0, score: inName.score, positions: inName.positions.map(index => index + path.length - name.length) };
	}
	const inPath = fuzzy(path, letters);
	return inPath ? { tier: 1, score: inPath.score, positions: inPath.positions } : null;
}

/**
 * The files a search finds, best first, at most `limit`. With nothing
 * typed, the files in the listing's order: the ones Git does not ignore
 * first, by path. With something typed (spaces left out, case ignored):
 * files whose name has its letters in order, then those whose path has
 * them; within each, files Git does not ignore first, then the better match
 * (`fuzzy`), then the shorter path, then the listing's order.
 */
export function findFiles(files: readonly ListedFile[], search: string, limit = QUICK_OPEN_LIMIT): QuickOpenRow[] {
	const letters = search.toLowerCase().replace(/\s+/g, "");
	const rowOf = (file: ListedFile, positions: readonly number[]): QuickOpenRow => {
		const { name, folder } = partsOf(file.path);
		return { path: file.path, name, folder, ignored: file.ignored, ...split(positions, folder) };
	};
	if (letters === "") return files.slice(0, limit).map(file => rowOf(file, []));
	const found: { file: ListedFile; hit: Hit; order: number }[] = [];
	files.forEach((file, order) => {
		const matched = hit(file.path, partsOf(file.path).name, letters);
		if (matched) found.push({ file, hit: matched, order });
	});
	found.sort((a, b) =>
		a.hit.tier - b.hit.tier
		|| Number(a.file.ignored) - Number(b.file.ignored)
		|| b.hit.score - a.hit.score
		|| a.file.path.length - b.file.path.length
		|| a.order - b.order);
	return found.slice(0, limit).map(item => rowOf(item.file, item.hit.positions));
}

/** The files as they stand while quick open is open: still being listed, or the main process's answer. */
export type QuickOpenList = { outcome: "listing" } | WorktreeFilesResult;

export interface QuickOpenModel {
	rows: QuickOpenRow[];
	/** Where the highlighted file opens, from a query ending in `:line`. */
	at: FilePlace | null;
	/** What shows in place of rows, or null when there are rows. */
	empty: string | null;
	/** A note under the list, such as that some files are not searched; null when there is none. */
	note: string | null;
}

/** What quick open shows for the files as they stand and a query, in a worktree named `worktree`. */
export function quickOpenModel(list: QuickOpenList, query: string, worktree: string): QuickOpenModel {
	const { search, at } = parseQuickOpenQuery(query);
	if (list.outcome === "listing") return { rows: [], at, empty: `Listing the files of ${worktree}...`, note: null };
	if (list.outcome !== "listed") return { rows: [], at, empty: list.message, note: null };
	const rows = findFiles(list.files, search);
	let empty: string | null = null;
	if (list.files.length === 0) empty = `${worktree} has no files.`;
	else if (rows.length === 0) empty = `No files match "${search}".`;
	const note = list.complete ? null : `Only the first ${MAX_QUICK_OPEN_FILES.toLocaleString("en-US")} files are searched.`;
	return { rows, at, empty, note };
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
