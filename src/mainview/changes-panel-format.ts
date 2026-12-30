import type { FileChangeTarget } from "../shared/file-changes";
import { describeNoteCount } from "./review-format";
import { DEFAULT_SHORTCUTS, type Chord, type ChordKeys, matchesChord, shortcutChord } from "../shared/shortcuts";
import { type OnScreen, workspaceShown } from "./on-screen";
import { type AppState, canToggleSidePanel, changesPanelShown } from "./store/state";
import { nestedRepositoryFolder } from "../shared/nested-repository";

/**
 * Words and keys of the side panel's Changes view and of a diff tab it
 * opens. Pure, so they can be tested without a window.
 */

export const CHANGES_CLOSE_LABEL = "Hide the changes panel";

/** The hint in the Review section before the first note. */
export const NO_NOTES_HINT = "Click a line number in a diff to leave a note. Notes collect here, and Send review pastes them into an agent.";

type Keys = Pick<KeyboardEvent, "type" | "key" | "ctrlKey" | "shiftKey" | "metaKey" | "altKey">;

/** Whether a key press is the chord set in Settings, Shortcuts, Ctrl+Shift+G until another is, with Cmd for Ctrl on macOS (`matchesChord`). */
export function isChangesPanelShortcut(event: ChordKeys, mac: boolean, chord: Chord = DEFAULT_SHORTCUTS["changes-panel"]): boolean {
	return matchesChord(event, chord, mac);
}

/** Whether the app takes this key from the page, and from a terminal's program, to show or hide the Changes view: the key as set. */
export function takesChangesPanelKey(event: ChordKeys, state: AppState, mac: boolean): boolean {
	return isChangesPanelShortcut(event, mac, shortcutChord(state.preferences.shortcuts, "changes-panel")) && canToggleSidePanel(state, "changes");
}

/** Alt+Up or Alt+Down alone: the step to a diff tab's previous or next file, or null for any other key. */
export function fileStepOf(event: Keys): 1 | -1 | null {
	if (event.type !== "keydown" || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
	return event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : null;
}

/**
 * The step the app takes this key for, or null: Alt+Up and Alt+Down while
 * the selected worktree's diff tab shows and no dialog or question is open,
 * unless the key goes to a field that edits text, where it moves the cursor.
 */
export function takesFileStepKey(event: Keys, state: Pick<AppState, "dialog" | "quitRequest">, on: OnScreen, inTextField: boolean): 1 | -1 | null {
	const step = fileStepOf(event);
	if (step === null || inTextField || state.dialog !== null || state.quitRequest !== null) return null;
	if (on.kind !== "diff") return null;
	return step;
}

/**
 * Whether the selected worktree's changes should be read now: the Changes
 * view shows, or a diff tab of the worktree, or a file tab of one of its
 * files, which offers Diff when the file changed (issue 1419), shows in one of
 * its Workspace tab's panes (`visible`, the tabs active in its panes, see
 * ./store/panes.ts).
 */
export function changesWanted(state: AppState, on: OnScreen, visible: readonly string[] = []): boolean {
	if (changesPanelShown(state)) return true;
	const worktree = workspaceShown(on);
	if (worktree === null) return false;
	return [state.shownDocs[worktree], ...visible].some(id => {
		if (id === undefined) return false;
		const file = state.files[id];
		return state.diffs[id]?.worktree === worktree || (file?.worktree === worktree && !file.outside);
	});
}

/** A diff tab's name: the file's name, without its folders. A nested repository's is its folder's, without Git's trailing slash. */
export function diffTabLabel(file: Pick<FileChangeTarget, "path">): string {
	const path = nestedRepositoryFolder(file.path);
	return path.slice(path.lastIndexOf("/") + 1) || path;
}

/** A diff tab's tooltip: the whole path, and where it was renamed from. */
export function diffTabTitle(file: Pick<FileChangeTarget, "path" | "previousPath">): string {
	const path = nestedRepositoryFolder(file.path);
	return file.previousPath === null ? `Diff of ${path}` : `Diff of ${path}, renamed from ${file.previousPath}`;
}

/** The Review button of a diff tab, which shows the Changes view with its Review section. With the view on screen already, only the section was hidden. */
export function reviewButtonLabel(count: number, panelShown = false): string {
	return `Review, ${describeNoteCount(count)}. Show the ${panelShown ? "Review section" : "Changes view"}`;
}
