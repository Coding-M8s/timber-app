import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { SidePanelView } from "../../shared/layout";
import type { SidePanelSide } from "../../shared/preferences";
import { shortcutChord } from "../../shared/shortcuts";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { isMac } from "../platform";
import {
	HIDE_SIDE_PANEL_LABEL, RAIL_LABEL, SIDE_PANEL_SETTINGS_LABEL, SIDE_PANEL_SHORTCUTS,
	ariaKeys, describeRailCount, moveSidePanelLabel, otherSide, railBadge, railButtonId, railButtonName, railCount, railKey, railTabStop, sidePanelAction, sidePanelButtonHint, sidePanelShortcut,
} from "../side-panel-format";
import { useAppState, useStore } from "../store/react";
import { type AppState, offeredSidePanelViews, sidePanelShown, sidePanelView } from "../store/state";
import type { AppStore } from "../store/store";
import { SidePanelPlace, hideSidePanel, toggleSidePanel } from "./SidePanel";

/*
 * The rail (issue 757): a strip of buttons at the window's edge on the side
 * panel's side, one for each view, Files, Changes, Chops, and Bots. A
 * button shows its view, switches to it, or hides the panel when its view
 * shows already. It never goes away, so it is also what brings a hidden
 * panel back. It is one Tab stop; Up, Down, Home, and End move between its
 * buttons, and Shift+F10, the menu key, or a right-click opens its menu.
 */

/** The icon of each view, drawn in the current color. Chops is Lucide's "axe" (ISC, licenses/lucide.txt). */
export const RAIL_ICONS: Readonly<Record<SidePanelView, ReactNode>> = {
	files: (
		<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<path d="M2 4.6c0-.6.4-1.1 1-1.1h3.2l1.5 1.6H13c.6 0 1 .4 1 1v5.8c0 .6-.4 1.1-1 1.1H3c-.6 0-1-.5-1-1.1z" />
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
};

/** How long the pointer rests on a button before its tooltip shows, in milliseconds. */
const TOOLTIP_DELAY = 350;

/** The tooltip of a rail button: Show or Hide and the view, the key as set, and the count. It opens toward the inside of the window. */
function RailTooltip({ state, view, side, top }: { state: AppState; view: SidePanelView; side: SidePanelSide; top: number }) {
	const shown = sidePanelShown(state) && sidePanelView(state) === view;
	const count = describeRailCount(view, railCount(state, view));
	return (
		<div className={`side-panel-rail-tooltip at-${side}`} role="tooltip" aria-hidden="true" style={{ top }}>
			<span>{sidePanelAction(view, shown)}</span>
			<span className="side-panel-rail-tooltip-keys">
				<kbd>{sidePanelShortcut(state, view, isMac())}</kbd>
				{count !== "" && <span>{count}</span>}
			</span>
		</div>
	);
}

/** The rail's menu: move the panel to the other side, open its settings, and hide it while it shows. */
function RailMenu({ store, state, side, top, onClose }: { store: AppStore; state: AppState; side: SidePanelSide; top: number; onClose: (focusBack: boolean) => void }) {
	const list = useRef<HTMLDivElement>(null);
	useEffect(() => {
		list.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
	}, []);
	const items: { label: string; run: () => void }[] = [
		{ label: moveSidePanelLabel(side), run: () => void store.savePreferences({ sidePanelSide: otherSide(side) }) },
		{ label: SIDE_PANEL_SETTINGS_LABEL, run: () => store.openDialog({ kind: "settings", section: "layout" }) },
		...(sidePanelShown(state) ? [{ label: HIDE_SIDE_PANEL_LABEL, run: () => hideSidePanel(store) }] : []),
	];
	const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
		const entries = [...(list.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
		const at = entries.indexOf(document.activeElement as HTMLElement);
		const next = event.key === "ArrowDown" ? at + 1 : event.key === "ArrowUp" ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? entries.length - 1 : null;
		if (event.key === "Escape" || event.key === "Tab") {
			event.preventDefault();
			event.stopPropagation();
			onClose(true);
			return;
		}
		if (next === null) return;
		event.preventDefault();
		entries[(next + entries.length) % entries.length]?.focus();
	};
	return (
		<div
			ref={list}
			className={`side-panel-rail-menu at-${side}`}
			role="menu"
			aria-label={RAIL_LABEL}
			style={{ top }}
			onKeyDown={onKeyDown}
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
}

/** One button of the rail: its view's icon, its count on the corner, pressed while its view shows. */
function RailButton({ state, view, pressed, tabStop, mac, on }: { state: AppState; view: SidePanelView; pressed: boolean; tabStop: boolean; mac: boolean; on: RailButtonHandlers }) {
	const count = railCount(state, view);
	const badge = railBadge(count);
	const chord = shortcutChord(state.preferences.shortcuts, SIDE_PANEL_SHORTCUTS[view]);
	return (
		<button
			id={railButtonId(view)}
			type="button"
			className="side-panel-rail-button"
			data-rail-view={view}
			tabIndex={tabStop ? 0 : -1}
			aria-label={railButtonName(view, count)}
			aria-description={sidePanelButtonHint(view, pressed, mac, chord)}
			aria-keyshortcuts={ariaKeys(chord, mac)}
			aria-pressed={pressed}
			aria-controls={pressed ? CHOPS_PANEL_ID : undefined}
			onClick={() => on.onPress(view)}
			onKeyDown={event => on.onKey(event, view)}
			onPointerEnter={event => on.onRest(view, event.currentTarget)}
			onPointerLeave={on.onLeave}
			onFocus={event => {
				if (event.currentTarget.matches(":focus-visible")) on.onFocusVisible(view, event.currentTarget);
			}}
			onBlur={on.onLeave}
		>
			{RAIL_ICONS[view]}
			{badge !== "" && <span className={view === "bots" ? "side-panel-rail-badge needs-you" : "side-panel-rail-badge"} aria-hidden="true">{badge}</span>}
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
	const [menu, setMenu] = useState<{ top: number; from: SidePanelView } | null>(null);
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
		setMenu({ top: placeBeside(rail.current, button), from: view });
	};
	const closeMenu = (focusBack: boolean) => {
		const from = menu?.from;
		setMenu(null);
		if (focusBack && from !== undefined) document.getElementById(railButtonId(from))?.focus();
	};
	const on: RailButtonHandlers = {
		onPress: view => {
			hideTooltip();
			setStop(view);
			toggleSidePanel(store, view, "rail");
		},
		onKey: (event, view) => {
			// Lying on top, the panel hides on Escape from its rail too, where a rail click leaves the keyboard.
			const action = railKey(event.key, event.shiftKey, views, view, overlay && shown);
			if (action === null) return;
			event.preventDefault();
			if (action.kind === "menu") openMenu(view, event.currentTarget);
			else if (action.kind === "hide") {
				hideTooltip();
				hideSidePanel(store);
			} else {
				setStop(action.to);
				document.getElementById(railButtonId(action.to))?.focus();
			}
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
			{views.map(view => <RailButton key={view} state={state} view={view} pressed={shown && current === view} tabStop={view === tabStop} mac={mac} on={on} />)}
			{tooltip !== null && menu === null && <RailTooltip state={state} view={tooltip.view} side={side} top={tooltip.top} />}
			{menu !== null && <RailMenu store={store} state={state} side={side} top={menu.top} onClose={closeMenu} />}
		</nav>
	);
}
