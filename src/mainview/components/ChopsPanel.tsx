import { type HTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { type ChopArrangement, type ChopArrangements, type ChopRename, arrangeChops, describeChopAtEnd, describeChopPlace, placeChop, stepChop, toggleChopFavorite, withChopArrangement } from "../../shared/chop-order";
import { chopSectionOf, chopSections } from "../../shared/chop-groups";
import { chopGroupsIn } from "../../shared/layout";
import { recentAfterChopsSaved } from "../../shared/recent-chops";
import { withFileChopSound } from "../../shared/chop-sounds";
import { CHOP_KINDS, type ChopKind, type ChopList, type ListedChop, type PersonalChop, listedChops, sameChopName } from "../../shared/chops";
import type { SoundChoice } from "../../shared/sound-setting";
import {
	blankChopForm, chopEditBlockedReason, chopFormNotes, chopTargetOf, chopsWithSaved, chopsWithout, describeChopDelete, panelChopScopeOptions,
} from "../chop-format";
import {
	type Editing, type FormEditing, type PanelRepository, arrangementToSave, cancelTarget, chopOpening, chopRunRepository, chopSaveStep, formEditing, openFormControl, openedChange, plainRowKey, pressDrags, sameDrag,
	savedChopOrder, searchBoxKey, soundSaveSaid, startsSearch,
} from "../chops-panel-steps";
import { type ChopDrag, type ChopDropMark, type ChopSlot, chopDropMark, chopDropPlace, dragHome, homeNames } from "../chops-panel-drag";
import { type PlacedChop, type PlacedGroup, chopsPanelLayout, groupKeyOpens, groupWith, listMove, panelSections } from "../chops-panel-layout";
import {
	CHOPS_CLOSE_LABEL, CHOPS_FAVORITES_DROP, CHOPS_FAVORITES_HEADING, CHOPS_NEW_LABEL, CHOPS_ALL_HEADING, CHOPS_NO_MOVE_RECENT, CHOPS_NO_MOVE_SEARCHING, CHOPS_PANEL_ID, CHOPS_RECENT_HEADING, CHOPS_REST_HEADING, CHOPS_SEARCH_KEYS, CHOPS_SEARCH_LABEL, CHOPS_WITH_NEW_ROW,
	type ChopOpenMode, type ChopRowMenuId, type ChopRowMenuItem, type ChopsPanelModel, type ChopsPanelRow, chopCardLines, chopListed, chopRowMenuItems, chopRowMenuLabel, chopsNewBlockedReason, chopsPanelModel,
	listedChopArrangement, newNamedChopLabel, onlyKindLabel, pendingChopRenames, rowAfterArrow, runAgainItem, searchFooterReason, searchPlaceholder, takesChopsPanelKey,
} from "../chops-panel-format";
import { CHOP_CARD_DELAYS } from "../hover-card";
import { type Press, dragsNow, moveStep } from "../repository-drag";
import { shownChopOrder, shownRecentChops } from "../store/state";
import { describeSoundOutcome } from "../notifications-format";
import { runChopIn } from "../palette-run";
import { useAppState, useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { opensWorktreeMenu } from "../worktree-menu-format";
import { ChopCard } from "./ChopCard";
import { ChopFormView, DeleteChopView, FileChopView } from "./ChopEditor";
import { ChopKindIcon, PlusIcon } from "./ChopIcons";
import { ChopGroupHeading } from "./ChopGroupHeading";
import { ChopRow } from "./ChopRow";
import { ChopTile } from "./ChopTile";
import { useHoverCard } from "./HoverCard";
import { estimateTerminalSize } from "../terminal-look";
import { FooterKeys } from "./search-box-parts";
import { WorktreeMenu } from "./WorktreeMenu";
import { PanelEmpty, PanelError, PanelFilter, type PanelFilterInput, PanelLoading } from "./SidePanelStates";
import { SidePanelShell, toggleSidePanel, useSidePanelFocus } from "./SidePanel";
import { scrollForPointer } from "./order-drag";
import { isMac } from "../platform";

function panelElement(): HTMLElement | null {
	return document.getElementById(CHOPS_PANEL_ID);
}

/** Show the chops panel when it is hidden and hide it when it shows, from the shortcut (see ./SidePanel.tsx). */
export function toggleChopsPanel(store: AppStore): boolean {
	return toggleSidePanel(store, "chops");
}

/** What is open in the panel, and how its save stands. */
interface PanelEdit {
	editing: Editing | null;
	/** Whether a save or delete is waiting for its answer. While it waits, the form takes no change and nothing else opens. */
	saving: boolean;
	failure: string | null;
	/** Whether Save was tried with a problem, so the problem is said as an alert. */
	tried: boolean;
	/** Counts each form or view opened, so a file dialog that answers after it closed changes nothing. */
	opened: number;
	/** What choosing, playing, or saving the sound last came to, when it went wrong, or null. */
	soundProblem: string | null;
	/** The file "Your own file" last chose in the form or view open now. */
	customSoundPath: string | undefined;
	/** Whether a file chop's sound waits for its save. While it waits, its picker takes no change. */
	soundSaving: boolean;
}

/*
 * Kept here, as `returnTo` is, because the panel is not drawn while it is
 * hidden: a form half typed is still there when the panel shows again, also
 * after another repository was selected, and a save that answers while the
 * panel is hidden or drawn anew still closes its form. It saves for the
 * repository it was opened for.
 */
let panelEdit: PanelEdit = { editing: null, saving: false, failure: null, tried: false, opened: 0, soundProblem: null, customSoundPath: undefined, soundSaving: false };
const panelEditListeners = new Set<() => void>();

function changePanelEdit(change: Partial<PanelEdit>): void {
	panelEdit = { ...panelEdit, ...change };
	for (const listener of [...panelEditListeners]) listener();
}

const readPanelEdit = () => panelEdit;

function subscribePanelEdit(listener: () => void): () => void {
	panelEditListeners.add(listener);
	return () => panelEditListeners.delete(listener);
}

/** The controls of a row the keyboard can be sent back to after a move, by their `data-chop-*` attribute. */
type RowControl = "main" | "actions" | "run";
/** A row's own buttons. Anywhere else on it is the row itself, "main". */
const ROW_BUTTONS: readonly RowControl[] = ["actions", "run"];
/** What the arrow keys go through: the tiles, the rows, and the headings of the groups. */
const ROWS = "[data-chop-main], [data-chop-group]";

/** A chop as drawn, by its key in the layout, and its name, which finds its own place when that key is no longer drawn. */
interface DrawnChop {
	key: string;
	name: string;
}

/** Where the keyboard goes once the panel is drawn again. */
type FocusAim = "form" | "cancel" | "close" | "new" | { back: DrawnChop | null } | { run: string; list: ChopList | null } | ({ control: RowControl } & DrawnChop);

/** Which control of a row an element is, or the row when it is none of its buttons. */
function rowControlOf(element: EventTarget | null): RowControl {
	// Not only an `HTMLElement`: a click on a button's icon is on its SVG.
	if (!(element instanceof Element)) return "main";
	return ROW_BUTTONS.find(control => element.closest(`[data-chop-${control}]`) !== null) ?? "main";
}

/** Whether a listed row is the chop being changed, shown, or deleted. */
function isEditedRow(editing: Editing, chop: ListedChop, repository: string | null): boolean {
	if (editing.mode === "new" || repository !== editing.repository.path) return false;
	if (editing.mode === "view") return chop.source === "repository-file" && sameChopName(chop.name, editing.name);
	const target = chopTargetOf(chop, repository);
	return target !== null && target.repository === editing.target.repository && sameChopName(target.name, editing.target.name);
}

/** A chop's row menu: whose it is, where it opens, and whether a key opened it. */
interface ChopMenu {
	/** The row or tile it was opened from, by its key. */
	key: string;
	at: { left: number; top: number };
	byKey: boolean;
	/** Its way to run the chop once more, as when it opened: the chop's end must not take an entry, and the keyboard on it, away. */
	again: ChopRowMenuItem | null;
}

/** A drag's state and the refs it reads its place from. */
function useDragRefs() {
	const [drag, setDrag] = useState<ChopDrag | null>(null);
	const press = useRef<(DrawnChop & Press) | null>(null);
	/** Whether the last press became a drag, so the click that ends it opens no card. */
	const dragged = useRef(false);
	/** Where the pointer of a drag is, and the frame that scrolls the list for it, if one waits. */
	const pointer = useRef({ x: 0, y: 0 });
	const scrollFrame = useRef<number | null>(null);
	const showDropRef = useRef<((dragged: DrawnChop) => void) | null>(null);
	const tilesRef = useRef<HTMLUListElement>(null);
	const dropZoneRef = useRef<HTMLParagraphElement>(null);
	return { drag, setDrag, press, dragged, pointer, scrollFrame, showDropRef, tilesRef, dropZoneRef };
}

/** Where the keyboard goes next, and the controls it can go to. */
function useFocusRefs() {
	const focusNext = useRef<FocusAim | null>(null);
	const nameRef = useRef<HTMLInputElement>(null);
	const cancelRef = useRef<HTMLButtonElement>(null);
	const closeRef = useRef<HTMLButtonElement>(null);
	const newRef = useRef<HTMLButtonElement>(null);
	const searchRef = useRef<HTMLInputElement>(null);
	return { focusNext, nameRef, cancelRef, closeRef, newRef, searchRef };
}

/** What the search box holds, the row the keyboard was on, and the list's card, which goes when what is listed changes. */
function useListState(repository: string) {
	/** The kind chosen in the search box, or null for both. */
	const [kind, chooseKind] = useState<ChopKind | null>(null);
	const [query, type] = useState("");
	/** What the keyboard was on last, by its key: the list's one tab stop, and while searching the result Enter runs. */
	const [current, setCurrent] = useState<string | null>(null);
	// Another search starts at its first result.
	const setKind = (next: ChopKind | null) => {
		chooseKind(next);
		setCurrent(null);
	};
	const setQuery = (next: string) => {
		type(next);
		setCurrent(null);
	};
	const { parts, scrolled } = useHoverCard({ key: `${repository}\n${kind ?? ""}\n${query}`, rows: ROWS, delays: CHOP_CARD_DELAYS });
	return { kind, setKind, query, setQuery, current, setCurrent, card: parts!, scrolled };
}

/**
 * The panel's state and refs, in the order React keeps them. Called once at
 * the top of `ChopsPanel`, so each render asks for them in the same order.
 */
function usePanelHooks() {
	const store = useStore();
	const state = useAppState();
	const titleId = useId();
	const baseId = useId();
	const list = useListState(state.selection?.repository ?? "");
	const { editing, saving, failure, tried, soundProblem, customSoundPath, soundSaving } = useSyncExternalStore(subscribePanelEdit, readPanelEdit, readPanelEdit);
	const [menu, setMenu] = useState<ChopMenu | null>(null);
	/** What the live region last said about a move or a star, and whether to end it with a no-break space, so the same words said again change the text and are heard again. */
	const [said, setSaidState] = useState({ text: "", odd: true });
	/** The latest move or star, so only its save's failure is said: a later save holds an earlier one's change. */
	const arrangeTicket = useRef(0);
	const dragRefs = useDragRefs();
	const focusRefs = useFocusRefs();
	// Shown by the button or the shortcut before React drew it: take the keyboard now.
	useSidePanelFocus("chops");
	return {
		store, state, titleId, baseId, ...list,
		editing, saving, failure, tried, soundProblem, customSoundPath, soundSaving,
		menu, setMenu, said, setSaidState, arrangeTicket, ...dragRefs, ...focusRefs,
	};
}

type PanelHooks = ReturnType<typeof usePanelHooks>;

/** What the panel lists, for which repository, and why it cannot change or make a chop now. */
function listingOf({ state, kind, query }: Pick<PanelHooks, "state" | "kind" | "query">) {
	const model = chopsPanelModel(state, kind, query);
	const repositoryName = state.repositories.find(repository => repository.path === model.repository)?.name ?? "the repository";
	const listedRepository: PanelRepository | null = model.repository === null ? null : { path: model.repository, name: repositoryName };
	const editBlocked = chopEditBlockedReason(state.preferencesProblem);
	const newBlocked = chopsNewBlockedReason(model, editBlocked);
	return { model, repositoryName, listedRepository, editBlocked, newBlocked, listed: model.failure === null && model.empty === null };
}

/** How what is open in the panel stands against the list: its chop's problem as typed, and the row or tile it takes the place of, the one it was opened from while that is drawn. */
export function editedParts(editing: Editing | null, chops: readonly PersonalChop[], model: Pick<ChopsPanelModel, "repository">, drawn: readonly PlacedChop[]) {
	const original = editing?.mode === "edit" ? editing.target : null;
	const form = formEditing(editing);
	const check = form === null ? null : chopsWithSaved(chops, original, form.form);
	const places = editing === null || editing.mode === "new" ? [] : drawn.filter(({ row }) => isEditedRow(editing, row.chop, model.repository));
	const at = editing === null || editing.mode === "new" ? null : editing.at;
	const editedKey = (places.find(({ key }) => key === at) ?? places[0])?.key ?? null;
	return {
		formOpen: form !== null,
		original,
		problem: check !== null && !check.ok ? check.problem : null,
		editedKey,
		// In place of its row when the row shows; otherwise, as for a new chop, above the list.
		editorOnTop: editing !== null && editedKey === null,
	};
}

/** Everything one render of the panel draws from. */
function panelOf(hooks: PanelHooks) {
	const listing = listingOf(hooks);
	const { model } = listing;
	const { menu } = hooks;
	const layout = chopsPanelLayout(model, chopGroupsIn(hooks.state.layout, model.repository));
	const edited = editedParts(hooks.editing, hooks.state.preferences.chops, model, layout.drawn);
	const keys = layout.keys.filter(key => key !== edited.editedKey);
	const tabStop = keys.find(key => key === hooks.current) ?? keys[0] ?? null;
	return {
		...hooks,
		...listing,
		...edited,
		layout,
		/** What the arrow keys go through, without the row or tile the editor takes the place of. */
		keys,
		tabStop,
		/** While searching, the result Enter runs, or null. */
		picked: model.searching ? tabStop : null,
		dropMark: hooks.drag === null ? null : chopDropMark(layout, hooks.drag, homeNames(model, hooks.drag.name)),
		/** What a new chop's form starts as. */
		newKind: model.kind ?? "command",
		menuFor: menu === null ? null : layout.drawn.find(({ key }) => key === menu.key) ?? null,
	};
}

type Panel = ReturnType<typeof panelOf>;

function setEditing(next: Editing | null): void {
	changePanelEdit({ editing: next });
}

function setSaid({ setSaidState }: Pick<Panel, "setSaidState">, text: string): void {
	setSaidState(last => ({ text, odd: !last.odd }));
}

function footerId(p: Panel): string {
	return `${p.baseId}-footer`;
}

function resultsId(p: Panel): string {
	return `${p.baseId}-results`;
}

/** The picked result's, by which the search box names it to a screen reader. */
function pickedId(p: Panel): string {
	return `${p.baseId}-picked`;
}

function textId(p: Panel, index: number): string {
	return `${p.baseId}-text-${index}`;
}

function actionsId(p: Panel, index: number): string {
	return `${p.baseId}-actions-${index}`;
}

function editorId(p: Panel): string {
	return `${p.baseId}-editor`;
}

/** Whether the keyboard is on an element in the panel. */
function inPanel(element: HTMLElement): boolean {
	return panelElement()?.contains(element) ?? false;
}

/** Whether the person took the keyboard elsewhere, such as to a terminal, while the panel waited. */
function keyboardElsewhere(): boolean {
	const active = document.activeElement;
	return active instanceof HTMLElement && active !== document.body && !inPanel(active);
}

/** The panel's elements that match `selector`, in order. */
function controlsWith(selector: string): HTMLElement[] {
	return [...(panelElement()?.querySelectorAll<HTMLElement>(selector) ?? [])];
}

function fixedAimTarget(p: Panel, aim: Extract<FocusAim, string>): HTMLElement | null {
	const refs = { form: p.nameRef, cancel: p.cancelRef, close: p.closeRef, new: p.newRef };
	return refs[aim].current;
}

/** A control of a chop drawn with one of these keys, or the row or tile itself when it has no such control, as a tile. */
function drawnTarget(control: RowControl, keys: readonly string[]): HTMLElement | null {
	const named = (attribute: RowControl, key: string) => controlsWith(`[data-chop-${attribute}]`).find(element => sameChopName(element.getAttribute(`data-chop-${attribute}`) ?? "", key));
	for (const key of keys) {
		const target = named(control, key) ?? named("main", key);
		if (target !== undefined) return target;
	}
	return null;
}

function groupHeading(key: string): HTMLElement | null {
	return controlsWith("[data-chop-group]").find(heading => heading.dataset.chopGroup === key) ?? null;
}

/** A chop's control where it was, or in its own place, or the heading of the closed group it went into. */
function controlTarget(p: Panel, { control, key, name }: Extract<FocusAim, { control: RowControl }>): HTMLElement | null {
	const group = groupWith(p.layout, name);
	return drawnTarget(control, [key, name]) ?? (group === null ? null : groupHeading(group.key));
}

function backTarget(p: Panel, { back }: Extract<FocusAim, { back: DrawnChop | null }>): HTMLElement | null {
	// Back to the row it was opened from, whose actions button is drawn again once the row is.
	return (back === null ? null : controlTarget(p, { control: "actions", ...back })) ?? p.newRef.current;
}

function runTarget(p: Panel, aim: Extract<FocusAim, { run: string }>): HTMLElement | null {
	const target = drawnTarget("run", [aim.run]);
	if (target !== null) return target;
	const group = groupWith(p.layout, aim.run);
	// A chop just saved shows, so its closed group opens, and its row takes the keyboard once it is drawn.
	if (group !== null) {
		setGroupOpen(p, group, true);
		return null;
	}
	// Read again and still not listed, such as a chop for every repository that one for this repository hides.
	return p.model.list === aim.list ? null : p.newRef.current;
}

/** The element a focus aim names, once it is drawn, or null while it is not. */
function focusAimTarget(p: Panel, aim: FocusAim): HTMLElement | null {
	if (typeof aim === "string") return fixedAimTarget(p, aim);
	if ("control" in aim) return controlTarget(p, aim);
	if ("back" in aim) return backTarget(p, aim);
	return runTarget(p, aim);
}

/** Send the keyboard where the panel last aimed it, once that is drawn. */
function focusAim(p: Panel): void {
	const aim = p.focusNext.current;
	if (aim === null) return;
	// The person took the keyboard elsewhere, such as to a terminal, while the panel waited: it stays there.
	if (keyboardElsewhere()) {
		p.focusNext.current = null;
		return;
	}
	const target = focusAimTarget(p, aim);
	// A saved chop's row shows once the chops are read again.
	if (target === null) return;
	p.focusNext.current = null;
	p.card.focusQuietly(target);
}

/** Go to the session a chop runs in. Shown with the worktree, whatever is over it; the keyboard stays, as when a chop runs. */
function showRunning(p: Panel, worktree: string, session: string): void {
	p.card.close();
	p.store.select(worktree);
	p.store.showTab("workspace");
	p.store.showSession(session);
}

/** Do what a chop's button says: show where it runs, or run it. */
function choose(p: Panel, row: ChopsPanelRow, clicks: number): void {
	const { selection } = p.state;
	if (row.running !== null && selection !== null) showRunning(p, selection.worktree, row.running.id);
	else runChosen(p, row, clicks);
}

function runChosen(p: Panel, row: ChopsPanelRow, clicks: number): void {
	// Not `disabled`, so the button keeps the keyboard while a session starts, and says why with its tooltip and the footer.
	// A double click chooses once: a prompt to a running agent waits for nothing, so a second click would send it again.
	const repository = chopRunRepository(row, p.model.repository, clicks);
	const selection = p.state.selection;
	if (repository === null || selection === null) return;
	p.card.close();
	// Copying shows nothing new, so the view the person is on stays. The panel stays open, so the keyboard stays on the Run that was clicked.
	runChopIn(p.store, repository, selection.worktree, row.chop.name, () => estimateTerminalSize(document.getElementById("workspace-panel")), { showSession: row.action !== "copy", keepKeyboard: true });
}

function start(p: Panel, next: Editing, aim: FocusAim): void {
	p.focusNext.current = aim;
	p.card.close();
	// Back to the form a delete was asked from: the file it chose is still its own.
	changePanelEdit({ editing: next, tried: false, failure: null, soundProblem: null, ...openedChange(p.editing, next, panelEdit.opened) });
}

// One form at a time, so nothing typed is dropped: asking for another goes back to the one open. Nothing opens while a save waits.
function busyElsewhere(p: Panel): boolean {
	if (panelEdit.saving) return true;
	// A delete asked from an edit form holds what was typed there too.
	const control = openFormControl(p.editing);
	if (control === null) return false;
	const refs = { form: p.nameRef, cancel: p.cancelRef };
	refs[control].current?.focus();
	return true;
}

/** Open the form for a new chop, with the name typed in the search box when that found none. */
function openNew(p: Panel, name = ""): void {
	const { listedRepository } = p;
	if (p.newBlocked !== null || listedRepository === null || busyElsewhere(p)) return;
	start(p, { mode: "new", repository: listedRepository, form: { ...blankChopForm(p.newKind, listedRepository.path), name } }, "form");
}

/** Put a chop's text on the clipboard, whatever its own button does, and say so. */
async function copyChop(p: Panel, chop: ListedChop): Promise<void> {
	const copied = await p.store.copyText(chop.text);
	p.store.showToast(copied ? `Copied ${chop.name}.` : `${chop.name} could not be put on the clipboard.`, !copied);
}

/** A row's menu entry: its star and Copy act at once; the others open the chop in the panel. */
function chooseFromMenu(p: Panel, placed: PlacedChop, id: ChopRowMenuId): void {
	if (id === "copy") void copyChop(p, placed.row.chop);
	else if (id === "again") runChosen(p, { ...placed.row, blocked: placed.row.runBlocked }, 1);
	else if (id === "favorite") toggleFavorite(p, placed, "actions");
	else openChop(p, placed, id);
}

function openChop(p: Panel, { key, row: { chop } }: PlacedChop, mode: ChopOpenMode): void {
	const { listedRepository } = p;
	if (listedRepository === null || busyElsewhere(p)) return;
	const opening = chopOpening(chop, mode, listedRepository, p.editBlocked, p.state.preferences.chops, key);
	if (opening !== null) start(p, opening.next, opening.aim);
}

function cancel(p: Panel): void {
	const { editing } = p;
	if (panelEdit.saving || editing === null) return;
	// The question asked from an edit form goes back to the form, with what was typed.
	const to = cancelTarget(editing);
	if ("form" in to) {
		start(p, to.form, "form");
		return;
	}
	p.focusNext.current = to;
	setEditing(null);
}

/** Save the chops whole, with the recent ones as they are then, and with the order on screen when a rename changed it. */
function savePanelChops(store: AppStore, chops: PersonalChop[], chopOrder: ChopArrangements | null, renames: readonly ChopRename[]) {
	const state = store.getState();
	const change = { chops, recentChops: recentAfterChopsSaved(shownRecentChops(state), state.preferences.chops, chops, renames) };
	return chopOrder === null ? store.savePreferences(change) : store.saveChopOrder(chopOrder, change);
}

/** The keeper reads the selected worktree's repository again; with none selected, the list on screen is read here. */
function readListedAgain(store: AppStore, repository: string): void {
	if (store.getState().chops?.repository === repository) void store.readChops(repository);
}

async function persist(p: Panel, chops: PersonalChop[], repository: string, done: () => void, chopOrder: ChopArrangements | null = null, renames: readonly ChopRename[] = []): Promise<void> {
	const { store } = p;
	changePanelEdit({ saving: true, failure: null });
	const result = await savePanelChops(store, chops, chopOrder, renames);
	if (result.outcome !== "saved") {
		// Nothing was renamed, so the rows keep the saved order by their names.
		store.noteChopRenames([]);
		changePanelEdit({ saving: false, failure: result.message });
		return;
	}
	changePanelEdit({ saving: false });
	done();
	readListedAgain(store, repository);
}

/** Whether a save or delete waits for its answer, or the person's chops cannot change now. */
function waitsOrBlocked(p: Panel): boolean {
	return panelEdit.saving || p.editBlocked !== null;
}

/** Once a form's chop is saved: the search box lets it show, and the keyboard goes to its row. */
function closeSavedForm(p: Panel, chop: PersonalChop, listAtSave: ChopList | null): void {
	changePanelEdit({ tried: false });
	if (p.kind !== chop.kind) p.setKind(null);
	if (!chopListed(chop, { kind: null, query: p.query })) p.setQuery("");
	p.focusNext.current = { run: chop.name, list: listAtSave };
	setEditing(null);
}

function save(p: Panel): void {
	const editing = formEditing(p.editing);
	if (editing === null || waitsOrBlocked(p)) return;
	const { store, original } = p;
	// A form kept while its repository left the list would save a chop for a repository the app no longer shows.
	const step = chopSaveStep({ saved: store.getState().preferences.chops, repositories: store.getState().repositories }, original, editing);
	if (!step.ok) {
		changePanelEdit(step.change);
		return;
	}
	const { chops, chop } = step;
	const listAtSave = p.model.list;
	// A renamed chop keeps its place and its star, saved with it, from the order on screen.
	const { renames, renamed } = savedChopOrder(shownChopOrder(store.getState()), original, chops, chop);
	store.noteChopRenames(renames);
	void persist(p, chops, editing.repository.path, () => closeSavedForm(p, chop, listAtSave), renamed, renames);
}

/** The delete asked in the panel, or null when none is or it cannot go ahead now. */
function deleting(p: Panel): Extract<Editing, { mode: "delete" }> | null {
	const { editing } = p;
	return editing?.mode === "delete" && !waitsOrBlocked(p) ? editing : null;
}

function remove(p: Panel): void {
	const editing = deleting(p);
	if (editing === null) return;
	const chops = chopsWithout(p.store.getState().preferences.chops, editing.target);
	if (chops === null) {
		changePanelEdit({ failure: `${editing.target.name} is no longer saved.` });
		return;
	}
	void persist(p, chops, editing.repository.path, () => {
		p.focusNext.current = "new";
		setEditing(null);
	});
}

/**
 * Move or star a chop: the order on screen changes at once and is saved
 * as the `chopOrder` preference, never in the repository. The live region
 * says where the chop is now, and the keyboard goes back to the control
 * that had it.
 */
function arrange(p: Panel, { key, name }: DrawnChop, change: (chops: readonly ListedChop[], arrangement: ChopArrangement) => ChopArrangement, control: RowControl): void {
	const { store, model } = p;
	const repository = model.repository;
	if (repository === null || panelEdit.saving) return;
	if (p.editBlocked !== null) {
		setSaid(p, p.editBlocked);
		return;
	}
	// From the store, not from the last render: keys can arrive faster than the panel is drawn again.
	const order = shownChopOrder(store.getState());
	const chops = listedChops(model.list);
	// By the names listed, also for a chop renamed but not read again yet; saved under the new names.
	const renames = pendingChopRenames(store.getState(), model.list);
	const listedNext = change(chops, listedChopArrangement(store.getState(), repository, model.list));
	const next = arrangementToSave(listedNext, repository, renames);
	const shown = arrangeChops(chops, listedNext).filter(({ chop }) => chopListed(chop, p.model));
	p.focusNext.current = { control, key, name };
	p.card.close();
	setSaid(p, describeChopPlace(chopSectionOf(chopSections(shown, chops.length, []), name), name));
	const ticket = ++p.arrangeTicket.current;
	void store.saveChopOrder(withChopArrangement(order, repository, next)).then(result => {
		if (result.outcome !== "saved" && ticket === p.arrangeTicket.current) setSaid(p, `The order of the chops could not be saved: ${result.message}`);
	});
}

const drawnChop = ({ key, row }: PlacedChop): DrawnChop => ({ key, name: row.chop.name });

function toggleFavorite(p: Panel, placed: PlacedChop, control: RowControl): void {
	arrange(p, drawnChop(placed), (chops, arrangement) => toggleChopFavorite(chops, arrangement, placed.row.chop.name), control);
}

/** Why Alt and an arrow move nothing on this row, or null. */
function noMoveReason(p: Panel, placed: PlacedChop): string | null {
	if (p.model.searching) return CHOPS_NO_MOVE_SEARCHING;
	return placed.part === "recent" ? CHOPS_NO_MOVE_RECENT : null;
}

function onRowStep(p: Panel, placed: PlacedChop, step: -1 | 1, from: EventTarget | null): void {
	const reason = noMoveReason(p, placed);
	if (reason !== null) {
		setSaid(p, reason);
		return;
	}
	const { name } = placed.row.chop;
	// From the store, as `arrange` reads it: a second key can come before the panel is drawn again.
	const now = chopsPanelModel(p.store.getState(), p.kind, p.query);
	const section = chopSectionOf(panelSections(now), name);
	if (section === null) return;
	const at = stepChop(now.arranged, section.chops, name, step);
	if (at === null) setSaid(p, describeChopAtEnd(name, section.label, step));
	else arrange(p, drawnChop(placed), (chops, arrangement) => placeChop(chops, arrangement, name, at), rowControlOf(from));
}

/** How many tiles are side by side, as drawn. */
function tileColumns(tiles: HTMLElement | null): number {
	return tiles === null ? 1 : getComputedStyle(tiles).gridTemplateColumns.split(" ").length;
}

/** The boxes of chops as drawn, without the dragged one's. */
function slotsOf(placed: readonly PlacedChop[], dragged: DrawnChop): ChopSlot[] {
	return placed.filter(({ row }) => row.chop.name !== dragged.name).flatMap(({ key, row }) => {
		const box = panelElement()?.querySelector<HTMLElement>(`[data-chop-row="${CSS.escape(key)}"]`)?.getBoundingClientRect();
		return box === undefined ? [] : [{ name: row.chop.name, left: box.left, right: box.right, top: box.top, bottom: box.bottom }];
	});
}

/** Where a dragged chop would land for the pointer: a line shows it, and a drop on Favorites adds it to them. */
function dropPlaceAt(p: Panel, dragged: DrawnChop) {
	const { x, y } = p.pointer.current;
	const home = dragHome(p.layout, p.model, dragged);
	const zone = p.tilesRef.current ?? p.dropZoneRef.current;
	return chopDropPlace({
		line: zone?.getBoundingClientRect().bottom ?? null,
		tiles: slotsOf(p.layout.favorites, dragged),
		columns: tileColumns(p.tilesRef.current),
		home: home && slotsOf(home, dragged),
	}, x, y);
}

function onRowPointerDown(p: Panel, placed: PlacedChop, event: PointerEvent<HTMLElement>): void {
	p.dragged.current = false;
	if (!pressDrags(event, rowControlOf(event.target) !== "main", p.model.searching || waitsOrBlocked(p))) return;
	// Tiles are side by side, so one is dragged sideways too.
	p.press.current = { ...drawnChop(placed), pointerId: event.pointerId, startX: placed.part === "favorites" ? event.clientX : undefined, startY: event.clientY, dragging: false };
}

/** The press of a row the pointer of `event` made, or null. */
function pressOf(p: Pick<Panel, "press">, event: PointerEvent<HTMLElement>) {
	const current = p.press.current;
	return current && current.pointerId === event.pointerId ? current : null;
}

/** Scroll the list for a drag at the next frame, unless that frame waits already. */
function scrollAtNextFrame(p: Panel): void {
	if (p.scrollFrame.current === null) p.scrollFrame.current = requestAnimationFrame(() => scrollWhileDragging(p));
}

/** The press became a drag: its row's card goes, and the click that ends it opens none. */
function noteDragged(p: Panel): void {
	if (!p.dragged.current) p.card.close();
	p.dragged.current = true;
}

function onRowPointerMove(p: Panel, event: PointerEvent<HTMLElement>): void {
	const current = pressOf(p, event);
	if (current === null) return;
	// Let go somewhere the row did not hear, such as beside it before the drag began: the press is over.
	if (event.buttons === 0) {
		onRowPointerCancel(p);
		return;
	}
	if (!dragsNow(current, event)) return;
	noteDragged(p);
	p.pointer.current = { x: event.clientX, y: event.clientY };
	showDrop(p, current);
	scrollAtNextFrame(p);
}

/** Show where a dragged chop would land for the pointer. */
function showDrop(p: Panel, dragged: DrawnChop): void {
	const next = { key: dragged.key, name: dragged.name, place: dropPlaceAt(p, dragged) };
	p.setDrag(last => (sameDrag(last, next) ? last : next));
}

/** Put a dragged chop where it would land for the pointer. */
function drop(p: Panel, dragged: DrawnChop): void {
	const at = dropPlaceAt(p, dragged);
	if (at !== null) arrange(p, dragged, (chops, arrangement) => placeChop(chops, arrangement, dragged.name, at), "main");
}

function onRowPointerUp(p: Panel, event: PointerEvent<HTMLElement>): void {
	const current = p.press.current;
	if (!current || current.pointerId !== event.pointerId) return;
	p.press.current = null;
	p.setDrag(null);
	if (!current.dragging) return;
	p.pointer.current = { x: event.clientX, y: event.clientY };
	drop(p, current);
}

function onRowPointerCancel(p: Pick<Panel, "press" | "setDrag">): void {
	p.press.current = null;
	p.setDrag(null);
}

type DragScroll = Pick<Panel, "scrollFrame" | "press" | "pointer" | "showDropRef">;

/**
 * While a chop is dragged near the top or bottom of the list, or past
 * it, the list scrolls a little each frame (`chopsDragScroll`), so a chop
 * can go anywhere in a long list, and where it would land follows.
 */
function scrollWhileDragging(p: DragScroll): void {
	p.scrollFrame.current = null;
	const current = draggingPress(p);
	const body = scrollingList();
	if (current === null || body === null) return;
	if (scrollForPointer(body, p.pointer.current.y)) followScroll(p, current);
}

/** The press of a row while it drags its chop, or null. */
function draggingPress({ press }: Pick<Panel, "press">) {
	return press.current?.dragging ? press.current : null;
}

/** The panel's scrolling list, while it is drawn. */
function scrollingList(): HTMLElement | null {
	return panelElement()?.querySelector<HTMLElement>(".chops-panel-body") ?? null;
}

/** Where the dragged chop would land follows the scroll, and the list scrolls again at the next frame. */
function followScroll(p: DragScroll, dragged: DrawnChop): void {
	p.showDropRef.current?.(dragged);
	p.scrollFrame.current = requestAnimationFrame(() => scrollWhileDragging(p));
}

// While a row is pressed: a release the row did not hear ends the press, and Escape puts a drag away, wherever the keyboard is.
function useDragRelease(p: Pick<Panel, "press" | "setDrag" | "scrollFrame">): void {
	useEffect(() => {
		const onUp = (event: globalThis.PointerEvent) => {
			if (p.press.current?.pointerId === event.pointerId) onRowPointerCancel(p);
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || !p.press.current?.dragging) return;
			event.preventDefault();
			event.stopPropagation();
			onRowPointerCancel(p);
		};
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onUp);
		window.addEventListener("keydown", onKey, true);
		return () => {
			if (p.scrollFrame.current !== null) cancelAnimationFrame(p.scrollFrame.current);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
			window.removeEventListener("keydown", onKey, true);
		};
	}, []);
}

/** Play a sound as a preview, and say when it could not play. */
async function previewSound(p: Panel, sound: SoundChoice | null): Promise<void> {
	if (sound === null) return;
	const opened = panelEdit.opened;
	const said = describeSoundOutcome(await p.store.playSound(sound));
	if (panelEdit.opened === opened) changePanelEdit({ soundProblem: said });
}

/** Whether the form or view counted `opened` is still the one open. */
function stillOpen(opened: number): boolean {
	return panelEdit.opened === opened && panelEdit.editing !== null;
}

/** Ask for a sound file of the person's own: the form takes it, or a file chop's sound is saved with it. Dropped when what asked closed meanwhile. */
async function chooseSoundFile(p: Panel, then: (sound: SoundChoice) => void): Promise<void> {
	const opened = panelEdit.opened;
	const result = await p.store.chooseSoundFile();
	if (!stillOpen(opened)) return;
	if (result.outcome === "chosen") {
		changePanelEdit({ customSoundPath: result.path, soundProblem: null });
		then({ kind: "custom", path: result.path });
	} else if (result.outcome === "refused") changePanelEdit({ soundProblem: result.message });
}

function chooseFormSoundFile(p: Panel): void {
	void chooseSoundFile(p, sound => {
		const now = formEditing(panelEdit.editing);
		if (panelEdit.saving || now === null) return;
		changePanelEdit({ failure: null, editing: { ...now, form: { ...now.form, sound } } });
	});
}

/**
 * Save the sound of a chop from the repository file at once, in the app's
 * settings (`fileChopSounds`), never in the file, from what is saved when
 * the save starts. One save at a time, so none undoes another.
 */
async function saveFileChopSound(p: Panel, repository: string, name: string, sound: SoundChoice | null): Promise<void> {
	const { store } = p;
	if (soundSaveBlocked(store)) return;
	const opened = panelEdit.opened;
	changePanelEdit({ soundSaving: true, soundProblem: null });
	const next = withFileChopSound(store.getState().preferences.fileChopSounds, repository, name, sound);
	const result = await store.savePreferences({ fileChopSounds: next });
	// A failure is said only in the view it was saved from, not in a form opened since.
	changePanelEdit({ soundSaving: false, ...soundSaveSaid(result, panelEdit.opened === opened) });
	if (result.outcome === "saved") readListedAgain(store, repository);
}

/** Whether a file chop's sound waits for its save, or saves are blocked. From the store, not the render: a file dialog may answer after saves became blocked. */
function soundSaveBlocked(store: AppStore): boolean {
	return panelEdit.soundSaving || chopEditBlockedReason(store.getState().preferencesProblem) !== null;
}

function formEditor(p: Panel, editing: FormEditing): ReactNode {
	const { mode, form, repository } = editing;
	const { model } = p;
	const shown = repository.path === model.repository ? model.list : null;
	return (
		<ChopFormView
			idBase={editorId(p)}
			mode={mode}
			form={form}
			scopeOptions={panelChopScopeOptions(repository)}
			agents={p.state.preferences.agents}
			problem={p.problem}
			tried={p.tried}
			notes={chopFormNotes(form, shown, repository.path, p.original)}
			failure={p.failure}
			blocked={p.editBlocked}
			saving={p.saving}
			soundProblem={p.soundProblem}
			customSoundPath={p.customSoundPath}
			nameRef={p.nameRef}
			onChange={change => {
				// What is being saved stays as it was sent.
				if (panelEdit.saving) return;
				changePanelEdit({ failure: null, ...(change.sound === undefined ? {} : { soundProblem: null }), editing: { ...editing, form: { ...form, ...change } } });
			}}
			onChooseSoundFile={() => chooseFormSoundFile(p)}
			onPlaySound={() => void previewSound(p, form.sound)}
			onSave={() => save(p)}
			onCancel={() => cancel(p)}
			onDelete={editing.mode === "edit" ? () => start(p, { mode: "delete", repository, target: editing.target, at: editing.at, from: editing }, "cancel") : undefined}
		/>
	);
}

/** The list a view of a file chop shows from: the one listed now, when it is its repository's and was read. */
function shownList(p: Panel, repository: string) {
	const { model } = p;
	return repository === model.repository && model.list?.outcome === "listed" ? model.list : null;
}

function fileChopNamed(list: { chops: readonly ListedChop[] }, name: string): ListedChop | undefined {
	return list.chops.find(candidate => candidate.source === "repository-file" && sameChopName(candidate.name, name));
}

/** The file "Your own file" shows for a file chop: the one chosen in this view, else the chop's own. */
function fileSoundPath(p: Panel, chop: ListedChop): string | undefined {
	return p.customSoundPath ?? (chop.sound?.kind === "custom" ? chop.sound.path : undefined);
}

function fileEditor(p: Panel, editing: Extract<Editing, { mode: "view" }>): ReactNode {
	const list = shownList(p, editing.repository.path);
	const chop = list === null ? undefined : fileChopNamed(list, editing.name);
	if (list === null || chop === undefined) return null;
	const repository = editing.repository.path;
	return (
		<FileChopView
			idBase={editorId(p)}
			chop={chop}
			path={list.path}
			saving={p.soundSaving}
			blocked={p.editBlocked}
			soundProblem={p.soundProblem}
			customSoundPath={fileSoundPath(p, chop)}
			closeRef={p.closeRef}
			onClose={() => cancel(p)}
			onPickSound={sound => void saveFileChopSound(p, repository, chop.name, sound)}
			onChooseSoundFile={() => void chooseSoundFile(p, sound => void saveFileChopSound(p, repository, chop.name, sound))}
			onPlaySound={() => void previewSound(p, chop.sound)}
		/>
	);
}

function deleteEditor(p: Panel, editing: Extract<Editing, { mode: "delete" }>): ReactNode {
	return (
		<DeleteChopView
			idBase={editorId(p)}
			question={describeChopDelete(editing.target, editing.repository.name)}
			failure={p.failure}
			blocked={p.editBlocked}
			saving={p.saving}
			cancelRef={p.cancelRef}
			onDelete={() => remove(p)}
			onCancel={() => cancel(p)}
		/>
	);
}

/** What is open in the panel, drawn: a form, a file chop's view, or the question before a delete. */
function editor(p: Panel): ReactNode {
	const { editing } = p;
	if (editing === null) return null;
	if (editing.mode === "view") return fileEditor(p, editing);
	if (editing.mode === "delete") return deleteEditor(p, editing);
	return formEditor(p, editing);
}

function openMenuAt(p: Panel, key: string, at: { left: number; top: number }, byKey: boolean): void {
	p.card.close();
	const opened = p.layout.drawn.find(drawn => drawn.key === key);
	p.setMenu({ key, at, byKey, again: opened === undefined ? null : runAgainItem(opened.row) });
}

/** The class of the list item of a chop drawn: while it is dragged, and where a drag would land. */
export function rowClass({ drag, dropMark, editedKey }: Pick<Panel, "drag" | "dropMark" | "editedKey">, key: string) {
	const names = ["chops-panel-item"];
	if (editedKey === key) names.push("editing");
	if (drag?.key === key) names.push("dragging");
	return [...names, ...markClass(dropMark, key)].join(" ");
}

/** The class that draws the line of a drop at what has this key. */
function markClass(mark: ChopDropMark, key: string): string[] {
	return mark !== null && "key" in mark && sameChopName(mark.key, key) ? [`drop-${mark.side}`] : [];
}

/** Whether an event of a row's list item came from its card, which is inside it in the page but not over the row. */
function fromCard(target: EventTarget): boolean {
	return target instanceof Element && target.closest("[data-hover-card]") !== null;
}

/** Show a row's card, or put it away when it shows, as Space does. */
function toggleCard(p: Panel, key: string): void {
	if (p.card.shown === key) p.card.close();
	else p.card.open(key, "keys");
}

/** Move the keyboard from what has this key to another tile, row, or heading, or up to the search box. Answers whether it did. */
function moveFrom(p: Panel, from: string, key: string): boolean {
	const tiles = p.layout.favorites.filter(tile => tile.key !== p.editedKey).length;
	const next = listMove(key, p.keys.indexOf(from), { count: p.keys.length, tiles, columns: tileColumns(p.tilesRef.current) });
	const target = next === "search" ? p.searchRef.current : next === null ? null : controlsWith(ROWS)[next] ?? null;
	target?.focus();
	return target !== null;
}

/** The keys of a row or tile itself: the arrows move between them, Space shows its card, and Enter runs it. A row's buttons keep their own. */
function onRowKey(p: Panel, placed: PlacedChop, event: ReactKeyboardEvent<HTMLElement>): void {
	if (event.target !== event.currentTarget) return;
	const { key, row } = placed;
	const act = { card: () => toggleCard(p, key), run: () => choose(p, row, 1), move: () => moveFrom(p, key, event.key), nothing: () => false }[plainRowKey(event)];
	if (act() !== false) event.preventDefault();
}

function setGroupOpen(p: Panel, group: PlacedGroup, open: boolean): void {
	// The card of one of its rows goes with the row.
	p.card.close();
	if (p.model.repository !== null) p.store.setChopGroupOpen(p.model.repository, group.id, open);
}

/** The keys of a group's heading: Right opens it, Left closes it, and the others move on. Enter and Space are its button's own. */
function onGroupKey(p: Panel, group: PlacedGroup, event: ReactKeyboardEvent<HTMLElement>): void {
	if (plainRowKey(event) === "move" && moveOnGroup(p, group, event.key)) event.preventDefault();
}

/** Open or close the group, or move on. Answers whether the key did something. */
function moveOnGroup(p: Panel, group: PlacedGroup, key: string): boolean {
	const open = groupKeyOpens(key, group.open);
	if (open === null) return moveFrom(p, group.key, key);
	setGroupOpen(p, group, open);
	return true;
}

/** Pick the result after the picked one, or before it. The keyboard stays in the search box. */
function pickNext(p: Panel, key: "ArrowDown" | "ArrowUp"): void {
	const next = p.picked === null ? null : rowAfterArrow(key, p.keys.indexOf(p.picked), p.keys.length);
	if (next !== null) p.setCurrent(p.keys[next]!);
}

/** Run the picked result, or say why it cannot run, as nothing on screen changes then. */
function runPicked(p: Panel): void {
	const row = p.model.rows.find(row => row.chop.name === p.picked);
	if (row === undefined) return;
	if (row.blocked !== null) setSaid(p, row.blocked);
	choose(p, row, 1);
}

function onSearchKey(p: Panel, event: ReactKeyboardEvent<HTMLInputElement>): void {
	// An input method's own Enter and arrows choose what it writes.
	if (event.nativeEvent.isComposing) return;
	const key = searchBoxKey(event, p.model.searching);
	if (key === "nothing") return;
	event.preventDefault();
	({ run: () => runPicked(p), next: () => pickNext(p, "ArrowDown"), previous: () => pickNext(p, "ArrowUp"), list: () => controlsWith(ROWS)[0]?.focus() })[key]();
}

/** Typing on a row, or on one of its buttons, starts a search with what was typed. */
function onListKey(p: Panel, event: ReactKeyboardEvent<HTMLElement>): void {
	const box = p.searchRef.current;
	if (box === null || (event.target as Element).closest(ROWS) === null) return;
	const taken = [event.defaultPrevented, event.nativeEvent.isComposing].includes(true);
	if (!startsSearch(event, { taken, altGraph: event.getModifierState("AltGraph") })) return;
	event.preventDefault();
	p.setQuery(event.key);
	box.focus();
}

/** What the panel listens for on a row and a tile alike: its card, its drag, and its keys. */
function chopEvents(p: Panel, placed: PlacedChop): HTMLAttributes<HTMLElement> {
	const { key } = placed;
	const hover = p.card.row(key);
	return {
		onFocus: event => {
			p.setCurrent(key);
			hover.onFocus(event);
		},
		onBlur: hover.onBlur,
		onPointerDown: event => onRowPointerDown(p, placed, event),
		onPointerMove: event => {
			// No card comes while a row is pressed, as the press may become a drag, or beside an open menu.
			if (p.press.current !== null) onRowPointerMove(p, event);
			else if (p.menu === null) hover.onPointerMove(event);
		},
		onPointerLeave: hover.onPointerLeave,
		onPointerUp: event => onRowPointerUp(p, event),
		onPointerCancel: () => onRowPointerCancel(p),
		onLostPointerCapture: () => onRowPointerCancel(p),
		onKeyDown: event => onRowKey(p, placed, event),
	};
}

/** A row's events: a click on it shows its card, and a double click edits it. */
function rowEvents(p: Panel, placed: PlacedChop): HTMLAttributes<HTMLElement> {
	return {
		...chopEvents(p, placed),
		onClick: event => {
			if (!p.dragged.current && rowControlOf(event.target) === "main") p.card.open(placed.key, "pointer");
		},
		onDoubleClick: event => {
			if (rowControlOf(event.target) === "main") openChop(p, placed, "edit");
		},
	};
}

/** Do what a button of a chop's card says, with the keyboard on its row or tile, which stays when the card goes. */
function fromItsRow(p: Panel, key: string, act: () => void): void {
	const row = drawnTarget("main", [key]);
	if (row !== null) p.card.focusQuietly(row);
	act();
}

function rowCard(p: Panel, placed: PlacedChop) {
	const { key, row } = placed;
	return p.card.shown === key && (
		<ChopCard
			row={row}
			lines={chopCardLines(p.state, row, p.model.list, p.repositoryName)}
			editBlocked={p.editBlocked}
			parts={p.card}
			actions={{
				onFavorite: () => toggleFavorite(p, placed, "main"),
				onCopy: () => void copyChop(p, row.chop),
				onOpen: () => fromItsRow(p, key, () => openChop(p, placed, "edit")),
				onRun: clicks => row.blocked === null && fromItsRow(p, key, () => choose(p, row, clicks)),
			}}
		/>
	);
}

/** Whether the panel's shortcut gives this the keyboard: the first thing listed, while there is no search box. */
function takesPanelFocus(p: Panel, key: string): boolean {
	return !p.model.searches && p.keys[0] === key;
}

function chopTile(p: Panel, placed: PlacedChop, index: number) {
	const { key, row } = placed;
	return (
		<ChopTile
			row={row}
			tileKey={key}
			ids={{ text: textId(p, index), footer: footerId(p) }}
			open={p.card.shown === key || p.menu?.key === key}
			current={p.tabStop === key}
			focusTarget={takesPanelFocus(p, key)}
			on={chopEvents(p, placed)}
			// The click that ends a drag runs nothing. One without a pointer, as from a screen reader, always does.
			onRun={clicks => (clicks === 0 || !p.dragged.current) && choose(p, row, clicks)}
		/>
	);
}

function chopRow(p: Panel, placed: PlacedChop, index: number) {
	const { key, row, shared } = placed;
	return (
		<ChopRow
			row={row}
			rowKey={key}
			shared={shared}
			ids={{ picked: pickedId(p), text: textId(p, index), actions: actionsId(p, index), footer: footerId(p) }}
			open={p.card.shown === key}
			menuOpen={p.menu?.key === key}
			picked={p.picked === key}
			current={p.tabStop === key}
			focusTarget={takesPanelFocus(p, key)}
			on={rowEvents(p, placed)}
			onMenu={event => {
				const box = event.currentTarget.getBoundingClientRect();
				openMenuAt(p, key, { left: box.left, top: box.bottom }, false);
			}}
			onRun={clicks => choose(p, row, clicks)}
		/>
	);
}

/** A chop as listed, when it is not the one open in the panel, with its card after it while it shows. */
function chopView(p: Panel, placed: PlacedChop, index: number) {
	return (
		<>
			{placed.part === "favorites" ? chopTile(p, placed, index) : chopRow(p, placed, index)}
			{rowCard(p, placed)}
		</>
	);
}

/** What a contextmenu event on a row does: nothing on the row being edited, else it is the panel's, and opens the row's menu at the pointer or keeps the one open. */
export function rowContextMenuAction(edited: boolean, menu: Pick<ChopMenu, "key" | "byKey"> | null, key: string): "none" | "keep" | "open" {
	if (edited) return "none";
	// A browser may follow Shift+F10 with a contextmenu event; the menu the key opened stays where it is.
	return menu?.byKey && menu.key === key ? "keep" : "open";
}

/** What a key on a row does: nothing on the row being edited, else move the chop a step, or open its menu. */
export function rowKeyAction(edited: boolean, step: -1 | 0 | 1, opensMenu: boolean): { kind: "none" } | { kind: "step"; step: -1 | 1 } | { kind: "menu" } {
	if (edited) return { kind: "none" };
	if (step !== 0) return { kind: "step", step };
	return opensMenu ? { kind: "menu" } : { kind: "none" };
}

/** Where a menu opened from the keyboard goes: under the box of its control, or the window's corner when it is not drawn. */
export function underBox(box: { left: number; bottom: number } | undefined): { left: number; top: number } {
	return { left: box?.left ?? 0, top: box?.bottom ?? 0 };
}

/** How far a key moves a chop: Alt with Up or Down, and on a tile with Left or Right too. */
function stepOf(placed: PlacedChop, event: ReactKeyboardEvent): -1 | 0 | 1 {
	const sideways = placed.part === "favorites" ? { ArrowLeft: "ArrowUp", ArrowRight: "ArrowDown" }[event.key] : undefined;
	const { altKey, ctrlKey, metaKey, shiftKey } = event;
	return moveStep({ key: sideways ?? event.key, altKey, ctrlKey, metaKey, shiftKey });
}

function renderChop(p: Panel, placed: PlacedChop) {
	const { menu, editedKey } = p;
	const { key } = placed;
	const index = p.layout.drawn.indexOf(placed);
	return (
		<li
			key={key}
			data-chop-row={key}
			className={rowClass(p, key)}
			onContextMenu={event => {
				if (fromCard(event.target)) return;
				const action = rowContextMenuAction(key === editedKey, menu, key);
				if (action === "none") return;
				event.preventDefault();
				if (action === "open") openMenuAt(p, key, { left: event.clientX, top: event.clientY }, false);
			}}
			onKeyDown={event => {
				if (fromCard(event.target)) return;
				const action = rowKeyAction(key === editedKey, stepOf(placed, event), opensWorktreeMenu(event));
				if (action.kind === "none") return;
				event.preventDefault();
				if (action.kind === "step") {
					onRowStep(p, placed, action.step, event.target);
					return;
				}
				openMenuAt(p, key, underBox(drawnTarget("actions", [key])?.getBoundingClientRect()), true);
			}}
		>
			{key === editedKey ? editor(p) : chopView(p, placed, index)}
		</li>
	);
}

function newChopButton(p: Panel) {
	return (
		<button
			ref={p.newRef}
			type="button"
			className="icon-button chops-panel-new"
			aria-label={CHOPS_NEW_LABEL}
			aria-disabled={p.newBlocked !== null}
			title={p.newBlocked ?? CHOPS_NEW_LABEL}
			onClick={() => openNew(p)}
		>
			<PlusIcon />
		</button>
	);
}

/** What the search box does besides holding the text: its keys, and the picked result's card, which shows while the box has the keyboard. */
function searchInput(p: Panel): PanelFilterInput {
	const { picked } = p;
	return {
		ref: p.searchRef,
		onKeyDown: event => onSearchKey(p, event),
		onFocus: () => picked !== null && p.card.rest(picked),
		onBlur: event => picked !== null && p.card.row(picked).onBlur(event),
		"aria-controls": resultsId(p),
		"aria-activedescendant": picked === null ? undefined : pickedId(p),
	};
}

/** The search box, with a button for each kind in it, which shows only that kind until it is pressed again. */
function panelTools(p: Panel) {
	const { model } = p;
	return (
		<PanelFilter
			label={CHOPS_SEARCH_LABEL}
			placeholder={searchPlaceholder(model.total)}
			value={p.query}
			onChange={p.setQuery}
			focusTarget
			className={model.kinds ? "with-kinds" : ""}
			clearButton={false}
			input={searchInput(p)}
		>
			{model.kinds && (
				<span className="chops-panel-kinds">
					{CHOP_KINDS.map(kind => {
						const label = onlyKindLabel(kind, model.counts[kind]);
						return (
							<button key={kind} type="button" className="icon-button chops-panel-kind" data-chop-kind={kind} aria-label={label} aria-pressed={model.kind === kind} title={label} onClick={() => p.setKind(model.kind === kind ? null : kind)}>
								<ChopKindIcon kind={kind} />
							</button>
						);
					})}
				</span>
			)}
		</PanelFilter>
	);
}

/** Where a drag can drop a chop into Favorites while none is a favorite yet. */
function favoritesDrop(p: Panel) {
	return p.layout.favorites.length === 0 && p.drag !== null && (
		<p ref={p.dropZoneRef} className={p.drag.place?.favorite ? "chops-panel-drop active" : "chops-panel-drop"}>{CHOPS_FAVORITES_DROP}</p>
	);
}

function chopList(p: Panel, chops: readonly PlacedChop[], label: string, className = "", more: { id?: string; ref?: RefObject<HTMLUListElement | null> } = {}) {
	return chops.length > 0 && (
		<ul {...more} className={`chops-panel-list ${className}`.trim()} aria-label={`${label} of ${p.repositoryName}`}>
			{chops.map(chop => renderChop(p, chop))}
		</ul>
	);
}

function favoritesList(p: Panel) {
	// How the tiles stand decides only how a drag's line lies between them.
	const oneColumn = p.drag !== null && tileColumns(p.tilesRef.current) === 1;
	const tiles = chopList(p, p.layout.favorites, "Favorite chops", oneColumn ? "chops-panel-tiles one-column" : "chops-panel-tiles", { ref: p.tilesRef });
	return tiles && <><h3 className="chops-panel-section">{CHOPS_FAVORITES_HEADING}</h3>{tiles}</>;
}

function recentList(p: Panel) {
	const rows = chopList(p, p.layout.recent, "Recent chops");
	return rows && <><h3 className="chops-panel-section">{CHOPS_RECENT_HEADING}</h3>{rows}</>;
}

/** One group: its heading, and its rows while it is open. */
function groupView(p: Panel, group: PlacedGroup, index: number) {
	const rowsId = `${p.baseId}-group-${index}`;
	return (
		<div key={group.key} className={["chops-panel-group", ...markClass(p.dropMark, group.key)].join(" ")}>
			<ChopGroupHeading
				group={group}
				rowsId={rowsId}
				current={p.tabStop === group.key}
				focusTarget={takesPanelFocus(p, group.key)}
				onFocus={() => p.setCurrent(group.key)}
				onKeyDown={event => onGroupKey(p, group, event)}
				onToggle={() => setGroupOpen(p, group, !group.open)}
			/>
			{group.open && chopList(p, group.chops, `${group.word} chops`, "chops-panel-kids", { id: rowsId })}
		</div>
	);
}

/** The heading of the rest. With every chop shown a favorite, only while dragging, as the place to drop one out of Favorites. */
function restHeading(p: Panel) {
	const { otherHeading, other } = p.layout;
	const marked = p.dropMark !== null && "heading" in p.dropMark;
	return otherHeading !== null && (other.length > 0 || marked || (p.drag !== null && p.layout.groups.length === 0)) && <h3 className={marked ? "chops-panel-section drop-after" : "chops-panel-section"}>{otherHeading}</h3>;
}

/** A row after the last chop while there are few, to make another. */
function newRow(p: Panel) {
	return p.model.total <= CHOPS_WITH_NEW_ROW && (
		<button type="button" className="chops-panel-new-row" aria-disabled={p.newBlocked !== null} title={p.newBlocked ?? undefined} onClick={() => openNew(p)}>
			<PlusIcon />
			{CHOPS_NEW_LABEL}
		</button>
	);
}

function groupList(p: Panel) {
	const { groups } = p.layout;
	return groups.length > 0 && <><h3 className="chops-panel-section">{CHOPS_ALL_HEADING}</h3>{groups.map((group, index) => groupView(p, group, index))}</>;
}

function otherList(p: Panel) {
	return (
		<>
			{restHeading(p)}
			{chopList(p, p.layout.other, p.layout.otherHeading === null ? "Chops" : CHOPS_REST_HEADING)}
		</>
	);
}

/** What the list says when nothing matches, with a button that makes a chop of the name typed. */
function noMatchNote(p: Panel) {
	const { noMatch, query } = p.model;
	return noMatch !== null && (
		<PanelEmpty title={noMatch} action={p.editing === null && (
			<button type="button" className="button" aria-disabled={p.newBlocked !== null} title={p.newBlocked ?? undefined} onClick={() => openNew(p, query.trim())}>
				{newNamedChopLabel(query)}
			</button>
		)} />
	);
}

function rowLists(p: Panel) {
	return (
		<div id={resultsId(p)} role="group" aria-label={`Chops of ${p.repositoryName}`} onKeyDown={event => onListKey(p, event)}>
			{/* Always drawn, so a screen reader hears it fill. */}
			<div className="chops-panel-none" role="status">{noMatchNote(p)}</div>
			{favoritesDrop(p)}
			{favoritesList(p)}
			{recentList(p)}
			{groupList(p)}
			{otherList(p)}
			{newRow(p)}
		</div>
	);
}

/** The panel's state when it lists no chop: reading, none to list yet, or no worktree to list them for (issue 757). */
function emptyNote(p: Panel) {
	const { model } = p;
	if (model.empty === null) return null;
	if (model.reading) return <PanelLoading label={model.empty} rows={6} />;
	if (model.repository === null) return <PanelEmpty icon="chops" title="No worktree selected" text={model.empty} />;
	return <PanelEmpty icon="chops" title="No chops yet" text={model.empty} action={emptyNewButton(p)} />;
}

/** Whether the empty panel offers a button to make the first chop. */
export function offersEmptyNew({ model, newBlocked, editing }: Pick<Panel, "model" | "newBlocked" | "editing">): boolean {
	return model.empty !== null && !model.reading && newBlocked === null && editing === null;
}

function emptyNewButton(p: Panel) {
	return offersEmptyNew(p) && (
		<button type="button" className="button small chops-panel-empty-new" data-side-panel-focus="state" onClick={() => openNew(p)}>{CHOPS_NEW_LABEL}</button>
	);
}

function panelBody(p: Panel) {
	return (
		<>
			{p.editorOnTop && editor(p)}
			{p.model.failure !== null && (
				<PanelError title="Could not read the chops" detail={p.model.failure} onRetry={() => p.model.repository !== null && readListedAgain(p.store, p.model.repository)} />
			)}
			{emptyNote(p)}
			{p.listed && rowLists(p)}
		</>
	);
}

/** What the live region says, with a no-break space on every other change, so the same words said again are heard again. */
export function saidText(said: { text: string; odd: boolean }): string {
	return said.text === "" ? "" : `${said.text}${said.odd ? "\u00a0" : ""}`;
}

function rowMenu(p: Panel) {
	const { menu, menuFor } = p;
	if (menu === null || menuFor === null) return null;
	return (
		<WorktreeMenu<ChopRowMenuId>
			label={chopRowMenuLabel(menuFor.row.chop.name)}
			items={chopRowMenuItems({ ...menuFor.row, again: menu.again }, p.editBlocked)}
			at={menu.at}
			onClose={backToRow => {
				p.setMenu(null);
				const button = backToRow ? drawnTarget("actions", [menu.key]) : null;
				if (button !== null) p.card.focusQuietly(button);
			}}
			onChoose={id => chooseFromMenu(p, menuFor, id)}
		/>
	);
}

/** The footer: while searching its keys, unless the picked result cannot run; else where the next run goes. */
function panelFooter(p: Panel) {
	const reason = p.model.searching ? searchFooterReason(p.model.rows, p.picked) : p.model.footer;
	if (reason === null) return <FooterKeys keys={CHOPS_SEARCH_KEYS} className="chops-panel-keys" />;
	return <p id={footerId(p)} className="chops-panel-footer" title={reason}>{reason}</p>;
}

function panelView(p: Panel) {
	return (
		<SidePanelShell
			view="chops"
			className="chops-view"
			titleId={p.titleId}
			closeLabel={CHOPS_CLOSE_LABEL}
			actions={newChopButton(p)}
			toolbar={p.listed && p.model.searches && panelTools(p)}
			footer={p.listed && panelFooter(p)}
			onBodyScroll={p.scrolled}
			extra={
				<>
					<p className="visually-hidden" role="status" aria-live="polite">{saidText(p.said)}</p>
					{rowMenu(p)}
				</>
			}
		>
			{panelBody(p)}
		</SidePanelShell>
	);
}

/**
 * While the search box has the keyboard, the picked result is in view and
 * its card shows. After `useHoverCard`, whose effect closes the card of the
 * search before; the card comes after a rest, which the scroll leaves be.
 */
function usePickedResult({ picked, query, kind, searchRef, card }: Pick<Panel, "picked" | "query" | "kind" | "searchRef" | "card">): void {
	useEffect(() => {
		if (picked === null || document.activeElement !== searchRef.current) return;
		drawnTarget("main", [picked])?.scrollIntoView?.({ block: "nearest" });
		card.rest(picked);
	}, [picked, query, kind]);
}

/**
 * The chops panel, on the right of the workspace: the chops of the selected
 * worktree's repository, commands and prompts in one list: the favorites as
 * tiles (ChopTile.tsx), and the others each on one line (ChopRow.tsx), with
 * the recent ones first and in groups by their first word once there are many
 * (../chops-panel-layout.ts). A chop's text, where it runs, and where it comes from are
 * in its card (ChopCard.tsx), which shows on hover or keyboard focus, so
 * what runs can be read before it runs. With more than a few chops a search
 * box finds them, best match first (chop-search.ts), and shows one kind
 * only; the arrows pick a result and Enter runs it. Run, Send, or
 * Copy goes through the palette's path (`runChopIn`), which asks before a
 * repository chop's first run. The footer says where the next run goes, or
 * why nothing can run. Its Close button only hides it: the saved chops and
 * "Use chops" stay as they are.
 *
 * Its "+" makes a chop in a form above the list. A double click on a row,
 * its right-click menu, or its card's Edit changes one of the person's own
 * chops in place; the menu also asks before deleting it; a chop from
 * `.timber/chops.json` is only shown. Each save writes the whole personal
 * list, as Settings, Chops does, from what is saved when it starts.
 */
export function ChopsPanel() {
	const p = panelOf(usePanelHooks());
	useEffect(() => {
		focusAim(p);
	});
	// The latest render's, for the frame loop in `scrollWhileDragging`, which outlives the render that started it.
	p.showDropRef.current = dragged => showDrop(p, dragged);
	useDragRelease(p);
	usePickedResult(p);
	// A file chop shown that is no longer listed here closes, so nothing waits on a view that is not drawn.
	const viewGone = p.editing?.mode === "view" && editor(p) === null;
	useEffect(() => {
		if (viewGone && panelEdit.editing?.mode === "view") {
			p.focusNext.current = null;
			setEditing(null);
		}
	});
	// A menu whose row left the list is put away, so it does not come back with a chop of that name.
	useEffect(() => {
		if (p.menu !== null && p.menuFor === null) p.setMenu(null);
	});
	return panelView(p);
}

/**
 * Shows or hides the chops panel from the keyboard, as its rail button
 * does. It draws nothing. It listens on the window in the
 * capture phase, so it hears the keys of a focused terminal too. The key is
 * taken from the page only when it showed or hid the panel: with chops off,
 * a dialog open, or Timber not ready, it goes on as if the app had no such
 * key.
 */
export function ChopsShortcut() {
	const store = useStore();
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (!takesChopsPanelKey(event, store.getState(), isMac())) return;
			event.preventDefault();
			// A held chord shows or hides the panel once.
			if (!event.repeat) toggleChopsPanel(store);
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [store]);
	return null;
}
