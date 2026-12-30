import type { FileChangeTarget } from "../../shared/file-changes";
import {
	DISCARD_LIST_CHANGED, describeDiscardEffect, describeDiscardTitle, describeDiscarded, describeUnsavedDiscard, discardFailureTitle, discardRunningLabel, discardSubmitLabel,
} from "../discard-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import type { SubmissionOutcome } from "../store/submission";
import { type DiscardDialogLook, describeDiscardDialog, discardFileLabel } from "./discard-files-dialog-parts";
import { OperationDialog } from "./OperationDialog";

export interface DiscardFilesRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's identity (`Worktree.id`). */
	worktree: string;
	/** The files as the list showed them when Discard was pressed, all of one group. */
	files: readonly FileChangeTarget[];
}

/** What the dialog says: why nothing can run, or the files, what happens to them, and what else is lost. */
function discardBody(files: readonly FileChangeTarget[], look: DiscardDialogLook) {
	const { area, planned, also, unsaved } = look;
	if (look.blocked) return <p className="dialog-note">{planned.ok ? DISCARD_LIST_CHANGED : planned.message}</p>;
	return (
		<>
			{/* What is at stake comes first, so a long list cannot push it out of view. */}
			<p className="dialog-note">{describeDiscardEffect(area, files.length)}</p>
			{also !== null && <p className="dialog-note">{also}</p>}
			{unsaved !== null && <p className="dialog-note">{describeUnsavedDiscard(unsaved)}</p>}
			<ul className="discard-files" aria-label="Files" tabIndex={0}>
				{files.map(file => (
					<li key={`${file.previousPath ?? ""}\0${file.path}`}>
						{discardFileLabel(file)}
					</li>
				))}
			</ul>
		</>
	);
}

/**
 * Asks before discarding files' changes from the Changes view: lists the
 * files and the exact command, says it cannot be undone, and names a file
 * open in the editor with unsaved edits. Focus starts on Cancel, and Escape
 * cancels without changes. Runs only for the files as they were listed when
 * it opened; when the list no longer has them so, nothing runs.
 */
export function DiscardFilesDialog({ request }: { request: DiscardFilesRequest }) {
	const store = useStore();
	const state = useAppState();
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	const { files } = request;
	const look = describeDiscardDialog(request, state, submissionState.running);
	const { area, blocked, command } = look;

	const run = () => {
		void submission.submit(async (): Promise<SubmissionOutcome> => {
			const result = await store.discardFiles(files);
			if (result === null) return { ok: false, failure: { command: null, diagnostic: DISCARD_LIST_CHANGED, output: null } };
			if (result.outcome === "written") return { ok: true, toast: describeDiscarded(files) };
			return { ok: false, failure: { command: result.outcome === "failed" ? result.command : null, diagnostic: result.message, output: null } };
		});
	};

	return (
		<OperationDialog
			kind="discard-files"
			title={describeDiscardTitle(files)}
			command={command}
			submission={submissionState}
			submitLabel={discardSubmitLabel(area)}
			runningLabel={discardRunningLabel(area)}
			failureTitle={discardFailureTitle(area)}
			canSubmit={!blocked}
			destructive
			cancelLabel={blocked ? "Close" : "Cancel"}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		>
			{discardBody(files, look)}
		</OperationDialog>
	);
}
