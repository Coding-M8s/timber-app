import { type KeyboardEvent as ReactKeyboardEvent, type PointerEvent, type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { type ChopArrangement, type ChopArrangements, type ChopPlace, arrangeChops, describeChopAtEnd, describeChopPlace, placeChop, stepChop, toggleChopFavorite, withChopArrangement } from "../../shared/chop-order";
import { withFileChopSound } from "../../shared/chop-sounds";
import { type ChopKind, type ChopList, type ListedChop, type PersonalChop, listedChops, sameChopName } from "../../shared/chops";
import type { SoundChoice } from "../../shared/sound-setting";
import {
	blankChopForm, chopEditBlockedReason, chopFormNotes, chopTargetOf, chopsWithSaved, chopsWithout, describeChopDelete, panelChopScopeOptions,
} from "../chop-format";
import {
	type ChopDrag, type Editing, type FormEditing, type PanelRepository, arrangementToSave, cancelTarget, chopOpening, chopRunRepository, chopSaveStep, formEditing, openFormControl, openedChange, sameDrag,
	savedChopOrder, soundSaveSaid,
} from "../chops-panel-steps";
import {
	CHOPS_CLOSE_LABEL, CHOPS_FAVORITES_DROP, CHOPS_FAVORITES_HEADING, CHOPS_FILTER_LABEL, CHOPS_NEW_LABEL, CHOPS_PANEL_ID, CHOPS_REST_HEADING, CHOPS_TABS,
	MOVE_CHOP_HINT, type ChopOpenMode, type ChopRowMenuId, type ChopsPanelModel, type ChopsPanelRow, chopDropPlace, chopsDragScroll, listedChopArrangement, pendingChopRenames, chopMatches, chopRowMenuItems, chopRowMenuLabel, chopTextIsLong, chopsNewBlockedReason, chopsPanelModel, chopsTabAfterKey, chopsTabLabel,
	favoriteChopHint, favoriteChopLabel, moveChopLabel, takesChopsPanelKey,
} from "../chops-panel-format";
import { MOVE_REPOSITORY_SHORTCUTS, dragsNow, moveStep } from "../repository-drag";
import { shownChopOrder } from "../store/state";
import { describeSoundOutcome } from "../notifications-format";
import { runChopIn } from "../palette-run";
import { useAppState, useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { WORKTREE_MENU_SHORTCUTS, opensWorktreeMenu } from "../worktree-menu-format";
import { ChopFormView, DeleteChopView, FileChopView } from "./ChopEditor";
import { estimateTerminalSize } from "../terminal-look";
import { WorktreeMenu } from "./WorktreeMenu";
import { PanelEmpty, PanelError, PanelLoading } from "./SidePanelStates";
import { SidePanelShell, toggleSidePanel, useSidePanelFocus } from "./SidePanel";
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
type RowControl = "handle" | "star" | "actions" | "run" | "text";
const ROW_CONTROLS: readonly RowControl[] = ["handle", "star", "actions", "run", "text"];

/** Where the keyboard goes once the panel is drawn again. */
type FocusAim = "form" | "cancel" | "close" | "new" | { back: string | null } | { run: string; list: ChopList | null } | { control: RowControl; name: string };

/** Which control of a row an element is, or the handle when it is none of them. */
function rowControlOf(element: EventTarget | null): RowControl {
	if (!(element instanceof HTMLElement)) return "handle";
	return ROW_CONTROLS.find(control => element.closest(`[data-chop-${control}]`) !== null) ?? "handle";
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
	name: string;
	at: { left: number; top: number };
	byKey: boolean;
}

/** A drag's state and the refs it reads its place from. */
function useDragRefs() {
	const [drag, setDrag] = useState<ChopDrag | null>(null);
	const press = useRef<{ name: string; pointerId: number; startY: number; dragging: boolean } | null>(null);
	/** Where the pointer of a drag is, and the frame that scrolls the list for it, if one waits. */
	const pointerY = useRef(0);
	const scrollFrame = useRef<number | null>(null);
	const showDropRef = useRef<((name: string, y: number) => void) | null>(null);
	const restHeadingRef = useRef<HTMLHeadingElement>(null);
	const dropZoneRef = useRef<HTMLParagraphElement>(null);
	return { drag, setDrag, press, pointerY, scrollFrame, showDropRef, restHeadingRef, dropZoneRef };
}

/** Where the keyboard goes next, and the controls it can go to. */
function useFocusRefs() {
	const focusNext = useRef<FocusAim | null>(null);
	const nameRef = useRef<HTMLInputElement>(null);
	const cancelRef = useRef<HTMLButtonElement>(null);
	const closeRef = useRef<HTMLButtonElement>(null);
	const newRef = useRef<HTMLButtonElement>(null);
	return { focusNext, nameRef, cancelRef, closeRef, newRef };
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
	const [tab, setTab] = useState<ChopKind>("command");
	const [query, setQuery] = useState("");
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
		store, state, titleId, baseId, tab, setTab, query, setQuery,
		editing, saving, failure, tried, soundProblem, customSoundPath, soundSaving,
		menu, setMenu, said, setSaidState, arrangeTicket, ...dragRefs, ...focusRefs,
	};
}

type PanelHooks = ReturnType<typeof usePanelHooks>;

/** What the panel lists, for which repository, and why it cannot change or make a chop now. */
function listingOf({ state, tab, query }: Pick<PanelHooks, "state" | "tab" | "query">) {
	const model = chopsPanelModel(state, tab, query);
	const repositoryName = state.repositories.find(repository => repository.path === model.repository)?.name ?? "the repository";
	const listedRepository: PanelRepository | null = model.repository === null ? null : { path: model.repository, name: repositoryName };
	const editBlocked = chopEditBlockedReason(state.preferencesProblem);
	const newBlocked = chopsNewBlockedReason(model, editBlocked);
	return { model, repositoryName, listedRepository, editBlocked, newBlocked, listed: model.failure === null && model.empty === null };
}

/** How what is open in the panel stands against the list: its chop's problem as typed, and the row it takes the place of. */
export function editedParts(editing: Editing | null, chops: readonly PersonalChop[], model: Pick<ChopsPanelModel, "rows" | "repository">) {
	const original = editing?.mode === "edit" ? editing.target : null;
	const form = formEditing(editing);
	const check = form === null ? null : chopsWithSaved(chops, original, form.form);
	const editedIndex = editing === null ? -1 : model.rows.findIndex(row => isEditedRow(editing, row.chop, model.repository));
	return {
		formOpen: form !== null,
		original,
		problem: check !== null && !check.ok ? check.problem : null,
		editedIndex,
		// In place of its row when the row shows; otherwise, as for a new chop, above the list.
		editorOnTop: editing !== null && editedIndex === -1,
	};
}

/** The rows in their two parts, and whether a drag would land after the rest's heading. Each row's ids count across both parts, so they stay unique. */
export function rowParts(rows: readonly ChopsPanelRow[], drag: ChopDrag | null) {
	const favoriteRows = rows.filter(row => row.favorite);
	const otherRows = rows.filter(row => !row.favorite);
	return { favoriteRows, otherRows, dropAfterHeading: drag !== null && !drag.place.favorite && drag.place.before === null && otherRows.length === 0 };
}

/** Everything one render of the panel draws from. */
function panelOf(hooks: PanelHooks) {
	const listing = listingOf(hooks);
	const { model } = listing;
	const { menu } = hooks;
	return {
		...hooks,
		...listing,
		...editedParts(hooks.editing, hooks.state.preferences.chops, model),
		...rowParts(model.rows, hooks.drag),
		menuRow: menu === null ? null : model.rows.find(row => row.chop.name === menu.name) ?? null,
	};
}

type Panel = ReturnType<typeof panelOf>;

function setEditing(next: Editing | null): void {
	changePanelEdit({ editing: next });
}

function setSaid({ setSaidState }: Pick<Panel, "setSaidState">, text: string): void {
	setSaidState(last => ({ text, odd: !last.odd }));
}

function tabId(p: Panel, kind: ChopKind): string {
	return `${p.baseId}-tab-${kind}`;
}

function listId(p: Panel): string {
	return `${p.baseId}-list`;
}

function footerId(p: Panel): string {
	return `${p.baseId}-footer`;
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

function controlTarget(aim: Extract<FocusAim, { control: RowControl }>): HTMLElement | null {
	return controlsWith(`[data-chop-${aim.control}]`).find(control => sameChopName(control.getAttribute(`data-chop-${aim.control}`) ?? "", aim.name)) ?? null;
}

function backTarget(p: Panel, aim: Extract<FocusAim, { back: string | null }>): HTMLElement | null {
	// Back to the row it was opened from, whose actions button is drawn again once the row is.
	return controlsWith("[data-chop-actions]").find(button => aim.back !== null && sameChopName(button.dataset.chopActions ?? "", aim.back)) ?? p.newRef.current;
}

function runTarget(p: Panel, aim: Extract<FocusAim, { run: string }>): HTMLElement | null {
	const target = controlsWith("[data-chop-run]").find(row => sameChopName(row.dataset.chopRun ?? "", aim.run)) ?? null;
	// Read again and still not listed, such as a chop for every repository that one for this repository hides.
	if (target === null && p.model.list !== aim.list) return p.newRef.current;
	return target;
}

/** The element a focus aim names, once it is drawn, or null while it is not. */
function focusAimTarget(p: Panel, aim: FocusAim): HTMLElement | null {
	if (typeof aim === "string") return fixedAimTarget(p, aim);
	if ("control" in aim) return controlTarget(aim);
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
	target.focus();
}

function onTabKey(p: Panel, event: ReactKeyboardEvent<HTMLDivElement>): void {
	const next = chopsTabAfterKey(p.tab, event.key);
	if (next === null) return;
	event.preventDefault();
	p.setTab(next);
	document.getElementById(tabId(p, next))?.focus();
}

function choose(p: Panel, row: ChopsPanelRow, clicks: number): void {
	// Not `disabled`, so the button keeps the keyboard while a session starts, and says why with its tooltip and the footer.
	// A double click chooses once: a prompt to a running agent waits for nothing, so a second click would send it again.
	const repository = chopRunRepository(p.model, clicks);
	const selection = p.state.selection;
	if (repository === null || selection === null) return;
	// Copying shows nothing new, so the view the person is on stays. The panel stays open, so the keyboard stays on the Run that was clicked.
	runChopIn(p.store, repository, selection.worktree, row.chop.name, () => estimateTerminalSize(document.getElementById("workspace-panel")), { showSession: row.action !== "copy", keepKeyboard: true });
}

function start(p: Panel, next: Editing, aim: FocusAim): void {
	p.focusNext.current = aim;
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

function openNew(p: Panel): void {
	const { listedRepository } = p;
	if (p.newBlocked !== null || listedRepository === null || busyElsewhere(p)) return;
	start(p, { mode: "new", repository: listedRepository, form: blankChopForm(p.tab, listedRepository.path) }, "form");
}

/** A row's menu entry: Copy prompt puts the text on the clipboard and says so; the others open the chop in the panel. */
function chooseFromMenu(p: Panel, chop: ListedChop, id: ChopRowMenuId): void {
	if (id !== "copy") return openChop(p, chop, id);
	void p.store.copyText(chop.text).then(() => setSaid(p, `Copied ${chop.name}.`));
}

function openChop(p: Panel, chop: ListedChop, mode: ChopOpenMode): void {
	const { listedRepository } = p;
	if (listedRepository === null || busyElsewhere(p)) return;
	const opening = chopOpening(chop, mode, listedRepository, p.editBlocked, p.state.preferences.chops);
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

/** Save the chops whole, or with the order on screen when a rename changed it. */
function savePanelChops(store: AppStore, chops: PersonalChop[], chopOrder: ChopArrangements | null) {
	return chopOrder === null ? store.savePreferences({ chops }) : store.saveChopOrder(chopOrder, { chops });
}

/** The keeper reads the selected worktree's repository again; with none selected, the list on screen is read here. */
function readListedAgain(store: AppStore, repository: string): void {
	if (store.getState().chops?.repository === repository) void store.readChops(repository);
}

async function persist(p: Panel, chops: PersonalChop[], repository: string, done: () => void, chopOrder: ChopArrangements | null = null): Promise<void> {
	const { store } = p;
	changePanelEdit({ saving: true, failure: null });
	const result = await savePanelChops(store, chops, chopOrder);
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

/** Once a form's chop is saved: its tab shows, the filter shows it, and the keyboard goes to its row. */
function closeSavedForm(p: Panel, chop: PersonalChop, listAtSave: ChopList | null): void {
	changePanelEdit({ tried: false });
	p.setTab(chop.kind);
	if (!chopMatches(chop, p.query)) p.setQuery("");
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
	void persist(p, chops, editing.repository.path, () => closeSavedForm(p, chop, listAtSave), renamed);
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
function arrange(p: Panel, name: string, change: (chops: readonly ListedChop[], arrangement: ChopArrangement) => ChopArrangement, control: RowControl): void {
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
	const shown = arrangeChops(chops, listedNext).filter(({ chop }) => chop.kind === p.tab && chopMatches(chop, p.query));
	p.focusNext.current = { control, name };
	setSaid(p, describeChopPlace(shown, name));
	const ticket = ++p.arrangeTicket.current;
	void store.saveChopOrder(withChopArrangement(order, repository, next)).then(result => {
		if (result.outcome !== "saved" && ticket === p.arrangeTicket.current) setSaid(p, `The order of the chops could not be saved: ${result.message}`);
	});
}

function place(p: Panel, name: string, at: ChopPlace, control: RowControl): void {
	arrange(p, name, (chops, arrangement) => placeChop(chops, arrangement, name, at), control);
}

function toggleFavorite(p: Panel, name: string): void {
	arrange(p, name, (chops, arrangement) => toggleChopFavorite(chops, arrangement, name), "star");
}

function onRowStep(p: Panel, row: ChopsPanelRow, step: -1 | 1, from: EventTarget | null): void {
	// From the store, as `arrange` reads it: a second key can come before the panel is drawn again.
	const now = chopsPanelModel(p.store.getState(), p.tab, p.query);
	const at = stepChop(now.arranged, now.rows, row.chop.name, step);
	if (at === null) setSaid(p, describeChopAtEnd(row.chop.name, row.favorite, step));
	else place(p, row.chop.name, at, rowControlOf(from));
}

// Dragging a row by its handle: a line shows where it will land, and a drop above the rest's heading pins it.
function dropPlaceAt(p: Panel, name: string, y: number): ChopPlace {
	const slots = p.model.rows.filter(row => row.chop.name !== name).flatMap(row => {
		const box = panelElement()?.querySelector<HTMLElement>(`[data-chop-row="${CSS.escape(row.chop.name)}"]`)?.getBoundingClientRect();
		return box === undefined ? [] : [{ name: row.chop.name, favorite: row.favorite, middle: box.top + box.height / 2 }];
	});
	const heading = p.restHeadingRef.current?.getBoundingClientRect();
	const zone = p.dropZoneRef.current?.getBoundingClientRect();
	const line = heading !== undefined ? heading.top + heading.height / 2 : zone !== undefined ? zone.bottom : null;
	return chopDropPlace(slots, line, y);
}

function onHandlePointerDown(p: Panel, name: string, event: PointerEvent<HTMLButtonElement>): void {
	if (event.button !== 0 || p.editBlocked !== null || panelEdit.saving) return;
	p.press.current = { name, pointerId: event.pointerId, startY: event.clientY, dragging: false };
}

/** The press of a handle the pointer of `event` made, or null. */
function pressOf(p: Pick<Panel, "press">, event: PointerEvent<HTMLButtonElement>) {
	const current = p.press.current;
	return current && current.pointerId === event.pointerId ? current : null;
}

/** Scroll the list for a drag at the next frame, unless that frame waits already. */
function scrollAtNextFrame(p: Panel): void {
	if (p.scrollFrame.current === null) p.scrollFrame.current = requestAnimationFrame(() => scrollWhileDragging(p));
}

function onHandlePointerMove(p: Panel, event: PointerEvent<HTMLButtonElement>): void {
	const current = pressOf(p, event);
	if (current === null) return;
	// Let go somewhere the handle did not hear, such as beside it before the drag began: the press is over.
	if (event.buttons === 0) {
		onHandlePointerCancel(p);
		return;
	}
	if (!dragsNow(current, event)) return;
	p.pointerY.current = event.clientY;
	showDropAt(p, current.name, event.clientY);
	scrollAtNextFrame(p);
}

/** Show where a dragged chop would land for a pointer at `y`. */
function showDropAt(p: Panel, name: string, y: number): void {
	const next = { name, place: dropPlaceAt(p, name, y) };
	p.setDrag(last => (sameDrag(last, next) ? last : next));
}

function onHandlePointerUp(p: Panel, event: PointerEvent<HTMLButtonElement>): void {
	const current = p.press.current;
	if (!current || current.pointerId !== event.pointerId) return;
	p.press.current = null;
	p.setDrag(null);
	if (current.dragging) place(p, current.name, dropPlaceAt(p, current.name, event.clientY), "handle");
}

function onHandlePointerCancel(p: Pick<Panel, "press" | "setDrag">): void {
	p.press.current = null;
	p.setDrag(null);
}

type DragScroll = Pick<Panel, "scrollFrame" | "press" | "pointerY" | "showDropRef">;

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
	if (scrollForPointer(body, p.pointerY.current)) followScroll(p, current.name);
}

/** The press of a handle while it drags a chop, or null. */
function draggingPress({ press }: Pick<Panel, "press">) {
	return press.current?.dragging ? press.current : null;
}

/** The panel's scrolling list, while it is drawn. */
function scrollingList(): HTMLElement | null {
	return panelElement()?.querySelector<HTMLElement>(".chops-panel-body") ?? null;
}

/** Scroll the list a step for a pointer at `y` near or past its ends; whether it moved. */
function scrollForPointer(body: HTMLElement, y: number): boolean {
	const box = body.getBoundingClientRect();
	const step = chopsDragScroll(y, box.top, box.bottom);
	if (step === 0) return false;
	const before = body.scrollTop;
	body.scrollTop = before + step;
	return body.scrollTop !== before;
}

/** Where the dragged chop would land follows the scroll, and the list scrolls again at the next frame. */
function followScroll(p: DragScroll, name: string): void {
	p.showDropRef.current?.(name, p.pointerY.current);
	p.scrollFrame.current = requestAnimationFrame(() => scrollWhileDragging(p));
}

// While a handle is pressed: a release the handle did not hear ends the press, and Escape puts a drag away, wherever the keyboard is.
function useDragRelease(p: Pick<Panel, "press" | "setDrag" | "scrollFrame">): void {
	useEffect(() => {
		const onUp = (event: globalThis.PointerEvent) => {
			if (p.press.current?.pointerId === event.pointerId) onHandlePointerCancel(p);
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || !p.press.current?.dragging) return;
			event.preventDefault();
			event.stopPropagation();
			onHandlePointerCancel(p);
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
			onDelete={editing.mode === "edit" ? () => start(p, { mode: "delete", repository, target: editing.target, from: editing }, "cancel") : undefined}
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

function openMenuAt(p: Panel, row: ChopsPanelRow, at: { left: number; top: number }, byKey: boolean): void {
	p.setMenu({ name: row.chop.name, at, byKey });
}

function actionsButton(p: Panel, name: string): HTMLElement | null {
	const index = p.model.rows.findIndex(row => row.chop.name === name);
	return index === -1 ? null : document.getElementById(actionsId(p, index));
}

function lastOf(rows: readonly ChopsPanelRow[]): string | null {
	return rows.at(-1)?.chop.name ?? null;
}

export function rowClass({ drag, favoriteRows, otherRows }: Pick<Panel, "drag" | "favoriteRows" | "otherRows">, row: ChopsPanelRow) {
	const names = ["chops-panel-item"];
	if (drag === null) return names[0];
	if (drag.name === row.chop.name) names.push("dragging");
	if (drag.place.favorite === row.favorite && drag.place.before !== null && sameChopName(drag.place.before, row.chop.name)) names.push("drop-before");
	if (drag.place.before === null && drag.place.favorite === row.favorite && lastOf(row.favorite ? favoriteRows : otherRows) === row.chop.name) names.push("drop-after");
	return names.join(" ");
}

function rowHandle(p: Panel, row: ChopsPanelRow) {
	return (
		<button
			type="button"
			className="icon-button chops-panel-handle"
			data-chop-handle={row.chop.name}
			aria-label={moveChopLabel(row.chop.name)}
			aria-keyshortcuts={MOVE_REPOSITORY_SHORTCUTS}
			aria-disabled={p.editBlocked !== null}
			title={p.editBlocked ?? MOVE_CHOP_HINT}
			onPointerDown={event => onHandlePointerDown(p, row.chop.name, event)}
			onPointerMove={event => onHandlePointerMove(p, event)}
			onPointerUp={event => onHandlePointerUp(p, event)}
			onPointerCancel={() => onHandlePointerCancel(p)}
			onLostPointerCapture={() => onHandlePointerCancel(p)}
		>
			<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
				<circle cx="6" cy="4" r="1.1" />
				<circle cx="10" cy="4" r="1.1" />
				<circle cx="6" cy="8" r="1.1" />
				<circle cx="10" cy="8" r="1.1" />
				<circle cx="6" cy="12" r="1.1" />
				<circle cx="10" cy="12" r="1.1" />
			</svg>
		</button>
	);
}

function rowStar(p: Panel, row: ChopsPanelRow) {
	return (
		<button
			type="button"
			className={row.favorite ? "icon-button chops-panel-star favorite" : "icon-button chops-panel-star"}
			data-chop-star={row.chop.name}
			aria-label={favoriteChopLabel(row.chop.name)}
			aria-pressed={row.favorite}
			aria-disabled={p.editBlocked !== null}
			title={p.editBlocked ?? favoriteChopHint(row.favorite)}
			onClick={() => toggleFavorite(p, row.chop.name)}
		>
			<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill={row.favorite ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
				<path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" />
			</svg>
		</button>
	);
}

function rowHead(p: Panel, row: ChopsPanelRow) {
	return (
		<p className="chop-item-head" title={row.chop.source === "repository-file" ? "Double-click to view" : "Double-click to edit"} onDoubleClick={() => openChop(p, row.chop, "edit")}>
			<span className="chop-item-name" title={row.chop.name}>{row.chop.name}</span>{" "}
			<span className="chop-item-meta" title={row.sourceTitle}>{row.source}</span>
			{row.sound !== null && <span className="chop-item-meta chop-item-sound" title={row.soundTitle ?? undefined}>{row.sound}</span>}
		</p>
	);
}

function rowActions(p: Panel, row: ChopsPanelRow, index: number) {
	const menuOpen = p.menu?.name === row.chop.name;
	return (
		<button
			type="button"
			id={actionsId(p, index)}
			data-chop-actions={row.chop.name}
			className="icon-button chops-panel-actions"
			aria-label={chopRowMenuLabel(row.chop.name)}
			aria-haspopup="menu"
			aria-expanded={menuOpen}
			aria-keyshortcuts={WORKTREE_MENU_SHORTCUTS}
			// No tooltip while its menu is open: it would cover the menu.
			title={menuOpen ? undefined : chopRowMenuLabel(row.chop.name)}
			onClick={event => {
				const box = event.currentTarget.getBoundingClientRect();
				openMenuAt(p, row, { left: box.left, top: box.bottom }, false);
			}}
		>
			<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
				<circle cx="3.5" cy="8" r="1.25" />
				<circle cx="8" cy="8" r="1.25" />
				<circle cx="12.5" cy="8" r="1.25" />
			</svg>
		</button>
	);
}

function rowRun(p: Panel, row: ChopsPanelRow, index: number) {
	return (
		<button
			type="button"
			className="button quiet chops-panel-run"
			data-chop-run={row.chop.name}
			aria-label={row.label}
			aria-disabled={p.model.blocked !== null}
			aria-describedby={`${textId(p, index)} ${footerId(p)}`}
			title={p.model.blocked ?? row.label}
			onClick={event => choose(p, row, event.detail)}
		>
			{row.word}
		</button>
	);
}

/** A chop's text in two lines, with "Show all" when it is longer (issue 757). */
function ChopText({ id, name, text }: { id: string; name: string; text: string }) {
	const [whole, setWhole] = useState(false);
	const long = chopTextIsLong(text);
	return (
		<>
			{/* Focusable, so a long text that scrolls can be read by keyboard before it runs. */}
			<pre id={id} className={long && !whole ? "chops-panel-text clamped" : "chops-panel-text"} data-chop-text={name} tabIndex={0}>{text}</pre>
			{long && (
				<button type="button" className="text-button chops-panel-show-all" aria-expanded={whole} aria-controls={id} onClick={() => setWhole(value => !value)}>
					{whole ? "Show less" : "Show all"}
				</button>
			)}
		</>
	);
}

/** A row as listed, when it is not the chop open in the panel. */
function rowView(p: Panel, row: ChopsPanelRow, index: number) {
	return (
		<>
			{/* One grid, as the approved mock (issue 757): grip, star, the name with its text under it, ⋯, and Run. */}
			<div className="chops-panel-row">
				{rowHandle(p, row)}
				{rowStar(p, row)}
				<div className="chops-panel-main">
					{rowHead(p, row)}
					<ChopText id={textId(p, index)} name={row.chop.name} text={row.chop.text} />
				</div>
				{rowActions(p, row, index)}
				{rowRun(p, row, index)}
			</div>
		</>
	);
}

/** What a contextmenu event on a row does: nothing on the row being edited, else it is the panel's, and opens the row's menu at the pointer or keeps the one open. */
export function rowContextMenuAction(edited: boolean, menu: Pick<ChopMenu, "name" | "byKey"> | null, name: string): "none" | "keep" | "open" {
	if (edited) return "none";
	// A browser may follow Shift+F10 with a contextmenu event; the menu the key opened stays where it is.
	return menu?.byKey && menu.name === name ? "keep" : "open";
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

function renderRow(p: Panel, row: ChopsPanelRow) {
	const { menu, editedIndex } = p;
	const index = p.model.rows.indexOf(row);
	return (
		<li
			key={row.chop.name}
			data-chop-row={row.chop.name}
			className={rowClass(p, row)}
			onContextMenu={event => {
				const action = rowContextMenuAction(index === editedIndex, menu, row.chop.name);
				if (action === "none") return;
				event.preventDefault();
				if (action === "open") openMenuAt(p, row, { left: event.clientX, top: event.clientY }, false);
			}}
			onKeyDown={event => {
				const action = rowKeyAction(index === editedIndex, moveStep(event), opensWorktreeMenu(event));
				if (action.kind === "none") return;
				event.preventDefault();
				if (action.kind === "step") {
					onRowStep(p, row, action.step, event.target);
					return;
				}
				openMenuAt(p, row, underBox(document.getElementById(actionsId(p, index))?.getBoundingClientRect()), true);
			}}
		>
			{index === editedIndex ? editor(p) : rowView(p, row, index)}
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
			<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
				<path d="M8 3v10M3 8h10" />
			</svg>
		</button>
	);
}

function panelTools(p: Panel) {
	const { tab } = p;
	return (
		<div className="chops-panel-tools">
			<div className="chops-panel-tabs" role="tablist" aria-label={`Chops of ${p.repositoryName}`} onKeyDown={event => onTabKey(p, event)}>
				{CHOPS_TABS.map(kind => (
					<button
						key={kind}
						type="button"
						role="tab"
						id={tabId(p, kind)}
						className={kind === tab ? "chops-panel-tab selected" : "chops-panel-tab"}
						aria-selected={kind === tab}
						aria-controls={listId(p)}
						// Only the tab that shows is a tab stop. The arrows reach the other.
						tabIndex={kind === tab ? 0 : -1}
						onClick={() => p.setTab(kind)}
					>
						{chopsTabLabel(kind)} <span className="chops-panel-count">{p.model.counts[kind]}</span>
					</button>
				))}
			</div>
			<input
				type="search"
				className="filter chops-panel-filter"
				placeholder={CHOPS_FILTER_LABEL}
				aria-label={CHOPS_FILTER_LABEL}
				aria-controls={listId(p)}
				data-side-panel-focus=""
				value={p.query}
				onChange={event => p.setQuery(event.target.value)}
			/>
		</div>
	);
}

/** Where a drag can drop a chop into Favorites while none is a favorite yet. */
function favoritesDrop(p: Panel) {
	return p.favoriteRows.length === 0 && p.drag !== null && (
		<p ref={p.dropZoneRef} className={p.drag.place.favorite ? "chops-panel-drop active" : "chops-panel-drop"}>{CHOPS_FAVORITES_DROP}</p>
	);
}

/* With every chop of the tab a favorite, only while dragging, as the place to drop one out of Favorites. */
function restHeading(p: Panel) {
	return (p.otherRows.length > 0 || p.drag !== null) && (
		<h3 ref={p.restHeadingRef} className={p.dropAfterHeading ? "chops-panel-section drop-after" : "chops-panel-section"}>{CHOPS_REST_HEADING}</h3>
	);
}

function favoritesList(p: Panel) {
	return p.favoriteRows.length > 0 && (
		<>
			<h3 className="chops-panel-section">{CHOPS_FAVORITES_HEADING}</h3>
			<ul className="chops-panel-list" aria-label={`Favorite ${chopsTabLabel(p.tab).toLowerCase()} of ${p.repositoryName}`}>
				{p.favoriteRows.map(row => renderRow(p, row))}
			</ul>
			{restHeading(p)}
		</>
	);
}

function otherListLabel(p: Panel): string {
	return `${p.favoriteRows.length > 0 ? "Other " + chopsTabLabel(p.tab).toLowerCase() : chopsTabLabel(p.tab)} of ${p.repositoryName}`;
}

function otherList(p: Panel) {
	return p.otherRows.length > 0 && (
		<ul className="chops-panel-list" aria-label={otherListLabel(p)}>
			{p.otherRows.map(row => renderRow(p, row))}
		</ul>
	);
}

function rowLists(p: Panel) {
	return (
		<div id={listId(p)} role="tabpanel" aria-labelledby={tabId(p, p.tab)}>
			<p className="dialog-note chops-panel-none" role="status">{p.model.tabEmpty ?? ""}</p>
			{favoritesDrop(p)}
			{favoritesList(p)}
			{otherList(p)}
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
	const { menu, menuRow } = p;
	if (menu === null || menuRow === null) return null;
	return (
		<WorktreeMenu<ChopRowMenuId>
			label={chopRowMenuLabel(menuRow.chop.name)}
			items={chopRowMenuItems(menuRow.chop.source, p.editBlocked, menuRow.chop.kind)}
			at={menu.at}
			onClose={backToRow => {
				const name = menu.name;
				p.setMenu(null);
				if (backToRow) actionsButton(p, name)?.focus();
			}}
			onChoose={id => chooseFromMenu(p, menuRow.chop, id)}
		/>
	);
}

function panelView(p: Panel) {
	return (
		<SidePanelShell
			view="chops"
			className="chops-view"
			titleId={p.titleId}
			closeLabel={CHOPS_CLOSE_LABEL}
			actions={newChopButton(p)}
			toolbar={p.listed && panelTools(p)}
			footer={p.listed && <p id={footerId(p)} className="chops-panel-footer" title={p.model.footer}>{p.model.footer}</p>}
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
 * The chops panel, on the right of the workspace: the chops of the selected
 * worktree's repository in a Commands and a Prompts tab, each with its
 * count, a filter over names and text, and each chop's name, source, and
 * text, so what runs shows before it runs. Run, Send, or Copy goes through
 * the palette's path (`runChopIn`), which asks before a repository chop's
 * first run. The footer says where the next run goes, or why nothing can
 * run. Its Close button only hides it: the saved chops and "Use chops" stay
 * as they are.
 *
 * Its "+" makes a chop in a form above the list. A double click on a row's
 * name, its right-click menu, or its actions button changes one of the
 * person's own chops in place, or asks before deleting it; a chop from
 * `.timber/chops.json` is only shown. Each save writes the whole personal
 * list, as Settings, Chops does, from what is saved when it starts.
 */
export function ChopsPanel() {
	const p = panelOf(usePanelHooks());
	useEffect(() => {
		focusAim(p);
	});
	// The latest render's, for the frame loop in `scrollWhileDragging`, which outlives the render that started it.
	p.showDropRef.current = (name, y) => showDropAt(p, name, y);
	useDragRelease(p);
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
		if (p.menu !== null && p.menuRow === null) p.setMenu(null);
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
