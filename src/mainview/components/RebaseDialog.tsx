import { useEffect, useRef, useState } from "react";
import { describeNoDefaultAgent } from "../../shared/agent-lookup";
import type { BranchSuggestion, Repository, Worktree } from "../../shared/model";
import { initialOnto, ontoFromText, rebaseBases } from "../../shared/rebase-command";
import { rebaseResultArguments } from "../../shared/timber-rebase";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../../shared/timber-result";
import { describeRebaseBase } from "../base-format";
import { worktreeLabel } from "../format";
import {
	type RebaseConflicts, type RebaseFailureKind, REBASE_DIRTY_NOTE, REBASE_ONTO_HINT, REBASE_REPORTS_RESULT,
	REBASE_REWRITES, RESOLVE_WITH_AGENT_TITLE, RESOLVE_WITH_AI, type ResolveChoice, describeConflictsAdvice, describeConflictsTitle, hasLocalChanges,
	presentRebase, resolveChoice,
} from "../rebase-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import { type DialogRequest, repositoryPick } from "../store/state";
import type { AppStore } from "../store/store";
import type { SubmissionOutcome, SubmissionState } from "../store/submission";
import { BranchField } from "./BranchField";
import { OperationDialog } from "./OperationDialog";
import { TimberFailureDetails } from "./TimberFailureDetails";
import { rebaseFailureWords } from "./rebase-dialog-parts";
import { useDialogDismiss } from "./dialog-dismiss";

/**
 * The command the dialog shows when Timber reports through a result file,
 * worded from the same arguments the main process runs.
 */
export function rebaseResultCommandFor(worktreePath: string, ontoText: string): string {
	return describeTimberCommand(rebaseResultArguments({ worktree: worktreePath, onto: ontoFromText(ontoText) }, RESULT_FILE_PLACEHOLDER));
}

export interface RebaseDialogViewProps {
	/** How the latest rebase ended when it left the dialog open, for the words above its failure. */
	failureKind?: RebaseFailureKind | null;
	/** Set once the rebase stopped on conflicts: the dialog then lists the files and offers a terminal. */
	conflicts?: RebaseConflicts | null;
	/**
	 * The worktree's name when the rebase was submitted. A paused rebase
	 * detaches HEAD, so the list read afterwards names it by its commit.
	 */
	conflictsLabel?: string | null;
	/** Starts a terminal session in the worktree and closes the dialog. Used by the conflicts view. */
	onOpenTerminal?: () => void;
	/** The conflicts view's agent button: the default agent it names, or why it is off. */
	resolve?: ResolveChoice;
	/** Closes the dialog and starts the default agent with the prompt to resolve the conflicts. Used by the conflicts view. */
	onResolve?: () => void;
	/** The worktree as the list has it, or null when it left the list. */
	worktree: Worktree | null;
	/** The registered path the dialog was opened for, kept for when the worktree left the list. */
	path: string;
	/** The bases to offer. Undefined while they are read, null when they could not be read. */
	bases: readonly BranchSuggestion[] | null | undefined;
	onto: string;
	onOnto: (onto: string) => void;
	submission: SubmissionState;
	onSubmit: () => void;
	onClose: () => void;
}

/**
 * What the Rebase dialog shows for a given state. It holds no state of its
 * own (see `RebaseDialog` below). It says what will run and where, and never
 * anything about how a rebase went.
 */
export function RebaseDialogView(props: RebaseDialogViewProps) {
	const { failureKind = null, conflicts = null, conflictsLabel = null, onOpenTerminal, resolve = NO_RESOLVE, onResolve, worktree, path, bases, onto, onOnto, submission, onSubmit, onClose } = props;
	const label = worktree ? worktreeLabel(worktree) : path;
	if (conflicts) return <RebaseConflictsView label={conflictsLabel ?? label} conflicts={conflicts} onOpenTerminal={onOpenTerminal} resolve={resolve} onResolve={onResolve} onClose={onClose} />;
	const target = worktree?.path ?? path;
	const failure = rebaseFailureWords(failureKind);
	return (
		<OperationDialog
			title={worktree ? `Rebase ${label}` : `${label} is no longer in the list`}
			command={rebaseResultCommandFor(target, onto)}
			submission={submission}
			submitLabel="Rebase"
			runningLabel="Rebasing"
			failureTitle={failure.title}
			failureNote={failure.note === null ? undefined : <p className="dialog-note">{failure.note}</p>}
			canSubmit={worktree !== null}
			cancelLabel={worktree ? "Cancel" : "Close"}
			onSubmit={onSubmit}
			onClose={onClose}
		>
			{worktree ? rebaseFields({ worktree, bases, onto, onOnto, submission }) : (
				<p className="dialog-note">This worktree left the list while the dialog was open, so there is nothing to rebase here. Nothing was run.</p>
			)}
		</OperationDialog>
	);
}

/** The Rebase dialog's fields while its worktree is in the list: the saved base, Onto, and what a rebase does. */
function rebaseFields({ worktree, bases, onto, onOnto, submission }: Pick<RebaseDialogViewProps, "bases" | "onto" | "onOnto" | "submission"> & { worktree: Worktree }) {
	const savedBase = describeRebaseBase(worktree.base);
	return (
		<>
			<p className="dialog-note">{REBASE_REPORTS_RESULT}</p>
			{savedBase && savedBaseNote(savedBase)}
			<BranchField label="Onto" value={onto} branches={bases} disabled={submission.running} onChange={onOnto} />
			<p className="dialog-note">{REBASE_ONTO_HINT}</p>
			<p className="dialog-note">{REBASE_REWRITES}</p>
			{hasLocalChanges(worktree) && <p className="dialog-note" role="note">{REBASE_DIRTY_NOTE}</p>}
		</>
	);
}

function savedBaseNote(savedBase: { text: string; warning: boolean }) {
	return <p className={savedBase.warning ? "dialog-note saved-base-warning" : "dialog-note"} role={savedBase.warning ? "note" : undefined}>{savedBase.text}</p>;
}

/** Until the dialog says which agent it is, the button names none and is off. */
const NO_RESOLVE: ResolveChoice = { label: RESOLVE_WITH_AI, blocked: describeNoDefaultAgent("not-known") };

interface RebaseConflictsViewProps {
	label: string;
	conflicts: RebaseConflicts;
	onOpenTerminal: (() => void) | undefined;
	resolve: ResolveChoice;
	onResolve: (() => void) | undefined;
	onClose: () => void;
}

/**
 * What the dialog shows once Git paused the rebase on conflicts: every
 * conflicted path, what Timber printed, and a button that opens a terminal in
 * the worktree to resolve them, beside one that starts the repository's
 * default agent with a prompt to resolve them. The button stays focusable
 * while off, so its tooltip says why. The rebase is left exactly as Git left it.
 */
function RebaseConflictsView({ label, conflicts, onOpenTerminal, resolve, onResolve, onClose }: RebaseConflictsViewProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const element = dialog.current;
		if (element && !element.open) element.showModal();
		return () => element?.close();
	}, []);
	const dismiss = useDialogDismiss(onClose);
	return (
		<dialog
			ref={dialog}
			className="dialog"
			aria-label={describeConflictsTitle(label)}
			{...dismiss.props}
		>
			<div className="dialog-form">
				<header className="dialog-head">
					<h2 className="dialog-title">{describeConflictsTitle(label)}</h2>
				</header>
				<p className="dialog-note rebase-advice">
					{describeConflictsAdvice(conflicts.base)} To finish, resolve the files below and stage them, then run <code>git rebase --continue</code> in
					this worktree, or run <code>git rebase --abort</code> to go back.
				</p>
				<ul className="rebase-conflicts" aria-label="Conflicted files">
					{conflicts.conflicts.map(file => <li key={file}>{file}</li>)}
				</ul>
				<TimberFailureDetails title="Timber stopped the rebase" failure={conflicts.failure} />
				<footer className="dialog-foot">
					<div className="dialog-buttons">
						<button type="button" className="button quiet" onClick={onClose}>Close</button>
						<button
							type="button"
							className="button"
							aria-disabled={resolve.blocked !== null}
							title={resolve.blocked ?? RESOLVE_WITH_AGENT_TITLE}
							onClick={() => resolve.blocked === null && onResolve?.()}
						>
							{resolve.label}
						</button>
						<button type="button" className="button primary" onClick={onOpenTerminal}>Open a terminal here</button>
					</div>
				</footer>
			</div>
		</dialog>
	);
}

/**
 * The Rebase dialog for one worktree, opened from the workspace header. Its
 * Onto field starts as the base Timber saved for the worktree, offers the
 * repository's local and remote branches in the form Timber takes, and takes
 * any typed ref.
 *
 * Submitting runs the command shown and the dialog says how it ended. A
 * rebase or an up to date branch closes it with a toast. A refusal or a failure stays in it with
 * Timber's reason. Conflicts switch it to the list of files, with an offer to
 * open a terminal in the worktree. The repositories are read again after
 * every outcome (`rebaseWorktree` in ../store/store.ts). Like every dialog,
 * it is shown only while Timber is ready (`Dialogs`).
 */
export function RebaseDialog({ request }: { request: Extract<DialogRequest, { kind: "rebase-worktree" }> }) {
	const store = useStore();
	const state = useAppState();
	const repository = state.repositories.find(candidate => candidate.path === request.repository);
	const worktree = repository?.worktrees.find(candidate => candidate.id === request.worktree) ?? null;
	// The path the dialog opened for, so the footer still names it if the worktree leaves the list.
	const [path] = useState(() => worktree?.path ?? "");
	// Starts from the base Timber saved, as the list had it when the dialog opened. What is typed after that stays.
	const [onto, setOnto] = useState(() => initialOnto(worktree?.base ?? null));
	const [failureKind, setFailureKind] = useState<RebaseFailureKind | null>(null);
	const [conflicts, setConflicts] = useState<RebaseConflicts | null>(null);
	const [conflictsLabel, setConflictsLabel] = useState<string | null>(null);
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());

	useEffect(() => {
		// A dialog for a worktree that was never in the list has nothing to show.
		if (!worktree && path === "") store.closeDialog();
	}, [worktree, path, store]);

	const bases = useRebaseBases(store, request.repository, repository);
	const resolve = resolveChoice(state.preferences.agents, state.agentLocations, repositoryPick(state, request.repository));
	// The agent button names the default agent: look again for which agents are installed once the rebase stops, as the Send review dialog does.
	useEffect(() => {
		if (conflicts !== null) void store.locateAgents();
	}, [conflicts, store]);

	if (!worktree && path === "") return null;

	const run = () => {
		if (!worktree) return;
		const rebaseRequest = { repository: request.repository, worktree: worktree.path, onto: ontoFromText(onto) };
		const label = worktreeLabel(worktree);
		setFailureKind(null);
		void submission.submit(async (): Promise<SubmissionOutcome> => {
			const shown = presentRebase(label, await store.rebaseWorktree(rebaseRequest));
			setFailureKind(shown.failureKind);
			setConflicts(shown.conflicts);
			setConflictsLabel(shown.conflicts ? label : null);
			return shown.outcome;
		});
	};

	return (
		<RebaseDialogView
			failureKind={failureKind}
			conflicts={conflicts}
			conflictsLabel={conflictsLabel}
			onOpenTerminal={() => afterClose(store, () => store.openTerminalIn(request.repository, worktree?.path ?? path))}
			resolve={resolve}
			onResolve={() => afterClose(store, () => void store.resolveRebaseConflicts(request.repository, worktree?.path ?? path, conflicts?.base ?? null))}
			worktree={worktree}
			path={path}
			bases={bases}
			onto={onto}
			onOnto={next => {
				setOnto(next);
				submission.clearFailure();
			}}
			submission={submissionState}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		/>
	);
}

/** The bases the Onto field offers: read when the dialog opens, and again whenever the repository was read again. */
function useRebaseBases(store: AppStore, repositoryPath: string, repository: Repository | undefined): BranchSuggestion[] | null | undefined {
	const [bases, setBases] = useState<BranchSuggestion[] | null | undefined>(undefined);
	useEffect(() => {
		let gone = false;
		void store.listBranches(repositoryPath).then(branches => {
			if (!gone) setBases(branches && rebaseBases(branches));
		});
		return () => {
			gone = true;
		};
	}, [store, repositoryPath, repository]);
	return bases;
}

/** Closes the dialog, then starts a session in the worktree: a terminal, or the agent that resolves the conflicts. */
function afterClose(store: AppStore, start: () => void): void {
	store.closeDialog();
	// Closing the dialog hands the focus back to the Rebase control, where a typed space would open it again.
	// Let it go first, so the new terminal takes the keyboard when it shows, as a session started from "+" does.
	setTimeout(() => {
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		start();
	}, 0);
}
