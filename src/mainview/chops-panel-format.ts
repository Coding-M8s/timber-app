import { type ArrangedChop, type ChopArrangement, type ChopRename, NO_CHOP_ARRANGEMENT, arrangeChops, chopArrangementOf, renameInArrangements } from "../shared/chop-order";
import { DEFAULT_SHORTCUTS, type Chord, type ChordKeys, matchesChord, shortcutChord } from "../shared/shortcuts";
import { type ChopKind, type ChopList, type ChopSource, type ListedChop, chopAsks, listedChops } from "../shared/chops";
import { recentChopsOf, renameInRecentChops } from "../shared/recent-chops";
import { runningChopSession } from "../shared/session-chop";
import { type ChopAction, chopButtonLabel } from "./chop-format";
import { type FoundPanelChop, chopMatch, searchChops } from "./chop-search";
import { chopActionNow, promptAgentWords, whyCopied } from "./chop-target";
import { worktreeLabel } from "./format";
import { soundName } from "./notifications-format";
import { NO_WORKTREE_SELECTED, chopBlockedReason, chopPlace } from "./palette";
import { type AppState, canToggleChopsPanel, offeredChops, selectedWorktree, shownChopOrder, shownRecentChops } from "./store/state";

/**
 * Words and keys of the chops panel: the title bar's Chops button, the
 * panel's frame, and the shortcut that shows or hides it. Pure, so they can
 * be tested without a window.
 *
 * Whether any of it is offered is `chopsEnabled` in ./store/state.ts: with
 * "Use chops" off in Settings, there is no button, no panel, and no
 * shortcut, and the saved chops are kept. The rest of the window offers
 * chops through `offeredChops`.
 */

/** The `id` of the panel, which the button and the panel's edge say they control. */
export const CHOPS_PANEL_ID = "chops-panel";
/**
 * What a chop is, in one sentence: the first sentence the panel says while
 * it has no chops.
 */
export const CHOPS_DEFINITION = "Chops are saved commands and agent prompts to run in a worktree.";
export const CHOPS_CLOSE_LABEL = "Hide the chops panel";
export const CHOPS_NEW_LABEL = "New chop";
/** The button of a form or view, which goes back to the list. */
export const CHOPS_BACK_LABEL = "Back to the chops";

/**
 * The shortcut that shows or hides the chops panel. The design mock's
 * Ctrl+Alt+C was a placeholder: on Windows, AltGr reaches the page as
 * Ctrl+Alt, so it would take a character such as the Polish "ć" from
 * anyone typing it, and in a terminal Ctrl+Alt+C is Escape then Ctrl+C to
 * the program. Ctrl+Shift+K keeps the app's own pattern (Ctrl+Shift+P,
 * Ctrl+Shift+J, Ctrl+Shift+S), clashes with none of its keys or the
 * desktops' usual ones, and takes nothing from a terminal program, which
 * cannot tell it from Ctrl+K. It is the default: Settings, Chops can set
 * another (../shared/shortcuts.ts).
 */
export const CHOPS_PANEL_SHORTCUT = "Ctrl+Shift+K";
export const CHOPS_PANEL_SHORTCUT_MAC = "Cmd+Shift+K";

/** Whether a key press is the chord set in Settings, Shortcuts, Ctrl+Shift+K until another is, with Cmd for Ctrl on macOS (`matchesChord`). */
export function isChopsPanelShortcut(event: ChordKeys, mac: boolean, chord: Chord = DEFAULT_SHORTCUTS["chops-panel"]): boolean {
	return matchesChord(event, chord, mac);
}

/**
 * Whether the app takes this key from the page, and from a terminal's
 * program, to show or hide the chops panel: the chord as set in Settings,
 * while the panel can be shown or hidden. With chops off, a dialog open, or
 * Timber not ready, the key goes on to the page and the program as if the
 * app had none.
 */
export function takesChopsPanelKey(event: ChordKeys, state: AppState, mac: boolean): boolean {
	return isChopsPanelShortcut(event, mac, shortcutChord(state.preferences.shortcuts, "chops-panel")) && canToggleChopsPanel(state);
}

/**
 * What the panel says while it has nothing to list: with no worktree
 * selected and no chops read yet, that one should be selected; with one
 * selected, that they are being read; then what a chop is, that there are
 * none, and how to make one.
 */
export function describeChopsPanelEmpty(selected: boolean, listed: number | null): string | null {
	if (listed === null) return selected ? "Reading the chops" : "Select a worktree to see the chops of its repository.";
	if (listed === 0) return `${CHOPS_DEFINITION} None yet. Make one with New chop, or share some with everyone in .timber/chops.json.`;
	return null;
}

const PLURALS: Record<ChopKind, string> = { command: "commands", prompt: "prompts" };

/** The name and tooltip of a kind's button in the search box, with how many chops of its kind there are. */
export function onlyKindLabel(kind: ChopKind, count: number): string {
	return `Only ${PLURALS[kind]} (${count})`;
}

export const CHOPS_SEARCH_LABEL = "Search chops";

/** With at most this many chops the panel shows no search box: the list is quicker to look over. */
export const CHOPS_WITHOUT_SEARCH = 7;
/** With at most this many chops a "New chop" row ends the list. */
export const CHOPS_WITH_NEW_ROW = 3;

/** What the search box says while empty. */
export function searchPlaceholder(total: number): string {
	return `Search ${total} chops`;
}

/** Where a chop comes from, as its card says it. */
export function describeChopFrom(source: ChopSource, repositoryName: string): string {
	switch (source) {
		case "repository-file":
			return "Shared in .timber/chops.json";
		case "personal-repository":
			return `Yours, for ${repositoryName}`;
		case "personal-every":
			return "Yours, for every repository";
	}
}

/** What a chop's card says about one that asks before it runs. */
export const ASKS_FIRST = "Asks before its first run";

/** The sound a chop plays as it starts, as its card says it. */
export function describeChopSound(name: string, playChopSounds: boolean): string {
	return playChopSounds ? name : `${name}. Chop sounds are off in Settings, Chops.`;
}

/** What the list says when no chop, or none of the kind chosen in the search box, matches what is typed in it. */
export function describeNoMatch(kind: ChopKind | null): string {
	return `No ${kind ?? "chop"} matches`;
}

/** The button that makes a chop with the name typed, when none matches it. */
export function newNamedChopLabel(query: string): string {
	return `New chop “${query.trim()}”`;
}

/** The keys the footer shows while searching. */
export const CHOPS_SEARCH_KEYS = [{ keys: "↵", words: "Run" }, { keys: "↑↓", words: "Move" }, { keys: "Esc", words: "Clear" }] as const;
/** What a screen reader hears for Alt+Up and Alt+Down while searching: the results are in the order they match. */
export const CHOPS_NO_MOVE_SEARCHING = "Clear the search to move a chop.";
/** And on a recent chop's row, which is not its place. */
export const CHOPS_NO_MOVE_RECENT = "Recent chops are in the order they ran.";

/** The word of a chop's button while it runs: it goes to its session (issue 1455). */
export const CHOP_SHOW = "Show";
/** What a screen reader hears for the dot of a running chop, and its tooltip. */
export const CHOP_RUNNING = "Running";

/** What a chop's row or tile is called, with that it runs while it does. */
export function withRunning(label: string, running: ChopsPanelRow["running"]): string {
	return running === null ? label : `${label}, ${CHOP_RUNNING.toLowerCase()}`;
}

/** The visible word of a row's button. Its accessible name is `chopButtonLabel`, which names the chop. */
export function chopRunWord(action: ChopAction): string {
	switch (action) {
		case "run":
			return "Run";
		case "send":
			return "Send";
		case "copy":
			return "Copy";
	}
}

export interface ChopsPanelRow extends FoundPanelChop {
	chop: ListedChop;
	action: ChopAction;
	/** The button's visible word, and its accessible name. */
	word: string;
	label: string;
	/** Why it cannot be chosen now, or null. Showing where it runs is never blocked. */
	blocked: string | null;
	/** The session of the selected worktree it runs in now, which its button shows, or null (issue 1455). */
	running: { id: string; name: string } | null;
	/** Why it cannot be run now, also while it runs already, or null. */
	runBlocked: string | null;
}

export interface ChopsPanelModel {
	/** The repository whose chops are listed, by its primary checkout, or null when none are. */
	repository: string | null;
	/** The list read for `repository`, or null. */
	list: ChopList | null;
	/** Why the list could not be read, or null. */
	failure: string | null;
	/** What shows in place of the list while there is nothing to list, or null. */
	empty: string | null;
	/** Whether the selected worktree's repository's chops are being read. */
	reading: boolean;
	/** How many chops of each kind, whatever the search box says, and of both. */
	counts: Record<ChopKind, number>;
	total: number;
	/** Whether there are enough chops for a search box, and in it chops of both kinds for a button for each. */
	searches: boolean;
	kinds: boolean;
	/** The kind and the text the rows are held to: none while the box or its buttons do not show. */
	kind: ChopKind | null;
	query: string;
	/** Whether something is typed, so the rows are results, best first, and not the person's order. */
	searching: boolean;
	/** The repository's order and favorites, as shown now. Empty when no repository's chops are listed. */
	arrangement: ChopArrangement;
	/** Every chop listed, both kinds, favorites first, in the person's order (`arrangeChops`). */
	arranged: ArrangedChop[];
	/** The names of the chops run in the repository, the latest first, also ones no longer listed. */
	recent: readonly string[];
	/** The chops the search box finds, best first (`searchChops`), or with nothing typed every one in the person's order: favorites first. */
	rows: ChopsPanelRow[];
	/** What the list says when `rows` is empty, or null. */
	noMatch: string | null;
	/** Where the next run goes, or why a chop listed cannot run. */
	footer: string;
}

/**
 * The chops the panel lists, as offered: with no worktree selected, the ones
 * last read; with one selected, only its repository's, else none.
 */
export function panelChops<Offered extends { repository: string }>(offered: Offered | null | undefined, selected: string | null): Offered | null | undefined {
	if (selected === null) return offered;
	return offered?.repository === selected ? offered : null;
}

/** Why the list could not be read, or null when it was, or was not read yet. */
export function listFailure(list: ChopList | null): string | null {
	return list !== null && list.outcome !== "listed" ? list.message : null;
}

/** How many chops of each kind. */
function chopCounts(chops: readonly ListedChop[]): Record<ChopKind, number> {
	const counts: Record<ChopKind, number> = { command: 0, prompt: 0 };
	for (const chop of chops) counts[chop.kind] += 1;
	return counts;
}

/** One row of the panel: the chop, its button for what choosing it does now, and why it cannot be chosen. */
function chopsPanelRow(state: AppState, { chop, favorite, match }: FoundPanelChop): ChopsPanelRow {
	const { action } = chopActionNow(state, chop);
	const runBlocked = chopBlockedReason(action, chopPlace(state));
	const session = state.selection === null ? null : runningChopSession(state.terminals, state.selection.worktree, chop);
	const row = { chop, favorite, match, action, runBlocked };
	if (session !== null) return { ...row, word: CHOP_SHOW, label: `${CHOP_SHOW} ${chop.name}`, blocked: null, running: { id: session.id, name: session.name } };
	return { ...row, word: chopRunWord(action), label: chopButtonLabel(chop.name, action), blocked: runBlocked, running: null };
}

/** What the search box offers and holds the rows to: with few chops there is no box, and with one kind no button for it, so neither hides a chop. */
function chopsSearch(counts: Record<ChopKind, number>, kind: ChopKind | null, query: string): Pick<ChopsPanelModel, "total" | "searches" | "kinds" | "kind" | "query" | "searching"> {
	const total = counts.command + counts.prompt;
	const searches = total > CHOPS_WITHOUT_SEARCH;
	const kinds = searches && counts.command > 0 && counts.prompt > 0;
	return { total, searches, kinds, kind: kinds ? kind : null, query: searches ? query : "", searching: searches && query.trim() !== "" };
}

/** The first reason a listed chop cannot run, else where the next one runs. */
function panelFooter(state: AppState, rows: readonly ChopsPanelRow[]): string {
	const blocked = rows.find(row => row.blocked !== null)?.blocked;
	if (blocked !== undefined && blocked !== null) return blocked;
	const selection = selectedWorktree(state);
	return selection === null ? NO_WORKTREE_SELECTED : `Runs in ${worktreeLabel(selection.worktree)}`;
}

/**
 * What the chops panel shows for its search box: the kind chosen there, or
 * null for both, and the text typed. The chops are the selected worktree's
 * repository's; with no worktree selected, the ones last read stay listed,
 * as in the palette, and none can be chosen. Each row runs through the same
 * path as the palette, and is blocked for the same reason
 * (`chopBlockedReason`).
 */
export function chopsPanelModel(state: AppState, kind: ChopKind | null, query: string): ChopsPanelModel {
	const selected = selectedWorktree(state);
	const read = panelChops(offeredChops(state), selected?.repository.path ?? null);
	const list = read?.list ?? null;
	const chops = listedChops(list);
	const failure = listFailure(list);
	const counts = chopCounts(chops);
	const search = chopsSearch(counts, kind, query);
	const repository = read?.repository ?? null;
	const arrangement = repository === null ? NO_CHOP_ARRANGEMENT : listedChopArrangement(state, repository, list);
	const arranged = arrangeChops(chops, arrangement);
	const recent = repository === null ? [] : listedRecentChops(state, repository, list);
	const rows = searchChops(arranged.filter(({ chop }) => ofKind(chop, search.kind)), search.query, recent).map(chop => chopsPanelRow(state, chop));
	return {
		repository,
		list,
		failure,
		empty: failure === null ? describeChopsPanelEmpty(selected !== null, list === null ? null : chops.length) : null,
		reading: selected !== null && list === null,
		counts,
		...search,
		arrangement,
		arranged,
		recent,
		rows,
		noMatch: chops.length > 0 && rows.length === 0 ? describeNoMatch(search.kind) : null,
		footer: panelFooter(state, rows),
	};
}

/** Whether the list shows a chop with this kind chosen and this text typed. */
export function chopListed(chop: Pick<ListedChop, "kind" | "name" | "text" | "description">, search: { kind: ChopKind | null; query: string }): boolean {
	return ofKind(chop, search.kind) && (search.query.trim() === "" || chopMatch(chop, search.query) !== null);
}

/** Whether a chop is of the kind chosen, or none is. */
function ofKind(chop: Pick<ListedChop, "kind">, kind: ChopKind | null): boolean {
	return kind === null || chop.kind === kind;
}

/** What the footer says instead of the search's keys: why the picked result cannot run, or null for the keys. */
export function searchFooterReason(rows: readonly { chop: Pick<ListedChop, "name">; blocked: string | null }[], picked: string | null): string | null {
	return rows.find(row => row.chop.name === picked)?.blocked ?? null;
}

/** One line of a chop's card: what it is about, and what it says. */
export interface ChopCardLine {
	term: string;
	text: string;
	/** A second line under it, or null. */
	note: string | null;
}

/** Where a chop goes when it is chosen now, or why it cannot be. */
function chopGoes(state: AppState, row: ChopsPanelRow): ChopCardLine {
	const term = row.chop.kind === "command" ? "Runs in" : "Goes to";
	const selection = selectedWorktree(state);
	if (row.blocked !== null || selection === null) return { term, text: row.blocked ?? NO_WORKTREE_SELECTED, note: null };
	if (row.running === null && row.action === "copy") return { term, text: `the clipboard: ${whyCopied(chopActionNow(state, row.chop).copied)}`, note: null };
	const what = row.running !== null ? row.running.name : row.chop.kind === "command" ? "a new terminal" : promptAgentWords(state, row.chop);
	return { term, text: `${what}, in ${worktreeLabel(selection.worktree)}`, note: null };
}

/** What a chop's card says under its text: where it goes, where it comes from and whether it asks first, and its sound. */
export function chopCardLines(state: AppState, row: ChopsPanelRow, list: ChopList | null, repositoryName: string): ChopCardLine[] {
	const { chop } = row;
	const lines = [chopGoes(state, row), { term: "From", text: describeChopFrom(chop.source, repositoryName), note: chopAsks(list, chop) ? ASKS_FIRST : null }];
	if (chop.sound !== null) lines.push({ term: "Sound", text: describeChopSound(soundName(chop.sound), state.preferences.playChopSounds), note: null });
	return lines;
}

/** The row an arrow key, Home, or End moves the keyboard to, from the row at `at`, or null for any other key or past the ends. */
export function rowAfterArrow(key: string, at: number, count: number): number | null {
	const next = key === "ArrowDown" ? at + 1 : key === "ArrowUp" ? at - 1 : key === "Home" ? 0 : key === "End" ? count - 1 : at;
	return next === at || next < 0 || next >= count ? null : next;
}

/**
 * Why the panel's "New chop" cannot make one now, or null: changes are
 * blocked (`chopEditBlockedReason`), or no list of a repository is shown,
 * so a new chop would have nowhere to show.
 */
export function chopsNewBlockedReason(model: Pick<ChopsPanelModel, "repository" | "failure" | "reading">, editBlocked: string | null): string | null {
	if (editBlocked !== null) return editBlocked;
	if (model.repository === null) return model.reading ? "The chops are being read." : "Select a worktree to make a chop for its repository.";
	if (model.failure !== null) return "The chops of this repository could not be listed, so a new one would not show. Make it in Settings, Chops.";
	return null;
}

export type ChopRowMenuId = "again" | "favorite" | "edit" | "delete" | "view" | "copy";

/** What a chop's star does, in its menu and on its card. */
export function favoriteChopLabel(favorite: boolean): string {
	return favorite ? "Remove from Favorites" : "Add to Favorites";
}

/** What Copy does with a chop's text, in its menu and on its card, whatever the row's own button does. */
export function copyChopLabel(kind: ChopKind): string {
	return kind === "prompt" ? "Copy prompt" : "Copy command";
}

/** The label of a row's actions button and its menu. */
export function chopRowMenuLabel(name: string): string {
	return `Actions for ${name}`;
}

export interface ChopRowMenuItem {
	id: ChopRowMenuId;
	label: string;
	disabled: boolean;
	note: string | null;
	description: string | null;
	danger?: true;
}

/** The menu's way to run a chop that runs already, or null for one that does not run, or that could only be copied. */
export function runAgainItem({ chop, action, running, runBlocked }: Pick<ChopsPanelRow, "chop" | "action" | "running" | "runBlocked">): ChopRowMenuItem | null {
	if (running === null || action === "copy") return null;
	const description = chop.kind === "command" ? "Start it once more, in another terminal." : "Send it to an agent once more.";
	return { id: "again", label: `${chopRunWord(action)} again`, disabled: runBlocked !== null, note: null, description: runBlocked ?? description };
}

/**
 * The entries of a row's menu: running it once more while it runs, as its
 * button shows its session then, its star and Copy for every chop, Edit and
 * Delete for the person's own, and View for a chop from the repository file,
 * which the app never changes. What changes something is off with the reason
 * while changes are blocked.
 */
export function chopRowMenuItems({ chop, favorite, again = null }: ArrangedChop & { again?: ChopRowMenuItem | null }, editBlocked: string | null): ChopRowMenuItem[] {
	const off = editBlocked !== null;
	const always: ChopRowMenuItem[] = [
		...(again === null ? [] : [again]),
		{ id: "favorite", label: favoriteChopLabel(favorite), disabled: off, note: editBlocked, description: off ? null : "Favorites are at the top of the list." },
		{ id: "copy", label: copyChopLabel(chop.kind), disabled: false, note: null, description: "Put its text on the clipboard." },
	];
	if (chop.source === "repository-file") return [...always, { id: "view", label: "View", disabled: false, note: null, description: "Show it whole. The app never changes .timber/chops.json." }];
	return [
		...always,
		{ id: "edit", label: "Edit", disabled: off, note: null, description: editBlocked ?? "Change it here. Settings shows the same chops." },
		{ id: "delete", label: "Delete", disabled: off, note: null, description: editBlocked ?? "Undo brings it back.", danger: true },
	];
}

export const CHOPS_FAVORITES_HEADING = "Favorites";
export const CHOPS_REST_HEADING = "Other chops";
export const CHOPS_RECENT_HEADING = "Recent";
/** Over the groups. */
export const CHOPS_ALL_HEADING = "All chops";
/** What the drop zone at the top says while a chop is dragged and no favorite shows. */
export const CHOPS_FAVORITES_DROP = "Drop here to add to Favorites";

/** The renames still waiting for the chop list to be read again: the list shown is the one they were saved against. Empty otherwise. */
export function pendingChopRenames(state: Pick<AppState, "chopRenaming">, list: ChopList | null): readonly ChopRename[] {
	const renaming = state.chopRenaming;
	return renaming !== null && renaming.list === list ? renaming.renames : [];
}

/**
 * A repository's order by the names `list` shows: the order on screen,
 * with chops renamed but still listed under their old names
 * (`pendingChopRenames`) found by those names, so a row does not jump
 * until the list is read again.
 */
export function listedChopArrangement(state: Pick<AppState, "chopRenaming" | "chopOrderAim" | "preferences">, repository: string, list: ChopList | null): ChopArrangement {
	const saved = chopArrangementOf(shownChopOrder(state), repository);
	const renames = pendingChopRenames(state, list);
	if (renames.length === 0) return saved;
	return chopArrangementOf(renameInArrangements({ [repository]: saved }, backRenames(renames)), repository);
}

/** The names of the chops run in a repository, by the names `list` shows, as `listedChopArrangement` has them. */
export function listedRecentChops(state: Pick<AppState, "chopRenaming" | "recentChopsAim" | "preferences">, repository: string, list: ChopList | null): readonly string[] {
	const names = { [repository]: recentChopsOf(shownRecentChops(state), repository) };
	return recentChopsOf(renameInRecentChops(names, backRenames(pendingChopRenames(state, list))), repository);
}

/** Each rename the other way, from the name saved to the one still listed. */
const backRenames = (renames: readonly ChopRename[]): ChopRename[] => renames.map(rename => ({ ...rename, from: rename.to, to: rename.from }));

/** How near, in pixels, to the top or bottom of the panel's list a dragged chop scrolls it. */
export const CHOPS_DRAG_SCROLL_EDGE = 32;
/** The most the list scrolls in one frame while a chop is dragged, in pixels. */
export const CHOPS_DRAG_SCROLL_STEP = 12;

/**
 * How far the panel's list scrolls this frame while a chop is dragged with
 * the pointer at `y`: up near its top, down near its bottom, faster the
 * nearer the edge, and also past the edge. The list's box runs from `top`
 * to `bottom`. Zero away from the edges.
 */
export function chopsDragScroll(y: number, top: number, bottom: number): number {
	const edge = Math.min(CHOPS_DRAG_SCROLL_EDGE, (bottom - top) / 2);
	if (edge <= 0) return 0;
	const speed = (depth: number) => Math.ceil(CHOPS_DRAG_SCROLL_STEP * Math.min(1, depth / edge));
	if (y < top + edge) return -speed(top + edge - y);
	if (y > bottom - edge) return speed(y - (bottom - edge));
	return 0;
}
