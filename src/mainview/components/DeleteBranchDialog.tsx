import { useEffect, useState } from "react";
import { type BranchDeletePreview, type BranchDeletePreviewResult, type BranchDeleteResult, describeBranchDeleteApply } from "../../shared/timber-branch-delete";
import { DONE_COMMAND_LABEL } from "../done-format";
import { useStore, useSubmission } from "../store/react";
import type { SubmissionState } from "../store/submission";
import { DELETE_BRANCH_LEAD, deleteBranchFailureTitle, deleteBranchOutcome, describeKept, describeLost, describeUnlisted, short } from "./delete-branch-dialog-parts";
import { OperationDialog } from "./OperationDialog";
import { TimberFailureDetails } from "./TimberFailureDetails";

export interface DeleteBranchDialogRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	branch: string;
}

/** The branch's last commit, and what deleting it would lose. */
function PreviewFacts({ preview }: { preview: BranchDeletePreview }) {
	const unlisted = describeUnlisted(preview);
	return (
		<>
			<p className="dialog-note">
				Last commit <code className="delete-branch-hash">{preview.commit}</code> {preview.subject}
			</p>
			{preview.preservation !== "none" ? <p className="dialog-note">{describeKept(preview)}</p> : (
				<section aria-label={describeLost(preview.lostCount)}>
					<p className="delete-branch-warning">{describeLost(preview.lostCount)}</p>
					{preview.reason !== null && <p className="dialog-note">{preview.reason}</p>}
					<ul className="delete-branch-commits">
						{preview.lost.map(entry => (
							<li key={entry.commit}><code>{short(entry.commit)}</code> {entry.subject}</li>
						))}
					</ul>
					{unlisted !== null && <p className="dialog-note">{unlisted}</p>}
				</section>
			)}
		</>
	);
}

/** What the dialog shows under its lead: the preview, why there is none, or that it is being asked for. */
function PreviewBody({ answer }: { answer: BranchDeletePreviewResult | null }) {
	if (answer === null) return <p className="dialog-note" role="status">Asking Timber what this would delete…</p>;
	if (answer.outcome === "previewed") return <PreviewFacts preview={answer.preview} />;
	return (
		<>
			<TimberFailureDetails title="Timber gave no preview, so nothing can be deleted" failure={answer.failure} />
			<p className="dialog-note">Nothing was deleted.</p>
		</>
	);
}

export interface DeleteBranchViewProps {
	branch: string;
	/** Timber's preview, why there is none, or null while it is asked for. */
	answer: BranchDeletePreviewResult | null;
	/** How this dialog's delete ended, or null before one ran. */
	result: BranchDeleteResult | null;
	submission: SubmissionState;
	onDelete: () => void;
	onClose: () => void;
}

/** What the Delete branch dialog shows for a given state. It holds no state of its own. */
export function DeleteBranchView({ branch, answer, result, submission, onDelete, onClose }: DeleteBranchViewProps) {
	// The preview is used up by one run, and a refused one approves nothing.
	const over = result !== null || answer?.outcome === "failed";
	const gone = result?.outcome === "failed" ? result.gone : undefined;
	return (
		<OperationDialog
			kind="delete-branch"
			title={`Delete branch ${branch}`}
			command={describeBranchDeleteApply(branch)}
			commandLabel={DONE_COMMAND_LABEL}
			submission={submission}
			submitLabel="Delete branch"
			runningLabel={`Deleting ${branch}`}
			failureTitle={deleteBranchFailureTitle(branch, result)}
			failureNote={gone ? <p className="dialog-note">To bring it back, before Git prunes the commit, run <code>{gone.restore}</code></p> : undefined}
			canSubmit={answer?.outcome === "previewed" && !over}
			cancelLabel={over ? "Close" : "Cancel"}
			destructive
			onSubmit={onDelete}
			onClose={onClose}
		>
			<p className="dialog-note">{DELETE_BRANCH_LEAD}</p>
			<PreviewBody answer={answer} />
		</OperationDialog>
	);
}

/**
 * Asks before a local branch that has no worktree is deleted: its last
 * commit, the commits that would be lost, and Timber's command. Opening it
 * asks Timber for a preview, which deletes nothing; Delete branch approves
 * exactly that one, once. Focus starts on Cancel.
 */
export function DeleteBranchDialog({ request }: { request: DeleteBranchDialogRequest }) {
	const store = useStore();
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	const [answer, setAnswer] = useState<BranchDeletePreviewResult | null>(null);
	const [result, setResult] = useState<BranchDeleteResult | null>(null);
	const { repository, branch } = request;

	useEffect(() => {
		let current = true;
		void store.previewBranchDelete({ repository, branch }).then(read => {
			if (current) setAnswer(read);
		});
		return () => {
			current = false;
		};
	}, [store, repository, branch]);

	const run = () => {
		if (answer?.outcome !== "previewed") return;
		void submission.submit(async () => {
			const ended = await store.deleteBranch({ repository, branch, preview: answer.id });
			setResult(ended);
			return deleteBranchOutcome(branch, ended);
		});
	};

	return <DeleteBranchView branch={branch} answer={answer} result={result} submission={submissionState} onDelete={run} onClose={() => store.closeDialog()} />;
}
