import { useState } from "react";
import type { FileChangeTarget } from "../../shared/file-changes";
import { stashBranch } from "../../shared/stash-files";
import { countFiles } from "../changes-selection";
import { STASH_EFFECT, describeBothSides, describeUnsavedStash } from "../stash-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import { fileNames } from "./DiscardFilesDialog";
import { OperationDialog } from "./OperationDialog";
import { type StashDialogLook, byPath, describeStashDialog, stashOutcome } from "./stash-files-dialog-parts";

export interface StashFilesRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's identity (`Worktree.id`). */
	worktree: string;
	/** The files as the list showed them when Stash was chosen. */
	files: readonly FileChangeTarget[];
}

/** What the dialog says: why nothing can run, or what is at stake, the message, and the files. */
function StashBody({ look, message, onMessage }: { look: StashDialogLook; message: string; onMessage: (message: string) => void }) {
	if (look.problem !== null) return <p className="dialog-note">{look.problem}</p>;
	const both = describeBothSides(look.both);
	const unsaved = describeUnsavedStash(look.unsaved);
	return (
		<>
			{/* What is at stake comes first, so a long list cannot push it out of view. */}
			{unsaved !== null && <p className="dialog-note">{unsaved}</p>}
			{both !== null && <p className="dialog-note">{both}</p>}
			<label className="field">
				<span className="field-label">Message (optional)</span>
				<input className="field-input" name="message" value={message} autoComplete="off" onChange={event => onMessage(event.target.value)} />
			</label>
			{fileNames(byPath(look.files), "Files")}
			<p className="dialog-note">{STASH_EFFECT}</p>
		</>
	);
}

/**
 * Asks before stashing files from the Changes view: an optional message, the
 * files, and the exact commands. Says when a file's staged and unstaged
 * changes both go, and names files open with unsaved edits first. Once a
 * stash was saved without putting every file back, Stash is off and Cancel
 * reads Close.
 */
export function StashFilesDialog({ request }: { request: StashFilesRequest }) {
	const store = useStore();
	const state = useAppState();
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	const [message, setMessage] = useState("");
	// What was sent: the list changes under the dialog while Git runs.
	const [sent, setSent] = useState<StashDialogLook | null>(null);
	const [saved, setSaved] = useState(false);
	const branch = state.repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.id === request.worktree)?.branch ?? null;
	const now = describeStashDialog(request, state, stashBranch({ branch }), message);
	const look = (submissionState.running || saved) && sent !== null ? sent : now;
	const count = byPath(look.files).length;
	const blocked = look.problem !== null || saved;

	const run = () => {
		setSent(now);
		void submission.submit(async () => {
			const ended = stashOutcome(await store.stashFiles(now.files, message, now.shown), count);
			setSaved(ended.saved);
			return ended.outcome;
		});
	};

	return (
		<OperationDialog
			kind="stash-files"
			title={count === 0 ? "Stash files" : `Stash ${countFiles(count)}`}
			command={look.problem === null ? look.command : null}
			submission={submissionState}
			submitLabel="Stash"
			runningLabel="Stashing"
			failureTitle={saved ? "The stash did not finish" : "Could not stash the files"}
			canSubmit={!blocked}
			cancelLabel={blocked ? "Close" : "Cancel"}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		>
			<StashBody look={look} message={message} onMessage={setMessage} />
		</OperationDialog>
	);
}
