import { type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type Ref, createContext, useContext, useEffect } from "react";
import { MAX_CHOPS_WIDTH, MIN_CHOPS_WIDTH, type SidePanelView } from "../../shared/layout";
import type { SidePanelSide } from "../../shared/preferences";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { isMac } from "../platform";
import { OVERLAY_NOTE, SIDE_PANEL_VIEW_LABELS, panelEscape, railButtonId, takesSidePanelKey } from "../side-panel-format";
import { chopsWidthAfterDrag, chopsWidthAfterKey } from "../shell";
import { useAppState, useStore } from "../store/react";
import { sidePanelShown, sidePanelView } from "../store/state";
import type { AppStore } from "../store/store";
import { BackIcon } from "./ChopIcons";
import { useEdgeDrag } from "./edge-drag";

/*
 * The side panel beside the workspace, which shows the files, the changes,
 * the chops, or the bots (see docs/architecture.md, "Side panel"), and its
 * shell, the frame every view draws in: a header with the view's title,
 * what it is about, at most two buttons of its own, and Close; an optional
 * toolbar; an optional part pinned above the body; the body, which scrolls;
 * and an optional footer.
 * The rail at the window's edge shows, switches, and hides it
 * (./SidePanelRail.tsx). Each view keeps the panel's `id` and a `data-view`.
 *
 * Where the keyboard goes is kept here, as the store knows nothing of the
 * page: the element that had focus when a shortcut or the palette showed
 * the panel, and what should take focus once the view asked for is drawn.
 * A panel shown again at start-up, from the saved layout, takes nothing.
 */
let returnTo: HTMLElement | null = null;
let pendingFocus: { view: SidePanelView; on: "panel" | "rail" } | null = null;

/** How the panel is placed now: its side, and whether it lies on top of a narrow window. App.tsx provides it. */
export const SidePanelPlace = createContext<{ side: SidePanelSide; overlay: boolean }>({ side: "right", overlay: false });

function panelElement(): HTMLElement | null {
	return document.getElementById(CHOPS_PANEL_ID);
}

/**
 * What in a view takes the keyboard when a shortcut or the palette shows
 * it: Retry or the empty state's button when the view shows one, else the
 * element the view marked (the selected row, the filter, or the first
 * item), else the panel itself.
 */
function focusTargetIn(panel: HTMLElement): HTMLElement {
	return panel.querySelector<HTMLElement>("[data-side-panel-focus='state']")
		?? panel.querySelector<HTMLElement>("[data-side-panel-focus]")
		?? panel;
}

/** Focus what was asked for, once the panel of that view is drawn. Each view's panel calls this as it mounts. */
export function takeSidePanelFocus(view: SidePanelView): void {
	const panel = panelElement();
	if (pendingFocus === null || pendingFocus.view !== view || panel === null || panel.dataset.view !== view) return;
	const on = pendingFocus.on;
	pendingFocus = null;
	(on === "rail" ? document.getElementById(railButtonId(view)) ?? panel : focusTargetIn(panel)).focus();
}

/** Ask a panel that mounts to take focus as it is drawn. */
export function useSidePanelFocus(view: SidePanelView): void {
	useEffect(() => takeSidePanelFocus(view), [view]);
}

function giveFocusBack(view: SidePanelView): void {
	const target = returnTo !== null && returnTo.isConnected ? returnTo : document.getElementById(railButtonId(view));
	returnTo = null;
	pendingFocus = null;
	target?.focus();
}

/** The element that has the keyboard, unless that is the page itself. */
function focusedElement(): HTMLElement | null {
	const active = document.activeElement;
	return active instanceof HTMLElement && active !== document.body ? active : null;
}

/**
 * Show the side panel with this view, switch it to this view, or hide it
 * when it shows this view already, from a shortcut, the palette, or the
 * view's rail button (`from`). From the keys, shown or switched, the panel
 * takes the keyboard and remembers where it came from; hidden while it had
 * the keyboard, the keyboard goes back there, or to the view's rail button
 * when that is gone. From the rail, the keyboard stays on the rail button,
 * as with tabs. Hidden while the keyboard is elsewhere, the keyboard stays
 * where it is. Answers whether the panel changed.
 */
export function toggleSidePanel(store: AppStore, view: SidePanelView, from: "keys" | "rail" = "keys"): boolean {
	const wasShown = sidePanelShown(store.getState());
	const active = focusedElement();
	const hadFocus = panelElement()?.contains(active) ?? false;
	if (!store.toggleSidePanel(view)) return false;
	if (!sidePanelShown(store.getState())) {
		if (from === "rail") document.getElementById(railButtonId(view))?.focus();
		else if (hadFocus) giveFocusBack(view);
		returnTo = null;
		return true;
	}
	if (from === "rail") {
		// The panel never took the keyboard, so Close later gives it to the rail button.
		returnTo = null;
		pendingFocus = { view, on: "rail" };
	} else {
		if (!wasShown) returnTo = active;
		pendingFocus = { view, on: "panel" };
	}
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

/** The panel shows already: it takes the keyboard. */
function focusShownPanel() {
	const panel = panelElement();
	const active = focusedElement();
	// Hidden later, the keyboard goes back to the button that asked, as when it showed the panel.
	if (active !== null && panel?.contains(active) !== true) returnTo = active;
	if (panel !== null) focusTargetIn(panel).focus();
}

/** Hide the panel from its Close button, Escape, or a press outside it, which only hide it. The keyboard goes back where it came from. */
export function hideSidePanel(store: AppStore): void {
	const view = sidePanelView(store.getState());
	const hadFocus = panelElement()?.contains(document.activeElement) ?? false;
	store.hideChopsPanel();
	if (hadFocus) giveFocusBack(view);
	else returnTo = null;
}

/**
 * The panel's width as drawn, which can be narrower than the saved width in
 * a narrow window, or the saved width when it is not drawn. A resize steps
 * from this, so a key or a drag always changes what is on screen.
 */
function drawnWidth(saved: number): number {
	const drawn = panelElement()?.getBoundingClientRect().width;
	return drawn === undefined || drawn <= 0 ? saved : Math.min(saved, Math.round(drawn));
}

/**
 * The side panel's inner edge, between it and the workspace or the
 * sidebar. Drag it, or focus it and use the arrow keys, Home, and End, as
 * the sidebar's edge: the arrow pointing away from the panel's side
 * widens it, and Shift takes bigger steps. The width follows at once and is
 * saved when the drag ends or the key is let go. Every view shares it.
 */
export function SidePanelResizer() {
	const store = useStore();
	const state = useAppState();
	const { side } = useContext(SidePanelPlace);
	const width = state.layout.chopsWidth;
	const view = sidePanelView(state);
	const name = SIDE_PANEL_VIEW_LABELS[view];
	const { dragging, startDrag, moveDrag, endDrag } = useEdgeDrag({
		// From the width on screen: a narrow window can draw the panel narrower than the saved width.
		startWidth: () => drawnWidth(store.getState().layout.chopsWidth),
		resize: (from, moved) => store.resizeChopsPanel(chopsWidthAfterDrag(from, moved, side)),
		save: () => void store.saveLayout(),
	});
	const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		// From the store, not from the last render: keys can arrive faster than the window is drawn again.
		const next = chopsWidthAfterKey(drawnWidth(store.getState().layout.chopsWidth), event.key, side, event.shiftKey);
		if (next === null) return;
		event.preventDefault();
		store.resizeChopsPanel(next);
	};

	return (
		<div
			className={dragging ? "resizer chops-resizer dragging" : "resizer chops-resizer"}
			role="separator"
			aria-orientation="vertical"
			aria-label={`${name} panel width`}
			aria-controls={CHOPS_PANEL_ID}
			aria-valuemin={MIN_CHOPS_WIDTH}
			aria-valuemax={MAX_CHOPS_WIDTH}
			aria-valuenow={width}
			aria-valuetext={`${width} pixels`}
			title={`Drag to resize the ${name.toLowerCase()} panel, or focus this and use the arrow keys`}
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

/** What a view opened in its own place. */
export interface SidePanelInside {
	title: string;
	/** The words of the button that goes back. */
	backLabel: string;
	backRef?: Ref<HTMLButtonElement>;
	/** Whether the button takes the keyboard when the view's key shows the panel. */
	focusTarget?: boolean;
	onBack: () => void;
}

/** What a view draws in the shell. */
export interface SidePanelShellProps {
	view: SidePanelView;
	/** Extra classes on the panel, such as "files-panel". */
	className: string;
	/** Extra classes on the body. */
	bodyClassName?: string;
	/** What the view's own styles ask of the panel, such as how many sections its footer holds. */
	style?: CSSProperties;
	titleId: string;
	/** What the view is about, in muted text after the title, cut with an ellipsis: the worktree or the repository. */
	context?: string | null;
	/** At most two buttons of the view's own, before Close. */
	actions?: ReactNode;
	/** The words of Close, which only hides the panel. */
	closeLabel: string;
	/** While something the view opened stands in its place, such as a form: its title, and the way back to the view. The header holds only these then, and Escape in the panel goes back too. */
	inside?: SidePanelInside | undefined;
	/** The row under the header: a mode switch, then a filter. */
	toolbar?: ReactNode;
	/** What sits pinned above the body, under the toolbar, such as Changes' commit box. It scrolls by itself only when the window leaves the body less than its smallest height. */
	pinned?: ReactNode;
	/** What sits pinned under the body. */
	footer?: ReactNode;
	/** Hears the body scroll, as for a card beside one of its rows. */
	onBodyScroll?: () => void;
	/** What the panel holds outside its parts, such as a live region or a menu. */
	extra?: ReactNode;
	children: ReactNode;
}

function PanelTitle({ titleId, title, context }: { titleId: string; title: string; context: string | null | undefined }) {
	return (
		<div className="side-panel-title">
			<h2 id={titleId} className="chops-panel-title">{title}</h2>
			{context && <span className="side-panel-context" title={context}>{context}</span>}
		</div>
	);
}

/** The panel's header: the view's name, what it is about, its own buttons, and Close. */
function SidePanelHead({ view, titleId, context, actions, closeLabel, onClose }: { view: SidePanelView; titleId: string; context?: string | null; actions?: ReactNode; closeLabel: string; onClose: () => void }) {
	return (
		<div className="chops-panel-head side-panel-head">
			<PanelTitle titleId={titleId} title={SIDE_PANEL_VIEW_LABELS[view]} context={context} />
			{actions}
			{actions && <span className="side-panel-divider" aria-hidden="true" />}
			<button type="button" className="icon-button chops-panel-close" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
				<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
					<path d="M4 4l8 8M12 4l-8 8" />
				</svg>
			</button>
		</div>
	);
}

/** The header of what a view opened in its own place: the way back, then its title. */
function SidePanelInsideHead({ titleId, context, inside: { title, backLabel, backRef, focusTarget, onBack } }: { titleId: string; context: string | null | undefined; inside: SidePanelInside }) {
	return (
		<div className="chops-panel-head side-panel-head inside">
			<button ref={backRef} type="button" className="icon-button" aria-label={backLabel} title={backLabel} data-side-panel-focus={focusTarget ? "" : undefined} onClick={onBack}>
				<BackIcon />
			</button>
			<PanelTitle titleId={titleId} title={title} context={context} />
		</div>
	);
}

/** The line under the header while the panel lies on top. */
function OverlayNote() {
	return (
		<p className="side-panel-overlay-note">
			<svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
				<path d="M8 2.2 14.3 13H1.7z" />
				<path d="M8 6.5v3M8 11.3v.2" />
			</svg>
			<span>{OVERLAY_NOTE}</span>
		</p>
	);
}

const panelClasses = (...more: (string | undefined)[]) => ["chops-panel", "side-panel", ...more].filter(Boolean).join(" ");

/** Do what Escape does in the panel. */
function onPanelEscape(event: ReactKeyboardEvent<HTMLElement>, store: AppStore, overlay: boolean, inside: SidePanelInside | undefined): void {
	const act = panelEscape(event, overlay, inside !== undefined);
	if (act === null) return;
	event.preventDefault();
	if (act === "hide") return hideSidePanel(store);
	// The form's own key, so nothing behind it takes the Escape too.
	event.stopPropagation();
	inside?.onBack();
}

/**
 * The frame every view of the side panel draws in. While the window is too
 * narrow for the panel beside the workspace, it lies on top, next to the
 * rail, with a shadow and a line that says so; Escape, a press outside it,
 * Close, or its rail button hides it then.
 */
export function SidePanelShell({ className, style, inside, toolbar, pinned, bodyClassName, footer, onBodyScroll, extra, children, ...head }: SidePanelShellProps) {
	const store = useStore();
	const { side, overlay } = useContext(SidePanelPlace);
	useOverlayDismiss(store, overlay);
	const classes = panelClasses(className, overlay ? `overlay at-${side}` : "");
	return (
		<aside id={CHOPS_PANEL_ID} className={classes} style={style} data-view={head.view} aria-labelledby={head.titleId} tabIndex={-1} onKeyDown={event => onPanelEscape(event, store, overlay, inside)}>
			<SidePanelTop {...head} inside={inside} onClose={() => hideSidePanel(store)} />
			{overlay && <OverlayNote />}
			<SidePanelParts isInside={inside !== undefined} toolbar={toolbar} pinned={pinned} bodyClassName={bodyClassName} footer={footer} onBodyScroll={onBodyScroll}>{children}</SidePanelParts>
			{extra}
		</aside>
	);
}

/** The view's header, or the way back while a form is open inside it. */
function SidePanelTop({ inside, ...head }: Parameters<typeof SidePanelHead>[0] & { inside: SidePanelInside | undefined }) {
	if (inside === undefined) return <SidePanelHead {...head} />;
	return <SidePanelInsideHead titleId={head.titleId} context={head.context} inside={inside} />;
}

/**
 * Under the header: the toolbar, the part pinned above the body, the body,
 * and the footer, each only when the view has one. A form inside the view
 * has a body of its own: in one they shared, WebKit scrolled the list to its
 * top just after the form's field with the keyboard was taken away.
 */
function SidePanelParts({ isInside, toolbar, pinned, bodyClassName, footer, onBodyScroll, children }: { isInside: boolean; toolbar: ReactNode; pinned: ReactNode; bodyClassName: string | undefined; footer: ReactNode; onBodyScroll: (() => void) | undefined; children: ReactNode }) {
	return (
		<>
			{toolbar && <div className="side-panel-toolbar">{toolbar}</div>}
			{pinned && <div className="side-panel-pinned">{pinned}</div>}
			<div key={isInside ? "inside" : "view"} className={["chops-panel-body", "side-panel-body", bodyClassName].filter(Boolean).join(" ")} onScroll={onBodyScroll}>{children}</div>
			{footer && <div className="side-panel-footer">{footer}</div>}
		</>
	);
}

/**
 * While the panel lies on top, a press outside it hides it, as for a menu.
 * A press on the rail is the rail's: its buttons show, switch, and hide. A
 * press in a dialog or a menu, which sit over everything, leaves it.
 */
function useOverlayDismiss(store: AppStore, overlay: boolean): void {
	useEffect(() => {
		if (!overlay) return;
		const onPointerDown = (event: globalThis.PointerEvent) => {
			const target = event.target;
			if (!(target instanceof Element)) return;
			if (target.closest(`#${CHOPS_PANEL_ID}, .side-panel-rail, dialog, [role="menu"], [role="dialog"], .toasts`)) return;
			hideSidePanel(store);
		};
		document.addEventListener("pointerdown", onPointerDown, true);
		return () => document.removeEventListener("pointerdown", onPointerDown, true);
	}, [store, overlay]);
}

/**
 * Shows or hides a view from the keyboard, as its rail button does (issue
 * 757), for a view whose key no other part of the window listens for, such
 * as Bots and Workflows. It draws nothing. It listens on the window in the
 * capture phase, so it hears the keys of a focused terminal too. The key is
 * taken only when it can show or hide the panel.
 */
export function SidePanelShortcut({ view }: { view: SidePanelView }) {
	const store = useStore();
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (!takesSidePanelKey(event, store.getState(), isMac(), view)) return;
			event.preventDefault();
			// A held chord shows or hides the panel once.
			if (!event.repeat) toggleSidePanel(store, view);
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [store, view]);
	return null;
}
