import { type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { SidePanelView } from "../../shared/layout";
import type { SidePanelSide } from "../../shared/preferences";
import { shortcutChord } from "../../shared/shortcuts";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { isMac } from "../platform";
import { orderMoves } from "../own-order-format";
import { describeRailMove, railButtonClass } from "../rail-order";
import { HIDE_SIDE_PANEL_LABEL, RAIL_LABEL, SIDE_PANEL_SETTINGS_LABEL, SIDE_PANEL_SHORTCUTS, ariaKeys, describeRailCount, moveSidePanelLabel, otherSide, railBadge, railButtonId, railButtonName, railCount, railKey, railTabStop, sidePanelAction, sidePanelButtonHint, sidePanelShortcut, sidePanelTooltipKey } from "../side-panel-format";
import { useAppState, useStore } from "../store/react";
import { type AppState, offeredSidePanelViews, sidePanelShown, sidePanelView } from "../store/state";
import type { AppStore } from "../store/store";
import { onMenuKey } from "./menu-keys";
import { useOrderDrag } from "./order-drag";
import { SidePanelPlace, hideSidePanel, toggleSidePanel } from "./SidePanel";

/*
 * The rail (issue 757): a strip of buttons at the window's edge on the side
 * panel's side, one for each view, Files, Changes, Chops, Bots, Workflows, and
 * Containers. A button shows its view, switches to it, or hides the panel when its view
 * shows already. It never goes away, so it is also what brings a hidden
 * panel back. It is one Tab stop; Up, Down, Home, and End move between its
 * buttons, and Shift+F10, the menu key, or a right-click opens its menu.
 * Dragging a button, or Move up and Move down in its menu, puts the buttons
 * in the person's own order (issue 832).
 */

/** The icon of each view, drawn in the current color. Chops is Lucide's "axe" (ISC, licenses/lucide.txt). */
export const RAIL_ICONS: Readonly<Record<SidePanelView, ReactNode>> = {
	files: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<path d="M2 4.6c0-.6.4-1.1 1-1.1h3.2l1.5 1.6H13c.6 0 1 .4 1 1v5.8c0 .6-.4 1.1-1 1.1H3c-.6 0-1-.5-1-1.1z" />
		</svg>
	),
	search: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="7" cy="7" r="4.5" />
			<path d="M10.5 10.5 14 14" />
		</svg>
	),
	changes: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="4.5" cy="3.5" r="1.5" />
			<circle cx="4.5" cy="12.5" r="1.5" />
			<circle cx="11.5" cy="5.5" r="1.5" />
			<path d="M4.5 5v6M11.5 7c0 2.6-2.6 3.3-6.6 4.4" />
		</svg>
	),
	chops: (
		<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d="m14 12-8.5 8.5a2.12 2.12 0 1 1-3-3L11 9" />
			<path d="M15 13 9 7l4-4 6 6h3a8 8 0 0 1-7 7z" />
		</svg>
	),
	bots: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<rect x="2.8" y="5" width="10.4" height="8" rx="2.2" />
			<path d="M8 5V2.8M6 8.6v.8M10 8.6v.8M1.2 8.4v2M14.8 8.4v2" />
			<circle cx="8" cy="2.4" r=".6" />
		</svg>
	),
	workflows: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<rect x="1.8" y="2" width="4.4" height="3.6" rx="1" />
			<rect x="9.8" y="10.4" width="4.4" height="3.6" rx="1" />
			<path d="M4 5.6v2.6c0 .9.7 1.6 1.6 1.6h4.2M8.6 8.4l1.4 1.4-1.4 1.4" />
		</svg>
	),
	containers: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<path d="M8 1.8 13.6 4.7v6.6L8 14.2l-5.6-2.9V4.7z" />
			<path d="M2.6 4.8 8 7.6l5.4-2.8M8 7.6v6.4" />
		</svg>
	),
};

/** The views whose count asks for the person, so it is amber. */
const AMBER_COUNTS: readonly SidePanelView[] = ["bots", "containers"];

/** How long the pointer rests on a button before its tooltip shows, in milliseconds. */
const TOOLTIP_DELAY = 350;

/** The tooltip of a rail button: Show or Hide and the view, the key as set, and the count. It opens toward the inside of the window. */
function RailTooltip({ state, view, side, top }: { state: AppState; view: SidePanelView; side: SidePanelSide; top: number }) {
	const shown = sidePanelShown(state) && sidePanelView(state) === view;
	const count = describeRailCount(view, railCount(state, view));
	const key = sidePanelTooltipKey(view, shown, sidePanelShortcut(state, view, isMac()));
	return (
		<div className={`side-panel-rail-tooltip at-${side}`} role="tooltip" aria-hidden="true" style={{ top }}>
			<span>{sidePanelAction(view, shown)}</span>
			<span className="side-panel-rail-tooltip-keys">
				{key !== null && <kbd>{key}</kbd>}
				{count !== "" && <span>{count}</span>}
			</span>
		</div>
	);
}

/** The rail's menu: move the button it is for up or down (not when opened beside the buttons), move the panel to the other side, open its settings, and hide it while it shows. */
function RailMenu({ store, state, side, top, view, onButton, onMove, onClose }: { store: AppStore; state: AppState; side: SidePanelSide; top: number; view: SidePanelView; onButton: boolean; onMove: (view: SidePanelView, views: readonly SidePanelView[]) => void; onClose: (focusBack: boolean) => void }) {
	const list = useRef<HTMLDivElement>(null);
	useEffect(() => {
		list.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
	}, []);
	const items: { label: string; run: () => void }[] = [
		...(onButton ? orderMoves(offeredSidePanelViews(state), view).map(({ label, order }) => ({ label, run: () => onMove(view, order) })) : []),
		{ label: moveSidePanelLabel(side), run: () => void store.savePreferences({ sidePanelSide: otherSide(side) }) },
		{ label: SIDE_PANEL_SETTINGS_LABEL, run: () => store.openDialog({ kind: "settings", section: "layout" }) },
		...(sidePanelShown(state) ? [{ label: HIDE_SIDE_PANEL_LABEL, run: () => hideSidePanel(store) }] : []),
	];
	return (
		<div
			ref={list}
			className={`side-panel-rail-menu at-${side}`}
			role="menu"
			aria-label={RAIL_LABEL}
			style={{ top }}
			onKeyDown={event => onMenuKey(event, true, onClose)}
			onBlur={event => {
				if (event.relatedTarget === null || !list.current?.contains(event.relatedTarget)) onClose(false);
			}}
		>
			{items.map(item => (
				<button
					key={item.label}
					type="button"
					role="menuitem"
					tabIndex={-1}
					onClick={() => {
						// The keyboard goes back to the rail first, so a dialog that opens can give it back there.
						onClose(true);
						item.run();
					}}
				>
					{item.label}
				</button>
			))}
		</div>
	);
}

/** Where a tooltip or the menu goes, from the top of the rail, beside the button it is for. */
function placeBeside(rail: HTMLElement | null, button: HTMLElement | null): number {
	if (rail === null || button === null) return 0;
	return button.getBoundingClientRect().top - rail.getBoundingClientRect().top;
}

/** What a rail button does with the pointer and the keyboard, from the rail. */
interface RailButtonHandlers {
	onPress: (view: SidePanelView) => void;
	onKey: (event: ReactKeyboardEvent<HTMLButtonElement>, view: SidePanelView) => void;
	onRest: (view: SidePanelView, button: HTMLElement) => void;
	onLeave: () => void;
	onFocusVisible: (view: SidePanelView, button: HTMLElement) => void;
	onPointerDown: (view: SidePanelView, event: ReactPointerEvent<HTMLElement>) => void;
	onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
	onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
	onPointerCancel: () => void;
}

/** One button of the rail: its view's icon, its count on the corner, pressed while its view shows. `className` has the marks of a drag on it or beside it (`railButtonClass`). */
function RailButton({ state, view, pressed, tabStop, mac, className, on }: { state: AppState; view: SidePanelView; pressed: boolean; tabStop: boolean; mac: boolean; className: string; on: RailButtonHandlers }) {
	const count = railCount(state, view);
	const badge = railBadge(count);
	const chord = shortcutChord(state.preferences.shortcuts, SIDE_PANEL_SHORTCUTS[view]);
	return (
		<button
			id={railButtonId(view)}
			type="button"
			className={className}
			data-rail-view={view}
			tabIndex={tabStop ? 0 : -1}
			aria-label={railButtonName(view, count)}
			aria-description={sidePanelButtonHint(view, pressed, mac, chord)}
			aria-keyshortcuts={ariaKeys(chord, mac)}
			aria-pressed={pressed}
			aria-controls={pressed ? CHOPS_PANEL_ID : undefined}
			onClick={() => on.onPress(view)}
			onKeyDown={event => on.onKey(event, view)}
			onPointerDown={event => on.onPointerDown(view, event)}
			onPointerMove={on.onPointerMove}
			onPointerUp={on.onPointerUp}
			onPointerCancel={on.onPointerCancel}
			onPointerEnter={event => on.onRest(view, event.currentTarget)}
			onPointerLeave={on.onLeave}
			onFocus={event => {
				if (event.currentTarget.matches(":focus-visible")) on.onFocusVisible(view, event.currentTarget);
			}}
			onBlur={on.onLeave}
		>
			{RAIL_ICONS[view]}
			{badge !== "" && <span className={AMBER_COUNTS.includes(view) ? "side-panel-rail-badge needs-you" : "side-panel-rail-badge"} aria-hidden="true">{badge}</span>}
		</button>
	);
}

/** The rail. App.tsx puts it at the window's edge on the panel's side. */
export function SidePanelRail({ side }: { side: SidePanelSide }) {
	const store = useStore();
	const state = useAppState();
	const mac = isMac();
	const views = offeredSidePanelViews(state);
	const shown = sidePanelShown(state);
	const { overlay } = useContext(SidePanelPlace);
	const current = sidePanelView(state);
	const rail = useRef<HTMLElement>(null);
	const [stop, setStop] = useState<SidePanelView | null>(null);
	const [tooltip, setTooltip] = useState<{ view: SidePanelView; top: number } | null>(null);
	const [menu, setMenu] = useState<{ top: number; from: SidePanelView; onButton: boolean } | null>(null);
	const [said, setSaid] = useState("");
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const tabStop = railTabStop(views, shown ? current : null, stop);

	const clearTimer = () => {
		if (timer.current !== null) clearTimeout(timer.current);
		timer.current = null;
	};
	useEffect(() => clearTimer, []);
	const showTooltip = (view: SidePanelView, button: HTMLElement) => setTooltip({ view, top: placeBeside(rail.current, button) + button.offsetHeight / 2 });
	const hideTooltip = () => {
		clearTimer();
		setTooltip(null);
	};
	const openMenu = (view: SidePanelView, button: HTMLElement | null) => {
		hideTooltip();
		setMenu({ top: placeBeside(rail.current, button), from: view, onButton: button !== null });
	};
	const closeMenu = (focusBack: boolean) => {
		const from = menu?.from;
		setMenu(null);
		if (focusBack && from !== undefined) document.getElementById(railButtonId(from))?.focus();
	};
	// Lying on top, the panel hides on Escape from its rail too, where a rail click leaves the keyboard.
	const hidesOnEscape = overlay && shown;
	const moveStop = (view: SidePanelView) => {
		setStop(view);
		document.getElementById(railButtonId(view))?.focus();
	};
	const hideFromRail = () => {
		hideTooltip();
		hideSidePanel(store);
	};
	const arrange = (view: SidePanelView, moved: readonly SidePanelView[]) => {
		// The button moves away from under its tooltip.
		hideTooltip();
		setStop(view);
		setSaid(describeRailMove(moved, view));
		void store.arrangeSidePanel(moved);
	};
	const dragging = useOrderDrag({ ids: views, boxOf: view => document.getElementById(railButtonId(view))?.getBoundingClientRect(), onMoved: arrange });
	const on: RailButtonHandlers = {
		...dragging.on,
		onPress: view => {
			if (dragging.endsDrag()) return;
			hideTooltip();
			setStop(view);
			toggleSidePanel(store, view, "rail");
		},
		onKey: (event, view) => {
			const action = railKey(event.key, event.shiftKey, views, view, hidesOnEscape);
			if (action === null) return;
			event.preventDefault();
			if (action.kind === "move") moveStop(action.to);
			else if (action.kind === "menu") openMenu(view, event.currentTarget);
			else hideFromRail();
		},
		onRest: (view, button) => {
			clearTimer();
			timer.current = setTimeout(() => showTooltip(view, button), TOOLTIP_DELAY);
		},
		onLeave: hideTooltip,
		onFocusVisible: showTooltip,
	};

	return (
		<nav
			ref={rail}
			className={`side-panel-rail at-${side}`}
			role="toolbar"
			aria-orientation="vertical"
			aria-label={RAIL_LABEL}
			onContextMenu={event => {
				event.preventDefault();
				const button = (event.target as Element).closest<HTMLElement>(".side-panel-rail-button");
				openMenu((button?.dataset.railView as SidePanelView | undefined) ?? tabStop ?? "files", button ?? null);
			}}
		>
			{views.map(view => <RailButton key={view} state={state} view={view} pressed={shown && current === view} tabStop={view === tabStop} mac={mac} className={railButtonClass(views, view, dragging.drag)} on={on} />)}
			{tooltip !== null && menu === null && dragging.drag === null && <RailTooltip state={state} view={tooltip.view} side={side} top={tooltip.top} />}
			{menu !== null && <RailMenu store={store} state={state} side={side} top={menu.top} view={menu.from} onButton={menu.onButton} onMove={arrange} onClose={closeMenu} />}
			<span className="visually-hidden" role="status" aria-live="polite">{said}</span>
		</nav>
	);
}
