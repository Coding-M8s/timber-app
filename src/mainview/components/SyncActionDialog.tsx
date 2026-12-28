import { useEffect, useId, useState } from "react";
import { confirmsSync, isSkippableSync, withSkipped } from "../../shared/sync-confirm-setting";
import type { Worktree } from "../../shared/model";
import { type SyncActionKind, type SyncActionResult, isNoUpstream } from "../../shared/sync-actions";
import { worktreeLabel } from "../format";
import { useAppState, useStore, useSubmission } from "../store/react";
import type { AppState, DialogRequest } from "../store/state";
import type { AppStore } from "../store/store";
import type { Submission, SubmissionOutcome, SubmissionState } from "../store/submission";
import {
	type OwnCommitsLook, SYNC_ACTION_WORDS, actionTargetOfWorktree, describeOwnCommits, describeReplacedCommits, describeSyncIntro, presentPublishResult, presentSyncResult,
} from "../sync-action-format";
import { OperationDialog } from "./OperationDialog";
import {
	type Alignment, type Replacement, type SyncDialogLook, alignBlocker, alignmentOf, describeSyncDialog, findListedWorktree, replacementOf, syncDialogOffersRebase, syncDialogSubmission, targetOf, trackedUpstream,
	undoOfAlign, withUndo,
} from "./sync-action-dialog-parts";
import { focusWorktreeRow } from "../sidebar-focus";

export interface SyncActionDialogViewProps {
	action: SyncActionKind;
	/** The worktree as the list has it, or null when it left the list. */
	worktree: Worktree | null;
	/** The registered path the dialog was opened for, kept for when the worktree left the list. */
	path: string;
	/** What the latest run that left the dialog open came to, for the note under Git's words. */
	result: SyncActionResult | null;
	/** False for a primary checkout whose base is its own upstream, where Pull is offered in place of Rebase: a refusal then does not point to Rebase. */
	rebaseOffered?: boolean;
	submission: SubmissionState;
	/** For Align: what was read of the branch, or that it is being read. */
	alignment?: Alignment | null;
	/** For Force push: what was read of the branch as the dialog opened, or that it is being read. */
	replacement?: Replacement | null;
	/**
	 * The "Don't ask before pulling" or "pushing" box, for a Pull or Push
	 * dialog opened to ask first. Ticked when it is submitted, that action
	 * skips the dialog in the repository from then on. Absent otherwise, as
	 * for a Push that publishes a branch, which always asks.
	 */
	skipChoice?: { repository: string; checked: boolean; onChange: (checked: boolean) => void };
	onSubmit: () => void;
	onClose: () => void;
}

/**
 * What a sync action's dialog shows for a given state. It holds no state of
 * its own. It shows every command before it runs, worded from the same
 * table the main process runs them from: Git's for Pull and Align, Timber's for Push and Force push.
 */
export function SyncActionDialogView({ action, worktree, path, result, rebaseOffered = true, submission, alignment = null, replacement = null, skipChoice, onSubmit, onClose }: SyncActionDialogViewProps) {
	const words = SYNC_ACTION_WORDS[action];
	const skipHintId = useId();
	const look = describeSyncDialog({ action, worktree, path, result, rebaseOffered, alignment, replacement });
	return (
		<OperationDialog
			kind="sync-action"
			title={look.title}
			command={look.commands?.command ?? "Nothing to run"}
			followUps={look.commands?.followUps ?? []}
			submission={submission}
			submitLabel={words.label}
			runningLabel={words.running}
			failureTitle={words.failureTitle}
			failureNote={look.note ? <p className="dialog-note" role="note">{look.note}</p> : undefined}
			canSubmit={look.canSubmit}
			cancelLabel={look.canSubmit ? "Cancel" : "Close"}
			onSubmit={onSubmit}
			onClose={onClose}
		>
			{syncDialogLead(action, worktree, look, alignment, replacement)}
			{skipChoice && look.canSubmit && skipBox(action, skipChoice, skipHintId)}
		</OperationDialog>
	);
}

/** What the dialog says above its box: that the worktree left the list, that it lost its upstream, or the action's intro. */
function syncDialogLead(action: SyncActionKind, worktree: Worktree | null, { target, ran }: SyncDialogLook, alignment: Alignment | null, replacement: Replacement | null) {
	if (worktree === null) {
		return <p className="dialog-note">{ran ? "This worktree left the list." : "This worktree left the list while the dialog was open. Nothing was run."}</p>;
	}
	const tracked = actionTargetOfWorktree(action, worktree) !== null;
	if (alignment !== null && tracked) return alignLead(worktree, alignment);
	if (replacement !== null && tracked) return forcePushLead(worktree, replacement);
	if (target === null) {
		return <p className="dialog-note">The branch of {worktreeLabel(worktree)} has no upstream on a remote now, so there is nothing to {SYNC_ACTION_WORDS[action].label.toLowerCase()}.{ran ? "" : " Nothing was run."}</p>;
	}
	return describeSyncIntro(action, worktree).map(line => <p key={line} className="dialog-note">{line}</p>);
}

/** Align's intro, what stops it, and the commits it keeps. */
function alignLead(worktree: Worktree, alignment: Alignment) {
	const blocker = alignBlocker(alignment);
	const name = worktreeLabel(worktree);
	const own = alignment.state === "read" ? describeOwnCommits(alignment.read.own, name, trackedUpstream(worktree) ?? "its upstream", alignment.target.backup) : null;
	return (
		<>
			{describeSyncIntro("align", worktree).map(line => <p key={line} className="dialog-note">{line}</p>)}
			{blocker !== null && <p className="field-error" role="alert">{blocker}</p>}
			<p className="dialog-note" role="status">{alignment.state === "reading" ? `Reading which commits only ${name} has.` : own?.text}</p>
			{own !== null && commitList(`Commits only ${name} has`, own)}
		</>
	);
}

/** Force push's intro, why the branch could not be read, the warning, and the commits it replaces. */
function forcePushLead(worktree: Worktree, replacement: Replacement) {
	const replaced = replacement.state === "read" ? describeReplacedCommits(replacement.read) : null;
	return (
		<>
			{describeSyncIntro("force-push", worktree).map(line => <p key={line} className="dialog-note">{line}</p>)}
			{replacement.state === "failed" && <p className="field-error" role="alert">{replacement.message}</p>}
			{replaced?.warning && <p className="field-error" role="alert">{replaced.warning}</p>}
			<p className="dialog-note" role="status">{replacement.state === "reading" ? `Reading which commits ${worktreeLabel(worktree)} would replace.` : replaced?.text}</p>
			{replaced !== null && commitList("Commits that will be replaced", replaced)}
		</>
	);
}

/** The commits a dialog names, in a list that scrolls by itself. */
function commitList(label: string, { lines, more }: OwnCommitsLook) {
	if (lines.length === 0) return null;
	return (
		<ul className="sync-commits" aria-label={label} tabIndex={0}>
			{lines.map(line => <li key={line.commit}><code>{line.short}</code> {line.mark !== undefined && <strong>{line.mark}: </strong>}{line.subject}</li>)}
			{more !== null && <li>{more}</li>}
		</ul>
	);
}

/** What the box says of an action: the start of its label, before the repository's name, and its hint. */
const skipWords = (action: SyncActionKind) => action === "push"
	? { label: "Don't ask before pushing in", hint: "Turned on when you push. Push then runs at once there, with its command shown on the control, and this dialog opens only when Timber refuses, it fails, or a branch is published for the first time. Change it in Settings, Pull and push." }
	: { label: "Don't ask before pulling in", hint: "Turned on when you pull. Pull then runs at once there, and this dialog opens only when Git refuses or it fails. Change it in Settings, Pull and push." };

/** The box that skips the dialog from now on, with its hint. */
function skipBox(action: SyncActionKind, skipChoice: NonNullable<SyncActionDialogViewProps["skipChoice"]>, skipHintId: string) {
	const { label, hint } = skipWords(action);
	return (
		<label className="check">
			<input type="checkbox" checked={skipChoice.checked} aria-describedby={skipHintId} onChange={event => skipChoice.onChange(event.target.checked)} />
			<span className="check-text">
				{label} {skipChoice.repository}
				<span id={skipHintId} className="check-hint">{hint}</span>
			</span>
		</label>
	);
}

/**
 * The dialog of a sync action, Pull, Push, Align, or Force push, for one worktree. Submitting
 * runs the commands shown, with the remote and upstream they name, or with
 * no upstream yet for a Push that publishes the branch; the main process
 * runs nothing when those changed since. One that worked closes the
 * dialog with a toast, which for a pull also says when the fetch failed. A
 * refusal or a failure stays in the dialog with Git's or Timber's words. The repository is read
 * again after every outcome (`runSyncAction` in ../store/store.ts).
 *
 * A pull or push that ran without the dialog, because its setting skips it,
 * and did not work opens it on that outcome (`ended`). A Pull or Push dialog
 * opened to ask first offers "Don't ask before pulling in <repository>", or
 * "pushing": ticked when it is submitted, it saves the repository's switch for
 * that action. Cancel saves nothing. A Push that publishes a branch never
 * published has no box, since that always asks.
 */
export function SyncActionDialog({ request }: { request: Extract<DialogRequest, { kind: "sync-action" }> }) {
	const store = useStore();
	const state = useAppState();
	const repository = state.repositories.find(candidate => candidate.path === request.repository);
	const worktree = findListedWorktree(state.repositories, request.repository, request.worktree);
	const repositoryName = repository?.name ?? request.repository;
	const [path] = useState(() => worktree?.path ?? "");
	const { result, setResult, ended, setEnded } = useOutcome(request);
	const skip = useSkipChoice(request, worktree, state.preferences);
	const { submission, state: submissionState } = useSubmission(() => closeAndFocusRow(store, path));

	const alignment = useAlignment(request, worktree, submissionState.running);
	const replacement = useReplacement(request, path);

	if (useCloseWhenNeverListed(store, !worktree && path === "")) return null;

	const run = syncRunner({ store, request, worktree, alignment, replacement, repositoryName, skip, setResult, setEnded, submission });

	return (
		<SyncActionDialogView
			action={request.action}
			worktree={worktree}
			path={path}
			result={result}
			rebaseOffered={syncDialogOffersRebase(repository, worktree)}
			submission={syncDialogSubmission(ended, submissionState)}
			alignment={alignment}
			replacement={replacement}
			{...skipChoiceProps(skip, repositoryName)}
			onSubmit={run}
			onClose={() => dismiss(store, request, path)}
		/>
	);
}

type SyncRequest = Extract<DialogRequest, { kind: "sync-action" }>;

/**
 * What Align's dialog knows of the branch, or null for another action. Read as
 * the dialog opens, and again when the list shows the branch or its changes
 * differ, so a commit or a stash made meanwhile counts. Never while Align
 * runs: the commands shown stay the ones that run.
 */
function useAlignment(request: SyncRequest, worktree: Worktree | null, running: boolean): Alignment | null {
	const store = useStore();
	const [alignment, setAlignment] = useState<Alignment>({ state: "reading" });
	const path = request.action === "align" ? worktree?.path ?? null : null;
	const seen = worktree === null ? "" : JSON.stringify([worktree.head, worktree.sync, worktree.changes]);
	useEffect(() => {
		if (path === null || running) return;
		let latest = true;
		void store.readAlign({ repository: request.repository, worktree: path }).then(read => {
			if (latest) setAlignment(alignmentOf(read, new Date()));
		});
		return () => {
			latest = false;
		};
	}, [store, request.repository, path, seen, running]);
	return request.action === "align" ? alignment : null;
}

/**
 * What Force push's dialog knows of the branch, or null for another action.
 * Read once, as the dialog opens: the push replaces only the commit that was
 * on screen, whatever a fetch brings meanwhile.
 */
function useReplacement({ action, repository }: SyncRequest, path: string): Replacement | null {
	const store = useStore();
	const [replacement, setReplacement] = useState<Replacement>({ state: "reading" });
	const wanted = action === "force-push" && path !== "";
	useEffect(() => {
		if (!wanted) return;
		let latest = true;
		void store.readForcePush({ repository, worktree: path }).then(read => {
			if (latest) setReplacement(replacementOf(read));
		});
		return () => {
			latest = false;
		};
	}, [store, repository, path, wanted]);
	return action === "force-push" ? replacement : null;
}

/** The box's state: whether it is offered, ticked, and what it last saved. */
function useSkipChoice({ action, repository, ended }: SyncRequest, worktree: Worktree | null, preferences: AppState["preferences"]) {
	// Offered once, as the dialog opens to ask first, so the box does not go when a submitted tick is saved.
	const [openedToAsk] = useState(() => isSkippableSync(action) && ended === undefined && confirmsSync(preferences[action], repository));
	const target = actionTargetOfWorktree(action, worktree);
	const offerSkip = openedToAsk && target !== null && !isNoUpstream(target);
	const [skipTicked, setSkipTicked] = useState(false);
	// What the box last saved, so the action submitted again after unticking it turns the setting back off.
	const [skipSaved, setSkipSaved] = useState(false);
	return { offerSkip, skipTicked, setSkipTicked, skipSaved, setSkipSaved };
}

/** A dialog for a worktree that was never in the list has nothing to show: it closes. Answers whether it does. */
function useCloseWhenNeverListed(store: AppStore, neverListed: boolean): boolean {
	useEffect(() => {
		if (neverListed) store.closeDialog();
	}, [neverListed, store]);
	return neverListed;
}

/** Cancel or Close: the keyboard goes to the row only when no control opened the dialog, as when it ran without one. */
function dismiss(store: AppStore, { ended }: SyncRequest, path: string) {
	if (ended === undefined) store.closeDialog();
	else closeAndFocusRow(store, path);
}

/** Closes the dialog once the action worked, or a refusal of one that ran without it was read. */
function closeAndFocusRow(store: AppStore, path: string) {
	store.closeDialog();
	// The control the keyboard was on is gone once the branch caught up, or with a running mark, so it goes to the row instead of nowhere.
	setTimeout(() => {
		if (path !== "" && (document.activeElement === null || document.activeElement === document.body)) focusWorktreeRow(path);
	}, 0);
}

/** The box's prop, or none when it is not offered. */
function skipChoiceProps({ offerSkip, skipTicked, setSkipTicked }: ReturnType<typeof useSkipChoice>, repository: string): Pick<SyncActionDialogViewProps, "skipChoice"> {
	return offerSkip ? { skipChoice: { repository, checked: skipTicked, onChange: setSkipTicked } } : {};
}

/** What the runs that left the dialog open came to. */
function useOutcome(request: SyncRequest) {
	const [result, setResult] = useState<SyncActionResult | null>(request.ended ?? null);
	// One that ran without the dialog and did not work: its failure shows until the action is submitted again.
	const [ended, setEnded] = useState(request.ended ?? null);
	return { result, setResult, ended, setEnded };
}

/** Saves the box when it is offered and its tick changed since it last saved. Only this action's setting is written. */
function saveSkipChoice(store: AppStore, { action, repository }: SyncRequest, repositoryName: string, skip: ReturnType<typeof useSkipChoice>) {
	const { offerSkip, skipTicked, skipSaved, setSkipSaved } = skip;
	if (!isSkippableSync(action) || !offerSkip || skipTicked === skipSaved) return;
	// Saved whatever the run comes to: it was asked for when the dialog was submitted.
	setSkipSaved(skipTicked);
	void store.savePreferences({ [action]: withSkipped(store.getState().preferences[action], repository, skipTicked) }).then(saved => {
		if (saved.outcome === "failed") store.showToast(`Could not save "${skipWords(action).label} ${repositoryName}". ${saved.message}`, true);
	});
}

/** What submitting the dialog does: saves a changed tick of the box, then runs the action shown. */
function syncRunner({ store, request, worktree, alignment, replacement, repositoryName, skip, setResult, setEnded, submission }: {
	store: AppStore;
	request: SyncRequest;
	worktree: Worktree | null;
	alignment: Alignment | null;
	replacement: Replacement | null;
	repositoryName: string;
	skip: ReturnType<typeof useSkipChoice>;
	setResult: (result: SyncActionResult | null) => void;
	setEnded: (ended: null) => void;
	submission: Submission;
}) {
	const run = () => {
		const target = targetOf(request.action, worktree, alignment, replacement);
		if (!worktree || !target) return;
		const label = worktreeLabel(worktree);
		const upstream = trackedUpstream(worktree);
		setResult(null);
		setEnded(null);
		saveSkipChoice(store, request, repositoryName, skip);
		void submission.submit(async (): Promise<SubmissionOutcome> => {
			const ended = await store.runSyncAction({ action: request.action, repository: request.repository, worktree: worktree.path, target });
			setResult(ended);
			if (isNoUpstream(target) || upstream === null) {
				// The list was read again after the push, so it names the upstream Timber set.
				return presentPublishResult(label, trackedUpstream(findListedWorktree(store.getState().repositories, request.repository, request.worktree)), ended);
			}
			const presented = presentSyncResult(request.action, label, upstream, ended);
			return withUndo(presented, undoOfAlign(request.repository, worktree.path, ended), store.undoAction);
		});
	};
	return run;
}
