import { sleepMenuItem } from "../sleep-format";
import { Fragment, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { type SessionMenuChoice, type SessionMenuItem, describeSessionProblemTitle, menuIndexAfterKey, sessionMenuChoice, sessionMenuItems } from "../agent-format";
import type { Repository, Worktree } from "../../shared/model";
import { SESSION_NAME_LIMIT, type TerminalSession } from "../../shared/terminal";
import { childBadge, hasStatusMark, shownStatus } from "../../shared/session-status";
import { ChildBadge, ChildTasks } from "./ChildTasks";
import { chopRuns } from "../../shared/session-chop";
import { AgentIcon } from "./AgentIcon";
import { ChopRunningDot } from "./ChopIcons";
import { isSeen } from "../seen-status";
import { StatusGlyph } from "./StatusGlyph";
import { TerminalFindBar } from "./TerminalFindBar";
import { RunCommandForm } from "./RunCommandForm";
import { estimateTerminalSize } from "../terminal-look";
import { useAppState, useStore } from "../store/react";
import { DROP_SESSION_ATTRIBUTE, watchPathDrops } from "../path-drop";
import type { AppStore } from "../store/store";
import { type AppState, type Chip, type DocTab, type SavedChip, chipId, chipsOf, chopsEnabled, docById, docId, docsOf, isBeingRemoved, repositoryPick, sessionsOf, shownChip, shownDoc, shownSession, staysAsleep, wakeAwaited } from "../store/state";
import { DocChip, DocPane, closeDoc } from "./DocTabs";
import { type SleepingSession, sleepingChipName } from "../../shared/sleeping-sessions";
import { useSleepingSessions } from "./use-sleeping-sessions";
import { sleepingChipBrand } from "../sleeping-chip";
import { ALL_CHOPS_HINT, ALL_CHOPS_LABEL, type ChopEntry, chopAction, chopButtonLabel, chopTitle, describeSessionChipMenu, sessionChipMenuChop, sessionChipMenuItems } from "../chop-format";
import { type TerminalPanelLook, chipClassName, chipDescription, chipTabTitle, describeTerminalPanel, keyboardIsFree, describeFreshStart, describeSleeping, newSessionTitle, refocusesNewSession, savesRename, sessionMenuMoved, sessionMenuPlace, startButtonTitle, type SessionMenuPlace } from "./terminal-panel-parts";
import { showSidePanel } from "./SidePanel";
import type { ChopList } from "../../shared/chops";
import { WORKTREE_MENU_SHORTCUTS, type WorktreeMenuItemId, opensWorktreeMenu } from "../worktree-menu-format";
import { WorktreeMenu } from "./WorktreeMenu";
import { middleClickCloses, onChipKey } from "./chip-events";
import { BEING_REMOVED_REASON } from "../done-format";
import { isMac } from "../platform";
import { beginDrag } from "../tiling/drag";
import type { Layout } from "../tiling/layout";
import { focusLeaf, isPinned, othersOf, paneOf, splitTab, stripOrder, tabAfterClose, tabClick, togglePin, useTabLayout } from "../tiling/layout-state";
import { tabMenuItems } from "../tiling/menus";
import { Tiling } from "../tiling/tiling";
import { terminalFontReady } from "../terminal-font";
import { dropTerminalFocus, onTerminalFocusWish, takeTerminalFocus, wantTerminalFocus, wantTerminalFocusAfter } from "../terminal-focus";
import {
	chipAfterClose, chipAfterKey, chipBrand, chipCommand, closeTerminalLabel, sessionKindMark, describeTerminalState, sessionChipId, shellName, shortExit, typedAgentName,
} from "../terminal-format";

/** The drawn terminals load with xterm.js, the first time one shows, and stay loaded. */
type Views = typeof import("../terminal-view");
let views: Views | null = null;
let loading: Promise<Views> | null = null;
function loadViews(): Promise<Views> {
	// The font is there before the first terminal opens, because xterm measures its cells with it.
	loading ??= import("../terminal-view").then(module => terminalFontReady().then(() => (views = module)));
	return loading;
}

const SESSION_PANEL_ID = "session-panel";

/** A tab of a worktree's Workspace panes: a session's chip, a sleeping chip, or a file or diff tab (issue 746). */
type WorktreeChip = Chip | { kind: "doc"; doc: DocTab };

/** The id a tab sits in the panes' layout by. */
const panelChipId = (chip: WorktreeChip): string => (chip.kind === "doc" ? docId(chip.doc) : chipId(chip));
const ADD_SESSION_ID = "session-add";

/**
 * Put focus on an element once React drew it. React draws what a key or a
 * click changed before a timer runs; an animation frame would wait for the
 * window to paint, which a hidden window never does.
 */
export const focusSoon = (id: string) => void setTimeout(() => document.getElementById(id)?.focus(), 0);

/** How long a pane's size must rest before the terminal follows it. */
const RESIZE_MILLISECONDS = 50;

export const FOLDER_MISSING_TERMINAL = "The worktree's folder is missing, so a terminal cannot start there.";

/**
 * Lets go of the drawn terminal of every session that is gone. It draws
 * nothing. Drawn terminals outlive their panes, so that a session keeps its
 * screen while another worktree shows.
 */
export function TerminalViewKeeper() {
	const { terminals } = useAppState();
	useEffect(() => {
		views?.keepTerminalViews(new Set(terminals.map(session => session.id)));
	}, [terminals]);
	return null;
}

/** Paste text into a session's drawn terminal and give it the keyboard. Nothing when xterm.js has not loaded, as no terminal shows then. */
function pasteIntoSession(store: AppStore, id: string, text: string): void {
	if (!views || !store.getState().terminals.some(session => session.id === id)) return;
	const view = views.terminalView(store, id);
	view.paste(text);
	view.focus();
}

/** Files and paths dropped on a session's terminal paste at its prompt, and dropped anywhere else do nothing (see ../path-drop.ts). It draws nothing. */
export function TerminalPathDrops() {
	const store = useStore();
	useEffect(() => watchPathDrops(window, (id, text) => pasteIntoSession(store, id, text)), [store]);
	return null;
}

/** Whether this session is its worktree's shown session, which with several panes is the focused pane's. */
function inFocusedPane(store: AppStore, session: TerminalSession): boolean {
	return shownSession(store.getState(), session.worktree)?.id === session.id;
}

/**
 * Whether this session's terminal is the one a wish for its worktree's
 * keyboard is for, and uses it up: the focused pane's. Another pane's
 * terminal leaves the wish to it.
 */
function takesWish(store: AppStore, session: TerminalSession): boolean {
	return inFocusedPane(store, session) && takeTerminalFocus(session.worktree);
}

/** Whether a terminal drawn now takes the keyboard: it was asked for, or nothing else has the keyboard, or neither. */
function keyboardOnShow(store: AppStore, session: TerminalSession): "asked" | "free" | null {
	// Taken even when the keyboard is free, so an old wish does not move it later.
	if (takesWish(store, session)) return "asked";
	return keyboardIsFree(document.activeElement, document.body, ADD_SESSION_ID) ? "free" : null;
}

/** Give a terminal drawn now the keyboard, as `keyboardOnShow` says. */
function focusOnShow(store: AppStore, session: TerminalSession, view: { focus(): void }, container: HTMLElement): void {
	const show = keyboardOnShow(store, session);
	if (show === "asked") focusAsked(session, view, container);
	else if (show === "free") view.focus();
}

/**
 * Give a session's terminal the keyboard it was asked for. A modal dialog
 * that holds it, such as the palette closing after a jump to this agent,
 * keeps it until it closes: then the terminal takes it, not what opened the
 * dialog (../terminal-focus.ts).
 */
function focusAsked(session: TerminalSession, view: { focus(): void }, container: HTMLElement): void {
	view.focus();
	if (container.contains(document.activeElement)) return;
	// The dialog may hold no control with the keyboard, as while an operation runs with its buttons disabled.
	const dialog = document.activeElement?.closest("dialog") ?? document.querySelector("dialog:modal");
	if (dialog) wantTerminalFocusAfter(session.worktree, dialog);
}

/** Tells a session's drawn terminal something once xterm.js has loaded, unless the session closed meanwhile. Returns the function that cancels it. */
function withSessionView(store: AppStore, id: string, act: (view: ReturnType<Views["terminalView"]>) => void): () => void {
	let gone = false;
	void loadViews().then(module => {
		if (!gone && store.getState().terminals.some(candidate => candidate.id === id)) act(module.terminalView(store, id));
	});
	return () => {
		gone = true;
	};
}

/**
 * Where a session's terminal is drawn. It borrows the session's drawn terminal while it shows.
 * `focused`: its pane is the focused one, or the only one; another pane's terminal draws less often (issue 842).
 */
export function TerminalScreen({ session, focused = true }: { session: TerminalSession; focused?: boolean }) {
	const store = useStore();
	const place = useRef<HTMLDivElement>(null);
	const running = session.state.kind === "running";

	useEffect(() => {
		const container = place.current;
		if (!container) return;
		let gone = false;
		let cleanup = () => {};
		void loadViews().then(module => {
			// A session closed while xterm.js loaded must not get a drawn terminal again.
			if (gone || !store.getState().terminals.some(candidate => candidate.id === session.id)) return;
			const view = module.terminalView(store, session.id);
			// The focused pane draws with WebGL first, also when the keyboard stays in the sidebar (../webgl-lender.ts).
			view.attach(container, inFocusedPane(store, session));
			// Only take the keyboard when nothing else has it, such as right after a new session or a switch from inside a terminal,
			// or when it was asked for (./terminal-focus.ts): a click on its chip or its worktree's row, or a session the app started there.
			// Moving through the sidebar by keyboard keeps the keyboard there, and arrows on the chips keep it on the chips.
			focusOnShow(store, session, view, container);
			// Asked for while it shows, such as by a click on the row of the worktree already selected, or on the Workspace tab.
			// With several panes, only the focused pane's terminal answers.
			const stopListening = onTerminalFocusWish(() => {
				if (takesWish(store, session)) focusAsked(session, view, container);
			});
			// Its pane became the focused one without the keyboard moving, as by a click on its tab strip or a chip: it is first in line for WebGL.
			let focused = inFocusedPane(store, session);
			const stopFocusedPane = store.subscribe(() => {
				const now = inFocusedPane(store, session);
				if (now && !focused) view.prefer();
				focused = now;
			});
			// The pane changes size with the window, the sidebar, and the header's notes. A drag would resize on every frame, so wait for it to rest.
			let timer: ReturnType<typeof setTimeout> | undefined;
			const observer = new ResizeObserver(() => {
				clearTimeout(timer);
				timer = setTimeout(() => view.fit(), RESIZE_MILLISECONDS);
			});
			observer.observe(container);
			cleanup = () => {
				stopListening();
				stopFocusedPane();
				clearTimeout(timer);
				observer.disconnect();
				view.detach();
			};
		});
		return () => {
			gone = true;
			cleanup();
		};
	}, [store, session.id]);

	useEffect(() => withSessionView(store, session.id, view => view.setInput(running)), [store, session.id, running]);
	// Also on every mount: the drawn terminal outlives this pane, and may still be paced from a pane it showed in before.
	useEffect(() => withSessionView(store, session.id, view => view.setFocused(focused)), [store, session.id, focused]);

	return (
		<div className="terminal-pane">
			{/* A running session is a place to drop files: their paths paste at its prompt. */}
			<div className="terminal-screen" ref={place} {...{ [DROP_SESSION_ATTRIBUTE]: running ? session.id : undefined }} />
			{/* By session: a split pane draws its next session in this same place, and the bar does not go with it. */}
			<TerminalFindBar key={session.id} session={session} />
		</div>
	);
}

interface SessionProps {
	session: TerminalSession;
	/** Its chip is a rename field right now, so the panel is named by the session instead. */
	renaming: boolean;
}

interface SessionControlsProps {
	session: TerminalSession;
	/** Why it cannot be put to sleep, as last asked, if it cannot (issue 533). */
	sleepRefusal: string | undefined;
	onRename: () => void;
}

/**
 * The shown session's shell, state, Rename, and Close, at the right end of
 * the row of chips, so the terminal below gets the whole height of the pane.
 */
function SessionControls({ session, sleepRefusal, onRename }: SessionControlsProps) {
	const store = useStore();
	const sleep = sleepMenuItem(session, sleepRefusal);
	// Whether it can sleep is asked again whenever another session shows here.
	useEffect(() => {
		if (session.state.kind === "running") void store.checkSleepable([session.id], false);
	}, [store, session.id, session.state.kind]);
	return (
		<div className="session-controls">
			<span className="session-shell" title={session.command}>{shellName(session.shell)}</span>
			<span className="session-state" role="status">{describeTerminalState(session)}</span>
			<ChildTasks session={session} />
			<button
				type="button"
				className="text-button"
				disabled={sleep.disabled}
				title={sleep.disabled ? `${session.name} cannot be put to sleep: ${sleep.note}` : `${sleep.description}${sleep.note === null ? "" : ` ${sleep.note}`}`}
				onClick={() => void store.sleepSession(session.id)}
			>
				Sleep
			</button>
			<button type="button" className="text-button" title={`Rename ${session.name} (F2 on its chip)`} onClick={onRename}>Rename</button>
			<button
				type="button"
				className="icon-button session-close"
				aria-label={closeTerminalLabel(session)}
				title={closeTerminalLabel(session)}
				onClick={() => void store.closeTerminal(session.id)}
			>
				<span aria-hidden="true">×</span>
			</button>
		</div>
	);
}

/** The shown session's terminal, and a note once it ended. It is the panel of its chip. */
function Session({ session, renaming }: SessionProps) {
	const store = useStore();
	const running = session.state.kind === "running";
	return (
		<section
			className={session.kind === "agent" ? "session agent" : "session"}
			role="tabpanel"
			id={SESSION_PANEL_ID}
			aria-labelledby={renaming ? undefined : sessionChipId(session.id)}
			aria-label={renaming ? session.name : undefined}
		>
			<TerminalScreen session={session} />
			{!running && (
				<div className="session-ended">
					<p className="session-ended-text">{describeTerminalState(session)}. What it printed stays above until it is dismissed.</p>
					<button type="button" className="button" onClick={() => void store.closeTerminal(session.id)}>Dismiss</button>
				</div>
			)}
		</section>
	);
}

/** Where a chip's name is typed. Enter and leaving the field save, Escape keeps the name. */
function RenameField({ session, onDone }: { session: TerminalSession; onDone: () => void }) {
	const store = useStore();
	// The name the field opened with: one saved meanwhile, such as from a phone, is not undone by a field left as it was.
	const [opened] = useState(session.name);
	const [draft, setDraft] = useState(opened);
	const field = useRef<HTMLInputElement>(null);
	const finished = useRef(false);
	useEffect(() => {
		field.current?.focus();
		field.current?.select();
	}, []);
	const finish = (save: boolean, backToChip: boolean) => {
		if (finished.current) return;
		finished.current = true;
		if (savesRename(save, draft, opened)) void store.renameTerminal(session.id, draft);
		onDone();
		if (backToChip) focusSoon(sessionChipId(session.id));
	};
	return (
		<input
			ref={field}
			className="session-rename"
			aria-label={`Name of ${session.name}`}
			value={draft}
			maxLength={SESSION_NAME_LIMIT}
			onChange={event => setDraft(event.target.value)}
			// Keys typed here are the field's: none of them may switch or close sessions.
			onKeyDown={event => {
				event.stopPropagation();
				if (event.key === "Enter") {
					event.preventDefault();
					finish(true, true);
				} else if (event.key === "Escape") {
					event.preventDefault();
					finish(false, true);
				}
			}}
			onBlur={() => finish(true, false)}
		/>
	);
}

interface ChipProps {
	session: TerminalSession;
	selected: boolean;
	unseen: boolean;
	/** The person has seen its Done, Error, or crash (see ../seen-status.ts). */
	seen: boolean;
	ids: readonly string[];
	/** The chosen session of the worktree. */
	shownId: string;
	/** It is being closed, which can take up to two seconds. */
	closing: boolean;
	/** Sessions being closed, never picked to show next. */
	closingIds: readonly string[];
	/** The chops of the session's repository as last read, for "Insert chop". */
	chops: ChopList | null;
	/** Why the session cannot be put to sleep, as last asked, if it cannot (issue 533). */
	sleepRefusal: string | undefined;
	onRename: () => void;
}

type MenuAt = { left: number; top: number };

/** A chip's menu: where it was asked to be, or null while it is closed, and how it opens and closes. */
function useChipMenu(session: TerminalSession) {
	const store = useStore();
	// Where its menu was asked to be, or null while it is closed. As for a worktree row, Shift+F10 may be followed by a contextmenu event.
	const [menuAt, setMenuAt] = useState<MenuAt | null>(null);
	const openedByKey = useRef(false);
	const closeMenu = (backToChip: boolean) => {
		openedByKey.current = false;
		setMenuAt(null);
		if (backToChip) document.getElementById(sessionChipId(session.id))?.focus();
	};
	const onContextMenu = (event: MouseEvent<HTMLElement>) => {
		event.preventDefault();
		if (openedByKey.current && menuAt !== null) return;
		if (menuAt === null) void store.checkSleepable([session.id]);
		setMenuAt({ left: event.clientX, top: event.clientY });
	};
	return { menuAt, setMenuAt, openedByKey, closeMenu, onContextMenu };
}

/**
 * Close a chip, running or asleep. Closing the chosen chip shows the one
 * beside it, which takes the focus, or "+" when it was the last one. A
 * sleeping chip shown so stays asleep.
 */
function closeChip(store: AppStore, id: string, ids: readonly string[], look: { shownId: string; closing: boolean; closingIds: readonly string[] }, several = false): void {
	// A file or diff tab closes through the store, which asks first about unsaved edits and picks what shows next.
	const doc = docById(store.getState(), id);
	if (doc !== null) return closeDoc(store, doc);
	const after = afterCloseTarget(ids, id, look, several);
	if (after === null) return;
	if (after.show !== null) store.showSession(after.show, false);
	focusSoon(after.focus !== null ? sessionChipId(after.focus) : ADD_SESSION_ID);
	void store.closeTerminal(id);
}

/** Which chip shows and which takes the focus once `id` closes, or null when it cannot close. */
export function afterCloseTarget(ids: readonly string[], id: string, look: { shownId: string; closing: boolean; closingIds: readonly string[] }, several: boolean): ReturnType<typeof chipAfterClose> {
	const after = chipAfterClose(ids, id, look);
	// With several groups, a closed active tab gives way to the group's most recently used tab. Not while closing several: that tab may be closing too.
	const used = after !== null && !several && after.show !== null ? tabAfterClose(id) : null;
	return used === null ? after : { show: used, focus: used };
}

/** Closes several chips through the same path as one chip's close. None of them is chosen for the next to show. */
function closeChips(store: AppStore, close: readonly string[], ids: readonly string[], look: { shownId: string; closingIds: readonly string[] }): void {
	const closingIds = [...look.closingIds, ...close];
	for (const id of close) closeChip(store, id, ids, { shownId: look.shownId, closing: false, closingIds }, true);
}

/** What a chip does when it is closed, and with the keys on its tab. */
function chipHandlers(store: AppStore, { session, ids, shownId, closing, closingIds, onRename }: ChipProps, { openedByKey, setMenuAt }: ReturnType<typeof useChipMenu>) {
	const close = () => closeChip(store, session.id, ids, { shownId, closing, closingIds });

	const openMenu = (event: KeyboardEvent<HTMLButtonElement>) => {
		void store.checkSleepable([session.id]);
		const box = event.currentTarget.getBoundingClientRect();
		openedByKey.current = true;
		setMenuAt({ left: box.left, top: box.bottom });
	};
	const showChip = (next: string) => {
		store.showSession(next);
		document.getElementById(sessionChipId(next))?.focus();
	};
	const commands = { close, rename: onRename };
	/** What a key on the chip does, if anything: open its menu, move to another chip, or a chip command. */
	const keyAction = (event: KeyboardEvent<HTMLButtonElement>): (() => void) | null => {
		if (opensWorktreeMenu(event)) return () => openMenu(event);
		const next = chipAfterKey(ids, session.id, event.key);
		if (next !== null) return () => showChip(next);
		const command = chipCommand(event.key);
		return command === null ? null : commands[command];
	};

	const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
		const action = keyAction(event);
		if (action === null) return;
		event.preventDefault();
		action();
	};
	return { close, onKeyDown };
}

/** A chip's status mark: an agent's status, or a program's that reported one, else a dot. */
function chipMark(session: TerminalSession, seen: boolean) {
	return hasStatusMark(session)
		// An agent's status, or a program's that reported one, as a shape and a color. The words are in its description.
		? <StatusGlyph status={shownStatus(session)} seen={seen} />
		// The chops panel's dot while a chop's command runs in it (issue 1455).
		: chopRuns(session) ? <ChopRunningDot />
		// A filled dot while it runs, a hollow one once it ended: the shape says it, not only the color.
		: <span className="session-dot" aria-hidden="true" />;
}

/** What kind of session a chip is: its agent's icon, or a mark for an agent or a shell. */
export function chipKind(session: TerminalSession) {
	const brand = chipBrand(session);
	return brand !== null
		? <span className="session-kind branded" aria-hidden="true"><AgentIcon brand={brand} /></span>
		: <span className="session-kind" aria-hidden="true">{sessionKindMark(session.kind)}</span>;
}

/** What a chip's tab shows, and its description for assistive technology. */
function chipTabContent({ session, seen, unseen, descriptionId, description }: { session: TerminalSession; seen: boolean; unseen: boolean; descriptionId: string; description: string }) {
	const exit = shortExit(session.state);
	const badge = childBadge(session);
	const running = typedAgentName(session);
	return (
		<>
			{chipMark(session, seen)}
			{badge !== null && <ChildBadge badge={badge} />}
			{chipKind(session)}
			<span className="session-name">{session.name}</span>
			{isPinned(session.id) && <span className="session-exit" title="Pinned">📌</span>}
			{running !== null && <span className="visually-hidden">, running {running}</span>}
			{session.chop?.kind === "command" && chopRuns(session) && <span className="visually-hidden">, its chop is running</span>}
			{exit !== null && <span className="session-exit" aria-hidden="true">{exit}</span>}
			{unseen && <span className="session-unseen" aria-hidden="true" />}
			<span id={descriptionId} hidden>{description}</span>
		</>
	);
}

/** A chip's tab: chosen or reached by the arrows, it shows its session or hands the keyboard to it. */
function chipTab({ props, menuOpen, descriptionId, description, onKeyDown }: {
	props: ChipProps;
	menuOpen: boolean;
	descriptionId: string;
	description: string;
	onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
	const { session, selected, unseen, seen, closing, onRename } = props;
	return (
		<button
			type="button"
			role="tab"
			id={sessionChipId(session.id)}
			className="session-chip-tab"
			aria-selected={selected}
			aria-controls={selected ? SESSION_PANEL_ID : undefined}
			aria-describedby={descriptionId}
			aria-busy={closing || undefined}
			aria-keyshortcuts={`Delete F2 ${WORKTREE_MENU_SHORTCUTS}`}
			aria-haspopup="menu"
			// Only the chosen chip is a tab stop. The arrows reach the others.
			tabIndex={selected ? 0 : -1}
			// No tooltip while its menu is open: it would cover the menu.
			title={chipTabTitle(description, menuOpen)}
			// A press activates on pointer up, unless it became a drag.
			onPointerDown={event => beginDrag(event, session.id, session.name, () => tabClick(session.id))}
			onClick={event => {
				// The pointer already acted on release; a click from the keyboard (no pointer) acts here.
				if (event.detail !== 0) return;
				tabClick(session.id);
			}}
			onDoubleClick={onRename}
			onKeyDown={onKeyDown}
		>
			{chipTabContent({ session, seen, unseen, descriptionId, description })}
		</button>
	);
}

/** The tab a tiling entry of its menu acts on, by id, and what it needs to close others. */
export interface TilingTabContext {
	id: string;
	ids: readonly string[];
	shownId: string;
	closingIds: readonly string[];
	onRename: () => void;
}

/** What each tiling entry of a chip's menu does, by its name. */
const TILING_TAB_ACTIONS: Record<string, (store: AppStore, c: TilingTabContext) => void> = {
	"split-right": (_store, c) => splitTab(c.id, "right"),
	"split-down": (_store, c) => splitTab(c.id, "bottom"),
	rename: (_store, c) => c.onRename(),
	pin: (_store, c) => togglePin(c.id),
	unpin: (_store, c) => togglePin(c.id),
	// This tab shows first, so no close picks another to show.
	"close-others": (store, c) => {
		const close = othersOf(c.id);
		tabClick(c.id);
		closeChips(store, close, c.ids, { shownId: c.id, closingIds: c.closingIds });
	},
	"close-pane": (store, c) => closeChips(store, paneOf(c.id), c.ids, { shownId: c.shownId, closingIds: c.closingIds }),
};

/** What a tiling entry of a chip's menu does. */
export function chooseTilingTabItem(store: AppStore, name: string, context: TilingTabContext): void {
	TILING_TAB_ACTIONS[name]?.(store, context);
}

/** What a chosen entry of a chip's menu does: sleep, a tiling entry, or inserting a chop into its terminal. */
export function chooseChipMenuItem(store: AppStore, id: WorktreeMenuItemId, { session, selected, ids, shownId, closingIds, onRename }: Pick<ChipProps, "session" | "selected" | "ids" | "shownId" | "closingIds" | "onRename">): void {
	if (id === "sleep") return void store.sleepSession(session.id);
	if (id.startsWith("tiling:")) return chooseTilingTabItem(store, id.slice("tiling:".length), { id: session.id, ids, shownId, closingIds, onRename });
	const chop = sessionChipMenuChop(id);
	if (chop === null) return;
	// The text goes into the terminal, which takes the keyboard so it can be edited at once.
	if (!selected) store.showSession(session.id);
	wantTerminalFocus(session.worktree);
	void store.insertChop(session.id, chop).then(() => views?.terminalView(store, session.id).focus());
}

/** A chip's menu, which inserts a chop into its terminal. */
function chipMenu(store: AppStore, { session, selected, chops, sleepRefusal, ids, shownId, closingIds, onRename }: ChipProps, at: MenuAt, closeMenu: (backToChip: boolean) => void) {
	// The tiling entries follow the usual ones, set apart by a line.
	const usual = [sleepMenuItem(session, sleepRefusal), ...sessionChipMenuItems(session.state.kind === "running", chops)];
	const tiling = tabMenuItems(session.id);
	usual[usual.length - 1] = { ...usual[usual.length - 1]!, separatorAfter: true };
	return (
		<WorktreeMenu
			label={describeSessionChipMenu(session.name)}
			// Sleep first (issue 533), then the chops it can insert.
			items={[...usual, ...tiling]}
			at={at}
			onClose={closeMenu}
			onChoose={id => chooseChipMenuItem(store, id, { session, selected, ids, shownId, closingIds, onRename })}
		/>
	);
}

/**
 * One session's chip: a tab of the sessions tablist. The close control sits
 * beside the tab, not inside it, and is for the pointer; on the keyboard,
 * Delete closes and F2 renames, and the row of chips has both as buttons.
 */
function Chip(props: ChipProps) {
	const { session, selected, unseen, seen, closing } = props;
	const store = useStore();
	const descriptionId = useId();
	const menu = useChipMenu(session);
	const { close, onKeyDown } = chipHandlers(store, props, menu);
	const running = session.state.kind === "running";
	const description = chipDescription(session, unseen, seen, closing);

	return (
		<span
			className={chipClassName({ selected, running, unseen, closing })}
			role="presentation"
			data-chip={session.id} // where a dragged tab lands
			{...middleClickCloses(close)}
			onContextMenu={menu.onContextMenu}
		>
			{chipTab({ props, menuOpen: menu.menuAt !== null, descriptionId, description, onKeyDown })}
			<button type="button" className="session-chip-close" tabIndex={-1} aria-label={closeTerminalLabel(session)} title={closeTerminalLabel(session)} disabled={closing} onClick={close}>
				<span aria-hidden="true">×</span>
			</button>
			{menu.menuAt !== null && chipMenu(store, props, menu.menuAt, menu.closeMenu)}
		</span>
	);
}

/**
 * The chip of a saved session that has not started: its mark, name, and a close control. A click starts it (issue 1221);
 * shown any other way, one put to sleep or snoozed stays asleep.
 */
function SleepingChip({ chip, read, agents, selected, ids, shownId, closingIds }: {
	chip: SavedChip;
	/** What a click starts, once read. */
	read: SleepingSession | undefined;
	agents: AppState["preferences"]["agents"];
	selected: boolean;
	ids: readonly string[];
	shownId: string;
	closingIds: readonly string[];
}) {
	const store = useStore();
	const asleep = staysAsleep(useAppState(), chip);
	const descriptionId = useId();
	const name = sleepingChipName(chip.saved);
	const brand = sleepingChipBrand(chip.saved, agents);
	const { title, note, lost } = describeSleeping(chip, asleep, read);
	const description = [asleep ? "Asleep" : "Not started", title, lost ? note : null, read?.command ? `Runs: ${read.command}` : null]
		.flatMap(part => part === null ? [] : [part.replace(/\.$/, "")]).join(". ");
	const close = () => closeChip(store, chip.id, ids, { shownId, closing: false, closingIds });
	const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => onChipKey(event, store, chip.id, ids, close);
	return (
		<span
			className={`session-chip sleeping${selected ? " selected" : ""}`}
			role="presentation"
			data-chip={chip.id}
			{...middleClickCloses(close)}
		>
			<button
				type="button"
				role="tab"
				id={sessionChipId(chip.id)}
				className="session-chip-tab"
				aria-selected={selected}
				aria-controls={selected ? SESSION_PANEL_ID : undefined}
				aria-describedby={descriptionId}
				aria-keyshortcuts="Delete"
				tabIndex={selected ? 0 : -1}
				title={`${description}. A click starts it. Delete closes.`}
				onPointerDown={event => beginDrag(event, chip.id, name)} // a sleeping tab drags as a running one does; a press without a drag is the click below
				onClick={() => {
					// A click shows it and starts it, asleep or not (issue 1221), and the terminal takes the keyboard once it is there.
					store.showSession(chip.id, false);
					void store.startSavedChip(chip.id);
				}}
				onKeyDown={onKeyDown}
			>
				<span className="session-dot" aria-hidden="true" />
				{brand !== null
					? <span className="session-kind branded" aria-hidden="true"><AgentIcon brand={brand} /></span>
					: <span className="session-kind" aria-hidden="true">{sessionKindMark(chip.saved.kind)}</span>}
				<span className="session-name">{name}</span>
				<span id={descriptionId} hidden>{description}</span>
			</button>
			<button type="button" className="session-chip-close" tabIndex={-1} aria-label={`Close ${name}`} title={`Close ${name}`} onClick={close}>
				<span aria-hidden="true">×</span>
			</button>
		</span>
	);
}

/** The pane of a chip that has not started: what will start, the command it runs, and Start. */
function SleepingPane({ chip, parts }: { chip: SavedChip; parts: PanelParts }) {
	const { worktree } = parts;
	const sleeping = parts.sleeping.get(chip.index);
	const { title, note } = describeSleeping(chip, staysAsleep(parts.state, chip), sleeping);
	return (
		<section className="session sleeping-pane" role="tabpanel" id={SESSION_PANEL_ID} aria-labelledby={sessionChipId(chip.id)}>
			<div className="empty">
				<p className="empty-title">{title}</p>
				<p className="empty-text">{note}</p>
				<SleepingRuns sleeping={sleeping} />
				<SleepingActions chip={chip} parts={parts} cannot={sleeping !== undefined && sleeping.problem !== null} />
				<TerminalProblemNote worktree={worktree} />
			</div>
		</section>
	);
}

/** The command a sleeping chip runs, and why it cannot start, once they are read. */
function SleepingRuns({ sleeping }: { sleeping: SleepingSession | undefined }) {
	if (sleeping === undefined) return null;
	return (
		<>
			{sleeping.command !== null && <code className="sleeping-command">{sleeping.command}</code>}
			{sleeping.problem !== null && <p className="empty-text" role="alert">{sleeping.problem}</p>}
		</>
	);
}

/** Start, and, for one that cannot start or a start in its worktree that failed, Start fresh. */
function SleepingActions({ chip, parts, cannot }: { chip: SavedChip; parts: PanelParts; cannot: boolean }) {
	const store = useStore();
	const { worktree, look: { starting } } = parts;
	const removing = isBeingRemoved(parts.state, chip.repository, chip.path);
	return (
		<div className="empty-actions">
			<button
				type="button"
				className="button"
				disabled={starting || removing || parts.unavailable !== null}
				title={removing ? BEING_REMOVED_REASON : `Start it in ${chip.path}`}
				onClick={() => {
					wantTerminalFocus(worktree.id);
					void store.startSavedChip(chip.id);
				}}
			>
				{starting ? "Starting" : "Start"}
			</button>
			{(cannot || parts.state.terminalProblem?.worktree === worktree.id) && <FreshStart chip={chip} parts={parts} />}
		</div>
	);
}

/** A new session in place of a sleeping one (issue 1221, see `describeFreshStart`). The sleeping one stays. */
function FreshStart({ chip, parts }: { chip: SavedChip; parts: PanelParts }) {
	const { state, look: { starting }, unavailable, agents, start } = parts;
	const fresh = describeFreshStart(chip.saved, agents, state.agentLocations, repositoryPick(state, chip.repository), unavailable);
	return (
		<button type="button" className="button" disabled={starting || fresh.off} title={fresh.title} onClick={() => start(fresh.agent)}>
			Start fresh
		</button>
	);
}

/** Why a session did not start in this worktree, with the command that failed, until dismissed. */
function TerminalProblemNote({ worktree }: { worktree: Worktree }) {
	const store = useStore();
	const state = useAppState();
	const problem = state.terminalProblem?.worktree === worktree.id ? state.terminalProblem : null;
	if (problem === null) return null;
	return (
		<div className="sidebar-error terminal-problem" role="alert">
			<p className="sidebar-error-title">{describeSessionProblemTitle(problem)}</p>
			<p className="sidebar-error-text">{problem.message}</p>
			{problem.command !== null && <pre className="dialog-command" aria-label="Command that failed">{problem.command}</pre>}
			<button type="button" className="text-button" onClick={() => store.dismissTerminalProblem()}>Dismiss</button>
		</div>
	);
}

const SET_UP_AGENTS = "Set up agents";
const SET_UP_MULTIPLEXERS = "Set up multiplexers";

interface SessionMenuProps {
	items: readonly SessionMenuItem[];
	/** The repository's chops, commands and prompts, listed after the agents. */
	chops: readonly ChopEntry[];
	/** How many agents are saved in Settings: a prompt with none is copied instead of sent. */
	agentsSaved: number;
	disabled: boolean;
	title: string;
	onStart: (agent: string | null, multiplexer?: boolean) => void;
	onRunChop: (name: string) => void;
	/** Run a command the person typed in a new session (issue 1472). */
	onRunCommand: (command: string) => void;
	onSetUp: (section?: "multiplexers") => void;
}

/** The "+" menu closes on a press outside it and "+", and when nothing can start. The title bar's working agents menu closes the same way. */
export function useSessionMenuClosing(open: boolean, disabled: boolean, menu: RefObject<HTMLDivElement | null>, button: RefObject<HTMLButtonElement | null>, setOpen: (open: boolean) => void) {
	useEffect(() => {
		if (!open) return;
		const away = (event: PointerEvent) => {
			const target = event.target as Node | null;
			if (target && !menu.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
		};
		document.addEventListener("pointerdown", away);
		return () => document.removeEventListener("pointerdown", away);
	}, [open]);
	useEffect(() => {
		if (disabled) setOpen(false);
	}, [disabled]);
}

/**
 * The "+" menu stays where it opened, so it closes when "+" moves: something
 * that holds "+" scrolls, such as the chips, or the window changes size.
 * Another scroll, such as a terminal's output or the menu's own list, leaves it open.
 */
function useClosesWhenMoved(open: boolean, button: RefObject<HTMLButtonElement | null>, setOpen: (open: boolean) => void) {
	useEffect(() => {
		if (!open) return;
		const moved = (event: Event) => {
			if (sessionMenuMoved(event.type, event.target instanceof Node ? event.target : null, button.current)) setOpen(false);
		};
		document.addEventListener("scroll", moved, true);
		window.addEventListener("resize", moved);
		return () => {
			document.removeEventListener("scroll", moved, true);
			window.removeEventListener("resize", moved);
		};
	}, [open]);
}

/** Do what an entry of the "+" menu was chosen for: start a session, run a chop, or set up the worktree. */
function runSessionMenuChoice(choice: SessionMenuChoice, run: Pick<SessionMenuProps, "onStart" | "onRunChop" | "onSetUp">) {
	if (choice.kind === "start") run.onStart(choice.agent, choice.multiplexer === true);
	else if (choice.kind === "chop") run.onRunChop(choice.name);
	else run.onSetUp(choice.section);
}

/** The position of the focused entry among the `entries` of the "+" menu, or the first when none has the keyboard. */
export function focusedItem(entries: number, itemId: (index: number) => string): number {
	const ids = Array.from({ length: entries }, (_, index) => itemId(index));
	return Math.max(0, ids.indexOf(document.activeElement?.id ?? ""));
}

/** What the "+" menu does: open at an entry, close, run the chosen entry, and follow the keys on "+" and in the menu. */
function sessionMenuHandlers({ props, entries, itemId, runId, button, setOpen, setPlace }: {
	props: SessionMenuProps;
	entries: number;
	itemId: (index: number) => string;
	runId: string;
	button: RefObject<HTMLButtonElement | null>;
	setOpen: (open: boolean) => void;
	setPlace: (place: SessionMenuPlace) => void;
}) {
	const { items, chops, onStart, onRunChop, onRunCommand, onSetUp } = props;
	const show = (index: number) => {
		const box = button.current?.getBoundingClientRect();
		if (box) setPlace(sessionMenuPlace(box, { width: window.innerWidth, height: window.innerHeight }));
		setOpen(true);
		focusSoon(itemId(index));
	};
	const close = (backToButton: boolean) => {
		setOpen(false);
		if (backToButton) button.current?.focus();
	};

	const choose = (index: number) => {
		const choice = sessionMenuChoice(items, index, chops, true);
		close(true);
		if (choice !== null) runSessionMenuChoice(choice, { onStart, onRunChop, onSetUp });
	};

	const runCommand = (command: string) => {
		close(true);
		onRunCommand(command);
	};

	const onButtonKey = (event: KeyboardEvent<HTMLButtonElement>) => {
		if (event.key === "ArrowDown") {
			event.preventDefault();
			show(0);
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			show(entries - 1);
		}
	};

	// The keys that leave the menu.
	const leaveKeys = new Map<string, (event: KeyboardEvent<HTMLDivElement>) => void>([
		["Escape", event => {
			event.preventDefault();
			close(true);
		}],
		// Shift+Tab goes back up to "Run a command". Tab puts the menu away: the focused entry goes with it, so the key moves on from "+".
		["Tab", event => {
			if (event.shiftKey) {
				event.preventDefault();
				document.getElementById(runId)?.focus();
				return;
			}
			button.current?.focus();
			setOpen(false);
		}],
	]);

	const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
		// Keys here are the menu's: none of them may reach the chips or a terminal.
		event.stopPropagation();
		const next = menuIndexAfterKey(entries, focusedItem(entries, itemId), event.key);
		if (next === null) {
			leaveKeys.get(event.key)?.(event);
			return;
		}
		event.preventDefault();
		document.getElementById(itemId(next))?.focus();
	};
	return { show, close, choose, runCommand, onButtonKey, onMenuKey };
}

interface SessionMenuListProps {
	menu: RefObject<HTMLDivElement | null>;
	menuId: string;
	place: SessionMenuPlace;
	items: readonly SessionMenuItem[];
	chops: readonly ChopEntry[];
	agentsSaved: number;
	itemId: (index: number) => string;
	choose: (index: number) => void;
	onMenuKey: (event: KeyboardEvent<HTMLDivElement>) => void;
	fieldId: string;
	runId: string;
	runCommand: (command: string) => void;
	close: (backToButton: boolean) => void;
}

/** The menu's chops, each in a new session named after it, after the agents. */
function sessionMenuChops({ items, chops, agentsSaved, itemId, choose }: SessionMenuListProps) {
	return (
		<div role="group" aria-label="Chops">
			<div className="session-menu-separator" role="separator" />
			<p className="session-menu-heading" aria-hidden="true">Chops</p>
			{chops.map((chop, offset) => {
				const id = itemId(items.length + offset);
				const action = chopAction(chop.kind, agentsSaved);
				return (
					<Fragment key={`chop:${chop.name}`}>
						<button
							type="button"
							role="menuitem"
							id={id}
							className="session-menu-item"
							tabIndex={-1}
							// No tooltip: it would cover the menu. What the chop does is its description.
							aria-describedby={`${id}-description`}
							onClick={() => choose(items.length + offset)}
						>
							<span className="session-kind" aria-hidden="true">{"\u25B8"}</span>
							<span className="session-menu-label">{chop.name}</span>
							{chop.kind === "prompt" && <span className="session-menu-detail">{action === "copy" ? "Copy prompt" : "Prompt"}</span>}
						</button>
						<span id={`${id}-description`} hidden>{chopTitle(chop, action)}</span>
					</Fragment>
				);
			})}
		</div>
	);
}

/** The mark of a "+" menu entry and the class of its detail: a shell's detail is plain words, a command is in a fixed width font. */
export function sessionMenuItemLook(item: Pick<SessionMenuItem, "agent" | "multiplexer">): { mark: string; detailClass: string } {
	const kind = item.agent === null ? "terminal" : item.multiplexer ? "multiplexer" : "agent";
	return { mark: sessionKindMark(kind), detailClass: item.agent === null ? "session-menu-detail" : "session-menu-detail mono" };
}

/** The open "+" menu: "Run a command", then the shell and every agent, the chops, and a way to Settings, Agents. */
function sessionMenuList(props: SessionMenuListProps) {
	const { menu, menuId, place, items, chops, itemId, choose, onMenuKey, fieldId, runId, runCommand, close } = props;
	return (
		<div ref={menu} className="session-menu placed" style={place}>
			<RunCommandForm fieldId={fieldId} runId={runId} onRun={runCommand} onClose={() => close(true)} onToEntries={() => document.getElementById(itemId(0))?.focus()} />
			<div className="session-menu-list" role="menu" id={menuId} aria-label="New session" onKeyDown={onMenuKey}>
				{items.map((item, index) => (
					<button
						key={item.agent ?? ""}
						type="button"
						role="menuitem"
						id={itemId(index)}
						className="session-menu-item"
						tabIndex={-1}
						onClick={() => choose(index)}
					>
						<span className="session-kind" aria-hidden="true">{sessionMenuItemLook(item).mark}</span>
						<span className="session-menu-label">{item.label}</span>
						<span className={sessionMenuItemLook(item).detailClass}>{item.detail}</span>
					</button>
				))}
				{chops.length > 0 && sessionMenuChops(props)}
				<div className="session-menu-separator" role="separator" />
				<button type="button" role="menuitem" id={itemId(items.length + chops.length)} className="session-menu-item" tabIndex={-1} onClick={() => choose(items.length + chops.length)}>
					<span className="session-menu-label">{SET_UP_AGENTS}</span>
				</button>
				<button type="button" role="menuitem" id={itemId(items.length + chops.length + 1)} className="session-menu-item" tabIndex={-1} onClick={() => choose(items.length + chops.length + 1)}>
					<span className="session-menu-label">{SET_UP_MULTIPLEXERS}</span>
				</button>
			</div>
		</div>
	);
}

/**
 * "+" at the end of the chips: "Run a command", for one typed there, above a
 * menu of what can start, the shell and every agent from Settings, each with
 * what it runs, then the repository's command chops by name, each in a new
 * session named after it, then a way to Settings, Agents. It opens with the
 * keyboard on the first entry. The arrows, Home, and End move through the
 * entries and wrap; Shift+Tab goes back to Run and the field. Escape closes
 * it and Tab from an entry or a click elsewhere puts it away. Choosing an
 * entry or running a command gives the keyboard back to "+", so the new
 * session's terminal takes it.
 */
function SessionMenu(props: SessionMenuProps) {
	const { items, chops, agentsSaved, disabled, title } = props;
	const menuId = useId();
	const [open, setOpen] = useState(false);
	// Placed on the window from where "+" is, so the chips' scrolling area never cuts it off.
	const [place, setPlace] = useState<SessionMenuPlace>({ top: 0, left: 0, maxHeight: 0 });
	const button = useRef<HTMLButtonElement>(null);
	const menu = useRef<HTMLDivElement>(null);
	const entries = items.length + chops.length + 2; // "Set up multiplexers" follows "Set up agents"
	const itemId = (index: number) => `${menuId}-item-${index}`;
	const fieldId = `${menuId}-command`;
	const runId = `${menuId}-run`;
	const { show, close, choose, runCommand, onButtonKey, onMenuKey } = sessionMenuHandlers({ props, entries, itemId, runId, button, setOpen, setPlace });
	useSessionMenuClosing(open, disabled, menu, button, setOpen);
	useClosesWhenMoved(open, button, setOpen);

	return (
		<div className="session-menu-anchor">
			<button
				ref={button}
				type="button"
				className="icon-button session-add"
				id={ADD_SESSION_ID}
				aria-label="New session"
				aria-haspopup="menu"
				aria-expanded={open}
				aria-controls={open ? menuId : undefined}
				// No tooltip while its menu is open: it would cover the menu.
				title={open ? undefined : title}
				disabled={disabled}
				onClick={() => (open ? close(false) : show(0))}
				onKeyDown={onButtonKey}
			>
				<span aria-hidden="true">+</span>
			</button>
			{open && sessionMenuList({ menu, menuId, place, items, chops, agentsSaved, itemId, choose, onMenuKey, fieldId, runId, runCommand, close })}
		</div>
	);
}

/** Nothing starts in a folder that is missing, or that Timber is deleting. Why, or null when a session can start. */
function panelUnavailable(state: AppState, repository: Repository, worktree: Worktree): string | null {
	return !worktree.pathExists ? FOLDER_MISSING_TERMINAL : isBeingRemoved(state, repository.path, worktree.path) ? BEING_REMOVED_REASON : null;
}

/** Where the keyboard goes in the Workspace tab as its sessions come and go, and the shown chip stays in view. */
function usePanelFocus(worktreeId: string, sessionCount: number, shown: WorktreeChip | null, starting: boolean, panel: RefObject<HTMLDivElement | null>) {
	// When the last session goes, its controls go with it. Keep the keyboard in the panel, on the button that starts one.
	const hadSessions = useRef({ worktree: worktreeId, had: sessionCount > 0 });
	useEffect(() => {
		const before = hadSessions.current;
		hadSessions.current = { worktree: worktreeId, had: sessionCount > 0 };
		const keyboard = { active: document.activeElement, body: document.body, panel: panel.current };
		if (refocusesNewSession(before, { worktree: worktreeId, sessionCount }, keyboard)) document.getElementById(ADD_SESSION_ID)?.focus();
	}, [worktreeId, sessionCount]);
	// No terminal shows here (none, or a chip that sleeps) and nothing is starting, so no terminal will take the keyboard that was asked for.
	const terminalShown = shown?.kind === "session";
	useEffect(() => {
		if (!terminalShown && !starting) dropTerminalFocus(worktreeId);
	}, [worktreeId, terminalShown, starting]);
	// Past three lines the chips scroll up and down. The shown one stays in view however it was chosen: a click, the keyboard, a shortcut, or the sidebar.
	const shownId = shown === null ? undefined : panelChipId(shown);
	useEffect(() => {
		// The whole chip, its close control too, not only its tab.
		if (shownId !== undefined) document.getElementById(sessionChipId(shownId))?.closest(".session-chip")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
	}, [shownId]);
}

/** What the Workspace tab's pieces need: the worktree, the state worked out for it, and what its buttons do. */
interface PanelParts {
	store: AppStore;
	state: AppState;
	repository: Repository;
	worktree: Worktree;
	panel: RefObject<HTMLDivElement | null>;
	look: TerminalPanelLook;
	unavailable: string | null;
	agents: AppState["preferences"]["agents"];
	multiplexers: AppState["preferences"]["multiplexers"];
	/** The worktree's tab groups. */
	layout: Layout | undefined;
	start: (agent?: string | null, multiplexer?: boolean) => void;
	/** What the sleeping chips would start, by their index (issue 1221). */
	sleeping: ReadonlyMap<number, SleepingSession>;
	setUpAgents: (section?: "multiplexers") => void;
	runChop: (name: string) => void;
	/** Start a shell with this typed command run in it. */
	runCommand: (command: string) => void;
}

/** What the Workspace tab's buttons start: a session of the shell or an agent, Settings, Agents, a chop, or a typed command. */
function panelActions(store: AppStore, repository: Repository, worktree: Worktree, panel: RefObject<HTMLDivElement | null>) {
	// A guess at the pane's size, so the first prompt fits. The pane fits it exactly as soon as it shows.
	const start = (agent: string | null = null, multiplexer = false) =>
		void store.openTerminal({ repository: repository.path, worktree: worktree.path, ...estimateTerminalSize(panel.current), ...(agent === null ? {} : multiplexer ? { multiplexer: agent } : { agent }) });
	const setUpAgents = (section?: "multiplexers") => store.openDialog({ kind: "settings", section: section ?? "agents" });
	const runChop = (name: string) => void store.runChop(repository.path, worktree.id, name, estimateTerminalSize(panel.current));
	const runCommand = (command: string) =>
		void store.openTerminal({ repository: repository.path, worktree: worktree.path, ...estimateTerminalSize(panel.current), command });
	return { start, setUpAgents, runChop, runCommand };
}

/** The empty pane's buttons that start the shell or an agent. */
function emptyStartButtons({ worktree, look: { starting, startingAgent, keys }, unavailable, agents, multiplexers, start }: PanelParts) {
	return (
		<>
			<button type="button" className="button" id={ADD_SESSION_ID} disabled={starting || unavailable !== null} title={unavailable !== null ? unavailable : startButtonTitle(worktree.path, null, keys)} onClick={() => start()}>
				{startingAgent === null ? "Starting" : "Open terminal"}
			</button>
			{sessionMenuItems(agents, multiplexers).slice(1).map(item => (
				<button
					key={item.agent!} // names differ across agents and multiplexers
					type="button"
					className="button quiet"
					disabled={starting || unavailable !== null}
					title={unavailable !== null ? unavailable : startButtonTitle(`Start ${item.label}: ${item.detail}`, item.agent, keys)}
					onClick={() => start(item.agent, item.multiplexer === true)}
				>
					{startingAgent === item.agent ? `Starting ${item.label}` : `Start ${item.label}`}
				</button>
			))}
		</>
	);
}

/** The empty pane's chops, and a way to all of them while the chops panel can show. */
function emptyChopButtons({ store, state, look: { starting, startingAgent, pane }, unavailable, agents, runChop }: PanelParts) {
	return (
		<div className="empty-actions" role="group" aria-label="Chops">
			{pane.chops.map(chop => {
				const action = chopAction(chop.kind, agents.length);
				// Copying needs no session to start, nor the folder.
				const blocked = action === "copy" ? null : unavailable;
				return (
					<button
						key={chop.name}
						type="button"
						className="button quiet"
						disabled={(action !== "copy" && starting) || blocked !== null}
						title={blocked !== null ? blocked : chopTitle(chop, action)}
						onClick={() => runChop(chop.name)}
					>
						{startingAgent === chop.name ? `Starting ${chop.name}` : chopButtonLabel(chop.name, action)}
					</button>
				);
			})}
			{/* Opens a panel and starts nothing, so it is never blocked. Only while the panel can show. */}
			{pane.more && chopsEnabled(state) && (
				<button type="button" className="button quiet" title={ALL_CHOPS_HINT} onClick={() => void showSidePanel(store, "chops")}>
					{ALL_CHOPS_LABEL}
				</button>
			)}
		</div>
	);
}

/** The Workspace tab with no session yet: ways to start one. */
function emptyPanel(parts: PanelParts) {
	const { worktree, panel, look, unavailable, setUpAgents } = parts;
	return (
		<div className="empty" ref={panel}>
			<p className="empty-title">No session here yet</p>
			<p className="empty-text">
				Start your shell or a coding agent in this worktree's folder. It keeps running while you look at other worktrees, until you close it or quit the app.
			</p>
			<div className="empty-actions">
				{emptyStartButtons(parts)}
			</div>
			{look.pane.chops.length > 0 && emptyChopButtons(parts)}
			<button type="button" className="text-button" onClick={() => setUpAgents()}>{SET_UP_AGENTS}</button>
			<button type="button" className="text-button" onClick={() => setUpAgents("multiplexers")}>{SET_UP_MULTIPLEXERS}</button>
			{unavailable !== null && <p className="empty-text">{unavailable}</p>}
			<TerminalProblemNote worktree={worktree} />
		</div>
	);
}

/** The shown chip's pane: a session's terminal, or what a sleeping chip will start. */
function shownParts(parts: PanelParts, chips: WorktreeChip[], shown: WorktreeChip, renaming: string | null, strip: (list: WorktreeChip[], active: string, group: string) => ReactNode, multi: boolean) {
	if (shown.kind === "sleeping" && !multi) return <SleepingPane chip={shown.chip} parts={parts} />;
	const docPane = (doc: DocTab) => <DocPane key={docId(doc)} doc={doc} repository={parts.repository} worktree={parts.worktree} />;
	const single = shown.kind === "session" ? <Session key={shown.session.id} session={shown.session} renaming={renaming === shown.session.id} /> : shown.kind === "doc" ? docPane(shown.doc) : null;
	return (
		<>
			<TerminalProblemNote worktree={parts.worktree} />
			<Tiling
				worktree={parts.worktree.id}
				ids={chips.map(panelChipId)}
				sessions={sessionsOf(parts.state, parts.worktree.id)}
				shownId={panelChipId(shown)}
				single={single}
				start={parts.start}
				screen={(session, focused) => <TerminalScreen session={session} focused={focused} />}
				strip={(tabs, active, group) => strip(tabs.flatMap(id => chips.filter(c => panelChipId(c) === id)), active, group)}
				doc={id => {
					const doc = docById(parts.state, id);
					return doc !== null ? docPane(doc) : null;
				}}
				sleeping={id => {
					const chip = chips.find(c => panelChipId(c) === id);
					return chip?.kind === "sleeping" ? <SleepingPane chip={chip.chip} parts={parts} /> : null;
				}}
			/>
		</>
	);
}

/**
 * A row of chips: their tabs, "+", and the controls of the active one. One for the whole worktree, or, with several
 * groups, one above each pane with that group's chips.
 */
function chipStrip(parts: PanelParts, list: WorktreeChip[], activeId: string, shownId: string, renaming: string | null, setRenaming: (id: string | null) => void, group: string | undefined) {
	const { state, worktree, look: { closingIds, starting, startingAgent, offered, chops, keys }, unavailable, agents, multiplexers, start, setUpAgents, runChop, runCommand } = parts;
	const ids = list.map(panelChipId);
	const active = list.find(chip => panelChipId(chip) === activeId);
	// "+" in a group's strip starts its session there.
	const inGroup = (action: () => void) => () => {
		if (group !== undefined) focusLeaf(group, false);
		action();
	};
	return (
		// A right click between the tabs opens no menu, not the webview's Reload and Inspect Element (issue 1380). The rename field keeps the webview's Copy and Paste.
		<div className="session-strip" data-strip={group} onContextMenu={event => { if (!(event.target instanceof HTMLInputElement)) event.preventDefault(); }}>
				{/* The chips and "+" wrap onto up to three lines, then scroll up and down here. */}
				<div className="session-chip-area">
					<div className="session-chips" role="tablist" aria-label="Tabs in this worktree">
						{list.map(chip => {
							if (chip.kind === "doc") {
								const id = docId(chip.doc);
								return <DocChip key={id} doc={chip.doc} selected={id === activeId} ids={ids} onMenu={name => chooseTilingTabItem(parts.store, name, { id, ids, shownId, closingIds, onRename: () => {} })} />;
							}
							if (chip.kind === "sleeping") {
								return <SleepingChip key={chip.chip.id} chip={chip.chip} read={parts.sleeping.get(chip.chip.index)} agents={agents} selected={chip.chip.id === activeId} ids={ids} shownId={shownId} closingIds={closingIds} />;
							}
							const { session } = chip;
							return renaming === session.id ? (
								<RenameField key={session.id} session={session} onDone={() => setRenaming(null)} />
							) : (
								<Chip
									key={session.id}
									session={session}
									selected={session.id === activeId}
									unseen={state.unseenSessions.includes(session.id)}
									seen={isSeen(state.seenStatuses, session)}
									ids={ids}
									shownId={shownId}
									closing={closingIds.includes(session.id)}
									closingIds={closingIds}
									chops={offered?.repository === session.repository ? offered.list : null}
									sleepRefusal={state.sleepRefusals[session.id]}
									onRename={() => setRenaming(session.id)}
								/>
							);
						})}
				</div>
				<SessionMenu items={sessionMenuItems(agents, multiplexers)} chops={chops} agentsSaved={agents.length} disabled={starting || unavailable !== null} title={newSessionTitle(unavailable, startingAgent, worktree.path, keys)} onStart={(agent, multiplexer) => { inGroup(() => start(agent, multiplexer))(); }} onRunChop={name => inGroup(() => runChop(name))()} onRunCommand={command => inGroup(() => runCommand(command))()} onSetUp={setUpAgents} />
				</div>
			{active?.kind === "session" && <SessionControls key={activeId} session={active.session} sleepRefusal={state.sleepRefusals[activeId]} onRename={() => setRenaming(activeId)} />}
		</div>
	);
}

/** The Workspace tab with chips: their tabs, "+", the shown session's controls and its terminal, or a sleeping chip's pane. */
function sessionsPanel(parts: PanelParts, chips: WorktreeChip[], shown: WorktreeChip, renaming: string | null, setRenaming: (id: string | null) => void) {
	const { panel, layout } = parts;
	const shownId = panelChipId(shown);
	// With several groups each pane has its own strip; with one, the strip is the worktree's.
	const multi = layout?.tree.kind === "split";
	// With one group its strip follows the group's order (moves and pins).
	if (layout?.tree.kind === "leaf") {
		const order = stripOrder(layout.tree.tabs);
		const at = (chip: WorktreeChip) => { const i = order.indexOf(panelChipId(chip)); return i < 0 ? order.length : i; };
		chips = [...chips].sort((a, b) => at(a) - at(b));
	}
	const strip = (list: WorktreeChip[], active: string, group: string) => chipStrip(parts, list, active, shownId, renaming, setRenaming, group);
	return (
		<div className="sessions" ref={panel}>
			{!multi && chipStrip(parts, chips, shownId, shownId, renaming, setRenaming, layout?.tree.kind === "leaf" ? layout.tree.id : undefined)}
			{shownParts(parts, chips, shown, renaming, strip, multi)}
		</div>
	);
}

/**
 * The Workspace tab: a chip for each of the worktree's sessions, the chosen
 * one's terminal below them, and "+" to start another. Every session keeps
 * running while another shows. With no session yet, a way to start one.
 */
export function TerminalPanel({ repository, worktree }: { repository: Repository; worktree: Worktree }) {
	const store = useStore();
	const state = useAppState();
	const panel = useRef<HTMLDivElement>(null);
	const [renaming, setRenaming] = useState<string | null>(null);
	const docs = docsOf(state, worktree.id);
	const chips: WorktreeChip[] = [...chipsOf(state, worktree.id), ...docs.map(doc => ({ kind: "doc" as const, doc }))];
	// A file or diff tab that shows covers the chosen chip (issue 746).
	const doc = shownDoc(state, worktree.id);
	const sessionChip = shownChip(state, worktree.id);
	const shown: WorktreeChip | null = doc !== null ? { kind: "doc", doc } : sessionChip;
	const layout = useTabLayout(worktree.id);
	const look = describeTerminalPanel(state, repository, worktree, isMac());
	usePanelFocus(worktree.id, chips.length, shown, look.starting || wakeAwaited(state, worktree.id), panel);
	// Read again when the chips that sleep, the agents they would start, or a start that failed change.
	const asleep = chips.flatMap(chip => chip.kind === "sleeping" ? [chip.chip.id] : []);
	const changed = asleep.length === 0 ? "" : JSON.stringify([asleep, state.preferences.agents, state.preferences.multiplexers, state.terminalProblem?.message]);
	const sleeping = useSleepingSessions(store, repository.path, worktree.path, changed);
	const parts: PanelParts = {
		store, state, repository, worktree, panel, look,
		unavailable: panelUnavailable(state, repository, worktree),
		agents: state.preferences.agents,
		multiplexers: state.preferences.multiplexers,
		layout,
		sleeping,
		...panelActions(store, repository, worktree, panel),
	};
	if (!shown) return emptyPanel(parts);
	return sessionsPanel(parts, chips, shown, renaming, setRenaming);
}
