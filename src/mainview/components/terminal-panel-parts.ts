import { describeStarting } from "../agent-format";
import type { Repository, Worktree } from "../../shared/model";
import type { TerminalSession } from "../../shared/terminal";
import { type ChopEntry, chopEntries, emptyPaneChops } from "../chop-format";
import { listedChopArrangement } from "../chops-panel-format";
import { type AgentLocation, type RepositoryPick, defaultAgent, describeNoDefaultAgent } from "../../shared/agent-lookup";
import type { AgentSetting } from "../../shared/agent";
import type { SavedSession } from "../../shared/saved-sessions";
import { SLEEPING_NOTE, type SleepingSession, asleepNote, describeSleepingChip } from "../../shared/sleeping-sessions";
import { defaultAgentWords } from "../workflows-panel-format";
import { type AppState, offeredChops, repositoryPick } from "../store/state";
import { sessionKeys, withKeys } from "../workspace-keys";
import { describeSessionChip } from "../terminal-format";

/**
 * What the Workspace tab works out from the state for one worktree: which
 * sessions are closing, what is starting, and the chops it offers. Pure, so
 * the tab's choices can be tested without a window.
 */
export interface TerminalPanelLook {
	/** Sessions being closed, never picked to show next. */
	closingIds: string[];
	/** A session is starting in this worktree. */
	starting: boolean;
	/** The agent starting, null for the shell, or undefined when nothing starts. */
	startingAgent: string | null | undefined;
	/** The chops as last read, for whichever repository they are of. */
	offered: AppState["chops"];
	/** This repository's chops, for the "+" menu. */
	chops: ChopEntry[];
	/** The few the empty pane offers, in the chops panel's order, and whether there are more. */
	pane: { chops: ChopEntry[]; more: boolean };
	/** The keys for a new session as set, for this platform, and the agent the agent session's key starts, or null for none. */
	keys: SessionKeys;
}

/** The keys for a new terminal and agent session as set, undefined for one with no key, and the default agent's name, or null for none. */
export interface SessionKeys {
	terminal: string | undefined;
	agent: string | undefined;
	defaultAgent: string | null;
}

export function describeTerminalPanel(state: AppState, repository: Pick<Repository, "path">, worktree: Pick<Worktree, "id">, mac = false): TerminalPanelLook {
	const startingOperation = state.operations.find(operation => operation.kind === "open-terminal" && operation.worktree === worktree.id);
	const offered = offeredChops(state);
	const ownList = offered?.repository === repository.path ? offered.list : null;
	return {
		closingIds: state.operations.flatMap(operation => operation.kind === "close-terminal" ? [operation.session] : []),
		starting: startingOperation !== undefined,
		startingAgent: startingOperation?.kind === "open-terminal" ? startingOperation.agent : undefined,
		offered,
		chops: chopEntries(ownList),
		// The empty pane offers a few, in the chops panel's order: favorites first. The "+" menu keeps them all.
		pane: emptyPaneChops(ownList, listedChopArrangement(state, repository.path, ownList)),
		keys: { ...sessionKeys(state, mac), defaultAgent: defaultAgent(state.preferences.agents, state.agentLocations, repositoryPick(state, repository.path))?.name ?? null },
	};
}

/**
 * The tooltip of "+": why nothing can start, what is starting, or where a
 * new session starts, with the keys that start one without the menu.
 */
export function newSessionTitle(unavailable: string | null, startingAgent: string | null | undefined, worktreePath: string, keys?: SessionKeys): string {
	if (unavailable !== null) return unavailable;
	if (startingAgent !== undefined) return describeStarting(startingAgent);
	const named = [
		keys?.terminal === undefined ? null : `${keys.terminal} for a terminal`,
		keys?.agent === undefined || keys.defaultAgent === null ? null : `${keys.agent} for ${keys.defaultAgent}`,
	].filter(part => part !== null);
	return named.length === 0 ? `New session in ${worktreePath}` : `New session in ${worktreePath} (${named.join(", ")})`;
}

/** The tooltip of the empty pane's button that starts the shell, or an agent: where, with the key that does the same. */
export function startButtonTitle(text: string, agent: string | null, keys: SessionKeys): string {
	if (agent === null) return withKeys(text, keys.terminal);
	return agent === keys.defaultAgent ? withKeys(text, keys.agent) : text;
}

/** A chip's classes: chosen, running or exited, unseen, and closing. */
export function chipClassName({ selected, running, unseen, closing }: { selected: boolean; running: boolean; unseen: boolean; closing: boolean }): string {
	return ["session-chip", selected ? "selected" : "", running ? "running" : "exited", unseen ? "unseen" : "", closing ? "closing" : ""].filter(Boolean).join(" ");
}

/** What a chip's description says, ending in "Closing" while it closes. */
export function chipDescription(session: TerminalSession, unseen: boolean, seen: boolean, closing: boolean): string {
	return closing ? `${describeSessionChip(session, unseen, seen)}. Closing` : describeSessionChip(session, unseen, seen);
}

/** A chip tab's tooltip, none while its menu is open: it would cover the menu. */
export function chipTabTitle(description: string, menuOpen: boolean): string | undefined {
	return menuOpen ? undefined : `${description}. Double-click or F2 renames, Delete closes, a right-click inserts a chop.`;
}

/** Where the keyboard is while the last session may have gone: the focused element, the page's body, and the panel. */
export interface PanelKeyboard {
	active: Element | null;
	body: Element;
	panel: Pick<Element, "contains"> | null;
}

/**
 * Whether the keyboard goes to the button that starts a session: the last
 * session of the worktree went, and the keyboard was in the panel or nowhere.
 */
export function refocusesNewSession(before: { worktree: string; had: boolean }, now: { worktree: string; sessionCount: number }, keyboard: PanelKeyboard): boolean {
	// Only the sessions of this worktree going counts, not a switch to a worktree with none.
	if (before.worktree !== now.worktree || !before.had || now.sessionCount > 0) return false;
	const { active, body, panel } = keyboard;
	return active === null || active === body || panel?.contains(active) === true;
}

/**
 * Whether nothing has the keyboard, so a terminal drawn now may take it: it
 * is nowhere, on the page's body, or on the "+" button (`addId`) that just
 * started a session.
 */
export function keyboardIsFree(active: { readonly id: string } | null, body: unknown, addId: string): boolean {
	return active === null || active === body || active.id === addId;
}

/**
 * What a key in the "+" menu's "Run a command" form does, on its field or on
 * Run: "close" puts the menu away, "leave" does too and lets the key move on
 * from "+", and "entries" goes to the menu's first entry. Null for a key the
 * field or the button takes itself.
 */
export function runCommandKey(key: string, shiftKey: boolean, onField: boolean): "close" | "leave" | "entries" | null {
	if (key === "Escape") return "close";
	if (key === "ArrowDown") return "entries";
	if (key !== "Tab") return null;
	if (onField) return shiftKey ? "leave" : null;
	return shiftKey ? null : "entries";
}

/** Whether leaving a chip's name field renames the session: it was saved, with a name that is not empty and not the one it has. */
export function savesRename(save: boolean, draft: string, name: string): boolean {
	return save && draft.trim() !== "" && draft !== name;
}

/** The widest and tallest the "+" menu gets, in pixels, as in the styles: 440px, and no more than 80% of the window. */
const SESSION_MENU_WIDTH = 440;
const SESSION_MENU_WINDOW_SHARE = 0.8;
const SESSION_MENU_HEIGHT = 360;
/** Below "+" is enough when it leaves the menu this much height. */
const SESSION_MENU_ROOM = 200;
/** Kept between the menu and "+", and between the menu and the window's edges. */
const SESSION_MENU_SPACE = 4;
const SESSION_MENU_MARGIN = 8;

/**
 * Where the "+" menu opens on the window. Below "+", or above it when the
 * window leaves more room there and too little below. From the left edge of
 * "+", or hanging to its left when the widest menu would pass the window's
 * right edge, or else as near "+" as the window's edges allow. Never taller
 * than the room it has, so it scrolls instead.
 */
export interface SessionMenuPlace {
	top?: number;
	bottom?: number;
	left?: number;
	right?: number;
	maxHeight: number;
}

export function sessionMenuPlace(button: { top: number; bottom: number; left: number; right: number }, window: { width: number; height: number }): SessionMenuPlace {
	const below = window.height - button.bottom - SESSION_MENU_SPACE - SESSION_MENU_MARGIN;
	const above = button.top - SESSION_MENU_SPACE - SESSION_MENU_MARGIN;
	const up = below < SESSION_MENU_ROOM && above > below;
	const vertical = up ? { bottom: window.height - button.top + SESSION_MENU_SPACE } : { top: button.bottom + SESSION_MENU_SPACE };
	const widest = Math.min(SESSION_MENU_WIDTH, window.width * SESSION_MENU_WINDOW_SHARE);
	const horizontal =
		button.left + widest <= window.width - SESSION_MENU_MARGIN ? { left: button.left }
		: button.right - widest >= SESSION_MENU_MARGIN ? { right: window.width - button.right }
		: { left: Math.max(SESSION_MENU_MARGIN, window.width - SESSION_MENU_MARGIN - widest) };
	return { ...vertical, ...horizontal, maxHeight: Math.max(0, Math.min(SESSION_MENU_HEIGHT, up ? above : below)) };
}

/**
 * Whether an event may have moved "+", so its menu, placed where "+" was,
 * closes: the window changed size, or something that holds "+" scrolled.
 * Another scroll, such as a terminal's output or the menu's own list, does not move it.
 */
export function sessionMenuMoved(type: string, scrolled: { contains(node: Node): boolean } | null, button: Node | null): boolean {
	if (type !== "scroll") return true;
	return scrolled !== null && button !== null && scrolled.contains(button);
}

/**
 * What Start fresh does in place of a sleeping session that did not start or cannot (issue 1221): for an agent the
 * repository's default agent, off with the reason when there is none, and else a new shell. `unavailable` is why the
 * panel starts nothing.
 */
export function describeFreshStart(saved: SavedSession, agents: readonly AgentSetting[], locations: readonly AgentLocation[] | null, pick: RepositoryPick, unavailable: string | null): { agent: string | null; off: boolean; title: string } {
	if (saved.kind !== "agent") return { agent: null, off: unavailable !== null, title: unavailable ?? "Start a new shell here" };
	const words = defaultAgentWords(agents, locations, pick);
	if (words !== null && "name" in words) return { agent: words.name, off: unavailable !== null, title: unavailable ?? `Start a new ${words.name} session here` };
	return { agent: null, off: true, title: words?.reason ?? describeNoDefaultAgent("not-known") };
}

/**
 * A sleeping chip's title and note. Once read that its conversation is gone, they are the words for what starts in its
 * place (issue 1221), never that it comes back in it.
 */
export function describeSleeping(chip: { saved: SavedSession; path: string }, stays: boolean, read: SleepingSession | undefined): { title: string; note: string; lost: boolean } {
	if (read?.lost) return { title: read.what, note: read.note, lost: true };
	return { title: describeSleepingChip(chip.saved, chip.path), note: stays ? asleepNote(chip.saved) : SLEEPING_NOTE, lost: false };
}
