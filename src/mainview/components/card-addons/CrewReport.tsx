import { CREW_FAILED_KINDS } from "../../../shared/crew-plan";
import type { DispatchedWorker, WorkerAnswer } from "../../../shared/dispatch";
import { useAppState } from "../../store/react";
import type { CardAddOnProps } from "./card-addon";

export const NO_REPORT = "It left no report.";
export const answeredBy = ({ by }: Pick<WorkerAnswer, "by">) => by === "orchestrator" ? "Answered by the orchestrator" : "Answered by you";

/** What a worker reported, and who answered its last question, on its card (issue 1242): what the orchestrator sees. */
export function CrewReportAddOn({ repository, worker }: CardAddOnProps) {
	const state = useAppState().dispatches[repository];
	const task = state?.workers.find(one => one.worktree === worker.worktree.path);
	return task === undefined ? null : <CardCrewReport worker={task} failed={state!.failures.some(failure => failure.delegated === task.delegated && CREW_FAILED_KINDS.includes(failure.kind))} />;
}

export function CardCrewReport({ worker: { report, lastAnswer, delegated, place }, failed = false }: { worker: DispatchedWorker; failed?: boolean }) {
	// Said only of a worker the orchestrator handed out that gave its place back: one still at work may write it yet, and one that did not start has none to leave.
	const missing = report === undefined && delegated !== undefined && place === undefined && !failed;
	if (report === undefined && lastAnswer === undefined && !missing) return null;
	return (
		<>
			{lastAnswer !== undefined && (
				<div className="card-report" role="group" aria-label="Last answered question">
					<p className="card-question-note">{lastAnswer.question}</p>
					<p>{answeredBy(lastAnswer)}: {lastAnswer.text}</p>
				</div>
			)}
			{report !== undefined && (
				<div className="card-report" role="group" aria-label="Worker's report">
					<p className="card-question-note">Report</p>
					<div className="card-report-text" tabIndex={0}>{report}</div>
				</div>
			)}
			{missing && <div className="card-report"><p className="card-question-note">{NO_REPORT}</p></div>}
		</>
	);
}
