import { type CSSProperties, type Ref, useState } from "react";
import { modelHeading, percentText, readAgo, readingStatus, resetOutcomeText, resetQuestion, resetText, resetsText, staleHint, staleText, warns } from "../agent-usage-format";
import { agentById } from "../../shared/agent-registry";
import type { UsageResetOutcome, UsageResets, UsageWindow } from "../../shared/agent-usage";
import type { PlanAccount } from "../../shared/plan-limits-shown";
import type { PlanLimitsColors } from "../../shared/plan-limits-colors";
import type { Theme } from "../../shared/theme";
import { planLimitsColor } from "../plan-limits-colors";
import { AgentIcon } from "./AgentIcon";

/*
 * What the plan limits show once open, in the window's readout (./PlanLimits.tsx) and in the phone's sheet (issue
 * 1357). It reads no store and imports no stylesheet, so each side hands it what it shows and styles it.
 */

export function WarningMark() {
	return (
		<svg className="limits-warning" aria-hidden="true" width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
			<path d="M8 2.2 14.3 13.5H1.7z" />
			<path d="M8 6.5v3.2M8 11.6v.1" />
		</svg>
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

function CloseMark() {
	return (
		<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
			<path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
		</svg>
	);
}

interface Look {
	colors: PlanLimitsColors;
	theme: Theme;
	now: number;
}

function windowRow(window: UsageWindow, key: number, { colors, theme, now }: Look) {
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
function modelGroups(windows: readonly UsageWindow[], look: Look) {
	const models = [...new Set(windows.flatMap(window => window.model === null ? [] : [window.model]))];
	return models.map(model => (
		<div key={model} className="limits-model">
			<p className="limits-model-title">{modelHeading(model)}</p>
			<ul className="limits-rows">{windows.filter(window => window.model === model).map((window, index) => windowRow(window, index, look))}</ul>
		</div>
	));
}

/** A reset used from here: whether it runs, and what the last came to. */
export interface LimitsReset {
	using: boolean;
	outcome: UsageResetOutcome | null;
}

/** What the phone's sheet does differently (issue 1357). Without it the panel is the window's. */
export interface PhonePanel {
	/** The dialog, which takes the focus as the sheet opens. */
	ref: Ref<HTMLDivElement>;
	/** Off, nothing can be asked of the desktop: every button that would is off. */
	connected: boolean;
	onClose: () => void;
	/** Whether an account's reset button still waits for the numbers from after its last reset. */
	held: (name: string, readAt: number) => boolean;
	/** What to do about an account without numbers, which is done at the desktop. */
	hint: (account: PlanAccount) => string;
}

export interface LimitsPanelProps {
	id?: string | undefined;
	accounts: readonly PlanAccount[];
	colors: PlanLimitsColors;
	theme: Theme;
	now: number;
	/** Whether the accounts are being read: the read times say so, and every Refresh waits. */
	reading: boolean;
	/** While `reading`, the row name of the one section whose own Refresh asked, or null when every section is read. */
	refreshing: string | null;
	style?: CSSProperties | undefined;
	/** Read again now: every agent, or with `name`, the account of that section alone. */
	onRefresh: (name?: string) => void;
	/** The resets used from here, by row name. */
	resets: Readonly<Record<string, LimitsReset>>;
	/** Use one of a row's resets, once the person confirmed it, with the time of the numbers it was asked on. */
	onUseReset: (name: string, readAt: number) => void;
	phone?: PhonePanel | undefined;
}

/** The question asked, and of which row: it goes when what it says is no longer so. */
type Asked = { name: string; question: string } | null;

/** What a section needs beside its account. */
interface Sections {
	panel: LimitsPanelProps;
	look: Look;
	asked: Asked;
	setAsked: (asked: Asked) => void;
	/** Whether every Refresh is off. A phone's also waits for a reset under way, whose new numbers it would be mistaken for. */
	refreshOff: boolean;
}

/** The titles of an account's resets, once each, for the count's tooltip, or undefined when none has one. */
function resetTitles(resets: UsageResets): string | undefined {
	const titles = [...new Set(resets.credits.flatMap(credit => credit.title === null ? [] : [credit.title]))];
	return titles.length === 0 ? undefined : titles.join(", ");
}

/** The question before a reset is used. A phone's also names the account, whose heading may be out of view. */
function questionOf(account: PlanAccount, resets: UsageResets, phone: PhonePanel | undefined): string {
	const question = resetQuestion(resets, agentById(account.agent).name);
	return phone === undefined ? question : `${question} Account: ${account.name}.`;
}

/** The question asked before a reset is used, in the button's place. Cancel comes first and has the keyboard. */
function resetConfirm(account: PlanAccount, question: string, { panel, setAsked }: Sections) {
	const use = () => {
		setAsked(null);
		panel.onUseReset(account.name, account.readAt);
	};
	return (
		<div className="limits-reset-confirm" role="group" aria-label={`Use a ${agentById(account.agent).name} reset`}>
			<p className="limits-reset-question">{question}</p>
			<div className="limits-reset-actions">
				<button type="button" className="text-button" autoFocus onClick={() => setAsked(null)}>Cancel</button>
				<button type="button" className="text-button limits-reset-confirm-use" disabled={panel.phone !== undefined && (!panel.phone.connected || panel.reading)} onClick={use}>Use reset</button>
			</div>
		</div>
	);
}

/** Whether a phone's button to use a reset is off beyond its own reset running. */
function phoneHolds(account: PlanAccount, { phone, reading }: LimitsPanelProps): boolean {
	return phone !== undefined && (!phone.connected || reading || phone.held(account.name, account.readAt));
}

/** The count of resets and when the soonest expires, with the button to use one. */
function resetCount(account: PlanAccount, resets: UsageResets, ask: () => void, { panel, look }: Sections) {
	const using = panel.resets[account.name]?.using === true;
	return (
		<div className="limits-resets-row">
			<span className="limits-resets-count" title={resetTitles(resets)}>{resetsText(resets, look.now)}</span>
			<button type="button" className="text-button limits-reset-use" disabled={using || phoneHolds(account, panel)} onClick={ask}>{using ? "Resetting..." : "Use a reset"}</button>
		</div>
	);
}

/** The count with its button, or the question in their place. A question whose words or account changed meanwhile is dropped. */
function resetAsk(account: PlanAccount, resets: UsageResets, sections: Sections) {
	const { panel, asked, setAsked } = sections;
	const question = questionOf(account, resets, panel.phone);
	const mine = asked?.name === account.name;
	if (mine && (asked.question !== question || panel.resets[account.name]?.using === true)) setAsked(null);
	if (mine && asked.question === question) return resetConfirm(account, question, sections);
	return resetCount(account, resets, () => setAsked({ name: account.name, question }), sections);
}

/**
 * An account's free resets (Codex): how many and when the soonest expires,
 * a button to use one, which asks first, and what the last came to. Nothing
 * for an account with none and no reset used.
 */
function resetsPart(account: PlanAccount, sections: Sections) {
	const { resets: used } = sections.panel;
	const resets = account.reading.state === "read" ? account.reading.resets : undefined;
	if (resets === undefined && !(account.name in used)) return null;
	const outcome = used[account.name]?.outcome ?? null;
	return (
		<div className="limits-resets">
			{resets !== undefined && resetAsk(account, resets, sections)}
			<p className="limits-reset-outcome" role="status">{outcome === null ? "" : resetOutcomeText(outcome)}</p>
		</div>
	);
}

/**
 * A section's heading, with when it was read, its own Refresh beside it (not
 * in it, so the heading's name stays the row's), and the line that says the
 * numbers are the client's last, when they are.
 */
function sectionHead(account: PlanAccount, { panel, look, refreshOff }: Sections) {
	const { name } = account;
	const agent = agentById(account.agent).name;
	const asked = panel.reading && (panel.refreshing === null || panel.refreshing === name);
	// Each section gets its own only when there are two or more. With no key nothing is asked, so it gets none.
	const own = panel.accounts.length > 1 && account.reading.state !== "no-key";
	return (
		<>
			<div className="limits-agent-head">
				<h3 className="limits-agent-name">
					<AgentIcon brand={account.agent} size={13} />
					<span className="limits-name" title={name}>{name}</span>
					<span className="limits-read">{asked ? "Reading..." : readAgo(account.readAt, look.now)}</span>
				</h3>
				{own && (
					<button type="button" className="icon-button limits-agent-refresh" aria-label={`Refresh ${name}`} title={`Refresh ${name}`} disabled={refreshOff} onClick={() => panel.onRefresh(name)}>
						<RefreshMark />
					</button>
				)}
			</div>
			{account.stale === true && !asked && <p className="limits-stale" title={staleHint(agent)}>{staleText(agent)}</p>}
		</>
	);
}

/** Why a section has no numbers, and what to do, or nothing when it has them. */
function statusOfSection(account: PlanAccount, phone: PhonePanel | undefined) {
	const status = readingStatus(account.reading, account.name);
	if (status === null) return null;
	return (
		<>
			<p className="limits-status">{status.title}</p>
			<p className="limits-status-hint">{phone === undefined ? status.hint : phone.hint(account)}</p>
		</>
	);
}

function accountSection(account: PlanAccount, key: number, sections: Sections) {
	const windows = account.reading.state === "read" ? account.reading.windows : [];
	const main = windows.filter(window => window.model === null);
	return (
		<section key={key} className="limits-agent" aria-label={account.name}>
			{sectionHead(account, sections)}
			{statusOfSection(account, sections.panel.phone)}
			{main.length > 0 && <ul className="limits-rows">{main.map((window, index) => windowRow(window, index, sections.look))}</ul>}
			{modelGroups(windows, sections.look)}
			{resetsPart(account, sections)}
		</section>
	);
}

function panelHead({ onRefresh, phone }: LimitsPanelProps, refreshOff: boolean) {
	return (
		<div className="limits-head">
			<h2 className="limits-title">Plan limits</h2>
			<button type="button" className="text-button limits-refresh" disabled={refreshOff} onClick={() => onRefresh()}>Refresh</button>
			{phone !== undefined && <button type="button" className="limits-close" data-action="cancel" aria-label="Close" onClick={phone.onClose}><CloseMark /></button>}
		</div>
	);
}

/** What a phone says above the accounts: that the desktop is away, or that it named none. */
function phoneNotes(accounts: readonly PlanAccount[], phone: PhonePanel) {
	return (
		<>
			{!phone.connected && <p className="limits-note" role="status">Not connected. These are the last numbers the desktop sent. Connect to refresh or use a reset.</p>}
			{accounts.length === 0 && <p className="limits-note">No plan limits to show.</p>}
		</>
	);
}

const WINDOW_FOOT = "Each agent's own command reports its limits, or its vendor answers the API key saved in Settings, at most every 5 minutes unless you refresh. The app never reads an agent's sign-in. Reset times are in your local time.";
const PHONE_FOOT = "The desktop reads these, and Refresh has it read them now. Reset times are in this phone's local time.";

/** Whether the panel's Refresh buttons wait: while it reads, and on a phone without the desktop or while a reset runs. */
function refreshWaits({ reading, resets, phone }: LimitsPanelProps): boolean {
	return reading || phone !== undefined && (!phone.connected || Object.values(resets).some(reset => reset.using));
}

/** What the readout shows once open: each agent's windows and reset times, or its status. */
export function LimitsPanel(panel: LimitsPanelProps) {
	const { id, accounts, colors, theme, now, style, phone } = panel;
	const [asked, setAsked] = useState<Asked>(null);
	const sections: Sections = { panel, look: { colors, theme, now }, asked, setAsked, refreshOff: refreshWaits(panel) };
	const onPhone = phone === undefined ? {} : { ref: phone.ref, "aria-modal": true, tabIndex: -1 };
	return (
		<div id={id} className={phone === undefined ? "limits-popover" : "sheet limits-sheet"} role="dialog" aria-label="Plan limits" style={style} {...onPhone}>
			{panelHead(panel, sections.refreshOff)}
			{phone !== undefined && phoneNotes(accounts, phone)}
			{accounts.map((account, index) => accountSection(account, index, sections))}
			<p className="limits-foot">{phone === undefined ? WINDOW_FOOT : PHONE_FOOT}</p>
		</div>
	);
}
