import { type DiffSide, splitRows } from "../shared/diff-split";
import type { DiffLayout } from "../shared/layout";
import type { Comparison, DiffLine } from "../shared/file-changes";
import { EditorState, Text } from "@codemirror/state";
import type { FoundPlace } from "./diff-plan";
import { matchesIn } from "../shared/worktree-text-search";
import { type SearchOptions, insertFor, queryMatches, searchFor, withinScope } from "./text-editor-search";
import { isReplaceKey } from "./components/text-editor-parts";
import type { ShownSection } from "./diff-unchanged";
import type { OnScreen } from "./on-screen";
import type { AppState } from "./store/state";
import { MAX_MATCHES } from "./text-editor-format";

/**
 * A diff tab's search (Ctrl+F): the matches of the text typed in the
 * lines the diff shows, in the order it draws them, and the find session,
 * which changes only through the named events of `reduceFind`. Pure, so it
 * can be tested without a window. The bar is drawn by
 * ./components/DiffFind.tsx, with the editor's words and styles.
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

/** The matches in one line, with a regular expression's groups. */
function foundInLine(text: string, query: string, caseSensitive: boolean, { wholeWord = false, regex = false }: SearchOptions): { from: number; to: number; match?: RegExpExecArray }[] {
	if (!wholeWord && !regex) return matchesIn(text, query, false, caseSensitive).map(from => ({ from, to: from + query.length }));
	// The file editor's own matching, so a diff finds what its file does, but for empty matches, which there is nothing to mark for.
	const state = EditorState.create({ doc: Text.of([text]) });
	return queryMatches(state, searchFor(query, caseSensitive, "", { wholeWord, regex })).filter(found => found.from < found.to);
}

/** Where `query` is in `text`, as typed (no patterns) unless `regex`, without overlapping, matching case only when asked. None for an empty query. */
export function lineMatches(text: string, query: string, caseSensitive: boolean, options: SearchOptions = {}): { from: number; to: number }[] {
	return foundInLine(text, query, caseSensitive, options).map(({ from, to }) => ({ from, to }));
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
export function diffMatches(sections: readonly ShownSection[], layout: DiffLayout, query: string, caseSensitive: boolean, options: SearchOptions = {}, limit = MAX_MATCHES): DiffMatch[] {
	const found: DiffMatch[] = [];
	if (query === "") return found;
	sections.forEach((section, sectionIndex) => section.hunks.forEach((hunk, hunkIndex) => {
		for (const place of drawnLines(hunk.lines, layout)) {
			if (found.length >= limit) return;
			for (const range of lineMatches(hunk.lines[place.line]!.text, query, caseSensitive, options)) {
				found.push({ section: sectionIndex, hunk: hunkIndex, ...place, ...range });
			}
		}
	}));
	return found.slice(0, limit);
}

/** The match after `current`, or before it going `backwards`, wrapping around at the ends. With none chosen yet (-1), the first or the last. -1 when there are none. */
function stepMatch(current: number, count: number, backwards: boolean): number {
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
function keepCurrent(previous: DiffMatch | null, matches: readonly DiffMatch[]): number {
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
export function diffFindKey(event: Keys, state: Pick<AppState, "dialog" | "quitRequest">, on: OnScreen, place: { inFindBar: boolean; inTextField: boolean }): DiffFindKey {
	if (event.key.toLowerCase() !== "f" || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return null;
	return diffBarKey(state, on, place);
}

/**
 * What a key does for the diff's search bar, with Find and replace on or off
 * (issue 1661). On, Ctrl+H (Cmd+Option+F on macOS) opens or focuses the bar
 * where Ctrl+F does, with the replace row, and Ctrl+F does without it.
 * `replaceShown` is null where the row is not to change.
 */
export function diffBarPress(
	event: Parameters<typeof isReplaceKey>[0] & Parameters<typeof diffFindKey>[0],
	{ mac, findAndReplace }: { mac: boolean; findAndReplace: boolean },
	state: Pick<AppState, "dialog" | "quitRequest">,
	on: OnScreen,
	place: { inFindBar: boolean; inTextField: boolean },
): { open: boolean; replaceShown: boolean | null } | null {
	const replacing = findAndReplace && isReplaceKey(event, mac);
	const action = replacing ? diffBarKey(state, on, place) : diffFindKey(event, state, on, place);
	if (action === null) return null;
	return { open: action === "open", replaceShown: findAndReplace ? replacing : null };
}

/** What replaces the matches of one line of a text, which starts at `at`. */
function lineChanges(line: { from: number; text: string }, { query, caseSensitive, wholeWord, regex = false, preserveCase = false, replacement }: DiffReplace): TextChange[] {
	const how = { regex, preserveCase, replacement };
	return foundInLine(line.text, query, caseSensitive, { wholeWord, regex })
		.map(({ from, to, match }) => ({ from: line.from + from, to: line.from + to, insert: insertFor(line.text.slice(from, to), match, how) }));
}

/**
 * What replaces the match drawn at `place`, or null when it is not in the
 * text: it is not there now, or it is on a removed line.
 */
export function matchChange(doc: Text, place: FoundPlace | null, search: DiffReplace): TextChange | null {
	if (place?.kind !== "text") return null;
	const at = doc.line(place.line + 1);
	return lineChanges(at, search).find(change => change.from === at.from + place.from) ?? null;
}

/** What replaces every match in a text, or in `scope`, the part Find in selection keeps to. */
export function everyChange(doc: Text, search: DiffReplace, scope: { from: number; to: number } | null = null): TextChange[] {
	const changes: TextChange[] = [];
	for (let number = 1; number <= doc.lines; number++) changes.push(...lineChanges(doc.line(number), search));
	return changes.filter(change => withinScope(scope, change.from, change.to));
}

/** What the diff's bar replaces, and with what. */
export interface DiffReplace extends SearchOptions {
	query: string;
	caseSensitive: boolean;
	preserveCase?: boolean;
	replacement: string;
}

interface TextChange { from: number; to: number; insert: string }

function diffBarKey(state: Pick<AppState, "dialog" | "quitRequest">, on: OnScreen, place: { inFindBar: boolean; inTextField: boolean }): DiffFindKey {
	if (state.dialog !== null || state.quitRequest !== null) return null;
	if (on.kind !== "diff") return null;
	if (place.inFindBar) return "field";
	return place.inTextField ? null : "open";
}

/** Whether a key goes to a field that edits text, where it does what it does there. */
export const inTextField = (target: EventTarget | null) => {
	// The nearest decides: a diff's line numbers and notes sit inside the text they are drawn in, and are not it.
	const field = target instanceof Element ? target.closest("input, textarea, select, [contenteditable], .cm-editor") : null;
	return field !== null && field.getAttribute("contenteditable") !== "false";
};

/** Whether a key goes to a diff's own text, where it is edited: Ctrl+F there is the diff's search. */
export const inDiffText = (target: EventTarget | null) =>
	target instanceof Element && target.closest("input, textarea, select, [contenteditable]")?.matches(".diff-text-editor .cm-content") === true;

/** The class of the diff's search bar. */
export const FIND_BAR = "diff-find-bar";

/** What the search needs of a page element: where it sits. */
interface Placed {
	closest(selector: string): unknown;
}

/** Where the keyboard goes back to when the bar closes: the element that had it in the diff when the bar opened, or null for the diff's lines. */
function focusToReturn<Focused extends Placed>(active: Focused | null, section: { contains(node: NoInfer<Focused>): boolean } | null): Focused | null {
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

/** What the diff shows: its file, its comparison, and its sections as drawn. */
export interface ShownDiff {
	/** The file, by `fileKey`. */
	file: string;
	comparison: Comparison | null;
	sections: readonly ShownSection[];
}

/**
 * A find session: the diff's search as the bar shows it, from the moment it
 * opens, over the diff shown. `Focus` is a page element, or a pretend one in
 * tests.
 */
export interface FindSession<Focus extends Placed = Placed> {
	open: boolean;
	query: string;
	caseSensitive: boolean;
	wholeWord: boolean;
	regex: boolean;
	/** The match stepped to last, kept by its place so it stays put when the matches change. Null until the first step. */
	stepped: DiffMatch | null;
	/** Where the keyboard goes back to when the bar closes, kept from when it opened; null for the diff's lines. */
	returnTo: Focus | null;
	shown: ShownDiff;
}

/** What happens to a find session. */
export type FindEvent<Focus extends Placed = Placed> =
	| { type: "typed"; query: string }
	| { type: "caseChanged"; caseSensitive: boolean }
	/** Whole word or Use regular expression turned on or off. */
	| { type: "optionChanged"; option: "wholeWord" | "regex"; on: boolean }
	/** Enter, Shift+Enter, F3, or Previous and Next, over the matches as they are now. */
	| { type: "step"; backwards: boolean; matches: readonly DiffMatch[] }
	/** The match was replaced by `inserted`: the next one is the first after it. */
	| { type: "replaced"; match: DiffMatch; inserted: string }
	/** The same file and comparison show other lines: the diff was read again, or unchanged lines opened or were listed. */
	| { type: "contentReread"; shown: ShownDiff }
	| { type: "fileChanged"; shown: ShownDiff }
	| { type: "comparisonChanged"; shown: ShownDiff }
	/** Ctrl+F, with the text selected in the diff's lines, the element that had the keyboard, and the diff's section. */
	| { type: "opened"; selected: string; active: Focus | null; section: { contains(node: Focus): boolean } | null }
	| { type: "closed" };

/** A find session not opened yet, over the diff shown. */
export function initialFind<Focus extends Placed>(shown: ShownDiff): FindSession<Focus> {
	return { open: false, query: "", caseSensitive: false, wholeWord: false, regex: false, stepped: null, returnTo: null, shown };
}

/** The text a search opens with, here and in a terminal: the selection, when it is on one line, else what was searched last. */
export function openingQuery(selected: string, last: string): string {
	return selected !== "" && !/[\r\n]/.test(selected) ? selected : last;
}

/** The session once Ctrl+F opened it: a new text starts with no match stepped to. */
function opened<Focus extends Placed>(session: FindSession<Focus>, event: Extract<FindEvent<Focus>, { type: "opened" }>): FindSession<Focus> {
	const query = openingQuery(event.selected, session.query);
	const stepped = query === session.query ? session.stepped : null;
	return { ...session, open: true, query, stepped, returnTo: focusToReturn(event.active, event.section) };
}

/** The session after a step: the match after the current one, or before it, wrapping. Nothing to step to leaves it as it was. */
function stepped<Focus extends Placed>(session: FindSession<Focus>, backwards: boolean, matches: readonly DiffMatch[]): FindSession<Focus> {
	const next = stepMatch(currentMatch(session, matches), matches.length, backwards);
	return next < 0 ? session : { ...session, stepped: matches[next]! };
}

/** Where the text goes on after `inserted` went in the match's place, on a later line when it breaks lines. */
function afterInserted(match: DiffMatch, inserted: string): DiffMatch {
	const lines = inserted.split("\n");
	const broken = lines.length - 1;
	const at = lines[broken]!.length + (broken === 0 ? match.from : 0);
	return { ...match, line: match.line + broken, row: match.row + broken, from: at, to: at };
}

/**
 * The find session after `event`. Another file or comparison starts with no
 * match stepped to; the same diff with other lines keeps the one stepped to
 * by its place. Closing keeps `returnTo`, for the bar to give the keyboard
 * back to.
 */
export function reduceFind<Focus extends Placed>(session: FindSession<Focus>, event: FindEvent<Focus>): FindSession<Focus> {
	switch (event.type) {
		case "typed": return { ...session, query: event.query, stepped: null };
		case "caseChanged": return { ...session, caseSensitive: event.caseSensitive };
		case "optionChanged": return { ...session, [event.option]: event.on, stepped: null };
		case "step": return stepped(session, event.backwards, event.matches);
		case "replaced": return { ...session, stepped: afterInserted(event.match, event.inserted) };
		case "contentReread": return { ...session, shown: event.shown };
		case "fileChanged":
		case "comparisonChanged": return { ...session, shown: event.shown, stepped: null };
		case "opened": return opened(session, event);
		case "closed": return { ...session, open: false, stepped: null };
	}
}

/**
 * What changed between the diff the session is over and the one `shown`:
 * another file, else another comparison, else other lines (the same
 * sections, by reference, are no change). Null when nothing did.
 */
export function shownEvent(session: FindSession<Placed>, shown: ShownDiff): Extract<FindEvent, { shown: ShownDiff }> | null {
	const before = session.shown;
	if (before.file !== shown.file) return { type: "fileChanged", shown };
	if (before.comparison !== shown.comparison) return { type: "comparisonChanged", shown };
	return before.sections === shown.sections ? null : { type: "contentReread", shown };
}

/** The index of the match stepped to in `matches`, kept by its place, or -1 when none was stepped to. */
export const currentMatch = (session: FindSession<Placed>, matches: readonly DiffMatch[]) => keepCurrent(session.stepped, matches);
