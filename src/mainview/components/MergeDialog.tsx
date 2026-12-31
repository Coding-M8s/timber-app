import { useState } from "react";
import type { Worktree } from "../../shared/model";
import { type BaseEntry, type BaseSuggestion, baseArgument, initialOnto, savedBaseArgument } from "../../shared/rebase-command";
import { mergeResultArguments } from "../../shared/timber-merge";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../../shared/timber-result";
import { worktreeLabel } from "../format";
import {
	MERGE_BASE_FIELD, MERGE_COMMIT_BASE_STAYS, MERGE_RESOLVE_STEPS, type MergeConflicts, OPEN_CHANGES,
	describeMergeAdds, describeMergeConflictsLead, describeMergeConflictsTitle, mergeFailureWords, mergePlan, presentMerge,
} from "../merge-format";
import { type RebaseFailureKind, describeDirty, describeOnto, describeUnusableBase, ontoBases } from "../rebase-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import type { MergeWorktreeRequest } from "../store/state";
import type { SubmissionOutcome, SubmissionState } from "../store/submission";
import { BaseField } from "./BaseField";
import { BasePlanView } from "./BasePlanView";
import { ConflictsDialog } from "./ConflictsDialog";
import { OperationDialog } from "./OperationDialog";
import { afterClose } from "./RebaseDialog";
import { useBaseSuggestions } from "./base-suggestions";
import { useListedWorktree } from "./listed-worktree";

export interface MergeDialogViewProps {
	/** How the latest merge ended when it left the dialog open, for the words above its failure. */
	failureKind?: RebaseFailureKind | null;
	/** Set once the merge stopped on conflicts: the dialog then lists the files and leads to Changes. */
	conflicts?: MergeConflicts | null;
	/** Closes the dialog and shows the worktree's uncommitted changes. */
	onOpenChanges?: (() => void) | undefined;
	/** Closes the dialog and starts a terminal in the worktree. */
	onOpenTerminal?: (() => void) | undefined;
	/** The worktree as the list has it, or null when it left the list. */
	worktree: Worktree | null;
	/** The registered path the dialog was opened for, kept for when the worktree left the list. */
	path: string;
	/** The bases to offer. Undefined while they are read, null when they could not be read. */
	bases: readonly BaseSuggestion[] | null | undefined;
	remotes?: readonly string[] | undefined;
	entry: BaseEntry;
	onEntry: (entry: BaseEntry) => void;
	submission: SubmissionState;
	onSubmit: () => void;
	onClose: () => void;
}

/** The command the dialog shows, worded from the same arguments the main process runs. */
const mergeCommandFor = (worktree: string, entry: BaseEntry) => describeTimberCommand(mergeResultArguments({ worktree, onto: baseArgument(entry) }, RESULT_FILE_PLACEHOLDER));

/** What the Merge in dialog shows for a given state. It holds no state of its own (see `MergeDialog` below). */
export function MergeDialogView(props: MergeDialogViewProps) {
	const { failureKind = null, conflicts = null, onOpenChanges, onOpenTerminal, worktree, path, remotes, entry, submission, onSubmit, onClose } = props;
	const label = worktree ? worktreeLabel(worktree) : path;
	if (conflicts) return conflictsView({ label, conflicts, remotes, onOpenChanges, onOpenTerminal, onClose });
	const failure = mergeFailureWords(failureKind);
	// A merge that ran and failed can be left in progress, where Changes continues or aborts it.
	const unfinished = failureKind === "failed";
	const note = failure.note === null ? undefined : (
		<>
			<p className="dialog-note">{failure.note}</p>
			{unfinished && <button type="button" className="button" onClick={onOpenChanges}>{OPEN_CHANGES}</button>}
		</>
	);
	return (
		<OperationDialog
			kind="merge-worktree"
			title={worktree ? `Merge into ${label}` : `${label} is no longer in the list`}
			command={mergeCommandFor(worktree?.path ?? path, entry)}
			commandLabel="Timber command"
			submission={submission}
			submitLabel="Merge"
			runningLabel="Merging"
			failureTitle={failure.title}
			failureNote={note}
			canSubmit={worktree !== null}
			cancelLabel={worktree ? "Cancel" : "Close"}
			onSubmit={onSubmit}
			onClose={onClose}
		>
			{worktree ? mergeFields(props, worktree) : (
				<p className="dialog-note">This worktree left the list while the dialog was open, so there is nothing to merge into here. Nothing was run.</p>
			)}
		</OperationDialog>
	);
}

/** The fields while the worktree is in the list: files Timber refuses to merge with, what the merge would do, the base, and what it adds. */
function mergeFields({ bases, remotes, entry, onEntry, submission }: MergeDialogViewProps, worktree: Worktree) {
	const dirty = describeDirty(worktree, "merge");
	const { base } = worktree;
	const unusable = describeUnusableBase(base);
	const listed = ontoBases(worktree, bases);
	const plan = mergePlan(worktree, entry);
	const about = describeOnto(base, entry, listed, remotes, MERGE_COMMIT_BASE_STAYS);
	const adds = describeMergeAdds(worktree.sync, plan);
	return (
		<>
			{dirty !== null && <p className="dialog-note rebase-warning" role="note">{dirty}</p>}
			{unusable !== null && <p className="dialog-note saved-base-warning" role="note">{unusable}</p>}
			<BasePlanView label={worktreeLabel(worktree)} plan={plan} arrow="to-branch" />
			<BaseField label={MERGE_BASE_FIELD} entry={entry} onEntry={onEntry} bases={listed} disabled={submission.running} browse={{ savedBase: savedBaseArgument(base) }} />
			{about !== null && <p className="dialog-note">{about}</p>}
			{adds !== null && <p className="dialog-note">{adds}</p>}
		</>
	);
}

/** The conflicted files, the way to Changes, which resolves, continues, and aborts, and a terminal. */
function conflictsView({ label, conflicts, remotes, onOpenChanges, onOpenTerminal, onClose }: Pick<MergeDialogViewProps, "remotes" | "onOpenChanges" | "onOpenTerminal" | "onClose"> & { label: string; conflicts: MergeConflicts }) {
	return (
		<ConflictsDialog kind="merge-conflicts" title={describeMergeConflictsTitle(label)} lead={describeMergeConflictsLead(conflicts.base, remotes)} files={conflicts.conflicts} failure={conflicts.failure} onClose={onClose}>
			<p className="dialog-note">{MERGE_RESOLVE_STEPS}</p>
			<div className="rebase-way-buttons">
				<button type="button" className="button primary" onClick={onOpenChanges}>{OPEN_CHANGES}</button>
				<button type="button" className="button" onClick={onOpenTerminal}>Open a terminal here</button>
			</div>
		</ConflictsDialog>
	);
}

/**
 * The Merge in dialog for one worktree (issue 1629). Its base field starts as
 * the base Timber saved, or what the Rebase dialog's hint gave it. Submitting
 * runs the command shown: a merge, a move forward, or an up to date branch
 * closes it with a toast, a refusal or failure stays with Timber's reason, and
 * conflicts switch it to the list of files.
 */
export function MergeDialog({ request }: { request: MergeWorktreeRequest }) {
	const store = useStore();
	const state = useAppState();
	const { repository, worktree, path, never } = useListedWorktree(store, state, request);
	const [entry, setEntry] = useState(() => request.entry ?? initialOnto(worktree?.base ?? null, repository?.remotes));
	const [failureKind, setFailureKind] = useState<RebaseFailureKind | null>(null);
	const [conflicts, setConflicts] = useState<MergeConflicts | null>(null);
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	const bases = useBaseSuggestions(store, request.repository, repository);

	if (never) return null;

	const run = () => {
		if (!worktree) return;
		const mergeRequest = { repository: request.repository, worktree: worktree.path, onto: baseArgument(entry) };
		const label = worktreeLabel(worktree);
		setFailureKind(null);
		void submission.submit(async (): Promise<SubmissionOutcome> => {
			const shown = presentMerge(label, await store.mergeInBase(mergeRequest), repository?.remotes);
			setFailureKind(shown.failureKind);
			setConflicts(shown.conflicts);
			return shown.outcome;
		});
	};

	return (
		<MergeDialogView
			failureKind={failureKind}
			conflicts={conflicts}
			onOpenChanges={() => {
				// Closed first: the side panel is not switched under a dialog.
				store.closeDialog();
				void store.showUncommittedChanges(request.repository, request.worktree);
			}}
			onOpenTerminal={() => afterClose(store, () => store.openTerminalIn(request.repository, worktree?.path ?? path))}
			worktree={worktree}
			path={path}
			bases={bases}
			remotes={repository?.remotes}
			entry={entry}
			onEntry={next => {
				setEntry(next);
				submission.clearFailure();
			}}
			submission={submissionState}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		/>
	);
}
