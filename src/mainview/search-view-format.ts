import { type ReplaceFile, type SkippedFile } from "../shared/worktree-text-replace";
import { type TextMatch, matchesIn, textQueryProblem, MAX_EACH_MATCHES, MAX_TEXT_MATCHES, TEXT_SEARCH_MILLISECONDS, type TextSearchCut } from "../shared/worktree-text-search";
import { searchFilesKey } from "./search-files-format";
import type { AppState, SearchViewState } from "./store/state";
import { fileName, hasUnsavedEdits } from "./file-view-format";

/**
 * The side panel's Search view without React (issue 1661): its rows grouped
 * by file with the replacement shown, its words, and which matches a replace
 * sends. Pure, so it can be tested without a window.
 */

export const SEARCH_VIEW_CLOSE_LABEL = "Close search";

/** A view not used yet. */
export function newSearch(): SearchViewState {
	return { query: "", replacement: "", replaceShown: false, again: 0, matchCase: false, wholeWord: false, answer: null, folded: [], report: null, replacing: false };
}

export const searchOf = (state: Pick<AppState, "searches">, worktreeId: string): SearchViewState => state.searches[worktreeId] ?? newSearch();

/** How much of a line shows before its match, so the match stays in view in a narrow panel. */
const PREVIEW_BEFORE = 12;

export interface SearchViewRow {
	/** Unique in the list, and the same for the same place after a new search. */
	key: string;
	line: number;
	column: number;
	before: string;
	match: string;
	after: string;
}

export interface SearchViewFile {
	path: string;
	name: string;
	/** The folders the file is in, or "" at the worktree's root. */
	folder: string;
	rows: SearchViewRow[];
}

/** One match as its row shows it: the line around it, its leading spaces and a long start left out. */
export function searchViewRow(match: TextMatch, query: string, wholeWord: boolean, matchCase: boolean): SearchViewRow {
	// Lines found already, as a name's definitions, come one per line with no `at`.
	const at = match.at ?? matchesIn(match.text, query, wholeWord, matchCase)[0] ?? 0;
	let before = match.text.slice(0, at).trimStart();
	const cut = match.cutBefore || before.length > PREVIEW_BEFORE;
	before = `${cut ? "..." : ""}${before.slice(-PREVIEW_BEFORE)}`;
	return {
		key: `${match.path}:${match.line}:${match.column}`,
		line: match.line,
		column: match.column,
		before,
		match: match.text.slice(at, at + query.length),
		after: `${match.text.slice(at + query.length)}${match.cutAfter ? "..." : ""}`,
	};
}

export interface SearchViewModel {
	files: SearchViewFile[];
	/** "12 results in 3 files", or "" with no answer. */
	summary: string;
	/** What shows in place of rows, or null when there are rows. */
	empty: string | null;
	/** Notes under the summary: the limit reached, or what the rows are; null for none. */
	note: string | null;
	/** Whether the search gave what a replace of its rows needs, so they offer one, if not right now. */
	holdsVersions: boolean;
	/** Whether the rows can be replaced: they are the newest search's for the words and switches as set. */
	replaceable: boolean;
}

/**
 * The note under the list when a limit cut the search short, or null. The
 * view lists one row for each match, so the limit of 500 counts lines.
 */
export function searchViewCutNote(cut: TextSearchCut | null): string | null {
	if (cut === null) return null;
	const stopped = {
		matches: `The search stopped at ${MAX_TEXT_MATCHES} matching lines.`,
		rows: `Only the first ${MAX_EACH_MATCHES.toLocaleString("en-US")} matches are shown.`,
		time: `The search stopped after ${TEXT_SEARCH_MILLISECONDS / 1000} seconds.`,
	}[cut];
	return `${stopped} Only the matches listed are replaced.`;
}

export function describeResults(matches: number, files: number): string {
	return `${matches.toLocaleString("en-US")} ${matches === 1 ? "result" : "results"} in ${files.toLocaleString("en-US")} ${files === 1 ? "file" : "files"}`;
}

/** Whether the answer is the search of the words and switches as set, with what a replace needs. */
function canReplaceAnswer(search: SearchViewState): boolean {
	const { answer } = search;
	if (answer === null || answer.stale === true || answer.result.outcome !== "found" || answer.result.files === undefined) return false;
	return searchFilesKey(answer) === searchFilesKey(search);
}

/** The order the list draws its files in. */
export const comparePaths = (a: string, b: string) => a.localeCompare(b, "en");

function groupByFile(matches: readonly TextMatch[], row: (match: TextMatch) => SearchViewRow): SearchViewFile[] {
	const files = new Map<string, SearchViewFile>();
	for (const match of matches) {
		let file = files.get(match.path);
		if (!file) {
			const name = fileName(match.path);
			files.set(match.path, (file = { path: match.path, name, folder: match.path.slice(0, -name.length - 1), rows: [] }));
		}
		file.rows.push(row(match));
	}
	return [...files.values()].sort((a, b) => comparePaths(a.path, b.path));
}

const nothing = (empty: string): SearchViewModel => ({ files: [], summary: "", empty, note: null, holdsVersions: false, replaceable: false });

/**
 * What the view shows for its words and the latest answer, in a worktree
 * named `worktree`. An answer for older words keeps its rows while the newer
 * ones are searched, so the list does not flash empty.
 */
export function searchViewModel(search: SearchViewState, searching: boolean, worktree: string): SearchViewModel {
	const { query, answer } = search;
	if (textQueryProblem(query) !== null) return nothing(`Type to search the text of every file in ${worktree}.`);
	if (answer === null || answer.result.outcome === "stopped") return nothing(searching ? "Searching..." : "Press Enter to search.");
	const { result } = answer;
	if (result.outcome !== "found") return nothing(result.message);
	const wholeWord = answer.wholeWord === true;
	const files = groupByFile(result.matches, match => searchViewRow(match, answer.query, wholeWord, answer.matchCase === true));
	const notes = [answer.about, searchViewCutNote(result.cut)].filter(note => note !== undefined && note !== null);
	return {
		files,
		summary: searching ? "Searching..." : describeResults(result.matches.length, files.length),
		empty: files.length > 0 ? null : searching ? "Searching..." : `No file holds "${answer.query}"${wholeWord ? " as a whole word" : ""}.`,
		note: notes.length === 0 ? null : notes.join(" "),
		holdsVersions: result.files !== undefined,
		replaceable: !searching && !search.replacing && canReplaceAnswer(search),
	};
}

/**
 * What a key on a row of the list does: Up and Down move between the `count`
 * rows, Left and Right fold and unfold a file's row. Null for the rest.
 */
export function searchListKey(key: string, row: { file: string | undefined; index: number }): { fold: string; away: boolean } | { to: number } | null {
	if (row.file !== undefined && (key === "ArrowLeft" || key === "ArrowRight")) return { fold: row.file, away: key === "ArrowLeft" };
	if (key === "ArrowUp") return { to: row.index - 1 };
	return key === "ArrowDown" ? { to: row.index + 1 } : null;
}

/** Which matches to replace: one, those of one file, or every one listed. */
export type ReplaceScope = { path: string; line?: number; column?: number } | "all";

export interface ReplacePlan {
	files: ReplaceFile[];
	/** Files left out before asking: unsaved, being saved, or not replaceable. */
	skipped: SkippedFile[];
	/** How many matches `files` hold. */
	count: number;
}

/** The files of a worktree a file tab or a diff holds edits of that a replace must not write over, with why. */
function heldFiles(state: Pick<AppState, "files">, worktreeId: string): Map<string, string> {
	const held = new Map<string, string>();
	for (const view of Object.values(state.files)) {
		if (view.worktree !== worktreeId || view.outside) continue;
		if (view.saving) held.set(view.path, "being saved");
		else if (hasUnsavedEdits(view)) held.set(view.path, "unsaved edits");
	}
	return held;
}

const inScope = (match: TextMatch, scope: ReplaceScope) =>
	scope === "all" || (match.path === scope.path && (scope.line === undefined || (match.line === scope.line && match.column === scope.column)));

/** What a replace of `scope` sends, from the matches listed; nothing while they cannot be replaced. */
export function replacePlan(state: Pick<AppState, "files" | "searches">, worktreeId: string, scope: ReplaceScope): ReplacePlan {
	const search = searchOf(state, worktreeId);
	const plan: ReplacePlan = { files: [], skipped: [], count: 0 };
	const result = search.answer?.result;
	if (!canReplaceAnswer(search) || result?.outcome !== "found") return plan;
	const held = heldFiles(state, worktreeId);
	const byPath = Map.groupBy(result.matches.filter(match => inScope(match, scope)), match => match.path);
	for (const [path, matches] of byPath) {
		const searched = result.files![path];
		const reason = held.get(path) ?? (searched === undefined ? "could not be read" : "problem" in searched ? searched.problem : null);
		if (reason !== null) {
			plan.skipped.push({ path, reason });
			continue;
		}
		plan.files.push({ path, version: (searched as { version: string }).version, matches: matches.map(({ line, column }) => ({ line, column })) });
		plan.count += matches.length;
	}
	return plan;
}

export const describeSkipped = (skipped: readonly SkippedFile[]) =>
	skipped.length === 0 ? "" : `Skipped ${skipped.map(({ path, reason }) => `${path} (${reason})`).join(", ")}.`;

const countedMatches = (count: number, files: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "match" : "matches"} in ${files.toLocaleString("en-US")} ${files === 1 ? "file" : "files"}`;

/** What a finished replace did. */
export function describeReplaced(written: readonly { count: number }[], skipped: readonly SkippedFile[]): string {
	const count = written.reduce((total, file) => total + file.count, 0);
	return [`Replaced ${countedMatches(count, written.length)}.`, describeSkipped(skipped)].filter(Boolean).join(" ");
}

/** The question before every listed match is replaced. */
export const describeReplaceAll = (plan: ReplacePlan) => `Replace ${countedMatches(plan.count, plan.files.length)}?`;
