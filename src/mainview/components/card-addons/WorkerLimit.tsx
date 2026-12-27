import { type Ref, useEffect, useRef, useState } from "react";
import type { WorkerLimit, WorkerLimitChange, WorkerOffer } from "../../../shared/worker-limit";
import { resetText } from "../../agent-usage-format";
import { useAppState, useStore } from "../../store/react";
import type { CardAddOnProps } from "./card-addon";
import { NO_REPORT } from "./CrewReport";
import { useStill } from "./still";

export const WORKER_LIMIT_TEXT = {
	group: "Plan limit",
	workedOn: (agents: readonly string[]) => `Worked on by ${agents.join(", then ")}.`,
	switching: (agent: string) => `Handing over to ${agent}.`,
	unfinished: (agent: string, why: string) => `${agent} did not take over. ${why}`,
	asks: "It also waits on a question. Switching ends that agent, so the question goes with it.",
	asksFirst: (why: string) => `Timber did not switch by itself. ${why}`,
	switchTo: (agent: string) => `Continue with ${agent}`,
	planned: "Named to take over.",
	handover: "The other agent gets the task, the last report, the changes so far and open questions, not this conversation.",
	wait: "Wait for the reset",
	waiting: "Waiting for the reset.",
	waitSends: (message: string) => `Waiting sends this after the reset: ${message}`,
	dismiss: "Dismiss",
	copy: "Copy handover",
	copied: "Handover copied.",
} as const;

/**
 * A worker stopped at its plan limit on its card: when the limit resets, which
 * other agent can take over, waiting, and which agents worked on it
 * (issue 1247).
 */
export function WorkerLimitAddOn({ repository, worker }: CardAddOnProps) {
	const store = useStore();
	const state = useAppState();
	useEffect(() => {
		void store.readWorkerLimits(repository);
	}, [store, repository]);
	const worktree = worker.worktree.path;
	const limit = (state.workerLimits[repository] ?? []).find(each => each.worktree === worktree);
	return limit === undefined ? null : <Limit repository={repository} limit={limit} reported={state.dispatches[repository]?.workers.some(one => one.worktree === worktree && one.report !== undefined) === true} />;
}

function Limit({ repository, limit, reported }: { repository: string; limit: WorkerLimit; reported: boolean }) {
	const store = useStore();
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const controls = useRef<HTMLDivElement>(null);
	// As for a question's choices: a press on a card that just slid under the pointer does nothing.
	const still = useStill(controls, true);
	const press = async (change: WorkerLimitChange) => {
		if (busy || !still()) return;
		setBusy(true);
		setFailure(null);
		const answer = await store.changeWorkerLimit({ repository, worktree: limit.worktree, change });
		setBusy(false);
		if (answer.outcome === "refused") setFailure(answer.message);
	};
	// For an agent that was not ready when it was to be sent.
	const copy = (text: string) => void store.copyText(text).then(() => store.showToast(WORKER_LIMIT_TEXT.copied));
	return <WorkerLimitView limit={limit} reported={reported} busy={busy} failure={failure} now={Date.now()} controls={controls} onChange={change => void press(change)} onCopy={copy} />;
}

export interface WorkerLimitViewProps {
	limit: WorkerLimit;
	/** Whether its agent left a report. */
	reported: boolean;
	busy: boolean;
	failure: string | null;
	now: number;
	controls?: Ref<HTMLDivElement>;
	onChange: (change: WorkerLimitChange) => void;
	onCopy: (handover: string) => void;
}

interface Pressing {
	busy: boolean;
	onChange: WorkerLimitViewProps["onChange"];
}

/** One agent that can take over, with what would start shown before the press. */
function offer({ agent, model, effort, command, fallback, note }: WorkerOffer, { busy, onChange }: Pressing) {
	return (
		<div key={agent} className="worker-limit-offer">
			<pre className="commands" tabIndex={0}>{command}</pre>
			{fallback === true && <p className="card-question-note">{WORKER_LIMIT_TEXT.planned}</p>}
			{note !== undefined && <p className="card-question-note">{note}</p>}
			<button type="button" className="button" disabled={busy} title={[agent, model, effort].filter(Boolean).join(" \u00b7 ")} onClick={() => onChange({ kind: "switch", agent })}>{WORKER_LIMIT_TEXT.switchTo(agent)}</button>
		</div>
	);
}

function stoppedPart(stopped: NonNullable<WorkerLimit["stopped"]>, reported: boolean, now: number, pressing: Pressing) {
	const reset = resetText(stopped.resetsAt, now);
	return (
		<>
			<p className="worker-limit-why" role="status">{reset === "" ? stopped.why : `${stopped.why} ${reset}.`}</p>
			{!reported && <p className="card-question-note">{NO_REPORT}</p>}
			{stopped.asks === true && <p className="card-question-note">{WORKER_LIMIT_TEXT.asks}</p>}
			{stopped.asksFirst !== undefined && <p className="card-question-note">{WORKER_LIMIT_TEXT.asksFirst(stopped.asksFirst)}</p>}
			{stopped.offers.length > 0 && <p className="card-question-note">{WORKER_LIMIT_TEXT.handover}</p>}
			{stopped.offers.map(one => offer(one, pressing))}
			{stopped.noOffer !== undefined && <p className="card-question-note">{stopped.noOffer}</p>}
			{waitPart(stopped, pressing)}
		</>
	);
}

function waitPart({ wait, noWait }: NonNullable<WorkerLimit["stopped"]>, { busy, onChange }: Pressing) {
	if (wait === undefined) return noWait === undefined ? null : <p className="card-question-note">{noWait}</p>;
	if (wait.waiting === true) return <p className="card-question-note" role="status">{WORKER_LIMIT_TEXT.waiting}</p>;
	return (
		<div className="worker-limit-offer">
			<p className="card-question-note">{WORKER_LIMIT_TEXT.waitSends(wait.message)}</p>
			<button type="button" className="button" disabled={busy} onClick={() => onChange({ kind: "wait" })}>{WORKER_LIMIT_TEXT.wait}</button>
		</div>
	);
}

function unfinishedPart(unfinished: NonNullable<WorkerLimit["unfinished"]>, pressing: Pressing) {
	return (
		<>
			<p className="worker-limit-why" role="alert">{WORKER_LIMIT_TEXT.unfinished(unfinished.to, unfinished.why)}</p>
			{unfinished.offers.map(one => offer(one, pressing))}
			<button type="button" className="button quiet" disabled={pressing.busy} onClick={() => pressing.onChange({ kind: "dismiss" })}>{WORKER_LIMIT_TEXT.dismiss}</button>
		</>
	);
}

export function WorkerLimitView({ limit, reported, busy, failure, now, controls, onChange, onCopy }: WorkerLimitViewProps) {
	const { worked, handover, switching, unfinished, stopped, asleep } = limit;
	const pressing = { busy, onChange };
	return (
		<div className="card-question worker-limit" role="group" aria-label={WORKER_LIMIT_TEXT.group} ref={controls}>
			{worked.length > 0 && <p className="card-question-note">{WORKER_LIMIT_TEXT.workedOn(worked)}</p>}
			{handover !== undefined && <button type="button" className="text-button" title={handover} onClick={() => onCopy(handover)}>{WORKER_LIMIT_TEXT.copy}</button>}
			{switching !== undefined && <p className="worker-limit-why" role="status">{WORKER_LIMIT_TEXT.switching(switching)}</p>}
			{unfinished !== undefined && unfinishedPart(unfinished, pressing)}
			{stopped !== undefined && stoppedPart(stopped, reported, now, pressing)}
			{asleep !== undefined && <p className="card-question-note">{asleep}</p>}
			{failure !== null && <p className="card-question-note" role="alert">{failure}</p>}
		</div>
	);
}
