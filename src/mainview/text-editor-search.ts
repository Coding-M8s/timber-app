import { SearchQuery, getSearchQuery } from "@codemirror/search";
import type { EditorState } from "@codemirror/state";
import { MAX_MATCHES } from "./text-editor-format";

/*
 * The text editor's search, shared by a file tab's editor and the phone's
 * (src/phone/file-editor.ts).
 */

/** The search: the text as typed (no patterns), matching case only when asked. */
export const searchFor = (text: string, caseSensitive: boolean) => new SearchQuery({ search: text, caseSensitive, literal: true });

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
