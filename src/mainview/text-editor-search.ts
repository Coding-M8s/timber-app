import { SearchQuery, getSearchQuery, setSearchQuery } from "@codemirror/search";
import { type EditorState, StateEffect, StateField, type TransactionSpec } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import { expandReplacement, keepCase } from "./find-options";
import { MAX_MATCHES } from "./text-editor-format";

/*
 * The text editor's search, shared by a file tab's editor and the phone's
 * (src/phone/file-editor.ts).
 */

interface Range { from: number; to: number }

/** Sets or clears the part of the text Find in selection keeps to. */
export const setFindScope = StateEffect.define<Range | null>();

/** The part of the text searched with Find in selection on, moved along with edits, and shaded. */
export const findScope = StateField.define<Range | null>({
	create: () => null,
	update(scope, transaction) {
		const set = transaction.effects.find(effect => effect.is(setFindScope));
		if (set) return set.value as Range | null;
		if (scope === null || !transaction.docChanged) return scope;
		return { from: transaction.changes.mapPos(scope.from, -1), to: transaction.changes.mapPos(scope.to, 1) };
	},
	provide: field => EditorView.decorations.from(field, scope =>
		scope !== null && scope.from < scope.to ? Decoration.set(Decoration.mark({ class: "cm-findScope" }).range(scope.from, scope.to)) : Decoration.none),
});

/** Whether a match is inside the part searched, which is all of it without Find in selection. */
export const withinScope = (scope: Range | null | undefined, from: number, to: number) => !scope || (from >= scope.from && to <= scope.to);

const inFindScope = (_match: string, state: EditorState, from: number, to: number) => withinScope(state.field(findScope, false), from, to);

/** The find widget's Whole word and Use regular expression. */
export interface SearchOptions {
	wholeWord?: boolean | undefined;
	regex?: boolean | undefined;
}

/** The parts of a pattern: a class in brackets, or a backslash and what follows it. */
const PATTERN_PARTS = /\[(?:\\.|[^\]\\])*\]|\\P\{[^}]*\}|\\./g;

/** Whether a part asks for a line break: `\n` or `\r`, alone or in a class that is not negated. */
const namesLineBreak = (part: string) => part === "\\n" || part === "\\r" || (part.startsWith("[") && !part.startsWith("[^") && /\\[nr]/.test(part));

/**
 * `pattern` kept to one line, as VS Code keeps it, unless it names a line
 * break: `\s`, `\W`, `\D`, `\P{...}`, and classes would else take one.
 */
export function withinLines(pattern: string): string {
	if ((pattern.match(PATTERN_PARTS) ?? []).some(namesLineBreak)) return pattern;
	return pattern.replace(PATTERN_PARTS, part => (/^(\[|\\[sWDP])/.test(part) ? `(?:(?!\\n)${part})` : part));
}

/** What was typed for a query whose pattern was kept to one line. */
const typed = new WeakMap<SearchQuery, string>();

/** The text of the Find field for this query. */
export const typedSearch = (query: SearchQuery) => typed.get(query) ?? query.search;

/** The search: the text as typed (no patterns) unless `regex`, matching case only when asked. */
export function searchFor(text: string, caseSensitive: boolean, replace = "", { wholeWord = false, regex = false }: SearchOptions = {}): SearchQuery {
	const query = new SearchQuery({ search: regex ? withinLines(text) : text, caseSensitive, literal: !regex, regexp: regex, wholeWord, replace, test: inFindScope });
	typed.set(query, text);
	return query;
}

/** `query` with some of it changed, keeping the rest. */
export const requery = (query: SearchQuery, change: Partial<{ search: string; replace: string; caseSensitive: boolean; wholeWord: boolean; regex: boolean }>) =>
	searchFor(change.search ?? typedSearch(query), change.caseSensitive ?? query.caseSensitive, change.replace ?? query.replace, {
		wholeWord: change.wholeWord ?? query.wholeWord,
		regex: change.regex ?? query.regexp,
	});

/** With the setting off, what drops the widget's switches from the search, or nothing when none is on. */
export function plainedSearch(state: EditorState): StateEffect<unknown>[] {
	const query = getSearchQuery(state);
	if (!query.wholeWord && !query.regexp && !state.field(findScope, false)) return [];
	return [setFindScope.of(null), setSearchQuery.of(searchFor(typedSearch(query), query.caseSensitive, query.replace))];
}

/** Find in selection turned on for the text selected, or off: the effects that do it, searching again. */
export function toggledScope(state: EditorState): StateEffect<unknown>[] {
	const { from, to } = state.selection.main;
	const scope = state.field(findScope, false) ? null : { from, to };
	return [setFindScope.of(scope), setSearchQuery.of(requery(getSearchQuery(state), {}))];
}

/** A match as CodeMirror's cursors give it: a regular expression's has its groups. */
interface Found extends Range { match?: RegExpExecArray; precise?: boolean }

/** Every match of the query between `from` and `to`. */
export function queryMatches(state: EditorState, query: SearchQuery, from = 0, to = state.doc.length): Found[] {
	const found: Found[] = [];
	if (!query.valid) return found;
	const cursor = query.getCursor(state, from, to);
	for (let next = cursor.next(); !next.done; next = cursor.next()) found.push({ ...(next.value as Found) });
	return found;
}

/** What goes in a match's place. */
export function insertFor(found: string, match: Found["match"], { regex, preserveCase, replacement }: { regex: boolean; preserveCase: boolean; replacement: string }): string {
	const typed = regex ? expandReplacement(replacement, match ?? [found]) : replacement;
	return preserveCase ? keepCase(found, typed) : typed;
}

/** The changes that replace every match of the query, in order. */
export function replacements(state: EditorState, query: SearchQuery, preserveCase: boolean): (Range & { insert: string })[] {
	const how = { regex: query.regexp, preserveCase, replacement: query.replace };
	return queryMatches(state, query)
		.filter(found => found.precise !== false)
		.map(({ from, to, match }) => ({ from, to, insert: insertFor(state.sliceDoc(from, to), match, how) }));
}

/** The first match at or after `from`, going round to the start, that is not `skip`. */
function matchFrom(state: EditorState, query: SearchQuery, from: number, skip?: Range): Found | null {
	for (const start of [from, 0]) {
		const cursor = query.getCursor(state, start);
		for (let next = cursor.next(); !next.done; next = cursor.next()) {
			const found = next.value as Found;
			if (found.precise !== false && !(found.from === skip?.from && found.to === skip.to)) return { ...found };
		}
	}
	return null;
}

/**
 * One press of Replace, in the order CodeMirror's own goes: with a match
 * selected, replace it and select the one after it, else select the next
 * match. CodeMirror's puts "undefined" for a group that matched nothing, and
 * knows no Preserve case. Null when there is nothing to do.
 */
export function replaceStep(state: EditorState, preserveCase: boolean): TransactionSpec | null {
	const query = getSearchQuery(state);
	if (!query.valid || state.readOnly) return null;
	const { from, to } = state.selection.main;
	const here = matchFrom(state, query, from);
	if (here === null) return null;
	if (here.from !== from || here.to !== to) return { selection: { anchor: here.from, head: here.to }, scrollIntoView: true, userEvent: "select.search" };
	const insert = insertFor(state.sliceDoc(from, to), here.match, { regex: query.regexp, preserveCase, replacement: query.replace });
	const changes = state.changes({ from, to, insert });
	// Found in the text as it is, then moved by the change, so what was put in is not searched again.
	const after = matchFrom(state, query, to, here);
	// By the change, not `insert.length`: a CR LF put in is one line break.
	const selection = after === null ? { anchor: changes.mapPos(to, 1) } : { anchor: changes.mapPos(after.from, 1), head: changes.mapPos(after.to, 1) };
	return { changes, selection, scrollIntoView: true, userEvent: "input.replace" };
}

/** How many matches the query has, up to `MAX_MATCHES`, and which one is selected (-1 for none). */
export function countMatches(state: EditorState): { count: number; current: number } {
	const query = getSearchQuery(state);
	if (!query.valid) return { count: 0, current: -1 };
	const { from, to } = state.selection.main;
	let count = 0;
	let current = -1;
	const cursor = query.getCursor(state);
	for (let next = cursor.next(); !next.done && count < MAX_MATCHES; next = cursor.next()) {
		if (next.value.from === from && next.value.to === to) current = count;
		count++;
	}
	return { count, current };
}
