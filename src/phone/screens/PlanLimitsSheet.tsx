import { useEffect, useRef, useState } from "react";
import { modelHeading, percentText, readAgo, readingStatus, resetText, resetsText, staleText, warns } from "../../mainview/agent-usage-format";
import { AgentIcon } from "../../mainview/components/AgentIcon";
import { planLimitsColor } from "../../mainview/plan-limits-colors";
import { agentById } from "../../shared/agent-registry";
import type { UsageWindow } from "../../shared/agent-usage";
import type { PlanAccount } from "../../shared/plan-limits-shown";
import type { PlanLimitsColors } from "../../shared/plan-limits-colors";
import type { Theme } from "../../shared/theme";
import { statusHint } from "../plan-limits";
import { ClearIcon } from "./parts";

/** How often "Read 2 min ago" is said again while the sheet is open. */
const TICK_MILLISECONDS = 15_000;

interface Look {
	colors: PlanLimitsColors;
	theme: Theme;
	now: number;
}

function useNow(): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), TICK_MILLISECONDS);
		return () => clearInterval(timer);
	}, []);
	return now;
}

function WindowRow({ window, look: { colors, theme, now } }: { window: UsageWindow; look: Look }) {
	const warning = warns(window);
	const color = planLimitsColor(window.percentUsed, colors, theme);
	return (
		<li className={warning ? "plan-window plan-window-warn" : "plan-window"}>
			<span className="plan-window-label">{window.label}</span>
			<span className="plan-window-percent" style={{ color: color.text }}>{percentText(window.percentUsed)}{warning && <span className="visually-hidden"> used, nearly used up</span>}</span>
			<span className="plan-window-bar" aria-hidden="true"><span style={{ width: `${window.percentUsed}%`, backgroundColor: color.fill }} /></span>
			<span className="plan-window-reset">{resetText(window.resetsAt, now)}</span>
		</li>
	);
}

function Windows({ windows, look }: { windows: readonly UsageWindow[]; look: Look }) {
	return <ul className="plan-windows">{windows.map((window, index) => <WindowRow key={index} window={window} look={look} />)}</ul>;
}

/** The plan's own windows, then each model's under its heading. */
function AccountWindows({ windows, look }: { windows: readonly UsageWindow[]; look: Look }) {
	const main = windows.filter(window => window.model === null);
	const models = [...new Set(windows.flatMap(window => window.model === null ? [] : [window.model]))];
	return (
		<>
			{main.length > 0 && <Windows windows={main} look={look} />}
			{models.map(model => (
				<div key={model}>
					<p className="plan-model">{modelHeading(model)}</p>
					<Windows windows={windows.filter(window => window.model === model)} look={look} />
				</div>
			))}
		</>
	);
}

/** What an account says: its windows and resets, or why it has none. A reset is used on the desktop alone. */
function AccountReading({ account, look }: { account: PlanAccount; look: Look }) {
	const { reading } = account;
	if (reading.state !== "read") {
		return (
			<>
				<p className="plan-status">{readingStatus(reading, account.name)?.title}</p>
				<p className="sheet-note">{statusHint(account)}</p>
			</>
		);
	}
	return (
		<>
			<AccountWindows windows={reading.windows} look={look} />
			{reading.resets !== undefined && <p className="sheet-note" data-resets="true">{resetsText(reading.resets, look.now)}. Use one on the desktop.</p>}
		</>
	);
}

function AccountSection({ account, look }: { account: PlanAccount; look: Look }) {
	return (
		<section className="plan-account" aria-label={account.name}>
			<h3 className="plan-account-name">
				<AgentIcon brand={account.agent} size={14} />
				<span>{account.name}</span>
				<span className="plan-read">{readAgo(account.readAt, look.now)}</span>
			</h3>
			{account.stale === true && <p className="sheet-note">{staleText(agentById(account.agent).name)}</p>}
			<AccountReading account={account} look={look} />
		</section>
	);
}

export interface PlanLimitsSheetProps {
	accounts: readonly PlanAccount[];
	colors: PlanLimitsColors;
	theme: Theme;
	/** Whether the numbers still come from the desktop, or are the last it sent. */
	connected: boolean;
	onClose: () => void;
}

/** Every plan limit the desktop's readout shows (issue 1193): each account's windows, how full, when each resets, and when it was read. */
export function PlanLimitsSheet({ accounts, colors, theme, connected, onClose }: PlanLimitsSheetProps) {
	const look: Look = { colors, theme, now: useNow() };
	const sheet = useRef<HTMLDivElement>(null);
	useEffect(() => sheet.current?.focus({ preventScroll: true }), []);
	return (
		<div className="sheet-backdrop plan-limits-backdrop" data-sheet="plan-limits" onClick={event => event.target === event.currentTarget && onClose()}>
			<div ref={sheet} className="sheet" role="dialog" aria-modal="true" aria-label="Plan limits" tabIndex={-1}>
				<div className="plan-limits-head">
					<h2 className="sheet-title">Plan limits</h2>
					<button type="button" className="plan-limits-close" data-action="cancel" aria-label="Close" onClick={onClose}><ClearIcon /></button>
				</div>
				{!connected && <p className="sheet-note" role="status">Not connected. These are the last numbers the desktop sent.</p>}
				{accounts.length === 0 && <p className="sheet-note">No plan limits to show.</p>}
				{accounts.map((account, index) => <AccountSection key={index} account={account} look={look} />)}
				<p className="sheet-note">The desktop reads these. Reset times are in this phone's local time.</p>
			</div>
		</div>
	);
}
