import { type CSSProperties, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { type AgentUsage, USAGE_FLOOR_MILLISECONDS, type UsageResets, type UsageWindow } from "../../shared/agent-usage";
import { glanceDescription, glanceNames, glanceWindow, modelHeading, percentText, readAgo, readingStatus, resetOutcomeText, resetQuestion, resetText, resetsText, staleHint, staleText, warns } from "../agent-usage-format";
import { agentById } from "../../shared/agent-registry";
import { useAppState, useStore } from "../store/react";
import type { AppState } from "../store/state";
import { type PlanLimitsColors } from "../../shared/plan-limits-colors";
import type { Theme } from "../../shared/theme";
import { currentPlanLimitsColors, planLimitsColor } from "../plan-limits-colors";
import { useShownTheme } from "../tag-style";
import { AgentIcon } from "./AgentIcon";
import { useFittedGlances } from "./fitted-glances";

type Place = AppState["preferences"]["planLimitsPlace"];

/** Whether a reading waits on the person to set something up: signed out, or with no key saved. */
const waitsForSetup = (entry: AgentUsage): boolean => entry.reading.state === "not-signed-in" || entry.reading.state === "no-key";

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

function WarningMark() {
	return (
		<svg className="limits-warning" aria-hidden="true" width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
			<path d="M8 2.2 14.3 13.5H1.7z" />
			<path d="M8 6.5v3.2M8 11.6v.1" />
		</svg>
	);
}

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

interface WindowColors {
	colors: PlanLimitsColors;
	theme: Theme;
}

function windowRow(window: UsageWindow, now: number, key: number, { colors, theme }: WindowColors) {
	const warning = warns(window);
	const color = planLimitsColor(window.percentUsed, colors, theme);
	return (
		<li key={key} className={`limits-row${warning ? " limits-row-warn" : ""}`}>
			<span className="limits-label">{window.label}</span>
			<span className="limits-bar" aria-hidden="true"><span className="limits-fill" style={{ width: `${window.percentUsed}%`, backgroundColor: color.fill }} /></span>
			<span className="limits-percent">{warning && <WarningMark />}<span style={{ color: color.text }}>{percentText(window.percentUsed)}</span>{warning && <span className="visually-hidden"> used, nearly used up</span>}</span>
			<span className="limits-reset">{resetText(window.resetsAt, now)}</span>
		</li>
	);
}

/** The model's own windows, under a heading each, after the plan's. */
function modelGroups(windows: readonly UsageWindow[], now: number, look: WindowColors) {
	const models = [...new Set(windows.flatMap(window => window.model === null ? [] : [window.model]))];
	return models.map(model => (
		<div key={model} className="limits-model">
			<p className="limits-model-title">{modelHeading(model)}</p>
			<ul className="limits-rows">{windows.filter(window => window.model === model).map((window, index) => windowRow(window, now, index, look))}</ul>
		</div>
	));
}

/** How the panel lets the person use a reset: what each row's last came to, which row asks to confirm, and what to do. */
interface ResetControls {
	resets: AppState["usageResets"];
	confirming: string | null;
	setConfirming: (name: string | null) => void;
	onUseReset: (name: string) => void;
}

/** The titles of an account's resets, once each, for the count's tooltip, or undefined when none has one. */
function resetTitles(resets: UsageResets): string | undefined {
	const titles = [...new Set(resets.credits.flatMap(credit => credit.title === null ? [] : [credit.title]))];
	return titles.length === 0 ? undefined : titles.join(", ");
}

/** The question asked before a reset is used, in the button's place. Cancel comes first and has the keyboard. */
function resetConfirm(resets: UsageResets, agent: string, name: string, controls: ResetControls) {
	const use = () => {
		controls.setConfirming(null);
		controls.onUseReset(name);
	};
	return (
		<div className="limits-reset-confirm" role="group" aria-label={`Use a ${agent} reset`}>
			<p className="limits-reset-question">{resetQuestion(resets, agent)}</p>
			<div className="limits-reset-actions">
				<button type="button" className="text-button" autoFocus onClick={() => controls.setConfirming(null)}>Cancel</button>
				<button type="button" className="text-button limits-reset-confirm-use" onClick={use}>Use reset</button>
			</div>
		</div>
	);
}

/**
 * An account's free resets (Codex): how many and when the soonest expires,
 * a button to use one, which asks first, and what the last came to. Nothing
 * for an account with none and no reset used.
 */
function resetsPart(entry: AgentUsage, now: number, controls: ResetControls) {
	const name = entry.setting.name;
	const resets = entry.reading.state === "read" ? entry.reading.resets : undefined;
	const used = controls.resets[name] ?? { using: false, outcome: null };
	if (resets === undefined && !(name in controls.resets)) return null;
	const asking = controls.confirming === name && !used.using;
	return (
		<div className="limits-resets">
			{resets !== undefined && (asking ? resetConfirm(resets, agentById(entry.agent).name, name, controls) : resetCount(resets, now, used.using, () => controls.setConfirming(name)))}
			<p className="limits-reset-outcome" role="status">{used.outcome === null ? "" : resetOutcomeText(used.outcome)}</p>
		</div>
	);
}

/** The count of resets and when the soonest expires, with the button to use one. */
function resetCount(resets: UsageResets, now: number, using: boolean, ask: () => void) {
	return (
		<div className="limits-resets-row">
			<span className="limits-resets-count" title={resetTitles(resets)}>{resetsText(resets, now)}</span>
			<button type="button" className="text-button limits-reset-use" disabled={using} onClick={ask}>{using ? "Resetting..." : "Use a reset"}</button>
		</div>
	);
}

function RefreshMark() {
	return (
		<svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
			<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" />
			<path d="M13.6 2.2v3.1h-3.1" />
		</svg>
	);
}

/** How the panel reads again: whether the engine is asked, for which section alone, and whether a section gets its own Refresh. */
interface ReadControls {
	reading: boolean;
	/** The row name of the section whose own Refresh asked, or null while every section is read. */
	refreshing: string | null;
	/** Each section gets its own Refresh only when there are two or more. */
	ownRefresh: boolean;
	onRefresh: (name?: string) => void;
}

/**
 * A section's heading, with when it was read, its own Refresh beside it (not
 * in it, so the heading's name stays the row's), and the line that says the
 * numbers are the client's last, when they are.
 */
function sectionHead(entry: AgentUsage, now: number, read: ReadControls) {
	const name = entry.setting.name;
	const agent = agentById(entry.agent).name;
	const asked = read.reading && (read.refreshing === null || read.refreshing === name);
	// With no key nothing is asked, so it gets no Refresh of its own.
	const own = read.ownRefresh && entry.reading.state !== "no-key";
	return (
		<>
			<div className="limits-agent-head">
				<h3 className="limits-agent-name">
					<AgentIcon brand={entry.agent} size={13} />
					{name}
					<span className="limits-read">{asked ? "Reading..." : readAgo(entry.readAt, now)}</span>
				</h3>
				{own && (
					<button type="button" className="icon-button limits-agent-refresh" aria-label={`Refresh ${name}`} title={`Refresh ${name}`} disabled={read.reading} onClick={() => read.onRefresh(name)}>
						<RefreshMark />
					</button>
				)}
			</div>
			{entry.stale === true && !asked && <p className="limits-stale" title={staleHint(agent)}>{staleText(agent)}</p>}
		</>
	);
}

function agentSection(entry: AgentUsage, now: number, key: number, read: ReadControls, controls: ResetControls, look: WindowColors) {
	const name = entry.setting.name;
	const status = readingStatus(entry.reading, name);
	const windows = entry.reading.state === "read" ? entry.reading.windows : [];
	const main = windows.filter(window => window.model === null);
	return (
		<section key={key} className="limits-agent" aria-label={name}>
			{sectionHead(entry, now, read)}
			{status !== null && (
				<>
					<p className="limits-status">{status.title}</p>
					<p className="limits-status-hint">{status.hint}</p>
				</>
			)}
			{main.length > 0 && <ul className="limits-rows">{main.map((window, index) => windowRow(window, now, index, look))}</ul>}
			{modelGroups(windows, now, look)}
			{resetsPart(entry, now, controls)}
		</section>
	);
}

/** What the readout shows once open: each agent's windows and reset times, or its status. */
export function PlanLimitsPanel({ id, usage, now, reading, refreshing = null, style, onRefresh, resets, onUseReset, colors = {} }: {
	id?: string;
	usage: readonly AgentUsage[];
	colors?: PlanLimitsColors;
	now: number;
	/** Whether the engine is being asked: the read times say so, and every Refresh waits. */
	reading: boolean;
	/** While `reading`, the row name of the one section whose own Refresh asked, or null when every section is read. */
	refreshing?: string | null;
	style?: CSSProperties | undefined;
	/** Read again now: every agent, or with `name`, the account of that section alone. */
	onRefresh: (name?: string) => void;
	/** The resets used from the readout, by row name (`AppState.usageResets`). */
	resets: AppState["usageResets"];
	/** Use one of a row's resets, once the person confirmed it. */
	onUseReset: (name: string) => void;
}) {
	const theme = useShownTheme();
	const look = { colors, theme };
	const [confirming, setConfirming] = useState<string | null>(null);
	const controls: ResetControls = { resets, confirming, setConfirming, onUseReset };
	const read: ReadControls = { reading, refreshing, ownRefresh: usage.length > 1, onRefresh };
	return (
		<div id={id} className="limits-popover" role="dialog" aria-label="Plan limits" style={style}>
			<div className="limits-head">
				<h2 className="limits-title">Plan limits</h2>
				<button type="button" className="text-button limits-refresh" disabled={reading} onClick={() => onRefresh()}>Refresh</button>
			</div>
			{usage.map((entry, index) => agentSection(entry, now, index, read, controls, look))}
			<p className="limits-foot">Each agent's own command reports its limits, or its vendor answers the API key saved in Settings, at most every 5 minutes unless you refresh. The app never reads an agent's sign-in. Reset times are in your local time.</p>
		</div>
	);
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
