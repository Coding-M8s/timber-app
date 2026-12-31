import { type ReactNode, useEffect, useRef, useState } from "react";
import { PLAN_TEXT } from "../../mainview/crew-plan-format";
import { rowStanding } from "../../shared/plan-standing";
import { type CrewPlanView, type CrewRow, PLAN_CHANGED } from "../../shared/crew-plan";
import type { DispatchState } from "../../shared/dispatch";
import type { PhoneEngine } from "../../shared/phone/methods";
import { describeTaskCount } from "../../shared/session-status";
import type { PhoneOrchestration } from "../orchestration-reads";
import { sendPlanClear } from "../plan-send";
import { runTooSoon } from "../run-guard";
import { useBackCloses } from "../use-back-closes";

export const CLEAR_PLAN_TEXT = {
	title: "Clear the approved plan?",
	note: "No worker stops. The approval ends, reviewers close, and worker events the orchestrator has not read are dropped.",
	queued: "A queued task stays in the queue and starts in its turn.",
	unread: "Which tasks are running or did not start is not known.",
	clearing: "Clearing\u2026",
} as const;

/** What the sheet counts of the plan's tasks, a sentence for each count that is not zero, and what else it must say of them. */
export function clearPlanCounts(rows: readonly CrewRow[], dispatches: DispatchState | null | undefined): string[] {
	const kinds = rows.map(row => rowStanding(row, dispatches ?? undefined).kind);
	const counted = (words: string, ...of: typeof kinds) => {
		const count = kinds.filter(kind => of.includes(kind)).length;
		return count === 0 ? [] : [`${describeTaskCount(count)} ${words}.`];
	};
	const left = counted("not handed out", "not-handed-out");
	// Without where Dispatch stands, a task that was handed out could be anywhere.
	if (!dispatches) return rows.some(row => row.delegatedBy !== undefined) ? [...left, CLEAR_PLAN_TEXT.unread] : left;
	return [
		...left,
		...counted("still running", "running", "racing"),
		...counted("did not start", "failed"),
		...(kinds.includes("queued") ? [CLEAR_PLAN_TEXT.queued] : []),
	];
}

export interface ClearPlanSheetProps {
	/** What `clearPlanCounts` says of the plan. */
	counts: readonly string[];
	/** The plan the sheet was opened for is no longer the approved one: nothing is left to press but Close. */
	changed: boolean;
	/** The clear is on its way: both buttons wait. */
	running: boolean;
	/** The desktop can be asked. */
	connected: boolean;
	onClear: () => void;
	onCancel: () => void;
}

/**
 * Asks before the approved plan is cleared from a phone (issue 1560), as RemoveConfirmSheet does: no Timber command
 * runs, so none is shown, a press right after the sheet drew does nothing, and a tap on the backdrop cancels unless
 * the clear runs.
 */
export function ClearPlanSheet({ counts, changed, running, connected, onClear, onCancel }: ClearPlanSheetProps) {
	const [drawnAt] = useState(() => performance.now());
	const sheet = useRef<HTMLDivElement>(null);
	useEffect(() => sheet.current?.focus(), []);
	useBackCloses(true, () => {
		if (running) return false;
		onCancel();
		return true;
	});
	const clear = () => {
		if (!runTooSoon(drawnAt, performance.now())) onClear();
	};
	return (
		<div className="sheet-backdrop" data-sheet="clear-plan" onClick={event => event.target === event.currentTarget && !running && onCancel()}>
			<div ref={sheet} className="sheet" role="dialog" aria-modal="true" tabIndex={-1} aria-label={CLEAR_PLAN_TEXT.title}>
				<h2 className="sheet-title">{CLEAR_PLAN_TEXT.title}</h2>
				{changed ? <p className="sheet-note sheet-warning" role="alert">{PLAN_CHANGED}</p> : (
					<>
						<p className="sheet-note">{CLEAR_PLAN_TEXT.note}</p>
						{counts.map(count => <p key={count} className="sheet-note" data-clear-count="true">{count}</p>)}
						<button type="button" className="button-second button-danger" data-action="clear-plan" disabled={running || !connected} onClick={clear}>{running ? CLEAR_PLAN_TEXT.clearing : PLAN_TEXT.clear}</button>
					</>
				)}
				<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onCancel}>{changed ? "Close" : "Cancel"}</button>
			</div>
		</div>
	);
}

interface ClearPlanSources {
	/** Null while the desktop cannot be asked. */
	engine: PhoneEngine | null;
	board: PhoneOrchestration;
	repository: string;
	view: CrewPlanView | null | undefined;
	dispatches: DispatchState | null | undefined;
}

/**
 * The sheet that clears the approved plan, and the press that opens it for one. The board draws the sheet outside its
 * scroller, and it outlives the plan's card, which goes once the plan is cleared. Whatever the desktop answers, the
 * sheet closes, the plan is read again, and what went wrong is said over the cards.
 */
export function useClearPlan({ engine, board, repository, view, dispatches }: ClearPlanSources): { open: (planId: string) => void; sheet: ReactNode } {
	const [planId, setPlanId] = useState<string | null>(null);
	// The tasks of the clear on its way: the plan is gone before its answer arrives.
	const [clearing, setClearing] = useState<readonly CrewRow[] | null>(null);
	const approved = view?.approved ?? null;
	// Cleared elsewhere: there is nothing left to ask about.
	const gone = clearing === null && approved === null;
	useEffect(() => {
		if (gone) setPlanId(null);
	}, [gone]);
	const clear = async (live: PhoneEngine, id: string, rows: readonly CrewRow[]) => {
		setClearing(rows);
		board.tell(null);
		const sent = await sendPlanClear(live, { repository, planId: id });
		if (sent.outcome !== "done") board.tell(sent.message);
		// Closed before the read, which may be slow and would leave what was said behind the sheet.
		setPlanId(null);
		setClearing(null);
		await board.rereadPlan();
	};
	const rows = clearing ?? approved?.rows;
	return {
		open: setPlanId,
		sheet: planId === null || rows === undefined ? null : (
			<ClearPlanSheet
				counts={clearPlanCounts(rows, dispatches)} changed={clearing === null && approved?.id !== planId} running={clearing !== null} connected={engine !== null}
				onClear={() => engine !== null && void clear(engine, planId, rows)} onCancel={() => setPlanId(null)}
			/>
		),
	};
}
