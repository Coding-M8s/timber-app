import type { LanguageSupport } from "@codemirror/language";
import { setSearchQuery } from "@codemirror/search";
import type { StateEffect, Text } from "@codemirror/state";
import type { EditorLanguage } from "../editor-language";

/** What a key in the editor's search field does, or null when it is left to the field. */
export type FindFieldKey = "go" | "close" | "select" | "save";

/**
 * What a key in the search field does: Enter and F3 go to the next match (the
 * previous one with Shift), Escape closes the bar, Ctrl+F selects the field's
 * text, and Ctrl+S saves when the file can be edited. Pure, so the field's keys
 * can be tested without a window.
 */
export function findFieldKey(
	event: { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean },
	editable: boolean,
): FindFieldKey | null {
	if (event.key === "Enter" || event.key === "F3") return "go";
	if (event.key === "Escape") return "close";
	const chord = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
	if (chord && event.key.toLowerCase() === "f") return "select";
	if (editable && chord && event.key.toLowerCase() === "s") return "save";
	return null;
}

/**
 * Whether a key opens the find bar with its replace row (issue 1661): Ctrl+H,
 * or Cmd+Option+F on macOS, where Cmd+H hides the app. Option types a
 * character there, so the F is read by the key's place.
 */
export function isReplaceKey(event: { key: string; code: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }, mac: boolean): boolean {
	if (event.shiftKey) return false;
	if (mac) return event.metaKey && event.altKey && !event.ctrlKey && event.code === "KeyF";
	return event.ctrlKey && !event.altKey && !event.metaKey && event.key.toLowerCase() === "h";
}

/**
 * What an editor update shows again: the caret line when the text or the
 * selection changed, and the match count then too, or when the search
 * changed.
 */
export function updateShows(update: {
	docChanged: boolean;
	selectionSet: boolean;
	transactions: readonly { effects: readonly StateEffect<unknown>[] }[];
}): { caret: boolean; found: boolean } {
	const searched = update.transactions.some(transaction => transaction.effects.some(effect => effect.is(setSearchQuery)));
	const moved = update.docChanged || update.selectionSet;
	return { caret: moved, found: moved || searched };
}

/**
 * Whether the file read again from disk goes into the editor in place: only
 * when there is an editor, the file as read changed, and the editor still
 * shows the text it was read with before, so nothing is unsaved.
 */
export function reloadApplies<View extends { state: { doc: Text } }>(view: View | null, before: Text, after: Text): view is View {
	return view !== null && before !== after && view.state.doc.eq(before);
}

/** The coloring a language has loaded already, or nothing while it has not. */
export function loadedSupport(language: EditorLanguage): LanguageSupport | [] {
	return language.kind === "colored" && language.description.support ? language.description.support : [];
}
