import { type ChordKeys, isShortcut } from "../shared/shortcuts";
import type { Preferences } from "../shared/preferences";
import { findFieldKey } from "./components/text-editor-parts";

/**
 * Finding text in what a terminal printed (issue 1126), without xterm or
 * React: its words, its key, and how the key and the pane's menu reach the
 * bar of a session's terminal. The search itself is ./terminal-find.ts,
 * which loads with the terminal.
 */

export const TERMINAL_FIND_GROUP_TITLE = "Find";
export const TERMINAL_FIND_LABEL = "Find text in a terminal";

/** What the switch in Settings, Terminal says under its label, with the key as set. */
export function terminalFindHint(keys: string): string {
	return `Adds Find to the menu a right-click in a terminal opens, and ${keys} in a focused terminal, which the program there then does not get. Change the key in Shortcuts.`;
}

/** What the bar says while the program draws on the alternate screen, which keeps no scrollback. */
export const ONLY_SHOWN_ROWS = "Only the rows shown are searched: this program keeps its own history.";

/** Whether a focused terminal takes this key to find text in it: the key as set, only while the switch is on. */
export function takesTerminalFindKey(event: ChordKeys, preferences: Pick<Preferences, "terminalFind" | "shortcuts">, mac: boolean): boolean {
	return preferences.terminalFind && isShortcut(event, preferences.shortcuts, "terminal-find", mac);
}

/** What a key typed in the open bar does. */
export type FindBarAction = "next" | "previous" | "close" | "select";

/**
 * What a key typed in the bar does, or null for a key that keeps its own
 * work: the keys of the diff's find field, but Enter on a button or the
 * checkbox is that control's. The key that opens the bar selects the field's
 * text again.
 */
export function findBarAction(event: ChordKeys, inField: boolean, preferences: Pick<Preferences, "terminalFind" | "shortcuts">, mac: boolean): FindBarAction | null {
	if (takesTerminalFindKey(event, preferences, mac)) return "select";
	if (event.key === "Enter" && !inField) return null;
	const action = findFieldKey(event, false);
	if (action === "go") return event.shiftKey ? "previous" : "next";
	return action === "save" ? null : action;
}

type OpenFind = (selected: string) => void;

const bars = new Map<string, OpenFind>();

/** Let `requestTerminalFind` open the find bar of a session's terminal. Answers the function that lets go. */
export function onTerminalFindRequest(id: string, open: OpenFind): () => void {
	bars.set(id, open);
	return () => {
		if (bars.get(id) === open) bars.delete(id);
	};
}

/** Open the find bar of a session's terminal, or give its field the keyboard again, with the text selected there. Nothing for a session that is not on screen. */
export function requestTerminalFind(id: string, selected: string): void {
	bars.get(id)?.(selected);
}
