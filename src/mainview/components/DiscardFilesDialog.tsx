import { useState } from "react";
import type { FileChangeTarget } from "../../shared/file-changes";
import { AREA_TITLES } from "../changes-format";
import {
	DISCARD_LIST_CHANGED, NOT_UNDONE, describeDiscardEffect, describeDiscardOutcome, describeDiscardTitle, describeDiscarded, describePartialDiscard, describeUnsavedDiscard, discardFailureTitle,
	discardRunningLabel, discardSubmitLabel,
} from "../discard-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import type { SubmissionOutcome } from "../store/submission";
import { type DiscardDialogLook, describeDiscardDialog, discardFileLabel, runDiscardSteps } from "./discard-files-dialog-parts";
import { OperationDialog } from "./OperationDialog";

export interface DiscardFilesRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's identity (`Worktree.id`). */
	worktree: string;
	/** The files as the list showed them when Discard was pressed, of one group or several. */
	files: readonly FileChangeTarget[];
}

/** The files a dialog acts on, a scrolling list of their names. */
export function fileNames(files: readonly FileChangeTarget[], label: string) {
	return (
		<ul className="discard-files" aria-label={label} tabIndex={0}>
			{files.map(file => (
				<li key={`${file.previousPath ?? ""}\0${file.path}`}>
					{discardFileLabel(file)}
				</li>
			))}
		</ul>
	);
}

/** What happens to the files: for several groups, a line for each, in the order their commands run. */
function discardEffects(files: readonly FileChangeTarget[], { area, steps }: DiscardDialogLook) {
	if (area !== null) return <p className="dialog-note">{describeDiscardEffect(area, files.length)}</p>;
	return (
		<>
			{steps.map(({ files: own }) => (
				<p key={own[0]!.area} className="dialog-note">
					<strong className="discard-part-title">{AREA_TITLES[own[0]!.area]}:</strong> {describeDiscardOutcome(own[0]!.area, own.length)}
				</p>
			))}
			<p className="dialog-note">{NOT_UNDONE}</p>
		</>
	);
}

/** The files: for several groups, a list for each under its name. */
function discardLists(files: readonly FileChangeTarget[], { area, steps }: DiscardDialogLook) {
	if (area !== null) return fileNames(files, "Files");
	return steps.map(({ files: own }) => {
		const title = AREA_TITLES[own[0]!.area];
		return (
			<section key={title} className="discard-part" aria-label={title}>
				<h3 className="discard-part-title">{title} <span>{own.length}</span></h3>
				{fileNames(own, `Files in ${title}`)}
			</section>
		);
	});
}

/** What the dialog says: why nothing can run, or what happens to the files, what else is lost, and the files. */
export function discardBody(files: readonly FileChangeTarget[], look: DiscardDialogLook) {
	const { problem, also, unsaved } = look;
	if (look.blocked) return <p className="dialog-note">{problem ?? DISCARD_LIST_CHANGED}</p>;
	return (
		<>
			{/* What is at stake comes first, for every group, so a long list cannot push it out of view. */}
			{discardEffects(files, look)}
			{also !== null && <p className="dialog-note">{also}</p>}
			{unsaved !== null && <p className="dialog-note">{describeUnsavedDiscard(unsaved)}</p>}
			{discardLists(files, look)}
		</>
	);
}

/**
 * Asks before discarding files' changes from the Changes view: lists the
 * files and the exact commands, one for each group, says it cannot be
 * undone, and names a file open in the editor with unsaved edits. Focus
 * starts on Cancel, and Escape cancels without changes. Runs only for the
 * files as they were listed when it opened; when the list no longer has them
 * so, nothing runs. When one command fails the later ones do not run: the
 * dialog says what was and was not discarded, and then asks about the rest.
 */
export function DiscardFilesDialog({ request }: { request: DiscardFilesRequest }) {
	const store = useStore();
	const state = useAppState();
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	// What earlier commands of this dialog discarded, before one failed.
	const [discarded, setDiscarded] = useState<readonly FileChangeTarget[]>([]);
	const files = request.files.filter(file => !discarded.includes(file));
	const look = describeDiscardDialog({ worktree: request.worktree, files }, state, submissionState.running);
	const area = look.area ?? "unstaged";
	const partial = describePartialDiscard(discarded, files);

	const run = () => {
		void submission.submit(async (): Promise<SubmissionOutcome> => {
			const ran = await runDiscardSteps(look.steps, step => store.discardFiles(step));
			if (ran.failure === null) return { ok: true, toast: describeDiscarded(request.files) };
			setDiscarded([...discarded, ...ran.discarded]);
			return { ok: false, failure: ran.failure };
		});
	};

	return (
		<OperationDialog
			kind="discard-files"
			title={describeDiscardTitle(files)}
			command={look.command}
			submission={submissionState}
			submitLabel={discardSubmitLabel(area)}
			runningLabel={discardRunningLabel(area)}
			failureTitle={discardFailureTitle(area)}
			failureNote={partial === null ? undefined : <p className="dialog-note">{partial}</p>}
			canSubmit={!look.blocked}
			destructive
			cancelLabel={look.blocked ? "Close" : "Cancel"}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		>
			{discardBody(files, look)}
		</OperationDialog>
	);
}
