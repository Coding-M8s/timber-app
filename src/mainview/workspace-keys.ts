import { defaultAgent } from "../shared/agent-lookup";
import { type ChordKeys, isShortcut, shortcutKeys } from "../shared/shortcuts";
import { type PaletteEntry, paletteEntries } from "./palette";
import { type AppState, repositoryPick, selectedWorktree, timberReady } from "./store/state";

/**
 * The keys that start something where the person works (issue 446): New
 * worktree for the selected worktree's repository, a new terminal or agent
 * session in the selected worktree, hiding or showing the snoozed worktrees
 * in the sidebar (issue 848), and Settings. Each does what its palette row
 * does, so the key, the row, and the button agree.
 */
export const WORKSPACE_SHORTCUT_IDS = ["new-worktree", "new-terminal", "new-agent-session", "hide-snoozed", "settings"] as const;
export type WorkspaceShortcutId = typeof WORKSPACE_SHORTCUT_IDS[number];

/** The dialog each key opens, which it stays the key of while that dialog is open. */
const OPENS: Partial<Record<WorkspaceShortcutId, string>> = { "new-worktree": "new-worktree", settings: "settings" };

/**
 * Which of these keys a press is, when the app takes it from the page and
 * from a terminal's program: the key as set, with no quit question and no
 * dialog open but the one the key opens. A key taken does something only
 * when it can (`workspaceShortcutEntry`), and otherwise nothing, so it
 * never reaches a terminal's program just because a session is starting or
 * its dialog has just opened.
 */
export function workspaceShortcutOf(event: ChordKeys, state: AppState, mac: boolean): WorkspaceShortcutId | null {
	if (state.quitRequest !== null) return null;
	const id = WORKSPACE_SHORTCUT_IDS.find(candidate => isShortcut(event, state.preferences.shortcuts, candidate, mac));
	if (id === undefined) return null;
	return state.dialog === null || state.dialog.kind === OPENS[id] ? id : null;
}

/** The palette row's id that a key runs, or null when there is nothing for it to do. */
function entryId(id: WorkspaceShortcutId, state: AppState): string | null {
	if (id === "settings") return "action:settings";
	// The sidebar's own: it needs nothing selected.
	if (id === "hide-snoozed") return "action:hide-snoozed";
	// The rest need Timber, as the palette does, and a selected worktree of a repository that is there.
	const selection = selectedWorktree(state);
	if (!timberReady(state) || !selection?.repository.available) return null;
	if (id === "new-worktree") return "action:new";
	if (id === "new-terminal") return "action:terminal";
	const agent = defaultAgent(state.preferences.agents, state.agentLocations, repositoryPick(state, selection.repository.path));
	return agent === null ? null : `action:agent:${agent.name}`;
}

/**
 * The palette row a key taken runs now, or null when it does nothing: no
 * worktree selected, no repository, Timber not ready, no default agent, a
 * folder that is missing or being removed, a session already starting
 * there, or the dialog it opens already open.
 */
export function workspaceShortcutEntry(id: WorkspaceShortcutId, state: AppState, mac: boolean): PaletteEntry | null {
	if (state.dialog !== null) return null;
	const wanted = entryId(id, state);
	if (wanted === null) return null;
	const entry = paletteEntries(state, mac).find(candidate => candidate.id === wanted);
	return entry !== undefined && entry.disabledReason === null ? entry : null;
}

/** A tooltip with a key at its end, such as "Settings (Ctrl+,)", or the text alone for a shortcut with no key. */
export function withKeys(text: string, keys: string | undefined): string {
	return keys === undefined ? text : `${text} (${keys})`;
}

/** The tooltip of a repository's New worktree button, from its words. Its key opens New worktree for the selected worktree's repository, so only that one's button names it. */
export function newWorktreeTitle(state: AppState, repository: { path: string }, text: string, mac: boolean): string {
	return selectedWorktree(state)?.repository.path === repository.path ? withKeys(text, shortcutKeys(state.preferences.shortcuts, "new-worktree", mac)) : text;
}

/** The keys for a new terminal and agent session as set, for this platform: undefined for one with no key. */
export function sessionKeys(state: Pick<AppState, "preferences">, mac: boolean): { terminal: string | undefined; agent: string | undefined } {
	const keys = state.preferences.shortcuts;
	return { terminal: shortcutKeys(keys, "new-terminal", mac), agent: shortcutKeys(keys, "new-agent-session", mac) };
}
