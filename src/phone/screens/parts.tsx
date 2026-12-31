import { type ChangeEvent, Fragment, type ReactNode, useLayoutEffect, useRef } from "react";
import logo from "../../mainview/assets/logo.png";
import { type Mark, isRead, pullHeight, pullLabel, sessionKindLabel, sessionStatus, statusClass } from "../phone-format";
import { useConnectionLogView } from "../use-connection-log";
import { useSettingsOpener } from "../use-settings-over";
import { usePlanLimits } from "../use-plan-limits";
import { buttonLabel, buttonLimit } from "../plan-limits";
import { phoneSurface } from "../appearance";
import { percentText, warns } from "../../mainview/agent-usage-format";
import { planLimitsColor } from "../../mainview/plan-limits-colors";
import { useHoldPlace } from "../use-hold-place";
import { useKeepPlace } from "../use-keep-place";
import { PULL_TO_REFRESH } from "../use-pull";
import { AgentIcon } from "../../mainview/components/AgentIcon";
import { agentBrand, describeSessionState, describeShownStatus } from "../../shared/session-status";
import type { TerminalSession } from "../../shared/terminal";

export { logo };

/** What the connection is: to the desktop, to none, or the sample data of the demo. */
export type Status = "connected" | "not-connected" | "demo";

const STATUS_WORDS: Record<Status, string> = { connected: "Live", "not-connected": "Not connected", demo: "Demo" };

/**
 * The connection, as an 8px dot and a word: Live while changes come in as they happen (issue 452), Demo on the
 * sample data. Every screen with a header shows it; Welcome and Confirm have none. A tap opens the connection log
 * (issue 824).
 */
export function ConnectionStatus({ status }: { status: Status }) {
	const log = useConnectionLogView();
	const label = (
		<>
			<span className={status === "connected" ? "dot on" : status === "demo" ? "dot demo" : "dot"} aria-hidden="true" />
			{STATUS_WORDS[status]}
		</>
	);
	if (log === null) return <span className="status" data-connection={status}>{label}</span>;
	return <button type="button" className="status" data-connection={status} aria-label={`${STATUS_WORDS[status]}, connection log`} aria-haspopup="dialog" onClick={log.open}>{label}</button>;
}

export function Chevron({ back = false, size = 16 }: { back?: boolean; size?: number }) {
	return (
		<svg className={back ? undefined : "chevron"} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d={back ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"} />
		</svg>
	);
}

/** The sun of the Workspace header's theme button, 18px, as in the mock. */
export function SunIcon() {
	return (
		<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="12" cy="12" r="4" />
			<path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
		</svg>
	);
}

/** The branch of the Branch button, 18px, drawn like the sun. */
export function BranchIcon() {
	return (
		<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d="M6 3v12" />
			<circle cx="18" cy="6" r="3" />
			<circle cx="6" cy="18" r="3" />
			<path d="M18 9a9 9 0 0 1-9 9" />
		</svg>
	);
}

/** The Branch button of the Worktree and Terminal headers (issue 807): it opens the Branch sheet. It says its word, as the icon alone is not clear (issue 1496). */
export function BranchButton({ onOpen }: { onOpen: () => void }) {
	return (
		<button type="button" className="icon-button branch-button" aria-label="Branch actions" aria-haspopup="dialog" onClick={onOpen}>
			<BranchIcon />
			<span>Branch</span>
		</button>
	);
}

/** The gear of the Workspace header's Settings button, 18px, drawn like the sun. */
export function GearIcon() {
	return (
		<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="12" cy="12" r="3" />
			<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
		</svg>
	);
}

/**
 * The plan limits' button in the header of every screen (issue 1193), where "Plan limits on every screen" is on: the
 * fullest 5-hour limit of the accounts, in its color, which opens every limit over the screen. `before` is what the
 * screen ends first.
 */
export function PlanLimitsButton({ before }: { before?: (() => void) | undefined }) {
	const limits = usePlanLimits();
	if (limits === null || limits.accounts === null) return null;
	const limit = buttonLimit(limits.accounts);
	const label = buttonLabel(limit);
	const color = limit === null ? undefined : planLimitsColor(limit.window.percentUsed, limits.colors, limits.theme, limits.theme.ui[phoneSurface(limits.theme)]).text;
	return (
		<button type="button" className={limit !== null && warns(limit.window) ? "limits-open limits-open-warn" : "limits-open"} aria-label={label} title="Plan limits" aria-haspopup="dialog" data-open="plan-limits" onClick={event => {
			before?.();
			limits.open(event.currentTarget);
		}}>
			<span style={{ color }}>{limit === null ? "-" : percentText(limit.window.percentUsed)}</span>
		</button>
	);
}

/**
 * What the header of every screen but Workspace and Settings has beside the connection: the plan limits, and the gear
 * (issue 1192). Never wrapped in an element: the header's styles look for them among its own children.
 */
export function HeaderButtons({ before }: { before?: () => void }) {
	return (
		<>
			<PlanLimitsButton before={before} />
			<SettingsGear before={before} />
		</>
	);
}

/**
 * The gear in the header of every screen but Workspace (issue 1192), where "Settings on every screen" is on: it opens
 * Settings over the screen. `before` is what the screen ends first.
 */
function SettingsGear({ before }: { before?: (() => void) | undefined }) {
	const opener = useSettingsOpener();
	if (opener?.everywhere !== true) return null;
	return (
		<button type="button" className="settings-open settings-gear" aria-label="Settings" title="Settings" data-open="settings" onClick={event => {
			before?.();
			opener.open(event.currentTarget);
		}}>
			<GearIcon />
		</button>
	);
}

/** The microphone of the Terminal screen's dictation button (issue 461), 20px, in the button's text color. */
export function MicrophoneIcon() {
	return (
		<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
			<path d="M19 10v2a7 7 0 0 1-14 0v-2" />
			<path d="M12 19v3" />
		</svg>
	);
}

/** The phone's keyboard as a small outline, with a chevron above it: up to show the keyboard, down to hide it. */
export function KeyboardIcon({ open }: { open: boolean }) {
	return (
		<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<rect x="2" y="10" width="20" height="11" rx="2" />
			<path d="M6 14h.01M10 14h.01M14 14h.01M18 14h.01M7 17.5h10" />
			<path d={open ? "M9 3.5l3 3 3-3" : "M9 6.5l3-3 3 3"} />
		</svg>
	);
}

/** The x that takes a note away, or closes a sheet. */
export function ClearIcon() {
	return (
		<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
			<path d="M6 6l12 12M18 6L6 18" />
		</svg>
	);
}

/**
 * A session's icon: the agent's own mark, drawn by the desktop's AgentIcon,
 * when the agent registry knows the agent (`agentBrand`, as the desktop
 * decides it, so a shell an agent left behind keeps the agent's mark); else
 * a generic agent icon for an agent, and the shell icon for the rest.
 */
export function SessionIcon({ session }: { session: TerminalSession }) {
	const brand = agentBrand(session);
	if (brand !== null) return <AgentIcon brand={brand} size={20} />;
	return session.kind === "agent" ? <UnbrandedAgentIcon /> : <ShellIcon />;
}

/**
 * A session's line under its name: its status in the desktop's words and color, "seen" in the quiet color once read
 * (issue 815); a session with no status mark, such as a plain shell, says what it is.
 */
export function SessionStatusLine({ session }: { session: TerminalSession }) {
	const status = sessionStatus(session);
	const read = isRead(session);
	if (status === null) return <span className="row-detail">{sessionKindLabel(session)}</span>;
	return <span className={`row-detail ${read ? "seen-status" : statusClass(status.kind)}`} data-status={status.kind}>{read ? describeSessionState(session, true) : describeShownStatus(status)}</span>;
}

/**
 * A search field, of the Files tab and the Workspace list: 16px so a phone does not zoom in on it, and 44px tall. Its x
 * shows while the search is `open`, clears it, and leaves the field.
 */
export function SearchField({ id, label, value, open, closeLabel, className, onFocus, onChange, onClear }: { id: string; label: string; value: string; open: boolean; closeLabel: string; className?: string; onFocus?: () => void; onChange: (value: string) => void; onClear: () => void }) {
	const input = useRef<HTMLInputElement>(null);
	const clear = () => {
		onClear();
		input.current?.blur();
	};
	return (
		<form className={className === undefined ? "file-search" : `file-search ${className}`} role="search" onSubmit={event => event.preventDefault()}>
			<input
				ref={input}
				id={id}
				name="search-field"
				type="text"
				inputMode="search"
				enterKeyHint="search"
				aria-label={label}
				placeholder={label}
				autoCapitalize="off"
				autoCorrect="off"
				autoComplete="off"
				spellCheck={false}
				value={value}
				onFocus={onFocus}
				onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
			/>
			{open && <button type="button" className="file-search-clear" aria-label={value === "" ? closeLabel : "Clear the search"} onClick={clear}>×</button>}
		</form>
	);
}

/** An agent the registry does not know. */
export function UnbrandedAgentIcon() {
	return (
		<svg className="unbranded-agent-icon" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--ahead)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4" />
		</svg>
	);
}

export function ShellIcon() {
	return (
		<svg className="shell-icon" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-2)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d="M4 17l6-5-6-5M12 19h8" />
		</svg>
	);
}

/** The strip above a pulled list: it grows with the pull and says what releasing does. */
export function PullStrip({ refreshing, pull }: { refreshing: boolean; pull: number }) {
	return (
		<div className="pull" style={{ height: pullHeight(refreshing, pull) }} aria-live="polite">
			{pullLabel(refreshing, pull, PULL_TO_REFRESH)}
		</div>
	);
}

/** Marks after a title: a dot, then each mark, one space apart. Nothing when there are none. */
export function Marks({ marks }: { marks: Mark[] }) {
	if (marks.length === 0) return null;
	return <>{marks.map((mark, index) => <Fragment key={mark.className}>{index === 0 ? " · " : " "}<span className={mark.className}>{mark.text}</span></Fragment>)}</>;
}

/** The header of a screen below Workspace: Back, its name over its repository's, the connection, and what else it holds. */
export function ScreenHeader({ title, detail, status, back = "Back", disabled = false, onBack, children }: { title: string; detail: string; status: Status; back?: string; disabled?: boolean; onBack: () => void; children?: ReactNode }) {
	return (
		<header className="header diff-header">
			<button type="button" className="back" aria-label={back} disabled={disabled} onClick={onBack}><Chevron back size={20} /></button>
			<div className="worktree-title">
				<h1>{title}</h1>
				<span className="row-detail">{detail}</span>
			</div>
			<HeaderButtons />
			<ConnectionStatus status={status} />
			{children}
		</header>
	);
}

/** The scrolling column of Commit and New worktree, which keeps its place when the phone is turned (issue 862) and when its content is updated (issue 867). */
export function FormScroller({ children }: { children: ReactNode }) {
	const body = useRef<HTMLDivElement>(null);
	useHoldPlace(body);
	useKeepPlace(body);
	return <div ref={body} className="scroller commit-body">{children}</div>;
}

/** A heading that is a button, at least 44px high, folding the section under it (the Pull request and Review tabs). A folded section is not drawn. */
export function FoldSection({ id, section, heading, open, onPress, children }: { id: string; section: string; heading: ReactNode; open: boolean; onPress: (heading: HTMLElement) => void; children: ReactNode }) {
	return (
		<>
			<h3 className="group-name">
				<button type="button" className="pull-fold" data-section={section} aria-expanded={open} aria-controls={id} onClick={event => onPress(event.currentTarget)}>
					{heading}
					<Chevron />
				</button>
			</h3>
			{open && <div id={id}>{children}</div>}
		</>
	);
}

/**
 * Pressing a section's heading never moves what is above it: the heading's place on screen is put back after the
 * section folds or opens, which changes the height below it. Returns what a heading's press calls first.
 */
export function useHeldHeading(scroller: { current: HTMLDivElement | null }) {
	const held = useRef<{ heading: HTMLElement; top: number } | null>(null);
	useLayoutEffect(() => {
		const keep = held.current;
		held.current = null;
		if (keep === null || scroller.current === null) return;
		const moved = keep.heading.getBoundingClientRect().top - keep.top;
		if (moved !== 0) scroller.current.scrollTop += moved;
	});
	return (heading: HTMLElement) => {
		held.current = { heading, top: heading.getBoundingClientRect().top };
	};
}
