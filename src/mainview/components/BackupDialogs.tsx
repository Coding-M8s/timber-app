import { useState } from "react";
import { type Backup, type BackupDeleteResult, type BackupList, type BackupRestoreResult, type RemainingDeletion, backupOf, defaultRestoreFolder, isAbsoluteFolder, isRemovable } from "../../shared/backups";
import {
	BACKUP_DELETED, DELETE_NOTE, LEFTOVER_REMOVED, REMOVE_LEFTOVER_NOTE, REMOVE_LEFTOVER_TITLE, RESTORE_CHANGES_NOTE, RESTORE_FOLDER_HINT, RESTORE_FOLDER_NOT_ABSOLUTE, RESTORE_NOTE, cleanText,
	deleteCommandFor, describeBackupRow, describeRemainingDeletion, describeRemainingRestore, describeRestored, describeWhatRemains, restoreCommandFor,
} from "../backup-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import type { SubmissionOutcome, SubmissionState } from "../store/submission";
import { OperationDialog } from "./OperationDialog";

/** The facts the person decides on: which backup, from where, and when. */
function BackupFacts({ backup, now }: { backup: Backup; now: number }) {
	const row = describeBackupRow(backup, now);
	return (
		<dl className="backup-facts">
			<dt>Branch</dt>
			<dd>{row.branch}</dd>
			<dt>Made</dt>
			<dd>{row.detail}</dd>
			<dt>From</dt>
			<dd className="mono">{cleanText(backup.worktreePath)}</dd>
			<dt>ID</dt>
			<dd className="mono">{cleanText(backup.id)}</dd>
		</dl>
	);
}

/** Timber's commands for removing by hand what a run left, shown whole and never run by the app. */
function CleanupCommands({ lines, cleanup }: { lines: string[]; cleanup: string[] }) {
	return (
		<div className="backup-remaining" role="note">
			{lines.map(line => <p key={line} className="dialog-note">{line}</p>)}
			{cleanup.length > 0 && (
				<>
					<p className="dialog-note">Timber's commands to remove it by hand, without its checks:</p>
					{cleanup.map(command => <pre key={command} className="dialog-command">{cleanText(command)}</pre>)}
				</>
			)}
		</div>
	);
}

/** Whether the backup the dialog was opened for is still listed as it was. Unknown, as when the list could not be read, counts as still there: Timber checks again anyway. */
export function stillListed(list: BackupList | undefined, backup: Backup): "same" | "gone" | "changed" {
	if (list?.state !== "listed") return "same";
	const current = backupOf(list, backup.id);
	if (current === null) return "gone";
	return current.recordSha256 === backup.recordSha256 && current.protection.protected === backup.protection.protected ? "same" : "changed";
}

/** What a restore came to, for the dialog: a toast once it worked, else Timber's failure. A restore that stopped part of the way also hands `onPartial` what it left. */
export function restoreOutcome(result: BackupRestoreResult, onPartial: (partial: NonNullable<RestoreBackupViewProps["partial"]>) => void): SubmissionOutcome {
	switch (result.outcome) {
		case "restored":
			return { ok: true, toast: describeRestored(result.branch) };
		case "partial":
			onPartial({ ...result.remaining, cleanup: result.cleanup });
			return { ok: false, failure: result.failure };
		case "refused":
		case "failed":
			return { ok: false, failure: result.failure };
	}
}

/** What a delete came to, for the dialog: the toast once it worked, else Timber's failure. A delete that stopped part of the way also hands `onPartial` what it left. */
export function deleteOutcome(result: BackupDeleteResult, onPartial: (partial: NonNullable<DeleteBackupViewProps["partial"]>) => void, toast: string = BACKUP_DELETED): SubmissionOutcome {
	switch (result.outcome) {
		case "deleted":
			return { ok: true, toast };
		case "partial":
			onPartial({ remaining: result.remaining, cleanup: result.cleanup });
			return { ok: false, failure: result.failure };
		case "refused":
		case "failed":
			return { ok: false, failure: result.failure };
	}
}

export interface RestoreBackupViewProps {
	backup: Backup;
	listed: "same" | "gone" | "changed";
	destination: string;
	onDestination: (destination: string) => void;
	/** What a restore that stopped part of the way left, or null. */
	partial: { worktree: string | null; branch: string | null; cleanup: string[] } | null;
	/** Whether this dialog ran the command already. Then the list no longer decides: its failure is what to show. */
	ran: boolean;
	submission: SubmissionState;
	now: number;
	onSubmit: () => void;
	onClose: () => void;
}

/** What the Restore dialog shows for a given state. It holds no state of its own. */
export function RestoreBackupView(props: RestoreBackupViewProps) {
	const { backup, listed, destination, onDestination, partial, ran, submission, now, onSubmit, onClose } = props;
	const absolute = isAbsoluteFolder(destination.trim());
	const gone = !ran && listed === "gone";
	return (
		<OperationDialog
			kind="restore-backup"
			title={gone ? "This backup is no longer listed" : `Restore backup of ${describeBackupRow(backup, now).branch}`}
			command={restoreCommandFor(backup.id, destination.trim())}
			submission={submission}
			submitLabel="Restore"
			runningLabel="Restoring the backup"
			failureTitle={partial ? "The restore stopped part of the way" : "Could not restore the backup"}
			failureNote={partial ? <CleanupCommands lines={describeRemainingRestore(partial)} cleanup={partial.cleanup} /> : undefined}
			canSubmit={!gone && absolute}
			cancelLabel={gone ? "Close" : "Cancel"}
			onSubmit={onSubmit}
			onClose={onClose}
		>
			{gone ? (
				<p className="dialog-note">Timber no longer lists this backup, so there is nothing to restore here. Nothing was run.</p>
			) : (
				<>
					<BackupFacts backup={backup} now={now} />
					<p className="dialog-note">{RESTORE_NOTE}</p>
					<label className="field">
						<span className="field-label">Restore into</span>
						<input
							className="field-input mono"
							name="destination"
							value={destination}
							autoComplete="off"
							spellCheck={false}
							autoFocus
							aria-invalid={!absolute}
							onChange={event => onDestination(event.target.value)}
						/>
						<span className={absolute ? "field-hint" : "field-hint error"}>{absolute ? RESTORE_FOLDER_HINT : RESTORE_FOLDER_NOT_ABSOLUTE}</span>
					</label>
					<p className="dialog-note">{`The new branch is recovery/${cleanText(backup.id)}. ${RESTORE_CHANGES_NOTE}`}</p>
				</>
			)}
		</OperationDialog>
	);
}

/** The Restore dialog of one backup, as the person chose it in the sidebar. */
export function RestoreBackupDialog({ request }: { request: { repository: string; backup: Backup } }) {
	const store = useStore();
	const state = useAppState();
	const { backup } = request;
	const [destination, setDestination] = useState(() => defaultRestoreFolder(request.repository, backup.id));
	const [partial, setPartial] = useState<RestoreBackupViewProps["partial"]>(null);
	const [ran, setRan] = useState(false);
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	const run = () => {
		const restoreRequest = { repository: request.repository, id: backup.id, destination: destination.trim() };
		setPartial(null);
		setRan(true);
		void submission.submit(async (): Promise<SubmissionOutcome> => restoreOutcome(await store.restoreBackup(restoreRequest), setPartial));
	};
	return (
		<RestoreBackupView
			backup={backup}
			listed={stillListed(state.backups[request.repository], backup)}
			destination={destination}
			onDestination={next => {
				setDestination(next);
				submission.clearFailure();
			}}
			partial={partial}
			ran={ran}
			submission={submissionState}
			now={Date.now()}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		/>
	);
}

export interface DeleteBackupViewProps {
	backup: Backup;
	listed: "same" | "gone" | "changed";
	/** What a deletion that stopped part of the way left, or null. Once set, the dialog follows it, not the list. */
	partial: { remaining: RemainingDeletion; cleanup: string[] } | null;
	/** Whether this dialog ran the command already. Then the list no longer decides: its failure is what to show. */
	ran: boolean;
	submission: SubmissionState;
	now: number;
	onSubmit: () => void;
	onClose: () => void;
}

/** What the Delete dialog shows for a given state. It holds no state of its own. */
export function DeleteBackupView(props: DeleteBackupViewProps) {
	const { backup, listed, partial, ran, submission, now, onSubmit, onClose } = props;
	const branch = describeBackupRow(backup, now).branch;
	// After a partial deletion the backup is listed as unfinished. The same command finishes it, so the list no longer decides.
	// After any run its failure is shown instead, and Timber checks again on the next.
	const blocked = !ran && listed !== "same";
	return (
		<OperationDialog
			kind="delete-backup"
			title={blocked ? "This backup changed" : partial ? `Finish deleting the backup of ${branch}` : `Delete backup of ${branch}?`}
			command={deleteCommandFor(backup)}
			submission={submission}
			submitLabel={partial ? "Delete again" : "Delete"}
			runningLabel="Deleting the backup"
			failureTitle={partial ? "The deletion stopped part of the way" : "Timber kept the backup"}
			failureNote={partial ? <CleanupCommands lines={[...describeRemainingDeletion(partial.remaining), "Delete again finishes it, with Timber's checks."]} cleanup={partial.cleanup} /> : undefined}
			canSubmit={!blocked}
			destructive
			cancelLabel={blocked || partial ? "Close" : "Keep"}
			onSubmit={onSubmit}
			onClose={onClose}
		>
			{blocked ? (
				<p className="dialog-note">
					{listed === "gone"
						? "Timber no longer lists this backup as usable, so there is nothing to delete here. Nothing was run."
						: "Timber lists this backup differently than when the dialog opened, or protects it now. Nothing was run. Close, then choose it again."}
				</p>
			) : (
				<>
					<BackupFacts backup={backup} now={now} />
					<p className="dialog-note">{DELETE_NOTE}</p>
				</>
			)}
		</OperationDialog>
	);
}

/** The Delete dialog of one backup, approving it exactly as the person saw it when the dialog opened. */
export function DeleteBackupDialog({ request }: { request: { repository: string; backup: Backup } }) {
	const store = useStore();
	const state = useAppState();
	const { backup } = request;
	const [partial, setPartial] = useState<DeleteBackupViewProps["partial"]>(null);
	const [ran, setRan] = useState(false);
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	const run = () => {
		const deleteRequest = { repository: request.repository, id: backup.id, recordSha256: backup.recordSha256 };
		setRan(true);
		void submission.submit(async (): Promise<SubmissionOutcome> => deleteOutcome(await store.deleteBackup(deleteRequest), setPartial));
	};
	return (
		<DeleteBackupView
			backup={backup}
			listed={stillListed(state.backups[request.repository], backup)}
			partial={partial}
			ran={ran}
			submission={submissionState}
			now={Date.now()}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		/>
	);
}

export interface RemoveLeftoverViewProps {
	/** The entry's name, such as `.incomplete-<id>`, as Timber listed it. */
	name: string;
	/** Timber's reason why it is not usable. */
	reason: string;
	/** Whether the list still marks it removable. Unknown, as when the list could not be read, counts as yes: Timber checks again anyway. */
	removable: boolean;
	/** What a removal that stopped part of the way left, or null. */
	partial: DeleteBackupViewProps["partial"];
	/** Whether this dialog ran the command already. Then the list no longer decides: its failure is what to show. */
	ran: boolean;
	submission: SubmissionState;
	onSubmit: () => void;
	onClose: () => void;
}

/** What is left after a removal that stopped part of the way, and what comes next. */
function leftoverRemainsLines(remaining: RemainingDeletion, gone: boolean): string[] {
	return [...describeWhatRemains(remaining), gone ? "Nothing is left to remove." : "Remove again has Timber check it again, and Timber may refuse for now."];
}

/** What the Remove dialog of a leftover shows for a given state. It holds no state of its own. */
export function RemoveLeftoverView(props: RemoveLeftoverViewProps) {
	const { name, reason, removable, partial, ran, submission, onSubmit, onClose } = props;
	const blocked = !ran && !removable;
	const gone = partial?.remaining.directoryState === "removed" && partial.remaining.refState === "removed";
	return (
		<OperationDialog
			kind="remove-leftover"
			title={blocked ? "This entry changed" : REMOVE_LEFTOVER_TITLE}
			command={deleteCommandFor({ name })}
			submission={submission}
			submitLabel={partial ? "Remove again" : "Remove"}
			runningLabel="Removing the leftover"
			failureTitle={partial ? "The removal stopped part of the way" : "Could not remove the leftover"}
			failureNote={partial ? <CleanupCommands lines={leftoverRemainsLines(partial.remaining, gone)} cleanup={partial.cleanup} /> : undefined}
			canSubmit={!blocked && !gone}
			destructive
			cancelLabel={blocked || partial ? "Close" : "Keep"}
			onSubmit={onSubmit}
			onClose={onClose}
		>
			{blocked ? (
				<p className="dialog-note">Timber no longer offers to remove this entry, or no longer lists it. Nothing was run.</p>
			) : (
				<>
					<dl className="backup-facts">
						<dt>Name</dt>
						<dd className="mono">{cleanText(name)}</dd>
						<dt>Timber says</dt>
						<dd>{cleanText(reason)}</dd>
					</dl>
					<p className="dialog-note">{REMOVE_LEFTOVER_NOTE}</p>
				</>
			)}
		</OperationDialog>
	);
}

/** The Remove dialog of the leftover of one interrupted backup, as the person chose it in the sidebar. */
export function RemoveLeftoverDialog({ request }: { request: { repository: string; name: string; reason: string } }) {
	const store = useStore();
	const state = useAppState();
	const { repository, name, reason } = request;
	const list = state.backups[repository];
	const [partial, setPartial] = useState<RemoveLeftoverViewProps["partial"]>(null);
	const [ran, setRan] = useState(false);
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	const run = () => {
		// A refusal after a partial removal is shown as it is, not under what was left before.
		setPartial(null);
		setRan(true);
		void submission.submit(async (): Promise<SubmissionOutcome> => deleteOutcome(await store.deleteBackup({ repository, name }), setPartial, LEFTOVER_REMOVED));
	};
	return (
		<RemoveLeftoverView
			name={name}
			reason={reason}
			removable={list?.state !== "listed" || isRemovable(list, name)}
			partial={partial}
			ran={ran}
			submission={submissionState}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		/>
	);
}
