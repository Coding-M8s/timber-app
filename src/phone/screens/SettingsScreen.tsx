import { useRef } from "react";
import type { BrowserDictation, TextSizeStore } from "../platform";
import type { PushView } from "../push-state";
import { useKeepPlace } from "../use-keep-place";
import { Chevron, ConnectionStatus, PlanLimitsButton, type Status } from "./parts";
import type { WorktreeColors } from "../../shared/worktree-colors";
import { ColorsRow } from "./ColorsRow";
import { DictationRows } from "./DictationRows";
import { KeyRowRow } from "./KeyRowRow";
import { OrchestrationSwitch } from "./OrchestrationSwitch";
import { PushRow } from "./PushRow";
import type { Reports } from "../use-reports";
import { ReportRows } from "./ReportRows";
import { TerminalSwitches, type TerminalSwitchStores } from "./TerminalSwitches";
import { TurnRow } from "./TurnRow";
import { SwitchRow } from "./SwitchRow";
import { PLAN_LIMITS_EVERYWHERE, SETTINGS_EVERYWHERE } from "../terminal-switches";

export interface SettingsScreenProps {
	status: Status;
	/** The "Notify this phone" row, or null where it does not apply (the demo). */
	push: PushView | null;
	/** Where it keeps the switches for the terminal (issues 1161, 1163, and 1165). Absent means no rows. */
	terminals?: TerminalSwitchStores | undefined;
	/** Throw away what was typed while not connected (issue 1165). */
	dropKept?: (() => void) | undefined;
	/** The phone's dictation (issue 461): its rows show where it is available. Absent means none. */
	dictation?: BrowserDictation | undefined;
	/** This phone's Orchestration switch (issue 1093), the desktop's, and the change of this phone's. */
	orchestration: { on: boolean; desktop: boolean | null; change: (on: boolean) => void };
	/** How the Workspace list draws tags and header colors (issue 912), and its change. */
	colors: WorktreeColors;
	onChangeColors: (colors: WorktreeColors) => void;
	/** "Settings on every screen" (issue 1192), and its change. Absent means no row for it. */
	everywhere?: { on: boolean; change: () => void } | undefined;
	/** "Plan limits on every screen" (issue 1193), its change, and why no button shows. Absent means no row for it. */
	planLimits?: { on: boolean; change: () => void; hidden: string | null } | undefined;
	/** Where this phone keeps its key row (issue 1158). Absent means no row for it. */
	keyRow?: TextSizeStore | undefined;
	/** What to do when the screen does not turn (issue 1159). Absent or null means no row: this is no iPhone or iPad. */
	turning?: { title: string; note: string } | null | undefined;
	/** "Report a problem" and the switch for its button (issue 1188). Absent means no rows. */
	reports?: Pick<Reports, "open" | "button" | "waiting"> | undefined;
	onBack: () => void;
	/** Null where there is nothing to disconnect from here: another computer's window gave the page its pairing (issue 1649). */
	onDisconnect: (() => void) | null;
}

/** "Settings on every screen" (issue 1192), where the screen is given its switch. */
function EverywhereRow({ everywhere }: { everywhere: SettingsScreenProps["everywhere"] }) {
	return everywhere === undefined ? null : <SwitchRow name="settings-everywhere" words={SETTINGS_EVERYWHERE} on={everywhere.on} change={everywhere.change} />;
}

/** "Plan limits on every screen" (issue 1193). Turned on with nothing to show, it says why no button came. */
function PlanLimitsRow({ planLimits }: { planLimits: SettingsScreenProps["planLimits"] }) {
	if (planLimits === undefined) return null;
	const { on, change, hidden } = planLimits;
	return (
		<SwitchRow name="plan-limits" words={PLAN_LIMITS_EVERYWHERE} on={on} change={change}>
			{on && hidden !== null && <p className="push-note" role="status" data-note="plan-limits-hidden">{hidden}</p>}
		</SwitchRow>
	);
}

/** The Terminal's rows: the key row (issue 1158) and its switches (issues 1161, 1163, and 1165), where each is kept. */
function TerminalRows({ keyRow, terminals, dropKept = () => undefined }: Pick<SettingsScreenProps, "keyRow" | "terminals" | "dropKept">) {
	return (
		<>
			{keyRow !== undefined && <KeyRowRow store={keyRow} />}
			{terminals !== undefined && <TerminalSwitches stores={terminals} dropKept={dropKept} />}
		</>
	);
}

/** The last row: leave the desktop, or the demo. */
function DisconnectRow({ demo, onDisconnect }: { demo: boolean; onDisconnect: (() => void) | null }) {
	if (onDisconnect === null) return null;
	return (
		<section className="push-row">
			<div className="push-line">
				<span className="push-title">{demo ? "Leave the demo" : "Disconnect this phone from the desktop"}</span>
				<button type="button" className="button-small" data-action="disconnect" onClick={onDisconnect}>Disconnect</button>
			</div>
		</section>
	);
}

/**
 * The phone's Settings screen (issue 808): Orchestration (issue 1093), Notify this phone, the only place notifications are turned on, the worktree colors (issue 912), "Settings on every screen" (issue 1192), "Plan limits on every screen" (issue 1193), the key row (issue 1158), the terminal's width and cursor (issue 1161), the answer buttons (issue 1163), keeping what is typed while not connected (issue 1165), the dictation settings, what to do when the screen does not turn (issue 1159), Report a problem (issue 1188), and Disconnect.
 */
export function SettingsScreen({ status, push, terminals, dropKept, dictation, orchestration, colors, onChangeColors, everywhere, planLimits, keyRow, turning, reports, onBack, onDisconnect }: SettingsScreenProps) {
	const scroller = useRef<HTMLDivElement>(null);
	useKeepPlace(scroller);
	return (
		<main className="screen" data-screen="settings">
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Back" onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<h1>Settings</h1>
				<PlanLimitsButton />
				<ConnectionStatus status={status} />
			</header>
			<div ref={scroller} className="scroller settings-rows">
				<OrchestrationSwitch on={orchestration.on} desktop={orchestration.desktop} onChange={orchestration.change} />
				{push !== null && <PushRow row={push.row} busy={push.busy} error={push.error} onToggle={push.onToggle} />}
				<ColorsRow colors={colors} onChange={onChangeColors} />
				<EverywhereRow everywhere={everywhere} />
				<PlanLimitsRow planLimits={planLimits} />
				<TerminalRows keyRow={keyRow} terminals={terminals} dropKept={dropKept} />
				<DictationRows dictation={dictation} />
				{turning != null && <TurnRow words={turning} />}
				<ReportRows reports={reports} />
				<DisconnectRow demo={status === "demo"} onDisconnect={onDisconnect} />
			</div>
		</main>
	);
}
