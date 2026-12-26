import { useEffect, useState } from "react";
import type { Worktree } from "../../shared/model";
import type { TimberSettingsReadResult } from "../../shared/timber-config";
import { type BaseEntry, type BaseSuggestion, baseArgument, initialOnto, savedBaseArgument } from "../../shared/rebase-command";
import { rebaseResultArguments } from "../../shared/timber-rebase";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../../shared/timber-result";
import { worktreeLabel } from "../format";
import {
	type RebaseConflicts, type RebaseFailureKind, type RebasePlan, REBASE_MORE, REBASE_MORE_TITLE, type ResolveChoice, type SendReason,
	describeDirty, describeOnto, describeRewrites, describeUnusableBase, ontoBases, presentRebase, rebasePlan, resolveChoice, handoffSettingsRequest, sendSettingsRequest,
} from "../rebase-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import { type DialogRequest, type RebaseWorktreeRequest, timberReady } from "../store/state";
import type { AppStore } from "../store/store";
import type { SubmissionOutcome, SubmissionState } from "../store/submission";
import { BaseField } from "./BaseField";
import { OperationDialog } from "./OperationDialog";
import { NO_RESOLVE, RebaseConflictsView } from "./RebaseConflictsView";
import { useListedWorktree } from "./listed-worktree";
import { useBaseSuggestions } from "./base-suggestions";
import { rebaseFailureWords } from "./rebase-dialog-parts";

/**
 * The command the dialog shows when Timber reports through a result file,
 * worded from the same arguments the main process runs: a picked local
 * branch by its full ref.
 */
export function rebaseResultCommandFor(worktreePath: string, onto: BaseEntry): string {
	return describeTimberCommand(rebaseResultArguments({ worktree: worktreePath, onto: baseArgument(onto) }, RESULT_FILE_PLACEHOLDER));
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
	/** The conflicts view's agent button: Timber's agent it names, or why it is off. */
	resolve?: ResolveChoice;
	/** The conflicts view's optional note for the agent, as typed. */
	note?: string;
	onNote?: (note: string) => void;
	/** Closes the dialog and opens a terminal that runs `timber rebase --resolve`, with the note when it is not blank. Used by the conflicts view. */
	onResolve?: () => void;
	/** Opens the Send dialog for the conflicts and the note, when Timber cannot resolve (`resolve.send`). Used by the conflicts view. */
	onSend?: () => void;
	/** Opens Settings where what Timber's own resolve needs is set. Used by the conflicts view in send mode. */
	onSettings?: (reason: SendReason) => void;
	/** Opens Settings, Agents at the handoff, from the conflicts view's note that it does not match the coding assistant (issue 1004). */
	onHandoffSettings?: () => void;
	/** The worktree as the list has it, or null when it left the list. */
	worktree: Worktree | null;
	/** The registered path the dialog was opened for, kept for when the worktree left the list. */
	path: string;
	/** The bases to offer. Undefined while they are read, null when they could not be read. */
	bases: readonly BaseSuggestion[] | null | undefined;
	/** The repository's remote names, for naming bases (`Repository.remotes`). */
	remotes?: readonly string[] | undefined;
	onto: BaseEntry;
	onOnto: (onto: BaseEntry) => void;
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
	const { failureKind = null, conflicts = null, conflictsLabel = null, onOpenTerminal, resolve = NO_RESOLVE, note = "", onNote, onResolve, onSend, onSettings, onHandoffSettings, worktree, path, bases, remotes, onto, onOnto, submission, onSubmit, onClose } = props;
	const label = worktree ? worktreeLabel(worktree) : path;
	const target = worktree?.path ?? path;
	if (conflicts) {
		return (
			<RebaseConflictsView
				label={conflictsLabel ?? label} path={target} conflicts={conflicts} remotes={remotes} onOpenTerminal={onOpenTerminal} resolve={resolve} note={note} onNote={onNote}
				onResolve={resolve.send === null ? onResolve : onSend} onSettings={onSettings} onHandoffSettings={onHandoffSettings} onClose={onClose}
			/>
		);
	}
	const failure = rebaseFailureWords(failureKind);
	return (
		<OperationDialog
			kind="rebase-worktree"
			title={worktree ? `Rebase ${label}` : `${label} is no longer in the list`}
			command={rebaseResultCommandFor(target, onto)}
			commandLabel="Timber command"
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
			{worktree ? rebaseFields({ worktree, bases, remotes, onto, onOnto, submission }) : (
				<p className="dialog-note">This worktree left the list while the dialog was open, so there is nothing to rebase here. Nothing was run.</p>
			)}
		</OperationDialog>
	);
}

/**
 * The Rebase dialog's fields while its worktree is in the list, what decides
 * the answer first: files Timber refuses to rebase with, what the rebase
 * would do, Onto, and the warning that it rewrites commits.
 */
function rebaseFields({ worktree, bases, remotes, onto, onOnto, submission }: Pick<RebaseDialogViewProps, "bases" | "remotes" | "onto" | "onOnto" | "submission"> & { worktree: Worktree }) {
	const dirty = describeDirty(worktree);
	const { base } = worktree;
	const unusable = describeUnusableBase(base);
	const listed = ontoBases(worktree, bases);
	const plan = rebasePlan(worktree, onto);
	const about = describeOnto(base, onto, listed, remotes);
	return (
		<>
			{dirty !== null && <p className="dialog-note rebase-warning" role="note">{dirty}</p>}
			{unusable !== null && <p className="dialog-note saved-base-warning" role="note">{unusable}</p>}
			<RebasePlanView label={worktreeLabel(worktree)} plan={plan} />
			<BaseField label="Onto" entry={onto} onEntry={onOnto} bases={listed} disabled={submission.running} browse={{ savedBase: savedBaseArgument(base) }} />
			{about !== null && <p className="dialog-note">{about}</p>}
			<p className="dialog-note">{describeRewrites(worktree.sync, plan)}</p>
			<details className="failure-details">
				<summary>{REBASE_MORE_TITLE}</summary>
				{REBASE_MORE.map(line => <p key={line} className="dialog-note">{line}</p>)}
			</details>
		</>
	);
}

/** The branch, an arrow, and the base, with how many commits each has that the other does not, over the same in a sentence. */
function RebasePlanView({ label, plan }: { label: string; plan: RebasePlan }) {
	const { base, counts, sentence } = plan;
	return (
		<div className="rebase-plan">
			{/* The sentence says it all, so assistive technology hears only that. */}
			<div className="rebase-plan-picture" aria-hidden="true">
				<span className="rebase-plan-end" title={label}>
					<span className="rebase-plan-name">{label}</span>
					{counts !== null && counts.ahead > 0 && <span className="rebase-plan-ahead">+{counts.ahead}</span>}
				</span>
				<span className="rebase-plan-arrow">{"\u2192"}</span>
				<span className="rebase-plan-end" title={base ?? undefined}>
					<span className="rebase-plan-name">{base ?? "Timber's choice"}</span>
					{counts !== null && counts.behind > 0 && <span className="rebase-plan-behind">+{counts.behind}</span>}
				</span>
			</div>
			<p className="dialog-note">{sentence}</p>
		</div>
	);
}

/**
 * Send to agent's button and its Settings link (issue 779), and the link to
 * the handoff when it does not match the coding assistant (issue 1004). Each dialog they
 * open takes this one's place, with the conflicts and the note as they are
 * now, and gives it back when it closes.
 */
function sendHandlers(store: AppStore, request: RebaseWorktreeRequest, now: {
	worktree: Worktree | null | undefined;
	conflicts: RebaseConflicts | null;
	label: string | null;
	note: string;
	settings: TimberSettingsReadResult | null;
}) {
	const { worktree, conflicts, label, note, settings } = now;
	return {
		onSend: () => {
			if (!worktree || !conflicts) return;
			const back = pausedBack(request, conflicts, label, note);
			store.openDialog({ kind: "send-rebase-conflicts", repository: request.repository, worktree: worktree.id, path: worktree.path, conflicts: conflicts.conflicts, note, back });
		},
		onSettings: (reason: SendReason) => {
			if (conflicts) store.openDialog(sendSettingsRequest(reason, settings, request.repository, pausedBack(request, conflicts, label, note)));
		},
		onHandoffSettings: () => {
			if (conflicts) store.openDialog(handoffSettingsRequest(settings, request.repository, pausedBack(request, conflicts, label, note)));
		},
	};
}

/** Where the dialog starts: on the paused rebase it was given back, or on the form. */
function pausedStart({ paused }: RebaseWorktreeRequest): { conflicts: RebaseConflicts | null; label: string | null; note: string } {
	return paused ? { conflicts: paused.conflicts, label: paused.label, note: paused.note } : { conflicts: null, label: null, note: "" };
}

/** This dialog as it is now, on the paused rebase, for the dialog that takes its place to give back. */
function pausedBack(request: RebaseWorktreeRequest, conflicts: RebaseConflicts, label: string | null, note: string): RebaseWorktreeRequest {
	return { kind: "rebase-worktree", repository: request.repository, worktree: request.worktree, paused: { conflicts, label: label ?? "", note } };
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
	const { repository, worktree, path, never } = useListedWorktree(store, state, request);
	// Starts from the base Timber saved, as the list had it when the dialog opened. What is typed after that stays.
	const [onto, setOnto] = useState(() => initialOnto(request.onto === undefined ? worktree?.base ?? null : { kind: "assigned", ref: request.onto }, repository?.remotes));
	const [failureKind, setFailureKind] = useState<RebaseFailureKind | null>(null);
	// Given back by Send to agent or Settings (issue 779): the paused rebase as this dialog had it.
	const [start] = useState(() => pausedStart(request));
	const [conflicts, setConflicts] = useState<RebaseConflicts | null>(start.conflicts);
	const [conflictsLabel, setConflictsLabel] = useState<string | null>(start.label);
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());

	const [note, setNote] = useState(start.note);
	const [timberSettings, setTimberSettings] = useState<TimberSettingsReadResult | null>(null);

	const bases = useBaseSuggestions(store, request.repository, repository);
	const resolve = resolveChoice(timberReady(state), timberSettings);
	// The agent button names Timber's [agent] as it applies to this repository: read it once the rebase stops.
	const paused = conflicts !== null;
	useEffect(() => {
		if (!paused) return;
		let current = true;
		void store.readTimberSettings({ scope: "repository", repository: request.repository }).then(read => {
			if (current) setTimberSettings(read);
		});
		return () => {
			current = false;
		};
	}, [paused, store, request.repository]);

	if (never) return null;

	const run = () => {
		if (!worktree) return;
		const rebaseRequest = { repository: request.repository, worktree: worktree.path, onto: baseArgument(onto) };
		const label = worktreeLabel(worktree);
		setFailureKind(null);
		void submission.submit(async (): Promise<SubmissionOutcome> => {
			const shown = presentRebase(label, await store.rebaseWorktree(rebaseRequest), repository?.remotes);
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
			note={note}
			onNote={setNote}
			onResolve={() => afterClose(store, () => void store.resolveRebaseConflicts(request.repository, worktree?.path ?? path, note))}
			{...sendHandlers(store, request, { worktree, conflicts, label: conflictsLabel, note, settings: timberSettings })}
			worktree={worktree}
			path={path}
			bases={bases}
			remotes={repository?.remotes}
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

/** Closes the dialog, then starts a session in the worktree: a terminal, or Timber resolving the conflicts with its agent. */
function afterClose(store: AppStore, start: () => void): void {
	store.closeDialog();
	// Closing the dialog hands the focus back to the Rebase control, where a typed space would open it again.
	// Let it go first, so the new terminal takes the keyboard when it shows, as a session started from "+" does.
	setTimeout(() => {
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		start();
	}, 0);
}
