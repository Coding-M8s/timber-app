import { NEW_ARENA_LABEL, arenasUnavailable } from "./arena-format";
import { type ChopAction, chopAction, chopEntries, runChopLabel } from "./chop-format";
import { type EditorAction, OPEN_IN_EDITOR, describeEditorAction } from "./editor-format";
import { CLEAN_UP_LABEL, CLEAN_UP_TITLE, cleanUpUnavailableReason, mergedCandidates } from "./clean-up-format";
import { BEING_REMOVED_REASON, DONE_PRIMARY_NOTE } from "./done-format";
import { fetchUnavailable } from "./fetch-format";
import { COLLAPSE_FOLDERS_LABEL, collapseUnavailable } from "./files-panel-format";
import { worktreeLabel } from "./format";
import { tagOf, worktreeTagId } from "../shared/worktree-tags";
import { REBASE_FOLDER_MISSING } from "./rebase-format";
import { RUN_CHOP_LABEL, runChopShortcut } from "./run-chop-format";
import { DEFAULT_SHORTCUTS, type Chord, type ChordKeys, describeChord, isShortcut, matchesChord, shortcutKeys } from "../shared/shortcuts";
import type { Repository } from "../shared/model";
import { type AppState, type DialogRequest, botsPanelShown, changesPanelShown, chopsEnabled, chopsPanelShown, filesPanelShown, isBeingRemoved, syncOptionsOf, isRunning, offeredChops, finishedSessions, selectedWorktree, sessionsOf, waitingSessions } from "./store/state";
import type { SidePanelView } from "../shared/layout";
import { type RowSessionMark, describeRowSessions } from "./terminal-format";
import { NONE_WAITING, WAITING_LABEL, describeToVisit } from "./waiting";
import { PULLING_REASON, SYNC_ACTION_WORDS, pullInsteadOfRebase, syncMenuEntries } from "./sync-action-format";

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
	| { kind: "select"; worktree: string }
	| { kind: "dialog"; request: DialogRequest }
	| { kind: "fetch"; repository: string }
	| { kind: "add-repository" }
	/** Show the next session that needs the person or is done, as the title bar item does. */
	| { kind: "next-waiting" }
	| { kind: "editor"; repository: string; worktree: string }
	/** Start the shell, or the agent named, in a worktree: `worktree` is its identity, `path` its registered path. */
	| { kind: "terminal"; repository: string; worktree: string; path: string; agent: string | null }
	/** Run a command chop of the repository in a worktree: `worktree` is its identity. */
	| { kind: "chop"; repository: string; worktree: string; chop: string }
	/** Show, switch to, or hide this view of the side panel, as its title bar button does. */
	| { kind: "side-panel"; view: SidePanelView }
	/** Close every folder in the file explorer of a worktree, by its identity. */
	| { kind: "collapse-folders"; worktree: string };

/**
 * Where an entry is listed: actions for the selected worktree, actions for a
 * repository, the worktrees to switch to, and actions about the whole app.
 */
export type PaletteSection = "worktree" | "repository" | "worktrees" | "app";

/** The picture beside an entry's label. */
export type PaletteIcon =
	| "terminal" | "agent" | "rebase" | "done" | "editor" | "new" | "branch" | "arena" | "fetch" | "push" | "clean-up"
	| "worktree" | "next" | "settings" | "add-repository" | "changes" | "files" | "chops" | "bots" | "search" | "collapse" | "tag";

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
export const FOLDER_MISSING_FOR_SESSION = "The worktree's folder is missing, so a terminal cannot start there.";
const COLLAPSE_KEYWORDS: readonly string[] = ["close folders", "files", "explorer", "tree"];
export const OTHER_REPOSITORIES = "Other repositories";
export const NOTHING_MATCHES = "Nothing matches.";

/** The selected worktree as a chop sees it: whether its folder is there, a session is starting there, or Timber is removing it. */
export interface ChopPlace {
	pathExists: boolean;
	starting: boolean;
	removing: boolean;
}

/** Where a chop would run now: the selected worktree, or null with none selected. */
export function chopPlace(state: AppState): ChopPlace | null {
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
export function chopBlockedReason(action: ChopAction, place: ChopPlace | null): string | null {
	if (place === null) return NO_WORKTREE_SELECTED;
	if (action === "copy") return null;
	if (!place.pathExists) return FOLDER_MISSING_FOR_SESSION;
	if (action === "run" && place.starting) return STARTING_SESSION;
	return place.removing ? BEING_REMOVED_REASON : null;
}

/** The shortcut that opens the palette until another is set in Settings, Shortcuts. */
export const PALETTE_SHORTCUT = "Ctrl+Shift+P";
export const PALETTE_SHORTCUT_MAC = "Cmd+Shift+P";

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
			const sessions = describeRowSessions(sessionsOf(state, worktree.id), state.seenStatuses);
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

function actionEntries(state: AppState, mac: boolean): PaletteEntry[] {
	const selection = selectedWorktree(state);
	const entries: PaletteEntry[] = [];
	const add = (owner: Owner, id: string, label: string, hint: string, disabledReason: string | null, action: PaletteAction, keywords: readonly string[] = [], detail = "", shortcut?: string) =>
		entries.push({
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
		});
	const inWorktree = (icon: PaletteIcon): Owner => ({ section: "worktree", icon, repository: selection?.repository ?? null });
	const inRepository = (icon: PaletteIcon, repository: Repository | null = selection?.repository ?? null): Owner => ({ section: "repository", icon, repository });
	const inApp = (icon: PaletteIcon): Owner => ({ section: "app", icon, repository: null });

	if (!selection) {
		const none = NO_WORKTREE_SELECTED;
		// Without a selection none of these can run, so they share a placeholder action that is never taken.
		const idle: PaletteAction = { kind: "dialog", request: { kind: "settings" } };
		add(inWorktree("terminal"), "terminal", "Open terminal", "", none, idle, ["shell", "session"]);
		for (const agent of state.preferences.agents) add(inWorktree("agent"), `agent:${agent.name}`, `Start ${agent.name}`, "", none, idle, ["agent", "session"]);
		add(inWorktree("rebase"), "rebase", "Rebase", "", none, idle);
		add(inWorktree("editor"), "editor", OPEN_IN_EDITOR, "", none, idle, ["code"]);
		add(inWorktree("tag"), "set-tag", SET_TAG_LABEL, "", none, idle, SET_TAG_KEYWORDS);
		add(inWorktree("done"), "done", "Done", "", none, idle, ["remove", "finish", "delete"]);
		if (filesPanelShown(state)) add(inWorktree("collapse"), "collapse-folders", COLLAPSE_FOLDERS_LABEL, "", none, idle, COLLAPSE_KEYWORDS);
		// The chops last read stay listed, so they can be found and say why they cannot run.
		for (const chop of chopEntries(offeredChops(state)?.list)) {
			add(inWorktree(chop.kind === "prompt" ? "agent" : "terminal"), `chop:${chop.name}`, runChopLabel(chop.name, chopAction(chop.kind, state.preferences.agents.length)), "", none, idle, [chop.title, "chop", chop.kind]);
		}
		add(inRepository("new"), "new", "New worktree", "", none, idle, ["create", "branch"]);
		add(inRepository("branch"), "open", "Open existing branch", "", none, idle, ["worktree", "checkout"]);
		add(inRepository("arena"), "arena", NEW_ARENA_LABEL, "", none, idle, ["attempts", "agents", "compare"]);
		add(inRepository("fetch"), "fetch", "Fetch now", "", none, idle, ["pull", "remote"]);
	} else {
		const { repository, worktree } = selection;
		const name = worktreeLabel(worktree);
		const starting = state.operations.some(operation => operation.kind === "open-terminal" && operation.worktree === worktree.id);
		const sessionReason = !worktree.pathExists ? FOLDER_MISSING_FOR_SESSION : starting ? STARTING_SESSION : null;
		const session = (agent: string | null): PaletteAction => ({ kind: "terminal", repository: repository.path, worktree: worktree.id, path: worktree.path, agent });
		add(inWorktree("terminal"), "terminal", "Open terminal", `Starts a shell in ${worktree.path}.`, sessionReason, session(null), ["shell", "session"]);
		for (const agent of state.preferences.agents) {
			add(inWorktree("agent"), `agent:${agent.name}`, `Start ${agent.name}`, `Starts ${agent.name} in ${worktree.path}.`, sessionReason, session(agent.name), ["agent", "session"]);
		}
		// A chop runs in the active worktree only, as the "+" menu's do.
		const place = chopPlace(state);
		const offered = offeredChops(state);
		const chops = offered?.repository === repository.path ? chopEntries(offered.list) : [];
		for (const chop of chops) {
			const action = chopAction(chop.kind, state.preferences.agents.length);
			const what = chop.title === "" ? chop.name : chop.title.replace(/\.$/, "");
			const hint = action === "run" ? (chop.title === "" ? `Runs ${chop.name} in ${worktree.path}.` : `${what}. Runs in ${worktree.path}.`) : action === "send" ? `${what}. Goes to an agent in ${worktree.path}.` : `${what}. No agent is saved, so this copies the prompt.`;
			add(inWorktree(chop.kind === "prompt" ? "agent" : "terminal"), `chop:${chop.name}`, runChopLabel(chop.name, action), hint, chopBlockedReason(action, place),
				{ kind: "chop", repository: repository.path, worktree: worktree.id, chop: chop.name }, [chop.title, "chop", chop.kind]);
		}
		// A sync action is listed only while it applies to the branch, as on the row and in its menu. A primary
		// checkout whose base is its own upstream lists Pull in place of Rebase, as its More menu does, once.
		const options = syncOptionsOf(state, repository.path, worktree.path);
		const pullInstead = pullInsteadOfRebase(repository, worktree, options);
		const syncEntries = syncMenuEntries(worktree, options).filter(entry => pullInstead === null || entry.action !== "pull");
		for (const entry of pullInstead === null ? syncEntries : [pullInstead, ...syncEntries]) {
			const words = SYNC_ACTION_WORDS[entry.action];
			const hint = entry.opensDialog ? `Opens ${entry.label} for ${name}, which shows ${words.shows}.` : `Pulls into ${name} now, without asking first. The dialog opens only when Git refuses or it fails.`;
			add(inWorktree(entry.action === "push" ? "push" : "fetch"), `sync:${entry.action}`, entry.label, hint,
				isBeingRemoved(state, repository.path, worktree.path) ? BEING_REMOVED_REASON : entry.busy ? PULLING_REASON : null,
				{ kind: "dialog", request: { kind: "sync-action", action: entry.action, repository: repository.path, worktree: worktree.id } },
				entry === pullInstead ? [...words.keywords, "rebase"] : words.keywords);
		}
		if (pullInstead === null) {
			add(inWorktree("rebase"), "rebase", "Rebase", `Opens Rebase for ${name}, which shows the Timber command before it runs.`, worktree.pathExists ? null : REBASE_FOLDER_MISSING,
				{ kind: "dialog", request: { kind: "rebase-worktree", repository: repository.path, worktree: worktree.id } });
		}
		const running = state.operations.some(operation => operation.kind === "open-in-editor" && operation.worktree === worktree.path);
		const editor: EditorAction = describeEditorAction(state.preferences.editor, worktree, running);
		add(inWorktree("editor"), "editor", OPEN_IN_EDITOR, editor.command === null ? `Opens ${name} in your editor.` : `Opens ${name} in your editor with ${editor.command}.`, editor.available ? null : editor.reason ?? OPENING_IN_EDITOR,
			{ kind: "editor", repository: repository.path, worktree: worktree.path }, ["code"]);
		add(inWorktree("tag"), "set-tag", SET_TAG_LABEL, `Chooses the tag of ${name}. It is ${tagOf(state.preferences.tags, worktreeTagId(state.sidebarTags, repository.path, worktree.path)).name} now.`, null,
			{ kind: "dialog", request: { kind: "set-tag", repository: repository.path, worktree: worktree.id } }, SET_TAG_KEYWORDS);
		add(inWorktree("done"), "done", "Done", `Opens Done for ${name}, which shows the Timber command before it runs.`, worktree.primary ? DONE_PRIMARY_NOTE : null,
			{ kind: "dialog", request: { kind: "done-worktree", repository: repository.path, worktree: worktree.id } }, ["remove", "finish", "delete"]);
		// Only while the tree it closes shows, as its button.
		if (filesPanelShown(state)) {
			add(inWorktree("collapse"), "collapse-folders", COLLAPSE_FOLDERS_LABEL, `Closes every open folder of ${name} in the Files view.`, collapseUnavailable(state),
				{ kind: "collapse-folders", worktree: worktree.id }, COLLAPSE_KEYWORDS);
		}
		add(inRepository("new"), "new", "New worktree", `Opens New worktree for ${repository.name}.`, null,
			{ kind: "dialog", request: { kind: "new-worktree", repository: repository.path, mode: "new" } }, ["create", "branch"]);
		add(inRepository("branch"), "open", "Open existing branch", `Opens a worktree for a branch ${repository.name} already has.`, null,
			{ kind: "dialog", request: { kind: "new-worktree", repository: repository.path, mode: "existing" } }, ["worktree", "checkout"]);
		add(inRepository("arena"), "arena", NEW_ARENA_LABEL, `Opens New worktree for ${repository.name} on its Arena mode.`, arenasUnavailable(state.arenas[repository.path]),
			{ kind: "dialog", request: { kind: "new-worktree", repository: repository.path, mode: "arena" } }, ["attempts", "agents", "compare"]);
		const fetching = state.fetches[repository.path]?.fetching === true
			|| state.operations.some(operation => operation.kind === "fetch-repository" && operation.repository === repository.path);
		add(inRepository("fetch"), "fetch", "Fetch now", `Fetches ${repository.name} from its remotes.`, fetching ? FETCHING_NOW : fetchUnavailable(repository), { kind: "fetch", repository: repository.path }, ["pull", "remote"]);
	}
	// One per repository, whatever is selected: it is about the repository, never one worktree.
	for (const repository of state.repositories) {
		if (!repository.available) continue;
		const pullRequests = state.pullRequests[repository.path];
		const merged = mergedCandidates(repository, pullRequests).length;
		add(inRepository("clean-up", repository), `clean-up:${repository.path}`, CLEAN_UP_LABEL, `${CLEAN_UP_TITLE}.`, cleanUpUnavailableReason(repository, pullRequests),
			{ kind: "dialog", request: { kind: "clean-up-merged", repository: repository.path } }, ["remove", "merged", "pull request", "done", "worktrees", repository.name],
			merged > 0 ? `${merged} merged` : "");
	}
	// About every repository, whatever is selected.
	const waiting = waitingSessions(state).length;
	const finished = finishedSessions(state).length;
	add(inApp("next"), "next-waiting", WAITING_LABEL, "Shows the session that has waited longest, then the one that finished first.", waiting + finished === 0 ? NONE_WAITING : null,
		{ kind: "next-waiting" }, ["needs you", "waiting", "done", "finished", "agent", "jump", "attention"], describeToVisit(waiting, finished), shortcutKeys(state.preferences.shortcuts, "next-waiting", mac));
	// Only while chops are in use, as their button and keys are. A "Run chop: <name>" row has no key of its own.
	if (chopsEnabled(state)) {
		const chopsShown = chopsPanelShown(state);
		add(inApp("chops"), "chops", chopsShown ? "Hide chops" : "Show chops", chopsShown ? "Hides the chops panel." : "Shows the chops in the side panel.", null,
			{ kind: "side-panel", view: "chops" }, ["side panel", "saved commands", "prompts"], "", shortcutKeys(state.preferences.shortcuts, "chops-panel", mac));
		add(inApp("search"), "run-chop", RUN_CHOP_LABEL, "Opens the chop search, to find a chop and run it.", null,
			{ kind: "dialog", request: { kind: "run-chop" } }, ["search chops", "find", "saved commands", "prompts"], "", runChopShortcut(state, mac));
	}
	const filesShown = filesPanelShown(state);
	add(inApp("files"), "files", filesShown ? "Hide files" : "Show files", filesShown ? "Hides the Files view of the side panel." : "Shows the selected worktree's files in the side panel.", null,
		{ kind: "side-panel", view: "files" }, ["explorer", "tree", "folders", "side panel"], "", shortcutKeys(state.preferences.shortcuts, "files-panel", mac));
	const changesShown = changesPanelShown(state);
	add(inApp("changes"), "changes", changesShown ? "Hide changes" : "Show changes",
		changesShown ? "Hides the Changes view of the side panel." : "Shows the selected worktree's changes and review in the side panel.", null,
		{ kind: "side-panel", view: "changes" }, ["diff", "review", "git status", "side panel", "files changed"], "", shortcutKeys(state.preferences.shortcuts, "changes-panel", mac));
	const botsShown = botsPanelShown(state);
	add(inApp("bots"), "bots", botsShown ? "Hide bots" : "Show bots", botsShown ? "Hides the Bots view of the side panel." : "Shows the selected worktree's repository's bots in the side panel.", null,
		{ kind: "side-panel", view: "bots" }, ["bots", "automation", "tracker", "side panel"], "");
	add(inApp("settings"), "settings", "Settings", "Opens Settings.", null, { kind: "dialog", request: { kind: "settings" } }, ["preferences", "options"]);
	add(inApp("add-repository"), "add-repository", "Add repository", "Adds a Git repository's folder to the list.", isRunning(state, "add-repository") ? ADDING_REPOSITORY : null,
		{ kind: "add-repository" }, ["folder", "project"]);
	return entries;
}

/** An entry that matched the query, with where in its label the query's letters fell. */
export interface PaletteMatch {
	entry: PaletteEntry;
	/** Indexes into `entry.label`, for highlighting. Empty when only a keyword matched. */
	positions: readonly number[];
}

export const PALETTE_LIMIT = 50;

export interface Fuzzy {
	score: number;
	positions: number[];
}

const isWordStart = (text: string, index: number) => index === 0 || !/[a-z0-9]/i.test(text[index - 1]!);

/**
 * A case-insensitive subsequence match of `query` in `text`, or null. A run
 * of the query as one piece scores best, then letters that begin words, then
 * letters that follow each other. A shorter text beats a longer one.
 * `query` is lower case. The chop search uses it too.
 */
export function fuzzy(text: string, query: string): Fuzzy | null {
	const haystack = text.toLowerCase();
	const whole = haystack.indexOf(query);
	if (whole >= 0) {
		const positions = Array.from({ length: query.length }, (_, offset) => whole + offset);
		const bonus = (whole === 0 ? 40 : isWordStart(text, whole) ? 25 : 0) + (query.length === text.length ? 20 : 0);
		return { score: 100 + query.length * 3 + bonus - text.length * 0.1, positions };
	}
	const positions: number[] = [];
	let score = 0;
	let from = 0;
	for (const char of query) {
		const found = haystack.indexOf(char, from);
		if (found < 0) return null;
		score += 1 + (isWordStart(text, found) ? 8 : 0) + (positions.length > 0 && found === positions[positions.length - 1]! + 1 ? 5 : 0);
		positions.push(found);
		from = found + 1;
	}
	if (positions[0] === 0) score += 10;
	return { score: score - text.length * 0.1, positions };
}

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

const SECTIONS: readonly PaletteSection[] = ["worktree", "repository", "worktrees", "app"];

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
