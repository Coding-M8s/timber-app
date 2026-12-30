import { type ChordKeys, isShortcut } from "../shared/shortcuts";
import { takesChangesPanelKey } from "./changes-panel-format";
import { takesChopsPanelKey } from "./chops-panel-format";
import { takesFilesPanelKey } from "./files-panel-format";
import { takesQuickOpenKey } from "./quick-open-format";
import { takesRunChopKey } from "./run-chop-format";
import { takesSearchFilesKey } from "./search-files-format";
import { takesSidePanelKey } from "./side-panel-format";
import type { AppState } from "./store/state";
import { workspaceShortcutOf } from "./workspace-keys";

/**
 * Whether a focused terminal leaves this key to the app's window instead of
 * sending it to the program: one of the app's shortcuts, by the key set in
 * Settings, Shortcuts. A default set aside is the program's again. The
 * palette's key, the next session's, and the next working agent's are
 * always the app's, so Ctrl+J never reaches the program as a new line; the panels' keys, the chop
 * search's, quick open's, and search in files' only while they can do something. The keys for New worktree, a
 * new session, and Settings whenever no other dialog is open, even when
 * they can do nothing then. The session chips' key and
 * the keys that move between sessions are `sessionKey`'s, which the
 * terminal handles itself, as it does the key that finds text in it
 * (`takesTerminalFindKey`).
 */
export function terminalLeavesToApp(event: ChordKeys, state: AppState, mac: boolean): boolean {
	const keys = state.preferences.shortcuts;
	return isShortcut(event, keys, "palette", mac)
		|| isShortcut(event, keys, "next-waiting", mac)
		|| isShortcut(event, keys, "next-working", mac)
		|| takesChopsPanelKey(event, state, mac)
		|| takesRunChopKey(event, state, mac)
		|| takesQuickOpenKey(event, state, mac)
		|| takesSearchFilesKey(event, state, mac)
		|| takesFilesPanelKey(event, state, mac)
		|| takesChangesPanelKey(event, state, mac)
		|| takesSidePanelKey(event, state, mac, "bots")
		|| takesSidePanelKey(event, state, mac, "workflows")
		|| takesSidePanelKey(event, state, mac, "containers")
		|| workspaceShortcutOf(event, state, mac) !== null;
}
