import { type CSSProperties, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { type AgentUsage, USAGE_FLOOR_MILLISECONDS } from "../../shared/agent-usage";
import { glanceDescription, glanceNames, glanceWindow, percentText, waitsForSetup, warns } from "../agent-usage-format";
import { agentById } from "../../shared/agent-registry";
import { useAppState, useStore } from "../store/react";
import type { AppState } from "../store/state";
import { type PlanLimitsColors } from "../../shared/plan-limits-colors";
import type { Theme } from "../../shared/theme";
import { currentPlanLimitsColors, planLimitsColor } from "../plan-limits-colors";
import { useShownTheme } from "../tag-style";
import { AgentIcon } from "./AgentIcon";
import { useFittedGlances } from "./fitted-glances";
import { LimitsPanel, WarningMark } from "./LimitsPanel";
import { planAccount } from "../../shared/plan-limits-shown";

type Place = AppState["preferences"]["planLimitsPlace"];

/**
 * The readings the readout shows, or null when it is hidden: while none is
 * known, and while every agent with its limits on is signed out or has no
 * key. An agent with no key shows only in the open popover, with how to set
 * one up, never in the button.
 */
export function shownUsage(state: Pick<AppState, "agentUsage">): readonly AgentUsage[] | null {
	const usage = state.agentUsage;
	return usage !== null && usage.some(entry => !waitsForSetup(entry)) ? usage : null;
}

/** The readings the button shows: all but those with no key. */
export const glancedUsage = (usage: readonly AgentUsage[]): readonly AgentUsage[] => usage.filter(entry => entry.reading.state !== "no-key");

/** The space between the button and the popover, and the least between the popover and the window's edge. */
const POPOVER_GAP = 6;
const POPOVER_MARGIN = 12;
/** As wide as PlanLimits.css makes it. */
const POPOVER_WIDTH = 380;

/**
 * Where the popover goes at the foot of the sidebar, which scrolls and would
 * cut it: fixed to the window, above the button, toward the workspace, and
 * no taller than the room there, in which it scrolls.
 */
export function sidebarPopoverPlace(button: Pick<DOMRect, "top" | "left" | "right">, window: { width: number; height: number }, sidebarRight: boolean): CSSProperties {
	const place: CSSProperties = { position: "fixed", bottom: window.height - button.top + POPOVER_GAP, maxHeight: button.top - POPOVER_GAP - POPOVER_MARGIN };
	// Moved back when it would pass the window's far edge, as in a window narrow enough to stack the sidebar.
	const inside = (edge: number) => Math.max(POPOVER_MARGIN, Math.min(edge, window.width - POPOVER_WIDTH - POPOVER_MARGIN));
	return sidebarRight ? { ...place, right: inside(window.width - button.right) } : { ...place, left: inside(button.left) };
}

/** Under the title bar the popover hangs from the button by its styles; only its height depends on the window. */
export function titleBarPopoverPlace(button: Pick<DOMRect, "bottom">, window: { height: number }): CSSProperties {
	return { maxHeight: window.height - button.bottom - POPOVER_GAP - POPOVER_MARGIN };
}

/** One account in the button: its mark, its short name when its agent has two, and its 5-hour window, or a dash without numbers. */
function glance(entry: AgentUsage, index: number, name: string, colors: PlanLimitsColors, theme: Theme) {
	const top = glanceWindow(entry.reading);
	const warning = top !== null && warns(top);
	return (
		<span key={index} className={`limits-glance${top === null ? " limits-glance-none" : ""}${warning ? " limits-glance-warn" : ""}`}>
			<AgentIcon brand={entry.agent} />
			{name !== "" && <span className="limits-glance-name">{name}</span>}
			{warning && <WarningMark />}
			{top === null ? "-" : <span className="limits-glance-value" style={{ color: planLimitsColor(top.percentUsed, colors, theme, true).text }}>{percentText(top.percentUsed)}</span>}
		</span>
	);
}

/** The count of the accounts that do not fit, such as "+2", with the warning and the color of the most used of them when one is nearly used up. */
function countOfRest(count: number, mostUsed: number | null, colors: PlanLimitsColors, theme: Theme) {
	const warning = mostUsed !== null && warns({ percentUsed: mostUsed });
	return (
		<span className={`limits-count${warning ? " limits-glance-warn" : ""}`}>
			{warning && <WarningMark />}
			<span style={warning ? { color: planLimitsColor(mostUsed, colors, theme, true).text } : undefined}>+{count}</span>
		</span>
	);
}

/** The highest percent among the accounts' windows the button shows, or null when none has numbers. */
function mostUsedOf(usage: readonly AgentUsage[]): number | null {
	const percents = usage.flatMap(entry => glanceWindow(entry.reading)?.percentUsed ?? []);
	return percents.length === 0 ? null : Math.max(...percents);
}

/**
 * The copy of the button that ./fitted-glances.ts measures, never seen: the
 * button with every account, which also gives the readout its width, then
 * the button's edges, a gap, and the widest count, without and with the
 * warning. After the button, so a search of the page finds the button's own
 * parts first.
 */
function glanceSizer(sizer: RefObject<HTMLDivElement | null>, glances: ReactNode[], colors: PlanLimitsColors, theme: Theme) {
	return (
		<div ref={sizer} className="limits-sizer" aria-hidden="true">
			<span className="limits-sizer-row">{glances}</span>
			{[0, 100].map(percent => <span key={percent} className="limits-sizer-row"><span />{countOfRest(glances.length, percent, colors, theme)}</span>)}
		</div>
	);
}

/** The window's readout once open (./LimitsPanel.tsx), over its saved rows: only each row's name leaves them. */
export function PlanLimitsPanel({ id, usage, now, reading, refreshing = null, style, onRefresh, resets, onUseReset, colors = {} }: {
	id?: string;
	usage: readonly AgentUsage[];
	colors?: PlanLimitsColors;
	now: number;
	/** Whether the engine is being asked. */
	reading: boolean;
	refreshing?: string | null;
	style?: CSSProperties | undefined;
	onRefresh: (name?: string) => void;
	/** The resets used from the readout, by row name (`AppState.usageResets`). */
	resets: AppState["usageResets"];
	onUseReset: (name: string) => void;
}) {
	const theme = useShownTheme();
	return <LimitsPanel id={id} accounts={usage.map(planAccount)} colors={colors} theme={theme} now={now} reading={reading} refreshing={refreshing} style={style} onRefresh={onRefresh} resets={resets} onUseReset={onUseReset} />;
}

/** While open, the popover closes on Escape, which gives the button the keyboard, on a press outside it, and when the window is resized. */
function useClosing(open: boolean, close: (popover: null) => void, anchor: RefObject<HTMLElement | null>, button: RefObject<HTMLElement | null>): void {
	useEffect(() => {
		if (!open) return;
		const leave = (focusButton: boolean) => {
			close(null);
			if (focusButton) button.current?.focus();
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			leave(true);
		};
		const onPress = (event: PointerEvent) => {
			// The readout's own free space, beside a button that shows fewer accounts, is not part of it.
			if (event.target instanceof Node && event.target !== anchor.current && anchor.current?.contains(event.target)) return;
			leave(false);
		};
		// A window resized moves the button from under a fixed popover.
		const onResize = () => leave(false);
		document.addEventListener("keydown", onKey);
		document.addEventListener("pointerdown", onPress);
		window.addEventListener("resize", onResize);
		return () => {
			document.removeEventListener("keydown", onKey);
			document.removeEventListener("pointerdown", onPress);
			window.removeEventListener("resize", onResize);
		};
	}, [open, close, anchor, button]);
}

/** Where the popover opens from the button now. */
function popoverPlace(place: Place, button: HTMLElement, sidebarRight: boolean): CSSProperties {
	const rect = button.getBoundingClientRect();
	const size = { width: window.innerWidth, height: window.innerHeight };
	return place === "sidebar" ? sidebarPopoverPlace(rect, size, sidebarRight) : titleBarPopoverPlace(rect, size);
}

/** The readout's button and its popover, while there are readings to show. Hidden, it goes, so it does not open again by itself when it shows. */
function Readout({ place, usage }: { place: Place; usage: readonly AgentUsage[] }) {
	const store = useStore();
	const state = useAppState();
	const theme = useShownTheme();
	const colors = currentPlanLimitsColors(state);
	/** The popover's place while it is open, or null. */
	const [popover, setPopover] = useState<CSSProperties | null>(null);
	const open = popover !== null;
	const anchor = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const sizer = useRef<HTMLDivElement>(null);
	const popoverId = useId();
	const glanced = glancedUsage(usage);
	const label = `Plan limits. ${glanced.map(entry => glanceDescription(entry.setting.name, entry.reading)).join(". ")}`;
	const fitted = useFittedGlances(anchor, sizer, label, glanced.map(entry => warns({ percentUsed: mostUsedOf([entry]) ?? 0 })));
	useClosing(open, setPopover, anchor, button);
	const names = glanceNames(glanced, agent => agentById(agent).name);
	const glances = glanced.map((entry, index) => glance(entry, index, names[index]!, colors, theme));
	const rest = glanced.slice(fitted.shown);
	const toggle = () => {
		if (open || button.current === null) return setPopover(null);
		void store.loadAgentUsage(USAGE_FLOOR_MILLISECONDS);
		setPopover(popoverPlace(place, button.current, state.preferences.sidebarSide === "right"));
	};
	return (
		<div ref={anchor} className={`limits-anchor limits-${place}`} style={{ minWidth: fitted.minWidth }}>
			<button ref={button} type="button" className="limits-button" aria-label={label} title="Plan limits" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? popoverId : undefined} onClick={toggle}>
				{glances.slice(0, fitted.shown)}
				{rest.length > 0 && countOfRest(rest.length, mostUsedOf(rest), colors, theme)}
			</button>
			{glanceSizer(sizer, glances, colors, theme)}
			{open && <PlanLimitsPanel id={popoverId} usage={usage} colors={colors} now={Date.now()} reading={state.agentUsageLoading} refreshing={state.agentUsageRefreshing} style={popover} onRefresh={name => void store.refreshAgentUsage(name)} resets={state.usageResets} onUseReset={name => void store.useUsageReset(name)} />}
		</div>
	);
}

/**
 * The plan limits readout (issue 555): a button with each agent's 5-hour
 * window, which opens every window and its reset time. Accounts that do not
 * fit are counted instead, as "+2" (issue 1177). Drawn in the title bar or
 * at the foot of the sidebar, as Settings, Layout says; `place` is where
 * this one is, and it draws nothing elsewhere.
 */
export function PlanLimits({ place }: { place: Place }) {
	const state = useAppState();
	const usage = shownUsage(state);
	return state.preferences.planLimitsPlace === place && usage !== null ? <Readout place={place} usage={usage} /> : null;
}
