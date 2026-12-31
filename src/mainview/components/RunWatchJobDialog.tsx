import { describePlainCommand } from "../../shared/command-line";
import { describeWatchRun } from "../bots-format";
import { useStore, useSubmission } from "../store/react";
import type { SubmissionOutcome } from "../store/submission";
import { OperationDialog } from "./OperationDialog";

/** Run one job of a watch bot now (issue 1553): its command is shown before it runs. */
export function RunWatchJobDialog({ request }: { request: { repository: string; bot: string; job: string; run: readonly string[] } }) {
	const store = useStore();
	// The store closes the dialog once the job is queued.
	const { submission, state } = useSubmission(() => {});
	const words = describeWatchRun(request.bot, request.job);
	return (
		<OperationDialog
			kind="run-watch-job"
			title={words.title}
			command={describePlainCommand(request.run)}
			submission={state}
			submitLabel={words.submit}
			runningLabel={`Starting ${request.job}`}
			failureTitle={`${request.job} was not started`}
			onSubmit={() => void submission.submit(async (): Promise<SubmissionOutcome> => {
				const result = await store.runWatchJob(request.repository, request.bot, request.job);
				return result.ok ? { ok: true, toast: words.done } : { ok: false, failure: { command: null, diagnostic: result.message, output: null } };
			})}
			onClose={() => store.closeDialog()}
		>
			<p className="dialog-note">{words.text}</p>
		</OperationDialog>
	);
}
