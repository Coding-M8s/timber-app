import { useState } from "react";
import { DONE_REVIEW_KEEP_BRANCH_HINT, DONE_REVIEW_SWITCH_HINT, DONE_REVIEW_SWITCH_LABEL } from "../../mainview/done-format";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { type PullRequestList, pullRequestOf } from "../../shared/pull-requests";
import type { TerminalSession } from "../../shared/terminal";
import { type DonePreview, reviewOptionFor } from "../../shared/timber-done";
import { unsavedOnPhone } from "../../shared/unsaved-text";
import { worktreeLabel } from "../../shared/worktree-label";
import {
	DONE_PREVIEW_LABEL, type DoneChoices, doneApplyCommand, doneCautions, doneNote, donePreviewCommand, doneReviewLine, doneSessions, doneTitle, removalList,
} from "../done-format";
import { runTooSoon } from "../run-guard";
import { type DoneState, useDone } from "../use-done";
import { type HeldDrafts, useHeldEdits } from "../use-held-edits";

export interface DoneSheetProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	/** The page's sessions: the sheet says how many run in the worktree. */
	sessions: readonly TerminalSession[];
	/** This phone's edits not saved yet: Remove worktree is off while the worktree has some, and the sheet can discard them. */
	drafts: HeldDrafts;
	/** The repository's pull requests, which say whether the review can be deleted. */
	pullRequests: PullRequestList | undefined;
	/** Whether the desktop can be asked now. */
	connected: boolean;
	/** The worktree is gone: leave its screens, read the repository again, and say `notice`, of a review not deleted. */
	onRemoved: (notice: string | null) => void;
	onCancel: () => void;
	/** Told whether the removal runs, which the phone's back gesture waits for. */
	onRunning: (running: boolean) => void;
}

/**
 * The Done sheet (issue 458): Timber's preview of what a removal would delete, the two keep choices, the author's
 * switch for the review (issue 1531), the command, and
 * Remove worktree. The phone shows what the desktop answered and decides nothing: a refusal, an expired preview, or a
 * worktree that changed shows as Timber said it, with a new preview to ask for. What will be removed is the preview's,
 * fixed until another is asked for; the sessions that end and this phone's unsaved edits are as they are now.
 */
export function DoneSheet({ engine, repository, worktree, sessions, drafts, pullRequests, connected, onRemoved, onCancel, onRunning }: DoneSheetProps) {
	// Read once, as the sheet opens, as the desktop's dialog does: the switch never appears or goes while it is open.
	const [reviewOffered] = useState(() => reviewOptionFor(pullRequestOf(pullRequests, worktree.path), worktree.branch, false) !== "keep");
	const done = useDone({ engine, repository: repository.path, path: worktree.path, label: worktreeLabel(worktree), reviewOffered, connected, onRemoved, onRunning });
	const edits = useHeldEdits(drafts, repository.path, [worktree.path]);
	// Looked up again at the press: another tab of this page may have kept an edit since the sheet drew.
	const apply = () => {
		if (edits.look().length === 0) done.apply();
	};
	return <DoneView worktree={worktree} done={{ ...done, apply }} ending={doneSessions(sessions, worktree.id)} edits={unsavedOnPhone(edits.held.flatMap(held => held.files))} onDiscardEdits={edits.discard} onCancel={onCancel} />;
}

export interface DoneViewProps {
	worktree: Worktree;
	done: ReturnType<typeof useDone>;
	/** The warning about the sessions that end, or null. */
	ending: string | null;
	/** Why Remove worktree is off: this phone's edits that are not saved, or null. */
	edits: string | null;
	onDiscardEdits: () => void;
	onCancel: () => void;
}

/** What the Done sheet draws of its state: the hook's answer, so a test can draw every state. */
export function DoneView({ worktree, done, ending, edits, onDiscardEdits, onCancel }: DoneViewProps) {
	const { state } = done;
	const title = doneTitle(worktree);
	const applying = state.kind === "applying";
	return (
		<div className="sheet-backdrop" data-sheet="done">
			<div className="sheet" role="dialog" aria-label={title}>
				<h2 className="sheet-title">{title}</h2>
				{state.kind === "previewing" && <p className="sheet-note" role="status" data-loading="true">Asking Timber what would be removed…</p>}
				{state.kind === "refused" && <p className="repository-problem" role="alert" data-problem="done">{state.problem}</p>}
				{"preview" in state && <Previewed state={state} worktree={worktree} reviewOffered={done.reviewOffered} />}
				{state.kind !== "previewing" && state.kind !== "removed" && <Keeps done={done} busy={applying} />}
				{state.kind !== "removed" && <PreviewCommand path={worktree.path} choices={done.choices} />}
				{"preview" in state && <ApplyCommand path={worktree.path} />}
				{state.kind === "stopped" && <p className="repository-problem" role="alert" data-problem="done">{state.problem}</p>}
				{(state.kind === "ready" || applying) && <Remove drawnFor={JSON.stringify([state.id, ending, edits, doneCautions(state.preview, worktree)])} applying={applying} ending={ending} edits={edits} onDiscardEdits={onDiscardEdits} onApply={done.apply} />}
				{state.kind === "stopped" || state.kind === "refused" ? <button type="button" className="button-second" data-action="preview-again" onClick={done.again}>Preview again</button> : null}
				<button type="button" className="button-second" data-action="cancel" disabled={applying} onClick={onCancel}>Cancel</button>
			</div>
		</div>
	);
}

/** The command that asks Timber for the preview, shown before it runs and again after it failed. */
function PreviewCommand({ path, choices }: { path: string; choices: DoneChoices }) {
	return (
		<>
			<div className="commit-label">{DONE_PREVIEW_LABEL}</div>
			<pre className="commands" data-commands="preview">{donePreviewCommand(path, choices)}</pre>
		</>
	);
}

function ApplyCommand({ path }: { path: string }) {
	return (
		<>
			<div className="commit-label">Runs on the desktop</div>
			<pre className="commands" data-commands="sheet">{doneApplyCommand(path)}</pre>
		</>
	);
}

function Previewed({ state, worktree, reviewOffered }: { state: Extract<DoneState, { preview: DonePreview }>; worktree: Worktree; reviewOffered: boolean }) {
	const { preview } = state;
	return (
		<>
			<p className="sheet-note" data-note="done">{doneNote(preview)}</p>
			<div className="commit-label">Will be removed</div>
			<ul className="removal-list" data-removals="true">
				{removalList(preview).map(item => (
					<li key={`${item.kind}\0${item.name}`} className="removal-item" data-removal={item.kind}>
						<span className="removal-name">{item.name}</span>
						<span className="removal-kind">{item.kind}</span>
					</li>
				))}
			</ul>
			{doneCautions(preview, worktree).map(line => <p key={line} className="repository-problem" data-note="caution">{line}</p>)}
			<p className={preview.review === null ? "sheet-note" : "sheet-note sheet-warning"} data-note="review">{doneReviewLine(preview, reviewOffered)}</p>
		</>
	);
}

/** The two keep boxes, and the author's switch for the review: a change asks for a new preview. */
function Keeps({ done, busy }: { done: ReturnType<typeof useDone>; busy: boolean }) {
	return (
		<>
			<SwitchRow name="keep-branch" label="Keep the branch" detail="Remove the folder only." checked={done.choices.keepBranch} disabled={busy} onChange={done.keepBranch} />
			<SwitchRow name="keep-ignored" label="Keep ignored files" detail="Timber refuses while there are some, instead of deleting them." checked={done.choices.keepIgnored} disabled={busy} onChange={done.keepIgnored} />
			{done.reviewOffered && (
				<SwitchRow
					name="delete-review"
					label={DONE_REVIEW_SWITCH_LABEL}
					detail={done.choices.keepBranch ? DONE_REVIEW_KEEP_BRANCH_HINT : DONE_REVIEW_SWITCH_HINT}
					checked={done.choices.deleteReview && !done.choices.keepBranch}
					disabled={busy || done.choices.keepBranch}
					onChange={done.deleteReview}
				/>
			)}
		</>
	);
}

export function SwitchRow({ name, label, detail, checked, disabled = false, onChange }: { name: string; label: string; detail: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
	return (
		<label className="switch-row" data-switch={name}>
			<input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
			<span className="switch-text">
				<span>{label}</span>
				<span className="sheet-note">{detail}</span>
			</span>
		</label>
	);
}

interface RemoveProps extends Pick<DoneViewProps, "ending" | "edits" | "onDiscardEdits"> {
	/** What the sheet says goes. Another one draws the buttons anew, so their first moments begin again. */
	drawnFor: string;
	applying: boolean;
	onApply: () => void;
}

/** The sessions that end, this phone's edits with the button that discards them, and Remove worktree, off while there are edits. */
function Remove({ drawnFor, applying, ending, edits, onDiscardEdits, onApply }: RemoveProps) {
	return (
		<>
			{ending !== null && <p className="sheet-note sheet-warning" role="alert" data-warning="sessions">{ending}</p>}
			{edits !== null && <p className="commit-blocker" data-blocker="sheet">{edits}</p>}
			{edits !== null && <DangerButton key={`edits ${drawnFor}`} action="discard-edits" label="Discard these edits" disabled={applying} onPress={onDiscardEdits} />}
			<DangerButton key={drawnFor} action="remove" label={applying ? "Removing…" : "Remove worktree"} disabled={applying || edits !== null} onPress={onApply} />
		</>
	);
}

/** A button in the error color, which ignores a press in the first moments after it drew, such as the rest of the tap on the Done row. */
export function DangerButton({ action, label, disabled, onPress }: { action: string; label: string; disabled: boolean; onPress: () => void }) {
	const [drawnAt] = useState(() => performance.now());
	const press = () => {
		if (!runTooSoon(drawnAt, performance.now())) onPress();
	};
	return <button type="button" className="button-second button-danger" data-action={action} disabled={disabled} onClick={press}>{label}</button>;
}
