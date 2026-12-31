import { type ReactNode, type Ref, useEffect, useState } from "react";
import type { OrchestratorChange, OrchestratorSwitch } from "../../shared/orchestrator-switch";
import { resetText } from "../agent-usage-format";
import { useAppState, useStore } from "../store/react";
import { useCardPress } from "./card-addons/still";
import { takeOverOffer } from "./card-addons/WorkerLimit";

export const ORCHESTRATOR_SWITCH_TEXT = {
	button: "Switch orchestrator",
	group: "Switch orchestrator",
	switching: (agent: string) => `Handing over to ${agent}.`,
	unfinished: (agent: string, why: string) => `${agent} did not take over. ${why}`,
	asleep: "It sleeps. Press Start to wake it, or Stop to close it, then switch.",
	working: "It is working. Switching ends it in the middle of its turn.",
	handover: "The new one gets the approved plan, each worker's state and last report, and the open questions, not this conversation. Workers keep running.",
	replaces: (agent: string) => `Takes over from ${agent}.`,
	led: (agents: readonly string[]) => `Led by ${agents.join(", then ")}.`,
	looking: "Looking for who can take over.",
	unread: "Who can take over could not be looked up. Close this and open it again.",
	dismiss: "Dismiss",
	copy: "Copy handover",
	copied: "Handover copied.",
} as const;

export interface OrchestratorSwitchPanelProps {
	/** What is shown, with its offers. */
	lead: OrchestratorSwitch;
	/** The offers are still being looked up. */
	looking: boolean;
	busy: boolean;
	failure: string | null;
	now: number;
	controls?: Ref<HTMLDivElement>;
	onChange: (change: OrchestratorChange) => void;
	onCopy: (handover: string) => void;
}

type Pressing = Pick<OrchestratorSwitchPanelProps, "busy" | "onChange">;

/** What stands in the way, or why it stopped. */
function standing({ stopped, asleep, working, unfinished }: OrchestratorSwitch, now: number, { busy, onChange }: Pressing) {
	const reset = stopped === undefined ? "" : resetText(stopped.resetsAt, now);
	return (
		<>
			{stopped !== undefined && <p className="worker-limit-why" role="status">{reset === "" ? stopped.why : `${stopped.why} ${reset}.`}</p>}
			{unfinished !== undefined && (
				<>
					<p className="worker-limit-why" role="alert">{ORCHESTRATOR_SWITCH_TEXT.unfinished(unfinished.to, unfinished.why)}</p>
					<button type="button" className="button quiet" disabled={busy} onClick={() => onChange({ kind: "dismiss" })}>{ORCHESTRATOR_SWITCH_TEXT.dismiss}</button>
				</>
			)}
			{asleep === true && <p className="card-question-note">{ORCHESTRATOR_SWITCH_TEXT.asleep}</p>}
			{working === true && <p className="card-question-note">{ORCHESTRATOR_SWITCH_TEXT.working}</p>}
		</>
	);
}

/** Who can take over, each with its command, or why none can. */
function choices({ offers, noOffer, from }: OrchestratorSwitch, looking: boolean, pressing: Pressing) {
	if (looking) return <p className="card-question-note" role="status">{ORCHESTRATOR_SWITCH_TEXT.looking}</p>;
	return (
		<>
			{offers.length > 0 && from !== null && <p className="card-question-note">{ORCHESTRATOR_SWITCH_TEXT.replaces(from)}</p>}
			{offers.length > 0 && <p className="card-question-note">{ORCHESTRATOR_SWITCH_TEXT.handover}</p>}
			{offers.map(one => takeOverOffer(one, pressing))}
			{noOffer !== undefined && <p className="card-question-note">{noOffer}</p>}
		</>
	);
}

export function OrchestratorSwitchPanel({ lead, looking, busy, failure, now, controls, onChange, onCopy }: OrchestratorSwitchPanelProps) {
	const pressing = { busy, onChange };
	const { switching, asleep, handover, led } = lead;
	return (
		<div className="card-question worker-limit" role="group" aria-label={ORCHESTRATOR_SWITCH_TEXT.group} ref={controls}>
			{led.length > 0 && <p className="card-question-note">{ORCHESTRATOR_SWITCH_TEXT.led(led)}</p>}
			{handover !== undefined && <button type="button" className="text-button" title={handover} onClick={() => onCopy(handover)}>{ORCHESTRATOR_SWITCH_TEXT.copy}</button>}
			{switching !== undefined && <p className="worker-limit-why" role="status">{ORCHESTRATOR_SWITCH_TEXT.switching(switching)}</p>}
			{standing(lead, now, pressing)}
			{switching === undefined && asleep !== true && choices(lead, looking, pressing)}
			{failure !== null && <p className="card-question-note" role="alert">{failure}</p>}
		</div>
	);
}

/** Whether it shows by itself: stopped at its limit, being switched, or left by a switch that did not finish. */
const showsByItself = (told: OrchestratorSwitch) => told.stopped !== undefined || told.unfinished !== undefined || told.switching !== undefined;

/** The offers asked for when the panel is opened by hand, looked up again when the orchestrator changes. */
function useAskedOffers(repository: string, wanted: boolean, session: string | null) {
	const store = useStore();
	const [asked, setAsked] = useState<{ lead: OrchestratorSwitch | null } | null>(null);
	useEffect(() => {
		setAsked(null);
		if (!wanted) return;
		let current = true;
		void store.readOrchestratorSwitch(repository, true).then(lead => current && setAsked({ lead }));
		return () => {
			current = false;
		};
	}, [store, repository, wanted, session]);
	return asked;
}

/** How it stands as last told, with the offers asked for: a turn started since they were still shows. */
export function withOffers(told: OrchestratorSwitch, asked: { lead: OrchestratorSwitch | null } | null): OrchestratorSwitch {
	if (asked === null) return told;
	if (asked.lead === null) return { ...told, noOffer: ORCHESTRATOR_SWITCH_TEXT.unread };
	const { offers, noOffer } = asked.lead;
	return { ...told, offers, ...(noOffer === undefined ? {} : { noOffer }) };
}

/** The button that opens the panel by hand, none while it shows by itself. */
function switchButton(byItself: boolean, open: boolean, onToggle: () => void): ReactNode {
	return byItself ? null : (
		<button key="switch" type="button" className="text-button" aria-expanded={open} onClick={onToggle}>{ORCHESTRATOR_SWITCH_TEXT.button}</button>
	);
}

/** What the panel shows: what was last told, with the offers asked for where it was opened by hand. */
function useShownLead(repository: string, told: OrchestratorSwitch | null, open: boolean) {
	const byItself = told !== null && showsByItself(told);
	const asked = useAskedOffers(repository, open && told !== null && !byItself, told?.session ?? null);
	const shown = byItself || told === null ? told : open ? withOffers(told, asked) : null;
	return { byItself, shown, looking: !byItself && asked === null };
}

/** The orchestrator tile's "Switch orchestrator" (issue 1249): its button, and the panel under the tile. */
export function useOrchestratorSwitch(repository: string, opened = false): { button: ReactNode; panel: ReactNode } {
	const store = useStore();
	const told = useAppState().orchestratorSwitches[repository] ?? null;
	const [open, setOpen] = useState(opened);
	useEffect(() => {
		void store.readOrchestratorSwitch(repository, false);
	}, [store, repository]);
	const { byItself, shown, looking } = useShownLead(repository, told, open);
	const { busy, failure, controls, press } = useCardPress();
	if (told === null) return { button: null, panel: null };
	const copy = (text: string) => void store.copyText(text).then(() => store.showToast(ORCHESTRATOR_SWITCH_TEXT.copied));
	// The press names the orchestrator the person saw.
	const change = (asked: OrchestratorChange) => void press(() => store.changeOrchestrator({ repository, session: told.session, change: asked }));
	const panel = shown && <OrchestratorSwitchPanel lead={shown} looking={looking} busy={busy} failure={failure} now={Date.now()} controls={controls} onChange={change} onCopy={copy} />;
	return { button: switchButton(byItself, open, () => setOpen(!open)), panel };
}
