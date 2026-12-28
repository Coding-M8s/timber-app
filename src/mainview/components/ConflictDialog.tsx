import { type ConflictSheet, describeFinished, describeResolved } from "../../shared/conflict-sheets";
import { CONFLICT_NOT_SENT, describeConflictRun } from "../changes-format";
import { useStore, useSubmission } from "../store/react";
import type { SubmissionOutcome } from "../store/submission";
import type { AppStore } from "../store/store";
import { OperationDialog } from "./OperationDialog";

const notRun = (command: string | null, diagnostic: string): SubmissionOutcome => ({ ok: false, failure: { command, diagnostic, output: null } });

/** Run the sheet's action through the store, and say how it ended. */
export async function runSheet(store: Pick<AppStore, "resolveConflict" | "finishOperation">, { action }: ConflictSheet): Promise<SubmissionOutcome> {
	if (action.kind === "resolve") {
		const result = await store.resolveConflict(action.request);
		if (result === null) return notRun(null, CONFLICT_NOT_SENT);
		if (result.outcome === "written") return { ok: true, toast: describeResolved(action.request) };
		return notRun(result.outcome === "failed" ? result.command : null, result.message);
	}
	const result = await store.finishOperation(action.request);
	if (result === null) return notRun(null, CONFLICT_NOT_SENT);
	if (result.outcome === "finished" || result.outcome === "stopped") return { ok: true, toast: describeFinished(action.request, result) };
	return notRun(result.outcome === "failed" ? result.command : null, result.message);
}

/**
 * Asks before a side of a conflicted file is kept, or a merge or rebase is
 * continued or aborted: what it does, what is lost, and the exact commands.
 * The main process refuses when the conflict or the operation is another by
 * now, and the dialog says so.
 */
export function ConflictDialog({ sheet }: { sheet: ConflictSheet }) {
	const store = useStore();
	const { submission, state } = useSubmission(() => store.closeDialog());
	const words = describeConflictRun(sheet);
	return (
		<OperationDialog
			kind="conflict-action"
			title={sheet.title}
			command={sheet.commands.join("\n")}
			submission={state}
			submitLabel={sheet.label}
			runningLabel={words.running}
			// Continue runs the repository's hooks, which can take minutes.
			showElapsed={sheet.action.kind === "finish"}
			failureTitle={words.failed}
			destructive={sheet.danger}
			onSubmit={() => void submission.submit(() => runSheet(store, sheet))}
			onClose={() => store.closeDialog()}
		>
			{sheet.notes.map(note => <p key={note} className="dialog-note">{note}</p>)}
		</OperationDialog>
	);
}
