import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Worktree } from "../../shared/model";
import { type DoneOptions, type DonePreview, describeDoneApply, describeDonePreview } from "../../shared/timber-done";
import {
	DONE_COMMAND_LABEL, DONE_EXPIRED_NOTE, DONE_LEAD, DONE_PREVIEW_COMMAND_LABEL, DONE_REVIEW_KEEP_BRANCH_HINT, DONE_REVIEW_STAYS, DONE_REVIEW_SWITCH_HINT,
	DONE_REVIEW_SWITCH_LABEL, KEEP_IGNORED_LABEL, describeBranchEffect, describeDone, describeDoneHeading, describeIgnoredEffect, describeRemoteEffect,
	describeUnpublishedCommits, filesLost,
} from "../done-format";
import { worktreeLabel } from "../format";
import { describeDoneSessionsWarning } from "../terminal-format";
import { useAppState, useStore } from "../store/react";
import { type DoneSession, type DoneSessionState, canRemove, createDoneSession } from "../store/done-session";
import { type DialogRequest, type Removal, runningSessionCount } from "../store/state";
import type { AppStore } from "../store/store";
import type { SubmissionState } from "../store/submission";
import { focusFirstWorktree, focusLost } from "../sidebar-focus";
import { groupChainOf } from "../../shared/repository-groups";
import { type DoneReviewSwitch, baseOf, committedBase, doneDialogTarget, doneReviewStart, doneSubmission, withReviewSwitch } from "./done-dialog-parts";
import { OperationDialog } from "./OperationDialog";
import { TimberFailureDetails } from "./TimberFailureDetails";

/**
 * The warning about sessions that run in the worktree. Remove ends them, and
 * waits for them to exit, before Timber runs (`apply` in src/bun/done.ts,
 * issue 1367), and a removal that then fails does not bring them back.
 */
function LiveSessionsWarning({ running }: { running: number }) {
	if (running === 0) return null;
	return <p className="done-warning" role="note">{describeDoneSessionsWarning(running)}</p>;
}

function FileList({ title, tone, files }: { title: string; tone: "modified" | "untracked"; files: readonly string[] }) {
	if (files.length === 0) return null;
	return (
		<div className="done-files">
			<p className={`done-files-title ${tone}`}>{title} ({files.length})</p>
			<ul className="done-files-list" tabIndex={0} aria-label={`${title} files`}>
				{files.map(file => <li key={file}>{file}</li>)}
			</ul>
		</div>
	);
}

export interface DoneDialogViewProps {
	/** The repository's name in the list. */
	repository: string;
	/** The worktree as the list has it, or as it last had it when `gone`. */
	worktree: Worktree;
	/** The worktree left the list while the dialog was open. */
	gone: boolean;
	/** How many sessions run in the worktree. */
	runningSessions?: number;
	session: DoneSessionState;
	submission: SubmissionState;
	/** What the base field holds. It becomes an option, and a new preview, on Enter or on leaving the field. */
	baseDraft: string;
	onBaseDraft: (draft: string) => void;
	onBaseCommit: () => void;
	onOptions: (options: DoneOptions) => void;
	/**
	 * The "Delete the review for everyone" switch, offered only to the pull
	 * request's author (issue 688), or null for anyone else, an author that
	 * is not known, or no pull request, who get a line instead.
	 */
	reviewSwitch?: DoneReviewSwitch | null;
	/** The author turned the switch on or off. */
	onReviewSwitch?: (on: boolean) => void;
	onRefresh: () => void;
	onRemove: () => void;
	onClose: () => void;
}

/** What the Done dialog's pieces draw from: its props, and what is worked out from them. */
interface DoneViewParts extends DoneDialogViewProps {
	label: string;
	basePending: boolean;
	/** The preview on screen while it has not expired, or null. */
	ready: DonePreview | null;
}

function failureNote(gone: boolean) {
	return (
		<p className="done-note">
			{gone
				? "The list was read again and no longer has this worktree. What is left of it, such as its branch, is what the list and Git show now."
				: "The list was read again and shows the real state. Nothing is tried again by itself: the preview above is a new one, so review it before removing."}
		</p>
	);
}

function doneTarget({ repository, worktree, gone, label }: DoneViewParts) {
	return (
		<div className="done-target">
			{gone && <span className="done-label">Was at</span>}
			<span className="path">{worktree.path}</span>
			<span className="done-sub">{worktree.branch === null ? label : `Branch ${worktree.branch}`} in {repository}</span>
		</div>
	);
}

/**
 * What becomes of the branch's review: the author's switch, off while the
 * branch is kept, or for anyone else the line that it stays (issue 688).
 */
function doneReview({ worktree, session: { options }, reviewSwitch = null, onReviewSwitch }: DoneViewParts) {
	if (worktree.branch === null) return null;
	if (reviewSwitch === null) return <p className="done-line done-review-stays">{DONE_REVIEW_STAYS}</p>;
	return (
		<div className="done-review" role="group" aria-label="Review">
			<label className="done-check">
				<input
					type="checkbox"
					role="switch"
					checked={reviewSwitch.on && !options.keepBranch}
					disabled={options.keepBranch}
					aria-describedby="done-review-hint"
					onChange={event => onReviewSwitch?.(event.target.checked)}
				/>
				<span>{DONE_REVIEW_SWITCH_LABEL}</span>
			</label>
			<p id="done-review-hint" className="done-hint">{options.keepBranch ? DONE_REVIEW_KEEP_BRANCH_HINT : DONE_REVIEW_SWITCH_HINT}</p>
		</div>
	);
}

/** The Done dialog's options: keep the branch, keep ignored files, and the base to check against. */
function doneOptions({ session: { options }, baseDraft, basePending, onBaseDraft, onBaseCommit, onOptions }: DoneViewParts) {
	return (
		<div className="done-options" role="group" aria-label="Options">
			<label className="done-check">
				<input type="checkbox" checked={options.keepBranch} onChange={event => onOptions({ ...options, keepBranch: event.target.checked })} />
				<span>Keep the local branch</span>
			</label>
			<label className="done-check">
				<input type="checkbox" checked={options.keepIgnored} onChange={event => onOptions({ ...options, keepIgnored: event.target.checked })} />
				<span>{KEEP_IGNORED_LABEL}</span>
			</label>
			<label className="field">
				<span className="field-label">Base branch to check against (empty for Timber's own choice)</span>
				<input
					className="field-input"
					value={baseDraft}
					spellCheck={false}
					onChange={event => onBaseDraft(event.target.value)}
					onBlur={onBaseCommit}
					onKeyDown={event => {
						if (event.key !== "Enter") return;
						// Enter asks for the preview with this base. It never removes.
						event.preventDefault();
						onBaseCommit();
					}}
				/>
			</label>
			{basePending && <p className="done-hint">Press Enter to preview with this base. Remove waits for that preview.</p>}
		</div>
	);
}

/** What a preview that has not expired says would be removed. */
function readyPreview(ready: DonePreview, worktree: Worktree, options: DoneOptions) {
	const commits = describeUnpublishedCommits(ready, worktree.sync);
	// What becomes of the branch comes before the files, so a long list cannot push it out of view.
	return (
		<>
			<p className="done-line">{describeBranchEffect(ready)}</p>
			{commits && <p className="done-warning">{commits}</p>}
			{filesLost(ready) > 0
				? <p className="done-warning">These files exist only in this folder and are deleted with it:</p>
				: <p className="done-line">No modified or untracked files.</p>}
			{ready.worktree.changes.kind === "known" && (
				<>
					<FileList title="Modified" tone="modified" files={ready.worktree.changes.modified} />
					<FileList title="Untracked" tone="untracked" files={ready.worktree.changes.untracked} />
				</>
			)}
			<p className="done-line">{describeIgnoredEffect(ready)}</p>
			<p className="done-line">{describeRemoteEffect(ready, options.review !== "keep")}</p>
		</>
	);
}

function donePreview({ session: { options, preview }, worktree, ready, onRefresh }: DoneViewParts) {
	return (
		<div className="done-preview" aria-live="polite">
			{preview.kind === "loading" && <p className="done-line" role="status">Asking Timber what would be removed. Nothing is removed by asking.</p>}
			{preview.kind === "failed" && <TimberFailureDetails title="Timber gave no preview, so nothing can be removed" failure={preview.failure} />}
			{preview.kind === "ready" && preview.expired && <p className="done-warning" role="alert">{DONE_EXPIRED_NOTE}</p>}
			{ready && readyPreview(ready, worktree, options)}
			<div className="done-preview-foot">
				<div className="done-preview-command">
					<p className="dialog-command-label" aria-hidden="true">{DONE_PREVIEW_COMMAND_LABEL}</p>
					<pre className="dialog-command" aria-label="Preview command">{describeDonePreview(worktree.path, options)}</pre>
				</div>
				{preview.kind !== "loading" && <button type="button" className="button quiet done-refresh" onClick={onRefresh}>Preview again</button>}
			</div>
		</div>
	);
}

function doneBody(parts: DoneViewParts) {
	if (parts.gone) {
		// After a removal that failed, the failure below says what happened.
		return !parts.session.attempted && (
			<p className="done-line">
				This worktree left the list while the dialog was open, so there is nothing to remove here any more. Nothing else is removed from this dialog.
			</p>
		);
	}
	return (
		<>
			{doneReview(parts)}

			<LiveSessionsWarning running={parts.runningSessions ?? 0} />

			{doneOptions(parts)}

			{donePreview(parts)}
		</>
	);
}

/**
 * What the Done dialog shows for a given state. It holds no state of its own
 * (see `DoneDialog` below for that).
 *
 * Remove is possible only while a preview that has not expired is on screen
 * for exactly the options on screen. Focus starts on the button that keeps
 * the worktree, and Enter in a field never removes.
 */
export function DoneDialogView(props: DoneDialogViewProps) {
	const { worktree, gone, session, submission, onRemove, onClose } = props;
	const { preview } = session;
	const label = worktreeLabel(worktree);
	const basePending = baseOf(props.baseDraft) !== session.options.base;
	const ready = preview.kind === "ready" && !preview.expired ? preview.preview : null;
	const { title, cancelLabel } = describeDoneHeading(label, ready, worktree.sync, gone);
	const parts: DoneViewParts = { ...props, label, basePending, ready };

	return (
		<OperationDialog
			kind="done-worktree"
			title={title}
			command={describeDoneApply(worktree.path)}
			commandLabel={DONE_COMMAND_LABEL}
			submission={submission}
			submitLabel="Remove"
			runningLabel={`Removing ${label}`}
			failureTitle={`Timber did not finish removing ${label}`}
			failureNote={failureNote(gone)}
			canSubmit={!gone && !basePending && canRemove(session)}
			destructive
			cancelLabel={cancelLabel}
			onSubmit={onRemove}
			onClose={onClose}
		>
			{!gone && <p className="done-lead">{DONE_LEAD}</p>}
			{doneTarget(parts)}

			{doneBody(parts)}
		</OperationDialog>
	);
}

type DoneRequest = Extract<DialogRequest, { kind: "done-worktree" }>;

/** The worktree as it was last listed, so the dialog can still name it once it is gone, and a ref to it as it is now. */
function useSeenWorktree(listed: Worktree | null, removal: Removal | null): { worktree: Worktree | null; latest: RefObject<Worktree | null> } {
	const [seen, setSeen] = useState(listed ?? removal?.worktree ?? null);
	if (listed && listed !== seen) setSeen(listed);
	const worktree = listed ?? seen;
	// What the removal is named by when Remove is pressed: the worktree as it is listed then.
	const latest = useRef(worktree);
	latest.current = worktree;
	return { worktree, latest };
}

/** The Done session made once when the dialog opens, and its state as it changes. */
function useDoneSession(store: AppStore, request: DoneRequest, worktree: Worktree | null, removal: Removal | null, latest: RefObject<Worktree | null>, options: DoneOptions) {
	const [session] = useState(() => worktree && createDoneSession({
		repository: request.repository,
		path: worktree.path,
		options,
		preview: store.previewDone,
		apply: (apply, shown) => {
			const target = latest.current ?? worktree;
			return store.removeWorktree({ repository: apply.repository, worktree: target, preview: apply.preview, toast: describeDone(worktreeLabel(target), shown) });
		},
		attempted: removal?.status.kind === "failed",
		listed: () => store.getState().repositories.some(candidate => candidate.path === request.repository && candidate.worktrees.some(tree => tree.path === worktree.path)),
	}));
	const sessionState = useSyncExternalStore(
		listener => session?.subscribe(listener) ?? (() => {}),
		() => session?.getState() ?? null,
		() => session?.getState() ?? null,
	);
	return { session, sessionState };
}

/**
 * Closing gives the keyboard back to the Done button that opened the dialog. While the removal runs that button is
 * disabled, and once it worked the worktree is gone, so the keyboard would be nowhere: it goes to the first worktree
 * of the repository instead. Checked once the dialog has closed and the browser has moved focus.
 */
function useFocusAfterClose(store: AppStore, repository: string) {
	useEffect(() => () => {
		setTimeout(() => {
			// In a folded repository group the repository is not drawn, so the group's header takes the keyboard.
			if (focusLost(document.activeElement, document.body)) focusFirstWorktree(repository, undefined, groupChainOf(store.getState().repositoryGroups, repository));
		}, 0);
	}, [repository, store]);
}

function useStartPreview(session: DoneSession | null, store: AppStore, listedAtOpen: boolean) {
	useEffect(() => {
		// A dialog for a worktree that was never in the list, and has no removal on record, has nothing to show.
		if (!session) return store.closeDialog();
		if (!listedAtOpen) return;
		session.start();
		return () => session.stop();
	}, [session, store, listedAtOpen]);
}

/**
 * The Done dialog for one worktree. Opening it asks Timber for a preview,
 * which removes nothing. Remove approves exactly the preview on screen, once.
 *
 * The removal itself belongs to the store (`removeWorktree`), which closes
 * the dialog as soon as it starts, so the window is free while Timber works
 * and the worktree's row shows it meanwhile. A failure is kept by the store
 * and shown here when the dialog is opened again from the row's Details,
 * with Timber's diagnostic. Closing it puts the failure away.
 *
 * The request names the worktree by identity. When it leaves the list while
 * the dialog is open, the dialog says so and offers nothing but Close. A
 * dialog opened for a removal that failed after the worktree left the list,
 * as a partial failure does, names it as the record has it.
 */
export function DoneDialog({ request }: { request: DoneRequest }) {
	const store = useStore();
	const state = useAppState();
	const { repository, listed, removal } = doneDialogTarget(state, request);
	const { worktree, latest } = useSeenWorktree(listed, removal);
	// Who opened the pull request is read once, as the dialog opens: the switch never appears or goes while it is open.
	const [review] = useState(() => doneReviewStart(state, request.repository, worktree?.path ?? null));
	const [reviewSwitch, setReviewSwitch] = useState(review.reviewSwitch);
	const { session, sessionState } = useDoneSession(store, request, worktree, removal, latest, review.options);
	const [baseDraft, setBaseDraft] = useState("");
	// Whether the worktree was listed when the dialog opened. One that was not has nothing to preview.
	const [listedAtOpen] = useState(listed !== null);

	useFocusAfterClose(store, request.repository);
	useStartPreview(session, store, listedAtOpen);

	if (!session || !sessionState || !worktree) return null;

	const { running, submission } = doneSubmission(removal);
	const close = () => {
		// The person has seen the failure, so it goes. A removal that runs goes on.
		store.dismissRemoval(request.repository, worktree.path);
		store.closeDialog();
	};

	return (
		<DoneDialogView
			repository={repository?.name ?? request.repository}
			worktree={worktree}
			gone={listed === null && !running}
			runningSessions={runningSessionCount(state, worktree.id)}
			session={sessionState}
			submission={submission}
			baseDraft={baseDraft}
			onBaseDraft={setBaseDraft}
			onBaseCommit={() => {
				const options = committedBase(baseDraft, sessionState.options);
				if (options !== null) session.setOptions(options);
			}}
			onOptions={options => session.setOptions(withReviewSwitch(options, reviewSwitch))}
			reviewSwitch={reviewSwitch}
			onReviewSwitch={on => {
				if (reviewSwitch === null) return;
				const next = { ...reviewSwitch, on };
				setReviewSwitch(next);
				session.setOptions(withReviewSwitch(sessionState.options, next));
			}}
			onRefresh={() => session.refresh()}
			onRemove={() => void session.remove()}
			onClose={close}
		/>
	);
}
