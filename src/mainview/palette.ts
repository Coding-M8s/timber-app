import { NEW_ARENA_LABEL, arenasUnavailable } from "./arena-format";
import { PALETTE_COMPUTERS_HEADING, SWITCH_BACK_HINT, SWITCH_BACK_LABEL, switchToHint, switchToLabel } from "./computers-format";
import { OPEN_REVIEW_LINK_LABEL } from "./review-link-format";
import { type Fuzzy, fuzzy } from "./fuzzy";
import { QUICK_OPEN_KEYWORDS, QUICK_OPEN_PALETTE_LABEL, quickOpenBlockedReason } from "./quick-open-format";
import type { ContainerAction } from "../shared/containers";
import type { PlacedWorktree } from "../shared/ports";
import type { ContainerActionTarget } from "./container-action-format";
import { SEARCH_FILES_KEYWORDS, SEARCH_FILES_LABEL } from "./search-files-format";
import { type ChopAction, type ChopEntry, RUN_CHOP_LABEL, chopAction, chopEntries, runChopLabel, runChopShortcut } from "./chop-format";
import { type EditorAction, OPEN_IN_EDITOR, describeEditorAction } from "./editor-format";
import { CLEAN_UP_LABEL, CLEAN_UP_TITLE, GROUP_CLEAN_UP_TITLE, cleanUpRepositories, cleanUpUnavailableReason, describeGroupCleanUpLabel, mergedCandidates } from "./clean-up-format";
import { groupLabel, itemsInGroup, preorder } from "../shared/repository-groups";
import { BEING_REMOVED_REASON, DONE_PRIMARY_NOTE } from "./done-format";
import { RUN_SETUP_FOLDER_MISSING, RUN_SETUP_LABEL, runSetupHint, setsUp } from "./setup-format";
import { ADOPT_LABEL, adoptHint } from "./adopt-format";
import { notFromTimber } from "../shared/worktree-origin";
import { fetchUnavailable } from "./fetch-format";
import { COLLAPSE_FOLDERS_LABEL, collapseUnavailable } from "./files-panel-format";
import { worktreeLabel } from "./format";
import { tagOf, worktreeTagId } from "../shared/worktree-tags";
import { FOLDER_MISSING_FOR_SESSION } from "./folder-actions-format";
import { mergeEntry } from "./merge-format";
import { REBASE_FOLDER_MISSING } from "./rebase-format";
import { DEFAULT_SHORTCUTS, type Chord, type ChordKeys, describeChord, isShortcut, matchesChord, shortcutKeys } from "../shared/shortcuts";
import type { Repository } from "../shared/model";
import type { TerminalSession } from "../shared/terminal";
import { defaultAgent } from "../shared/agent-lookup";
import { type AppState, type DialogRequest, repositoryPick, botsPanelShown, workflowsPanelShown, containersPanelShown, changesPanelShown, chopsEnabled, chopsPanelShown, filesPanelShown, isBeingRemoved, knownTimberStatus, syncOptionsOf, isRunning, offeredChops, finishedSessions, rowSessionsOf, selectedWorktree, waitingSessions, workingAgents } from "./store/state";
import { onScreen, sessionShown } from "./on-screen";
import type { SidePanelView } from "../shared/layout";
import type { SidePanelSide } from "../shared/preferences";
import { moveSidePanelLabel, otherSide } from "./side-panel-format";
import { type RowSessionMark, describeRowSessions, typedAgentName } from "./terminal-format";
import { NONE_WAITING, WAITING_LABEL, describeToVisit } from "./waiting";
import { NONE_WORKING, WORKING_LABEL, describeWorking, describeWorkingWhere, goToAgentLabel, type WorkingAgent } from "./working-agents";
import { SYNC_ACTION_WORDS, type SyncMenuEntry, pullInsteadOfRebase, syncMenuEntries } from "./sync-action-format";

/** The palette's entry for choosing the selected worktree's tag (issue 409), and the other words that find it. */
export const SET_TAG_LABEL = "Set tag...";
const SET_TAG_KEYWORDS = ["tag", "color", "label", "review", "work"];

/**
 * The command palette without React: what it lists for the state of the app,
 * which of it can be done now, how typing narrows it, how it is scoped to the
 * selected worktree's repository and sorted into sections, and the shortcut
 * that opens it. Choosing an entry does what its button does (see
 * palette-run.ts).
 */

/** What choosing an entry does. Each is something a button already does. */
export type PaletteAction =
	/** Show one of my computers in the window (issue 1649), or with null this one again. */
	| { kind: "computer"; computer: string | null }
	| { kind: "select"; worktree: string }
	| { kind: "dialog"; request: DialogRequest }
	| { kind: "fetch"; repository: string }
	| { kind: "add-repository" }
	/** Show the next session that needs the person or is done, as the title bar item does. */
	| { kind: "next-waiting" }
	/** Show the next working agent, as its shortcut does. */
	| { kind: "next-working" }
	/** Show this session, as a click on a working agent in the title bar's menu does. */
	| { kind: "show-session"; session: string }
	| { kind: "editor"; repository: string; worktree: string }
	/** Start the shell, or the agent named, in a worktree: `worktree` is its identity, `path` its registered path. */
	| { kind: "terminal"; repository: string; worktree: string; path: string; agent: string | null }
	/** Run a command chop of the repository in a worktree: `worktree` is its identity. */
	| { kind: "chop"; repository: string; worktree: string; chop: string }
	/** Show, switch to, or hide this view of the side panel, as its title bar button does. */
	| { kind: "side-panel"; view: SidePanelView }
	/** Open the side panel's Search view with the keyboard in it. */
	| { kind: "search-view" }
	| { kind: "side-panel-side"; side: SidePanelSide }
	/** Close every folder in the file explorer of a worktree, by its identity. */
	| { kind: "collapse-folders"; worktree: string }
	/** Hide the snoozed worktrees in the sidebar, or show them again (issue 848), as the filter menu does. */
	| { kind: "hide-snoozed" }
	/** Have the program of this session, the one on screen, draw its whole screen again (issue 709). */
	| { kind: "redraw-terminal"; session: string; worktree: string }
	/** Write the recording of this session, the one on screen, to a file (issue 900). */
	| { kind: "save-recording"; session: string };

/**
 * Where an entry is listed: actions for the selected worktree, actions for a
 * repository, the worktrees to switch to, and actions about the whole app.
 */
export type PaletteSection = "worktree" | "repository" | "worktrees" | "computers" | "app";

/** The picture beside an entry's label. */
export type PaletteIcon =
	| "terminal" | "agent" | "rebase" | "done" | "editor" | "new" | "branch" | "arena" | "fetch" | "push" | "clean-up"
	| "worktree" | "next" | "settings" | "add-repository" | "computer" | "changes" | "files" | "chops" | "bots" | "workflows" | "containers" | "search" | "collapse" | "tag";

export interface PaletteEntry {
	/** Unique in the list, so rows have a stable key. */
	id: string;
	kind: "worktree" | "action";
	section: PaletteSection;
	icon: PaletteIcon;
	label: string;
	/** A short note at the end of the row, such as "2 merged", or empty. */
	detail: string;
	/** The key that does the same from anywhere, for this platform, from the feature's own tooltip text. */
	shortcut?: string;
	/** The path of the repository it belongs to, or null for an entry about the whole app. */
	repository: string | null;
	/** That repository's name, shown when the palette is not scoped to it. Empty for the whole app. */
	repositoryName: string;
	/** What choosing it does, in one sentence, for the line under the list. */
	hint: string;
	/** The hint holds the command that choosing it runs at once, so the line under the list wraps instead of cutting it. */
	showsCommand?: true;
	/** Other words that find it, besides the label. */
	keywords: readonly string[];
	/** Why it cannot be chosen now, or null when it can. */
	disabledReason: string | null;
	/** For a worktree: whether it is the selected one. */
	current?: boolean;
	/** For a worktree: the marks of its sessions, as its sidebar row shows them. */
	sessions?: readonly RowSessionMark[];
	/** For a worktree: its sessions as one sentence, or empty. */
	sessionWords?: string;
	action: PaletteAction;
}

export const PALETTE_LABEL = "Command palette";
export const PALETTE_PLACEHOLDER = "Search actions and worktrees";
export const NO_WORKTREE_SELECTED = "Select a worktree first.";
export const ADDING_REPOSITORY = "A repository is being added.";
export const STARTING_SESSION = "A session is already starting in this worktree.";
export const FETCHING_NOW = "This repository is being fetched.";
export const OPENING_IN_EDITOR = "The editor is being opened for this worktree.";
export const REDRAW_TERMINAL_LABEL = "Redraw terminal";
export const SHOWN_SESSION_ENDED = "The session on screen has ended.";
export const SAVE_RECORDING_LABEL = "Save terminal recording";
const SAVE_RECORDING_KEYWORDS: readonly string[] = ["capture", "replay", "broken", "session", "report"];
const REDRAW_KEYWORDS: readonly string[] = ["refresh", "repaint", "screen", "broken", "session"];
const COLLAPSE_KEYWORDS: readonly string[] = ["close folders", "files", "explorer", "tree"];
export const OTHER_REPOSITORIES = "Other repositories";
export const NOTHING_MATCHES = "Nothing matches.";

/** The selected worktree as a chop sees it: whether its folder is there, a session is starting there, or Timber is removing it. */
export interface ChopRunPlace {
	pathExists: boolean;
	starting: boolean;
	removing: boolean;
}

/** Where a chop would run now: the selected worktree, or null with none selected. */
export function chopPlace(state: AppState): ChopRunPlace | null {
	const selection = selectedWorktree(state);
	if (!selection) return null;
	const { repository, worktree } = selection;
	return {
		pathExists: worktree.pathExists,
		starting: state.operations.some(operation => operation.kind === "open-terminal" && operation.worktree === worktree.id),
		removing: isBeingRemoved(state, repository.path, worktree.path),
	};
}

/**
 * Why a chop cannot be chosen now, or null when it can. The palette and the
 * chops panel both ask this, so they agree. With no worktree selected nothing
 * runs. A command needs a new session, so it waits for one already starting
 * there. A prompt that goes to a running agent waits for no session to
 * start; one that needs a new agent says why in a toast when it cannot.
 * Copying needs neither the folder nor a session.
 */
export function chopBlockedReason(action: ChopAction, place: ChopRunPlace | null): string | null {
	if (place === null) return NO_WORKTREE_SELECTED;
	if (action === "copy") return null;
	if (!place.pathExists) return FOLDER_MISSING_FOR_SESSION;
	if (action === "run" && place.starting) return STARTING_SESSION;
	return place.removing ? BEING_REMOVED_REASON : null;
}

/** The title bar button's tooltip, which names the key as set, for this platform. */
export function paletteHint(mac: boolean, chord: Chord = DEFAULT_SHORTCUTS.palette): string {
	return `${PALETTE_LABEL} (${describeChord(chord, mac)})`;
}

/** Whether a key press is the chord set in Settings, Shortcuts, Ctrl+Shift+P until another is, with Cmd for Ctrl on macOS (`matchesChord`). */
export function isPaletteShortcut(event: ChordKeys, mac: boolean, chord: Chord = DEFAULT_SHORTCUTS.palette): boolean {
	return matchesChord(event, chord, mac);
}

/** Whether a key press is the palette's shortcut as set in Settings. */
export function takesPaletteKey(event: ChordKeys, state: Pick<AppState, "preferences">, mac: boolean): boolean {
	return isShortcut(event, state.preferences.shortcuts, "palette", mac);
}

/**
 * Every entry for the state, unscoped: the actions first, then every
 * worktree of every available repository. Actions that need a worktree are
 * for the selected one, and carry a reason when they cannot run. Which of
 * them show, and where, is `paletteView`'s part.
 */
export function paletteEntries(state: AppState, mac = false): PaletteEntry[] {
	return [...actionEntries(state, mac), ...worktreeEntries(state)];
}

function worktreeEntries(state: AppState): PaletteEntry[] {
	const entries: PaletteEntry[] = [];
	const selected = state.selection?.worktree ?? null;
	for (const repository of state.repositories) {
		if (!repository.available) continue;
		for (const worktree of repository.worktrees) {
			const folder = worktree.path.split(/[\\/]/).filter(Boolean).pop() ?? worktree.path;
			const label = worktreeLabel(worktree);
			const sessions = describeRowSessions(rowSessionsOf(state, worktree.id), state.seenStatuses);
			entries.push({
				id: `worktree:${worktree.id}`,
				kind: "worktree",
				section: "worktrees",
				icon: "worktree",
				label,
				detail: "",
				repository: repository.path,
				repositoryName: repository.name,
				hint: `Shows ${label} in ${repository.name}.`,
				keywords: [worktree.branch ?? "", folder, repository.name],
				disabledReason: null,
				current: worktree.id === selected,
				sessions: sessions.marks,
				sessionWords: sessions.sentence,
				action: { kind: "select", worktree: worktree.id },
			});
		}
	}
	return entries;
}

interface Owner {
	section: PaletteSection;
	icon: PaletteIcon;
	repository: Repository | null;
}

/** The selected worktree and its repository, as the actions for it see them. */
type Selection = NonNullable<ReturnType<typeof selectedWorktree>>;

const inWorktree = (icon: PaletteIcon, repository: Repository | null): Owner => ({ section: "worktree", icon, repository });
const inRepository = (icon: PaletteIcon, repository: Repository | null): Owner => ({ section: "repository", icon, repository });
const inApp = (icon: PaletteIcon): Owner => ({ section: "app", icon, repository: null });

/** The setup wizard's entry: what `timber setup` asks, for the selected worktree's repository. */
export const SET_UP_TIMBER_LABEL = "Set up Timber";
const SET_UP_TIMBER_KEYWORDS = ["timber setup", "wizard", "settings", "configure", ".timber.toml"];
export const setUpTimberHint = (name: string) => `Opens the setup wizard for ${name}, which asks what timber setup asks and shows the Timber command before it saves.`;

/** One action entry, listed where its owner says. Its label is always one of the words that find it. */
export function actionEntry(owner: Owner, id: string, label: string, hint: string, disabledReason: string | null, action: PaletteAction, keywords: readonly string[] = [], detail = "", shortcut?: string): PaletteEntry {
	return {
		id: `action:${id}`,
		kind: "action",
		section: owner.section,
		icon: owner.icon,
		label,
		detail,
		...(shortcut === undefined ? {} : { shortcut }),
		repository: owner.repository?.path ?? null,
		repositoryName: owner.repository?.name ?? "",
		hint,
		keywords: [label, ...keywords],
		disabledReason,
		action,
	};
}

function actionEntries(state: AppState, mac: boolean): PaletteEntry[] {
	const selection = selectedWorktree(state);
	return [
		...(selection ? selectedEntries(state, selection, mac) : idleEntries(state, mac)),
		...cleanUpEntries(state),
		...groupCleanUpEntries(state),
		...computerEntries(state),
		...appEntries(state, mac),
	];
}

/** The chop's icon: an agent for a prompt, a terminal for a command. */
const chopIcon = (chop: ChopEntry): PaletteIcon => (chop.kind === "prompt" ? "agent" : "terminal");

/** The worktree and repository actions with no worktree selected: listed, so they can be found, and each says why it cannot run. */
function idleEntries(state: AppState, mac: boolean): PaletteEntry[] {
	const none = NO_WORKTREE_SELECTED;
	// Without a selection none of these can run, so they share a placeholder action that is never taken.
	const idle: PaletteAction = { kind: "dialog", request: { kind: "settings" } };
	const entries: PaletteEntry[] = [];
	entries.push(actionEntry(inWorktree("terminal", null), "terminal", "Open terminal", "", none, idle, ["shell", "session"], "", shortcutKeys(state.preferences.shortcuts, "new-terminal", mac)));
	for (const agent of state.preferences.agents) entries.push(actionEntry(inWorktree("agent", null), `agent:${agent.name}`, `Start ${agent.name}`, "", none, idle, ["agent", "session"]));
	entries.push(actionEntry(inWorktree("rebase", null), "rebase", "Rebase", "", none, idle));
	entries.push(actionEntry(inWorktree("branch", null), "merge", "Merge in base", "", none, idle, ["merge"]));
	entries.push(actionEntry(inWorktree("editor", null), "editor", OPEN_IN_EDITOR, "", none, idle, ["code"]));
	entries.push(actionEntry(inWorktree("files", null), "quick-open", QUICK_OPEN_PALETTE_LABEL, "", none, idle, QUICK_OPEN_KEYWORDS, "", shortcutKeys(state.preferences.shortcuts, "quick-open", mac)));
	entries.push(actionEntry(inWorktree("files", null), "search-files", SEARCH_FILES_LABEL, "", none, idle, SEARCH_FILES_KEYWORDS, "", shortcutKeys(state.preferences.shortcuts, "search-files", mac)));
	entries.push(actionEntry(inWorktree("tag", null), "set-tag", SET_TAG_LABEL, "", none, idle, SET_TAG_KEYWORDS));
	entries.push(actionEntry(inWorktree("done", null), "done", "Done", "", none, idle, ["remove", "finish", "delete"]));
	if (filesPanelShown(state)) entries.push(actionEntry(inWorktree("collapse", null), "collapse-folders", COLLAPSE_FOLDERS_LABEL, "", none, idle, COLLAPSE_KEYWORDS));
	// The chops last read stay listed, so they can be found and say why they cannot run.
	for (const chop of chopEntries(offeredChops(state)?.list)) {
		entries.push(actionEntry(inWorktree(chopIcon(chop), null), `chop:${chop.name}`, runChopLabel(chop.name, chopAction(chop.kind, state.preferences.agents.length)), "", none, idle, [chop.title, "chop", chop.kind]));
	}
	for (const { id, label, keywords } of CONTAINER_ENTRIES) entries.push(actionEntry(inWorktree("containers", null), id, label, "", none, idle, keywords));
	entries.push(actionEntry(inRepository("new", null), "new", "New worktree", "", none, idle, ["create", "branch"], "", shortcutKeys(state.preferences.shortcuts, "new-worktree", mac)));
	entries.push(actionEntry(inRepository("branch", null), "open", "Open existing branch", "", none, idle, ["worktree", "checkout"]));
	entries.push(actionEntry(inRepository("arena", null), "arena", NEW_ARENA_LABEL, "", none, idle, ["attempts", "agents", "compare"]));
	entries.push(actionEntry(inRepository("fetch", null), "fetch", "Fetch now", "", none, idle, ["pull", "remote"]));
	entries.push(actionEntry(inRepository("settings", null), "set-up-timber", SET_UP_TIMBER_LABEL, "", none, idle, SET_UP_TIMBER_KEYWORDS));
	return entries;
}

/** The worktree and repository actions for the selected worktree, in the order the palette lists them. */
function selectedEntries(state: AppState, selection: Selection, mac: boolean): PaletteEntry[] {
	return [
		...sessionEntries(state, selection, mac),
		...chopRunEntries(state, selection),
		...syncEntries(state, selection),
		...worktreeToolEntries(state, selection, mac),
		...containerEntries(selection),
		...repositoryActionEntries(state, selection, mac),
	];
}

/** Why a new session cannot start in the worktree, or null when it can. Nothing starts in a folder Timber is deleting, as the Workspace tab's buttons say. */
export function sessionBlockedReason(pathExists: boolean, starting: boolean, removing = false): string | null {
	if (!pathExists) return FOLDER_MISSING_FOR_SESSION;
	if (starting) return STARTING_SESSION;
	return removing ? BEING_REMOVED_REASON : null;
}

/** Open terminal, then a Start entry for each saved agent. The new agent session's key starts the default agent, so its entry names the key. */
function sessionEntries(state: AppState, { repository, worktree }: Selection, mac: boolean): PaletteEntry[] {
	const starting = state.operations.some(operation => operation.kind === "open-terminal" && operation.worktree === worktree.id);
	const sessionReason = sessionBlockedReason(worktree.pathExists, starting, isBeingRemoved(state, repository.path, worktree.path));
	const keys = state.preferences.shortcuts;
	const fallback = defaultAgent(state.preferences.agents, state.agentLocations, repositoryPick(state, repository.path))?.name;
	const session = (agent: string | null): PaletteAction => ({ kind: "terminal", repository: repository.path, worktree: worktree.id, path: worktree.path, agent });
	const entries = [actionEntry(inWorktree("terminal", repository), "terminal", "Open terminal", `Starts a shell in ${worktree.path}.`, sessionReason, session(null), ["shell", "session"], "", shortcutKeys(keys, "new-terminal", mac))];
	for (const agent of state.preferences.agents) {
		entries.push(actionEntry(inWorktree("agent", repository), `agent:${agent.name}`, `Start ${agent.name}`, `Starts ${agent.name} in ${worktree.path}.`, sessionReason, session(agent.name), ["agent", "session"], "",
			agent.name === fallback ? shortcutKeys(keys, "new-agent-session", mac) : undefined));
	}
	// Only while a session's terminal is on screen, as it is the one redrawn; an issues board or an arena's dashboard covers it.
	const shown = sessionShown(onScreen(state));
	if (shown !== null) entries.push(redrawEntry(shown, repository, worktree.id));
	if (shown !== null && state.preferences.recordTerminals) entries.push(saveRecordingEntry(shown, repository));
	return entries;
}

/** Redraw terminal, for the session on screen: a way out when its screen came back broken (issue 709). */
function redrawEntry(shown: TerminalSession, repository: Repository, worktree: string): PaletteEntry {
	return actionEntry(inWorktree("terminal", repository), "redraw-terminal", REDRAW_TERMINAL_LABEL,
		`Has the program in ${shown.name} draw its whole screen again, by changing its size for a moment.`, shown.state.kind === "running" ? null : SHOWN_SESSION_ENDED,
		{ kind: "redraw-terminal", session: shown.id, worktree }, REDRAW_KEYWORDS);
}

/** Save terminal recording, for the session on screen, only while the app records (issue 900). It works on an ended session too. */
function saveRecordingEntry(shown: TerminalSession, repository: Repository): PaletteEntry {
	return actionEntry(inWorktree("terminal", repository), "save-recording", SAVE_RECORDING_LABEL,
		`Writes what ${shown.name} printed to a file on this computer. It holds everything the terminal showed.`, null,
		{ kind: "save-recording", session: shown.id }, SAVE_RECORDING_KEYWORDS);
}

/** What choosing a chop's entry does, in one sentence: run it, send it to an agent, or copy it when no agent is saved. */
export function chopHint(chop: Pick<ChopEntry, "name" | "title">, action: ChopAction, path: string): string {
	const what = chop.title === "" ? chop.name : chop.title.replace(/\.$/, "");
	if (action === "send") return `${what}. Goes to an agent in ${path}.`;
	if (action !== "run") return `${what}. No agent is saved, so this copies the prompt.`;
	return chop.title === "" ? `Runs ${chop.name} in ${path}.` : `${what}. Runs in ${path}.`;
}

/** A "Run chop" entry for each chop of the selected worktree's repository. */
function chopRunEntries(state: AppState, { repository, worktree }: Selection): PaletteEntry[] {
	// A chop runs in the active worktree only, as the "+" menu's do.
	const place = chopPlace(state);
	const offered = offeredChops(state);
	const chops = offered?.repository === repository.path ? chopEntries(offered.list) : [];
	return chops.map(chop => {
		const action = chopAction(chop.kind, state.preferences.agents.length);
		return actionEntry(inWorktree(chopIcon(chop), repository), `chop:${chop.name}`, runChopLabel(chop.name, action), chopHint(chop, action, worktree.path), chopBlockedReason(action, place),
			{ kind: "chop", repository: repository.path, worktree: worktree.id, chop: chop.name }, [chop.title, "chop", chop.kind]);
	});
}

/** What choosing a sync entry does: open its dialog, or run at once, with the Timber command when it runs one. */
export function syncHint(entry: Pick<SyncMenuEntry, "action" | "label" | "opensDialog" | "command">, name: string): string {
	if (entry.opensDialog) return `Opens ${entry.label} for ${name}, which shows ${SYNC_ACTION_WORDS[entry.action].shows}.`;
	return entry.command !== null
		? `Pushes ${name} now, without asking first. The dialog opens only when Timber refuses or it fails. Runs ${entry.command}`
		: `Pulls into ${name} now, without asking first. The dialog opens only when Git refuses or it fails.`;
}

/** Why a sync entry cannot be chosen now: the worktree is being removed, or it is under way. */
export function syncBlockedReason(removing: boolean, busyReason: string | null): string | null {
	return removing ? BEING_REMOVED_REASON : busyReason;
}

/** The sync actions that apply to the branch, then Rebase unless Pull stands in for it. */
function syncEntries(state: AppState, { repository, worktree }: Selection): PaletteEntry[] {
	const name = worktreeLabel(worktree);
	// A sync action is listed only while it applies to the branch, as on the row and in its menu. A primary
	// checkout whose base is its own upstream lists Pull in place of Rebase, as its More menu does, once.
	const options = syncOptionsOf(state, repository.path, worktree.path);
	const pullInstead = pullInsteadOfRebase(repository, worktree, options);
	const listed = syncMenuEntries(worktree, options).filter(entry => pullInstead === null || entry.action !== "pull");
	const entries = (pullInstead === null ? listed : [pullInstead, ...listed]).map(entry => {
		const words = SYNC_ACTION_WORDS[entry.action];
		const listedEntry = actionEntry(inWorktree(entry.action === "push" || entry.action === "force-push" ? "push" : "fetch", repository), `sync:${entry.action}`, entry.label, syncHint(entry, name),
			syncBlockedReason(isBeingRemoved(state, repository.path, worktree.path), entry.busyReason),
			{ kind: "dialog", request: { kind: "sync-action", action: entry.action, repository: repository.path, worktree: worktree.id } },
			entry === pullInstead ? [...words.keywords, "rebase"] : words.keywords);
		return entry.command === null ? listedEntry : { ...listedEntry, showsCommand: true as const };
	});
	if (pullInstead === null) {
		entries.push(actionEntry(inWorktree("rebase", repository), "rebase", "Rebase", `Opens Rebase for ${name}, which shows the Timber command before it runs.`, worktree.pathExists ? null : REBASE_FOLDER_MISSING,
			{ kind: "dialog", request: { kind: "rebase-worktree", repository: repository.path, worktree: worktree.id } }));
	}
	const merge = mergeEntry(worktree, repository.remotes, isBeingRemoved(state, repository.path, worktree.path), knownTimberStatus(state));
	// A palette entry has no ellipsis, as Rebase's has none.
	entries.push(actionEntry(inWorktree("branch", repository), "merge", merge.label.slice(0, -1), `Opens Merge in for ${name}, which shows the Timber command before it runs.`, merge.reason,
		{ kind: "dialog", request: { kind: "merge-worktree", repository: repository.path, worktree: worktree.id } }, ["merge"]));
	return entries;
}

/** The Open in editor entry's hint, which names the editor's command when one is set. */
export function editorHint(editor: Pick<EditorAction, "command">, name: string): string {
	return editor.command === null ? `Opens ${name} in your editor.` : `Opens ${name} in your editor with ${editor.command}.`;
}

/** Why Open in editor cannot be chosen now, or null when it can. */
export function editorBlockedReason(editor: Pick<EditorAction, "available" | "reason">): string | null {
	return editor.available ? null : editor.reason ?? OPENING_IN_EDITOR;
}

/** Search in files, or with Find and replace on the Search view, which its key opens then. */
function searchFilesEntry(state: AppState, { repository, worktree }: Selection, mac: boolean): PaletteEntry {
	const name = worktreeLabel(worktree);
	const [hint, action]: [string, PaletteAction] = state.preferences.findAndReplace
		? [`Opens the Search view, to find and replace text in the files of ${name}.`, { kind: "search-view" }]
		: [`Opens search in files, to find text in the files of ${name} and open the file at that line.`, { kind: "dialog", request: { kind: "search-files", worktree: worktree.id } }];
	return actionEntry(inWorktree("files", repository), "search-files", SEARCH_FILES_LABEL, hint, quickOpenBlockedReason(state), action, SEARCH_FILES_KEYWORDS, "", shortcutKeys(state.preferences.shortcuts, "search-files", mac));
}

/** Set up with Timber for a worktree not created with Timber, Open in editor, Set tag, Run setup, Done, and Collapse folders while the Files view shows. */
function worktreeToolEntries(state: AppState, { repository, worktree }: Selection, mac: boolean): PaletteEntry[] {
	const name = worktreeLabel(worktree);
	const running = state.operations.some(operation => operation.kind === "open-in-editor" && operation.worktree === worktree.path);
	const editor: EditorAction = describeEditorAction(state.preferences.editor, worktree, running);
	const entries = [
		actionEntry(inWorktree("files", repository), "quick-open", QUICK_OPEN_PALETTE_LABEL, `Opens quick open, to find a file of ${name} by name and open it in a file tab.`, quickOpenBlockedReason(state),
			{ kind: "dialog", request: { kind: "quick-open", worktree: worktree.id } }, QUICK_OPEN_KEYWORDS, "", shortcutKeys(state.preferences.shortcuts, "quick-open", mac)),
		searchFilesEntry(state, { repository, worktree }, mac),
		actionEntry(inWorktree("editor", repository), "editor", OPEN_IN_EDITOR, editorHint(editor, name), editorBlockedReason(editor),
			{ kind: "editor", repository: repository.path, worktree: worktree.path }, ["code"]),
		actionEntry(inWorktree("tag", repository), "set-tag", SET_TAG_LABEL, `Chooses the tag of ${name}. It is ${tagOf(state.preferences.tags, worktreeTagId(state.sidebarTags, repository.path, worktree.path)).name} now.`, null,
			{ kind: "dialog", request: { kind: "set-tag", repository: repository.path, worktree: worktree.id } }, SET_TAG_KEYWORDS),
		actionEntry(inWorktree("done", repository), "done", "Done", `Opens Done for ${name}, which shows the Timber command before it runs.`, worktree.primary ? DONE_PRIMARY_NOTE : null,
			{ kind: "dialog", request: { kind: "done-worktree", repository: repository.path, worktree: worktree.id } }, ["remove", "finish", "delete"]),
	];
	if (setsUp(worktree)) {
		entries.splice(entries.length - 1, 0, actionEntry(inWorktree("terminal", repository), "run-setup", RUN_SETUP_LABEL, runSetupHint(name), isBeingRemoved(state, repository.path, worktree.path) ? BEING_REMOVED_REASON : worktree.pathExists ? null : RUN_SETUP_FOLDER_MISSING,
			{ kind: "dialog", request: { kind: "run-setup", repository: repository.path, worktree: worktree.id } }, ["setup", "hooks", "post_create", "install"]));
	}
	// Only for a worktree not created with Timber (issue 324), first, as in its menu.
	if (notFromTimber(worktree)) {
		entries.unshift(actionEntry(inWorktree("worktree", repository), "adopt-worktree", ADOPT_LABEL, adoptHint(name), isBeingRemoved(state, repository.path, worktree.path) ? BEING_REMOVED_REASON : null,
			{ kind: "dialog", request: { kind: "adopt-worktree", repository: repository.path, worktree: worktree.id } }, ["adopt", "base", "not from timber", "git worktree add"]));
	}
	// Only while the tree it closes shows, as its button.
	if (filesPanelShown(state)) {
		entries.push(actionEntry(inWorktree("collapse", repository), "collapse-folders", COLLAPSE_FOLDERS_LABEL, `Closes every open folder of ${name} in the Files view.`, collapseUnavailable(state),
			{ kind: "collapse-folders", worktree: worktree.id }, COLLAPSE_KEYWORDS));
	}
	return entries;
}

/** What the palette does to containers (issue 1620). `where` names them in the hint, given the worktree's name. */
const CONTAINER_ENTRIES: readonly { id: string; label: string; action: ContainerAction; keywords: readonly string[]; where: (name: string) => string; target: (worktree: PlacedWorktree) => ContainerActionTarget }[] = [
	{ id: "stop-containers", label: "Stop containers", action: "stop", keywords: ["docker", "compose", "down"], where: name => `the running containers of ${name}`, target: ({ path, canonicalPath }) => ({ kind: "worktree", path, canonicalPath }) },
	{ id: "start-containers", label: "Start containers", action: "start", keywords: ["docker", "compose", "up"], where: name => `the stopped containers of ${name}`, target: ({ path, canonicalPath }) => ({ kind: "worktree", path, canonicalPath }) },
	{ id: "remove-stopped-strays", label: "Remove stopped strays", action: "remove", keywords: ["docker", "containers", "not linked to a worktree", "clean up", "prune"], where: () => "the stopped containers not linked to a worktree of any repository", target: () => ({ kind: "unlinked" }) },
];

/** Stop containers, Start containers, and Remove stopped strays. Each opens its dialog, which reads the containers first, so none is off: they are read only while the Containers view shows. */
function containerEntries({ repository, worktree }: Selection): PaletteEntry[] {
	return CONTAINER_ENTRIES.map(({ id, label, action, keywords, where, target }) => actionEntry(inWorktree("containers", repository), id, label, `Lists ${where(worktreeLabel(worktree))} and shows the Docker command before it runs.`, null,
		{ kind: "dialog", request: { kind: "container-action", repository: repository.path, action, target: target(worktree) } }, keywords));
}

/** Whether the repository is being fetched, by the timer or by a fetch someone asked for. */
export function isFetching(state: Pick<AppState, "fetches" | "operations">, repository: string): boolean {
	return state.fetches[repository]?.fetching === true
		|| state.operations.some(operation => operation.kind === "fetch-repository" && operation.repository === repository);
}

/** New worktree, Open existing branch, New arena and Fetch now, for the selected worktree's repository. */
function repositoryActionEntries(state: AppState, { repository }: Selection, mac: boolean): PaletteEntry[] {
	return [
		actionEntry(inRepository("new", repository), "new", "New worktree", `Opens New worktree for ${repository.name}.`, null,
			{ kind: "dialog", request: { kind: "new-worktree", repository: repository.path, mode: "new" } }, ["create", "branch"], "", shortcutKeys(state.preferences.shortcuts, "new-worktree", mac)),
		actionEntry(inRepository("branch", repository), "open", "Open existing branch", `Opens a worktree for a branch ${repository.name} already has.`, null,
			{ kind: "dialog", request: { kind: "new-worktree", repository: repository.path, mode: "existing" } }, ["worktree", "checkout"]),
		actionEntry(inRepository("arena", repository), "arena", NEW_ARENA_LABEL, `Opens New worktree for ${repository.name} on its Arena mode.`, arenasUnavailable(state.arenas[repository.path]),
			{ kind: "dialog", request: { kind: "new-worktree", repository: repository.path, mode: "arena" } }, ["attempts", "agents", "compare"]),
		actionEntry(inRepository("fetch", repository), "fetch", "Fetch now", `Fetches ${repository.name} from its remotes.`, isFetching(state, repository.path) ? FETCHING_NOW : fetchUnavailable(repository), { kind: "fetch", repository: repository.path }, ["pull", "remote"]),
		// Also once the repository is set up or its prompt was dismissed, since the prompt is the wizard's only other way in.
		actionEntry(inRepository("settings", repository), "set-up-timber", SET_UP_TIMBER_LABEL, setUpTimberHint(repository.name), null,
			{ kind: "dialog", request: { kind: "set-up-timber", repository: repository.path } }, SET_UP_TIMBER_KEYWORDS),
	];
}

/** One Clean up merged entry per available repository, whatever is selected: it is about the repository, never one worktree. */
function cleanUpEntries(state: AppState): PaletteEntry[] {
	return state.repositories.filter(repository => repository.available).map(repository => {
		const pullRequests = state.pullRequests[repository.path];
		const merged = mergedCandidates(repository, pullRequests).length;
		return actionEntry(inRepository("clean-up", repository), `clean-up:${repository.path}`, CLEAN_UP_LABEL, `${CLEAN_UP_TITLE}.`, cleanUpUnavailableReason(repository, pullRequests),
			{ kind: "dialog", request: { kind: "clean-up-merged", repository: repository.path } }, ["remove", "merged", "pull request", "done", "worktrees", repository.name],
			merged > 0 ? `${merged} merged` : "");
	});
}

/**
 * One Clean up merged entry per group that one of its repositories, at any
 * depth, can run it in (issue 690), in the order the sidebar shows the
 * groups. A group that cannot is left out, rather than listed with a reason.
 */
function groupCleanUpEntries(state: AppState): PaletteEntry[] {
	const { groups } = state.repositoryGroups;
	return preorder(groups).flatMap(group => {
		const qualified = cleanUpRepositories(itemsInGroup(state.repositories, state.repositoryGroups, group.id), state.pullRequests);
		if (qualified.length === 0) return [];
		const merged = qualified.reduce((total, repository) => total + mergedCandidates(repository, state.pullRequests[repository.path]).length, 0);
		const label = groupLabel(groups, group.id);
		return [actionEntry(inApp("clean-up"), `clean-up-group:${group.id}`, describeGroupCleanUpLabel(label), `${GROUP_CLEAN_UP_TITLE}.`, null,
			{ kind: "dialog", request: { kind: "clean-up-merged-group", group: group.id } }, ["remove", "merged", "pull request", "done", "worktrees", "group", group.name], `${merged} merged`)];
	});
}

/** The actions about every repository, whatever is selected. */
function appEntries(state: AppState, mac: boolean): PaletteEntry[] {
	const waiting = waitingSessions(state).length;
	const finished = finishedSessions(state).length;
	return [
		actionEntry(inApp("next"), "next-waiting", WAITING_LABEL, "Shows the session that has waited longest, then the one that finished first.", waiting + finished === 0 ? NONE_WAITING : null,
			{ kind: "next-waiting" }, ["needs you", "waiting", "done", "finished", "agent", "jump", "attention"], describeToVisit(waiting, finished), shortcutKeys(state.preferences.shortcuts, "next-waiting", mac)),
		...workingEntries(state, mac),
		...chopsAppEntries(state, mac),
		...sidePanelEntries(state, mac),
		hideSnoozedEntry(state, mac),
		actionEntry(inApp("settings"), "settings", "Settings", "Opens Settings.", null, { kind: "dialog", request: { kind: "settings" } }, ["preferences", "options"], "", shortcutKeys(state.preferences.shortcuts, "settings", mac)),
		actionEntry(inApp("settings"), "connect-phone", "Connect a phone", "Shows a code to scan and the steps for an iPhone or an Android phone.", null, { kind: "dialog", request: { kind: "connect-phone" } }, ["pair", "iphone", "android", "qr", "mobile"]),
		actionEntry(inApp("settings"), "connect-computer", "Connect a computer", "Shows a link to open on another computer.", null, { kind: "dialog", request: { kind: "connect-phone", device: "computer" } }, ["pair", "laptop", "desktop", "link"]),
		actionEntry(inApp("add-repository"), "add-repository", "Add repository", "Adds a Git repository's folder to the list.", isRunning(state, "add-repository") ? ADDING_REPOSITORY : null,
			{ kind: "add-repository" }, ["folder", "project"]),
		actionEntry(inApp("search"), "open-review-link", OPEN_REVIEW_LINK_LABEL, "Opens a review link a teammate shared on its worktree's Review tab, after showing where it leads.", null,
			{ kind: "dialog", request: { kind: "open-review-link" } }, ["review", "link", "url", "paste", "timber://"]),
	];
}

/** Switching to each of my computers, and back while one shows (issue 1649). */
function computerEntries(state: AppState): PaletteEntry[] {
	const owner: Owner = { section: "computers", icon: "computer", repository: null };
	const back = state.computer === null ? [] : [actionEntry(owner, "computer-own", SWITCH_BACK_LABEL, SWITCH_BACK_HINT, null, { kind: "computer", computer: null }, ["computer", "switch", "back"])];
	return [
		...back,
		...state.computers.filter(computer => computer.id !== state.computer).map(computer =>
			actionEntry(owner, `computer-${computer.id}`, switchToLabel(computer.name), switchToHint(computer.name), null, { kind: "computer", computer: computer.id }, ["computer", "remote"])),
	];
}

/** Hide or show the snoozed worktrees in the sidebar (issue 848), the filter menu's first entry. */
function hideSnoozedEntry(state: AppState, mac: boolean): PaletteEntry {
	const hidden = state.layout.sidebarFilters.hideSnoozed;
	return actionEntry(inApp("worktree"), "hide-snoozed", hidden ? "Show snoozed worktrees" : "Hide snoozed worktrees",
		hidden ? "Shows the snoozed worktrees in the sidebar again." : "Hides the snoozed worktrees from the sidebar, as its Filters menu does, except the selected one and any with a review you have not seen.", null,
		{ kind: "hide-snoozed" }, ["filter", "sidebar", "sleeping", "snooze"], "", shortcutKeys(state.preferences.shortcuts, "hide-snoozed", mac));
}

/** Show next working agent, and one entry per working agent, in any repository (issue 561). */
function workingEntries(state: AppState, mac: boolean): PaletteEntry[] {
	const agents = workingAgents(state);
	return [
		actionEntry(inApp("next"), "next-working", WORKING_LABEL, "Shows the agent that has worked longest, then the next one.", agents.length === 0 ? NONE_WORKING : null,
			{ kind: "next-working" }, ["working", "agent", "busy", "running", "jump"], describeWorking(agents.length), shortcutKeys(state.preferences.shortcuts, "next-working", mac)),
		...agents.map(agent => goToAgentEntry(agent)),
	];
}

function goToAgentEntry({ session, repository, branch }: WorkingAgent): PaletteEntry {
	// An agent typed into a Terminal chip is named beside the chip's name, so it says, and a search finds, which agent it is (issue 693).
	const typed = typedAgentName(session);
	const running = typed === null ? "," : `, running ${typed},`;
	return actionEntry(inApp("agent"), `go-to-agent:${session.id}`, goToAgentLabel(session.name, typed), `Shows ${session.name}${running} working in ${repository} on ${branch}.`, null,
		{ kind: "show-session", session: session.id }, ["working", "agent", repository, branch, ...(typed === null ? [] : [typed])], describeWorkingWhere(repository, branch));
}

/** Show or hide chops, and Run chop. */
function chopsAppEntries(state: AppState, mac: boolean): PaletteEntry[] {
	// Only while chops are in use, as their button and keys are. A "Run chop: <name>" row has no key of its own.
	if (!chopsEnabled(state)) return [];
	const chopsShown = chopsPanelShown(state);
	return [
		actionEntry(inApp("chops"), "chops", chopsShown ? "Hide chops" : "Show chops", chopsShown ? "Hides the chops panel." : "Shows the chops in the side panel.", null,
			{ kind: "side-panel", view: "chops" }, ["side panel", "saved commands", "prompts"], "", shortcutKeys(state.preferences.shortcuts, "chops-panel", mac)),
		actionEntry(inApp("search"), "run-chop", RUN_CHOP_LABEL, "Opens the chop search, to find a chop and run it.", null,
			{ kind: "dialog", request: { kind: "run-chop" } }, ["search chops", "find", "saved commands", "prompts"], "", runChopShortcut(state, mac)),
	];
}

/** Show or hide the Files, Changes, Bots, Workflows and Containers views of the side panel. */
function sidePanelEntries(state: AppState, mac: boolean): PaletteEntry[] {
	const filesShown = filesPanelShown(state);
	const changesShown = changesPanelShown(state);
	const botsShown = botsPanelShown(state);
	const workflowsShown = workflowsPanelShown(state);
	const containersShown = containersPanelShown(state);
	return [
		actionEntry(inApp("files"), "files", filesShown ? "Hide files" : "Show files", filesShown ? "Hides the Files view of the side panel." : "Shows the selected worktree's files in the side panel.", null,
			{ kind: "side-panel", view: "files" }, ["explorer", "tree", "folders", "side panel"], "", shortcutKeys(state.preferences.shortcuts, "files-panel", mac)),
		actionEntry(inApp("changes"), "changes", changesShown ? "Hide changes" : "Show changes",
			changesShown ? "Hides the Changes view of the side panel." : "Shows the selected worktree's changes and review in the side panel.", null,
			{ kind: "side-panel", view: "changes" }, ["diff", "review", "git status", "side panel", "files changed"], "", shortcutKeys(state.preferences.shortcuts, "changes-panel", mac)),
		actionEntry(inApp("bots"), "bots", botsShown ? "Hide bots" : "Show bots", botsShown ? "Hides the Bots view of the side panel." : "Shows the selected worktree's repository's bots in the side panel.", null,
			{ kind: "side-panel", view: "bots" }, ["bots", "automation", "tracker", "side panel"], "", shortcutKeys(state.preferences.shortcuts, "bots-panel", mac)),
		actionEntry(inApp("workflows"), "workflows", workflowsShown ? "Hide workflows" : "Show workflows",
			workflowsShown ? "Hides the Workflows view of the side panel." : "Shows the selected worktree's repository's workflows in the side panel.", null,
			{ kind: "side-panel", view: "workflows" }, ["workflows", "timber.toml", "setup", "side panel"], "", shortcutKeys(state.preferences.shortcuts, "workflows-panel", mac)),
		actionEntry(inApp("containers"), "containers", containersShown ? "Hide containers" : "Show containers",
			containersShown ? "Hides the Containers view of the side panel." : "Shows the Docker containers of every worktree of the selected worktree's repository, and those in no worktree, in the side panel.", null,
			{ kind: "side-panel", view: "containers" }, ["docker", "compose", "ports", "stray", "side panel"], "", shortcutKeys(state.preferences.shortcuts, "containers-panel", mac)),
		actionEntry(inApp("settings"), "side-panel-side", moveSidePanelLabel(state.preferences.sidePanelSide),
			"Moves the side panel and its strip of buttons to the other side of the window. The same as Settings, Layout, Side panel side.", null,
			{ kind: "side-panel-side", side: otherSide(state.preferences.sidePanelSide) }, ["side panel", "rail", "layout", "left", "right"], ""),
	];
}

/** An entry that matched the query, with where in its label the query's letters fell. */
export interface PaletteMatch {
	entry: PaletteEntry;
	/** Indexes into `entry.label`, for highlighting. Empty when only a keyword matched. */
	positions: readonly number[];
}

export const PALETTE_LIMIT = 50;

/**
 * The entries the query finds, best first, at most `limit`. A match in the
 * label beats one in another keyword. An empty query keeps the order given.
 */
export function matchEntries(entries: readonly PaletteEntry[], query: string, limit = PALETTE_LIMIT): PaletteMatch[] {
	const needle = query.trim().toLowerCase().replace(/\s+/g, "");
	if (needle === "") return entries.slice(0, limit).map(entry => ({ entry, positions: [] }));
	const found: { match: PaletteMatch; score: number; order: number }[] = [];
	entries.forEach((entry, order) => {
		const inLabel = fuzzy(entry.label, needle);
		if (inLabel) {
			found.push({ match: { entry, positions: inLabel.positions }, score: inLabel.score + 1000, order });
			return;
		}
		let best: Fuzzy | null = null;
		for (const keyword of entry.keywords) {
			const hit = keyword === "" ? null : fuzzy(keyword, needle);
			if (hit && (!best || hit.score > best.score)) best = hit;
		}
		if (best) found.push({ match: { entry, positions: [] }, score: best.score, order });
	});
	found.sort((a, b) => b.score - a.score || a.order - b.order);
	return found.slice(0, limit).map(item => item.match);
}

/** The selected worktree and its repository, as the palette names them, or null when none is selected. */
export interface PaletteScope {
	repository: string;
	repositoryName: string;
	worktreeName: string;
}

export function paletteScope(state: AppState): PaletteScope | null {
	const selection = selectedWorktree(state);
	if (!selection) return null;
	return { repository: selection.repository.path, repositoryName: selection.repository.name, worktreeName: worktreeLabel(selection.worktree) };
}

/** The scope chip's tooltip: the full names its row may cut short, and what clicking it does. */
export function describeScopeChip(scope: PaletteScope): string {
	return `${scope.repositoryName} / ${scope.worktreeName}. Search every repository (Backspace)`;
}

/** Entries under one heading. A null heading is a list with no sections, as when typing across every repository. */
export interface PaletteGroup {
	heading: string | null;
	matches: PaletteMatch[];
}

export interface PaletteView {
	groups: PaletteGroup[];
	/** Every listed entry in the order shown, which is the order the arrows move through. */
	options: PaletteMatch[];
	/** The line that names the actions left out because they cannot run now, or null when none was left out. */
	unavailable: string | null;
}

const SECTIONS: readonly PaletteSection[] = ["worktree", "repository", "worktrees", "computers", "app"];

/** At most this many left-out actions are named in the line under the list; more are only counted. */
export const UNAVAILABLE_NAMED = 4;

function sectionHeading(section: PaletteSection, context: PaletteScope | null, scoped: boolean): string {
	switch (section) {
		case "worktree":
			return context ? `In ${context.worktreeName}` : "Worktree";
		case "repository":
			return context ? `In ${context.repositoryName}` : "Repository";
		case "worktrees":
			return scoped && context ? `Worktrees in ${context.repositoryName}` : "Worktrees";
		case "computers":
			return PALETTE_COMPUTERS_HEADING;
		case "app":
			return "App";
	}
}

/** The line for actions left out of an empty search, such as "3 actions are not available here: Done, Open in editor, New arena." */
export function describeUnavailable(labels: readonly string[]): string | null {
	const unique = [...new Set(labels)];
	if (unique.length === 0) return null;
	const count = unique.length === 1 ? "1 action is" : `${unique.length} actions are`;
	const names = unique.length <= UNAVAILABLE_NAMED ? `: ${unique.join(", ")}` : "";
	return `${count} not available here${names}. Type one to see why.`;
}

/**
 * What the palette lists for a query. Scoped to the selected worktree's
 * repository, it lists only that repository's entries and the app's, and
 * once something is typed, other repositories' worktrees that match come
 * after them, never their actions. Unscoped, it lists every repository's.
 *
 * With nothing typed, entries are in sections, and actions that cannot run
 * are left out and named in one line instead. With something typed, they are
 * found like any other entry, and the best match comes first. At most
 * `limit` entries are listed: with nothing typed only the worktrees give
 * way, and with something typed the scoped repository's come first, so
 * other repositories never push them out.
 */
export function paletteView(entries: readonly PaletteEntry[], query: string, context: PaletteScope | null, scoped: boolean, limit = PALETTE_LIMIT): PaletteView {
	const scope = scoped && context ? context.repository : null;
	const inScope = (entry: PaletteEntry) => scope === null || entry.repository === null || entry.repository === scope;
	const typed = query.trim() !== "";
	let groups: PaletteGroup[];
	let unavailable: string | null = null;
	if (!typed) {
		const shown = entries.filter(inScope);
		unavailable = describeUnavailable(shown.filter(entry => entry.disabledReason !== null).map(entry => entry.label));
		const available = shown.filter(entry => entry.disabledReason === null);
		groups = SECTIONS.map(section => ({
			heading: sectionHeading(section, context, scope !== null),
			matches: available.filter(entry => entry.section === section).map(entry => ({ entry, positions: [] })),
		}));
	} else if (scope === null) {
		groups = [{ heading: null, matches: matchEntries(entries, query, Number.POSITIVE_INFINITY) }];
	} else {
		const here = matchEntries(entries.filter(inScope), query, Number.POSITIVE_INFINITY);
		const elsewhere = matchEntries(entries.filter(entry => !inScope(entry) && entry.kind === "worktree"), query, Number.POSITIVE_INFINITY);
		groups = [{ heading: `In ${context!.repositoryName}`, matches: here }, { heading: OTHER_REPOSITORIES, matches: elsewhere }];
	}
	if (!typed) {
		// Only the worktrees are many, so only they give way: the actions and the app's entries always show.
		const fixed = groups.reduce((sum, group, index) => sum + (SECTIONS[index] === "worktrees" ? 0 : group.matches.length), 0);
		groups = groups.map((group, index) => SECTIONS[index] === "worktrees" ? { ...group, matches: group.matches.slice(0, Math.max(0, limit - fixed)) } : group);
	} else {
		let room = limit;
		groups = groups.map(group => {
			const kept = group.matches.slice(0, Math.max(0, room));
			room -= kept.length;
			return { ...group, matches: kept };
		});
	}
	groups = groups.filter(group => group.matches.length > 0);
	return { groups, options: groups.flatMap(group => group.matches), unavailable };
}

/**
 * What a row names at its end so it says what it is for, or null: the
 * repository of a worktree outside the scope, and, with no heading to say
 * it, the worktree or repository an action is for. Unscoped, each
 * repository's Clean up merged names its repository.
 */
export function rowTarget(entry: PaletteEntry, context: PaletteScope | null, scoped: boolean, headed: boolean): string | null {
	if (entry.repository === null) return null;
	if (entry.kind === "worktree") return scoped && entry.repository === context?.repository ? null : entry.repositoryName;
	if (entry.repository !== context?.repository) return entry.repositoryName;
	if (!headed && context) return entry.section === "worktree" ? `${context.worktreeName} in ${context.repositoryName}` : context.repositoryName;
	if (!scoped && entry.action.kind === "dialog" && entry.action.request.kind === "clean-up-merged") return entry.repositoryName;
	return null;
}

/** What the line under the list says for the highlighted entry: why it cannot run, or what it does. */
export function describeHighlighted(entry: PaletteEntry | undefined): string {
	if (!entry) return "";
	return entry.disabledReason ?? entry.hint;
}

/** Where the pointer was, in screen pixels. */
export interface PointerAt {
	x: number;
	y: number;
}

/**
 * Whether a mouse move over the list is the person moving the pointer.
 * After the list scrolls under a pointer that stays still, as when the
 * arrows wrap to the last row, WebKit and Chromium send a move at the same
 * place, which must not take the highlight from the row the keys chose. The
 * first move seen only records where the pointer is.
 */
export function pointerMoved(last: PointerAt | null, next: PointerAt): boolean {
	return last !== null && (last.x !== next.x || last.y !== next.y);
}

/** The entry a key moves to in a list of `count` rows from `index`: the arrows step and wrap, Home and End jump. Null for any other key. */
export function rowAfterKey(count: number, index: number, key: string): number | null {
	if (count === 0) return null;
	switch (key) {
		case "ArrowDown":
			return (index + 1) % count;
		case "ArrowUp":
			return (index + count - 1) % count;
		case "Home":
			return 0;
		case "End":
			return count - 1;
		default:
			return null;
	}
}
