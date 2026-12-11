import { type DiffSide, splitRows } from "../shared/diff-split";
import type { DiffLayout } from "../shared/layout";
import type { DiffLine } from "../shared/file-changes";
import type { ShownSection } from "./diff-unchanged";
import { type AppState, mainShown, shownDiffTab } from "./store/state";
import { MAX_MATCHES } from "./text-editor-format";

/**
 * The diff tab's search (Ctrl+F): the matches of the text typed in the
 * lines the diff shows, in the order it draws them, and stepping through
 * them. Pure, so it can be tested without a window. The bar is drawn by
 * ./components/DiffView.tsx, with the editor's words and styles.
 */

/** Where a match is: its line, on a side of Split or in Unified (null), and its characters in the line's text. */
export interface DiffMatch {
	section: number;
	hunk: number;
	/** The line's index in its hunk. */
	line: number;
	side: DiffSide | null;
	/** The row of the hunk as drawn: the line's index in Unified, its row in Split. */
	row: number;
	from: number;
	to: number;
}

const SPECIAL = /[.*+?^${}()|[\]\\]/g;

/** Where `query` is in `text`, as typed (no patterns), without overlapping, matching case only when asked. None for an empty query. */
export function lineMatches(text: string, query: string, caseSensitive: boolean): { from: number; to: number }[] {
	if (query === "") return [];
	// A pattern of the text as typed, so the places found are in `text` itself, whatever lowercasing would do to its length.
	const pattern = new RegExp(query.replace(SPECIAL, "\\$&"), caseSensitive ? "gu" : "giu");
	return [...text.matchAll(pattern)].map(found => ({ from: found.index, to: found.index + found[0].length }));
}

/** The lines of a hunk in the order the diff draws them: each line in Unified; row by row, left then right, in Split. */
function drawnLines(lines: readonly DiffLine[], layout: DiffLayout): { line: number; side: DiffSide | null; row: number }[] {
	if (layout === "unified") return lines.map((_, line) => ({ line, side: null, row: line }));
	return splitRows(lines).flatMap((row, at) => (["old", "new"] as const).flatMap(side => row[side] === null ? [] : [{ line: row[side], side, row: at }]));
}

/**
 * Every match in the lines the diff shows, in the order it draws them, up to
 * `MAX_MATCHES`: Git's hunks and the unchanged lines opened. Unchanged lines
 * not opened have no lines in `sections`, so they are not searched, as a
 * browser's find leaves out what is not shown. In Split a kept line shows on
 * both sides, and each side is searched.
 */
export function diffMatches(sections: readonly ShownSection[], layout: DiffLayout, query: string, caseSensitive: boolean): DiffMatch[] {
	const found: DiffMatch[] = [];
	if (query === "") return found;
	sections.forEach((section, sectionIndex) => section.hunks.forEach((hunk, hunkIndex) => {
		for (const place of drawnLines(hunk.lines, layout)) {
			if (found.length >= MAX_MATCHES) return;
			for (const range of lineMatches(hunk.lines[place.line]!.text, query, caseSensitive)) {
				found.push({ section: sectionIndex, hunk: hunkIndex, ...place, ...range });
			}
		}
	}));
	return found.slice(0, MAX_MATCHES);
}

/** The match after `current`, or before it going `backwards`, wrapping around at the ends. With none chosen yet (-1), the first or the last. -1 when there are none. */
export function stepMatch(current: number, count: number, backwards: boolean): number {
	if (count === 0) return -1;
	if (current < 0 || current >= count) return backwards ? count - 1 : 0;
	return (current + (backwards ? count - 1 : 1)) % count;
}

/** The key of a line as drawn, on its side in Split, to find its matches. */
export const drawnLineKey = (section: number, hunk: number, line: number, side: DiffSide | null) => `${section}-${hunk}-${line}-${side ?? ""}`;

const SIDE_ORDER = { old: 0, new: 1 } as const;

/** Whether match `one` is drawn before `other`: by section, hunk, row, side, then place in the line. */
function drawnBefore(one: DiffMatch, other: DiffMatch): boolean {
	const ranks = (match: DiffMatch) => [match.section, match.hunk, match.row, match.side === null ? 0 : SIDE_ORDER[match.side], match.from];
	const [a, b] = [ranks(one), ranks(other)];
	const differs = a.findIndex((value, at) => value !== b[at]);
	return differs >= 0 && a[differs]! < b[differs]!;
}

/**
 * Which match stays the one stepped to once the matches change, as when an
 * unchanged section opens or the diff is read again: the same place if it
 * is still a match, else the first one after it, wrapping to the first.
 * Expanding never moves the index of a hunk or its lines, so places compare
 * across it. -1 stays -1: none was stepped to.
 */
export function keepCurrent(previous: DiffMatch | null, matches: readonly DiffMatch[]): number {
	if (previous === null || matches.length === 0) return -1;
	const after = matches.findIndex(match => !drawnBefore(match, previous));
	return after < 0 ? 0 : after;
}

/** The matches of each line as drawn, by `drawnLineKey`. Kept apart from the one stepped to, so stepping draws again only the lines it leaves and reaches. */
export function foundByLine(matches: readonly DiffMatch[]): Map<string, { from: number; to: number }[]> {
	const lines = new Map<string, { from: number; to: number }[]>();
	for (const match of matches) {
		const key = drawnLineKey(match.section, match.hunk, match.line, match.side);
		const ranges = lines.get(key) ?? [];
		ranges.push({ from: match.from, to: match.to });
		lines.set(key, ranges);
	}
	return lines;
}

/** What Ctrl+F (Cmd+F on macOS) does in the window: open the diff's search, give its field the keyboard again, or nothing. */
export type DiffFindKey = "open" | "field" | null;

type Keys = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

/**
 * What a key does for the diff's search: Ctrl+F or Cmd+F alone, while the
 * selected worktree's diff tab shows with no dialog or question open, opens
 * the bar, or from its own field selects the field's text. Another field
 * that edits text, such as a note being written, keeps the key. Ctrl+Shift+F
 * stays search in files.
 */
export function diffFindKey(event: Keys, state: AppState, place: { inFindBar: boolean; inTextField: boolean }): DiffFindKey {
	if (event.key.toLowerCase() !== "f" || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return null;
	if (state.dialog !== null || state.quitRequest !== null) return null;
	if (state.tab !== "diff" || mainShown(state) !== null || shownDiffTab(state) === null) return null;
	if (place.inFindBar) return "field";
	return place.inTextField ? null : "open";
}

/** Whether a key goes to a field that edits text, where it does what it does there. */
export const inTextField = (target: EventTarget | null) =>
	target instanceof Element && target.closest("input, textarea, select, [contenteditable]:not([contenteditable=\"false\"]), .cm-editor") !== null;

/** The class of the diff's search bar. */
export const FIND_BAR = "diff-find-bar";

/** What the search needs of a page element: where it sits. */
interface Placed {
	closest(selector: string): unknown;
}

/** Where the keyboard goes back to when the bar closes: the element that had it in the diff when the bar opened, or null for the diff's lines. */
export function focusToReturn<Focused extends Placed>(active: Focused | null, section: { contains(node: NoInfer<Focused>): boolean } | null): Focused | null {
	if (active === null || section === null || !section.contains(active)) return null;
	return active.closest(`.${FIND_BAR}`) === null ? active : null;
}

/** The text selected in the diff's lines, or "" when none is selected there. */
export function selectedText<Node>(
	selection: { isCollapsed: boolean; anchorNode: Node | null; focusNode: Node | null; toString(): string } | null,
	body: { contains(node: Node | null): boolean } | null,
): string {
	if (body === null || selection === null || selection.isCollapsed) return "";
	return body.contains(selection.anchorNode) && body.contains(selection.focusNode) ? selection.toString() : "";
}

/** The search as the bar shows it. */
export interface FindState {
	open: boolean;
	query: string;
	caseSensitive: boolean;
	/** The match stepped to last, kept by its place so it stays put when the matches change. Null until the first step. */
	stepped: DiffMatch | null;
}

/** The search once Ctrl+F opened it, with `selected` the text selected in the diff: a new text starts with no match stepped to. */
export function openedFind(state: FindState, selected: string): FindState {
	const query = openingQuery(selected, state.query);
	return { ...state, open: true, query, stepped: query === state.query ? state.stepped : null };
}

/** The text a search opens with: the selection in the diff, when it is on one line, else what was searched last. */
export function openingQuery(selected: string, last: string): string {
	return selected !== "" && !/[\r\n]/.test(selected) ? selected : last;
}
