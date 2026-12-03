import { type KeyboardEvent as ReactKeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { MAX_CHOPS_WIDTH, MIN_CHOPS_WIDTH, type SidePanelView } from "../../shared/layout";
import { CHOPS_BUTTON_ID, CHOPS_DEFINITION, CHOPS_PANEL_ID, CHOPS_WIDTH_LABEL } from "../chops-panel-format";
import { FILES_BUTTON_ID, SIDE_PANEL_SWITCH_LABEL, SIDE_PANEL_VIEW_LABELS, sidePanelViewButtonId } from "../files-panel-format";
import { CHANGES_BUTTON_ID, describeChangesViewNotes } from "../changes-panel-format";
import { describeBotsViewCount } from "../bots-format";
import { chopsWidthAfterDrag, chopsWidthAfterKey } from "../shell";
import { useAppState, useStore } from "../store/react";
import { offeredSidePanelViews, selectedWorktree, sidePanelShown, sidePanelView } from "../store/state";
import type { AppStore } from "../store/store";

/*
 * The side panel beside the workspace, which shows the chops, the files, or
 * the changes (see docs/architecture.md, "Chops panel", "File explorer", and
 * "The Changes view"). Each view
 * draws its own panel, with the same `id` and a `data-view`, and this module
 * keeps what they share: the keyboard as the panel shows, switches, and
 * hides, its edge, and the switch in its header.
 *
 * Where the keyboard goes is kept here, as the store knows nothing of the
 * page: the element that had focus when a button or a shortcut showed the
 * panel, and what should take focus once the view asked for is drawn. A
 * panel shown again at start-up, from the saved layout, takes nothing.
 */
let returnTo: HTMLElement | null = null;
let pendingFocus: { view: SidePanelView; on: "panel" | "switch" } | null = null;

function panelElement(): HTMLElement | null {
	return document.getElementById(CHOPS_PANEL_ID);
}

/** Focus what was asked for, once the panel of that view is drawn. Each view's panel calls this as it mounts. */
export function takeSidePanelFocus(view: SidePanelView): void {
	const panel = panelElement();
	if (pendingFocus === null || pendingFocus.view !== view || panel === null || panel.dataset.view !== view) return;
	const on = pendingFocus.on;
	pendingFocus = null;
	(on === "switch" ? document.getElementById(sidePanelViewButtonId(view)) ?? panel : panel).focus();
}

/** Ask a panel that mounts to take focus as it is drawn. */
export function useSidePanelFocus(view: SidePanelView): void {
	useEffect(() => takeSidePanelFocus(view), [view]);
}

/**
 * The title bar button of each view, where focus goes back when nothing else
 * can take it. The bots have no button of their own, so the Files button,
 * always there, takes it.
 */
const VIEW_BUTTON_IDS: Readonly<Record<SidePanelView, string>> = { chops: CHOPS_BUTTON_ID, files: FILES_BUTTON_ID, changes: CHANGES_BUTTON_ID, bots: FILES_BUTTON_ID };

/** How the resizer names the panel, for each view. */
const VIEW_WIDTH_NAMES: Readonly<Record<SidePanelView, string>> = { chops: "chops", files: "files", changes: "changes", bots: "bots" };

function giveFocusBack(view: SidePanelView): void {
	const target = returnTo !== null && returnTo.isConnected ? returnTo : document.getElementById(VIEW_BUTTON_IDS[view]);
	returnTo = null;
	pendingFocus = null;
	target?.focus();
}

/**
 * Show the side panel with this view, switch it to this view, or hide it
 * when it shows this view already, from a title bar button or a shortcut.
 * Shown or switched, it takes the keyboard, and remembers where the
 * keyboard came from when it was hidden. Hidden while it had the keyboard,
 * the keyboard goes back there, or to the view's button when that is gone.
 * Hidden while the keyboard is elsewhere, the keyboard stays where it is.
 * Answers whether the panel changed.
 */
export function toggleSidePanel(store: AppStore, view: SidePanelView): boolean {
	const before = store.getState();
	const wasShown = sidePanelShown(before);
	const active = document.activeElement;
	const hadFocus = panelElement()?.contains(active) ?? false;
	if (!store.toggleSidePanel(view)) return false;
	if (!sidePanelShown(store.getState())) {
		if (hadFocus) giveFocusBack(view);
		return true;
	}
	if (!wasShown) returnTo = active instanceof HTMLElement && active !== document.body ? active : null;
	pendingFocus = { view, on: "panel" };
	// Drawn already when React rendered at once; otherwise the panel takes focus as it mounts.
	takeSidePanelFocus(view);
	return true;
}

/**
 * Show the side panel with this view, from a button that only ever shows
 * it, such as "All chops" in an empty session pane. Shown already, the
 * panel takes the keyboard rather than hiding. Otherwise as
 * `toggleSidePanel`. Answers whether the panel shows this view now.
 */
export function showSidePanel(store: AppStore, view: SidePanelView): boolean {
	const state = store.getState();
	if (!sidePanelShown(state) || sidePanelView(state) !== view) return toggleSidePanel(store, view);
	focusShownPanel();
	return true;
}

/** The element that has the keyboard, unless that is the page itself. */
function focusedElement(): HTMLElement | null {
	const active = document.activeElement;
	return active instanceof HTMLElement && active !== document.body ? active : null;
}

/** The panel shows already: it takes the keyboard. */
function focusShownPanel() {
	const panel = panelElement();
	const active = focusedElement();
	// Hidden later, the keyboard goes back to the button that asked, as when it showed the panel.
	if (active !== null && panel?.contains(active) !== true) returnTo = active;
	panel?.focus();
}

/** Switch the side panel to this view from the switch in its header. The keyboard stays on the switch. */
export function switchSidePanel(store: AppStore, view: SidePanelView): void {
	if (!store.switchSidePanel(view)) return;
	pendingFocus = { view, on: "switch" };
	takeSidePanelFocus(view);
}

/** Hide the panel from its Close button, which only hides it. The keyboard goes back where it came from. */
export function hideSidePanel(store: AppStore): void {
	const view = sidePanelView(store.getState());
	const hadFocus = panelElement()?.contains(document.activeElement) ?? false;
	store.hideChopsPanel();
	if (hadFocus) giveFocusBack(view);
}

/**
 * The panel's width as drawn, which the stylesheet keeps under a third of
 * the window, or the saved width when it is not drawn. A resize steps from
 * this, so a key or a drag always changes what is on screen.
 */
function drawnWidth(saved: number): number {
	const drawn = panelElement()?.getBoundingClientRect().width;
	return drawn === undefined || drawn <= 0 ? saved : Math.min(saved, Math.round(drawn));
}

/**
 * The side panel's left edge, between the workspace and the panel. Drag it,
 * or focus it and use the arrow keys, Home, and End, as the sidebar's edge.
 * The width follows at once and is saved when the drag ends or the key is
 * let go. Both views share the width.
 */
export function SidePanelResizer() {
	const store = useStore();
	const state = useAppState();
	const width = state.layout.chopsWidth;
	const view = sidePanelView(state);
	const name = VIEW_WIDTH_NAMES[view];
	const drag = useRef<{ x: number; width: number } | null>(null);
	const [dragging, setDragging] = useState(false);

	const startDrag = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		// From the width on screen: a narrow window can draw the panel narrower than the saved width.
		drag.current = { x: event.clientX, width: drawnWidth(store.getState().layout.chopsWidth) };
		setDragging(true);
	};
	const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
		const start = drag.current;
		if (start) store.resizeChopsPanel(chopsWidthAfterDrag(start.width, event.clientX - start.x));
	};
	const endDrag = () => {
		if (!drag.current) return;
		drag.current = null;
		setDragging(false);
		void store.saveLayout();
	};
	const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		// From the store, not from the last render: keys can arrive faster than the window is drawn again.
		const next = chopsWidthAfterKey(drawnWidth(store.getState().layout.chopsWidth), event.key);
		if (next === null) return;
		event.preventDefault();
		store.resizeChopsPanel(next);
	};

	return (
		<div
			className={dragging ? "resizer chops-resizer dragging" : "resizer chops-resizer"}
			role="separator"
			aria-orientation="vertical"
			aria-label={view === "chops" ? CHOPS_WIDTH_LABEL : `${SIDE_PANEL_VIEW_LABELS[view]} panel width`}
			aria-controls={CHOPS_PANEL_ID}
			aria-valuemin={MIN_CHOPS_WIDTH}
			aria-valuemax={MAX_CHOPS_WIDTH}
			aria-valuenow={width}
			aria-valuetext={`${width} pixels`}
			title={`Drag to resize the ${name} panel, or focus this and use the arrow keys`}
			tabIndex={0}
			onPointerDown={startDrag}
			onPointerMove={moveDrag}
			onPointerUp={endDrag}
			onPointerCancel={endDrag}
			onLostPointerCapture={endDrag}
			onKeyDown={onKeyDown}
			onKeyUp={() => void store.saveLayout()}
			onBlur={() => void store.saveLayout()}
		/>
	);
}

/**
 * The panel's title, and the switch between its views: the chops, the
 * files, the changes, and the bots, or the last three with chops off.
 * Changes counts the review notes of the selected worktree, and Bots the
 * bot items of its repository that need the person.
 */
export function SidePanelTitle({ view, titleId, title }: { view: SidePanelView; titleId: string; title: string }) {
	const store = useStore();
	const state = useAppState();
	const selected = selectedWorktree(state);
	const notes = selected === null ? 0 : state.reviews[selected.worktree.id]?.length ?? 0;
	const botItems = selected === null ? 0 : state.bots[selected.repository.path]?.needsYou.length ?? 0;
	return (
		<>
			<h2 id={titleId} className="visually-hidden">{title}</h2>
			<div className="side-panel-switch" role="group" aria-label={SIDE_PANEL_SWITCH_LABEL}>
				{offeredSidePanelViews(state).map(option => (
					<button
						key={option}
						id={sidePanelViewButtonId(option)}
						type="button"
						title={option === "chops" ? CHOPS_DEFINITION : undefined}
						className="side-panel-view"
						aria-pressed={option === view}
						onClick={() => switchSidePanel(store, option)}
					>
						{SIDE_PANEL_VIEW_LABELS[option]}
						{option === "changes" && notes > 0 && (
							<>
								<span className="tab-count" aria-hidden="true">{notes}</span>
								<span className="visually-hidden">{describeChangesViewNotes(notes)}</span>
							</>
						)}
						{option === "bots" && botItems > 0 && (
							<>
								<span className="tab-count" aria-hidden="true">{botItems}</span>
								<span className="visually-hidden">{describeBotsViewCount(botItems)}</span>
							</>
						)}
					</button>
				))}
			</div>
		</>
	);
}
