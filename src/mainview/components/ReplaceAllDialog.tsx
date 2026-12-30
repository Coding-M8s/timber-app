import { describeReplaceAll, describeSkipped, replacePlan, searchOf, searchViewCutNote } from "../search-view-format";
import { useAppState, useStore } from "../store/react";
import { OperationDialog } from "./OperationDialog";

const IDLE = { running: false, failure: null } as const;

/** Asks before every match the Search view lists is replaced: how many, in how many files, and which files are left out. */
export function ReplaceAllDialog({ worktree }: { worktree: string }) {
	const store = useStore();
	const state = useAppState();
	const plan = replacePlan(state, worktree, "all");
	const { answer, replacement, query } = searchOf(state, worktree);
	const cut = answer?.result.outcome === "found" ? searchViewCutNote(answer.result.cut) : null;
	return (
		<OperationDialog
			kind="replace-all"
			title="Replace all"
			command={null}
			submission={IDLE}
			submitLabel="Replace"
			runningLabel="Replacing"
			failureTitle="Could not replace"
			canSubmit={plan.count > 0}
			onSubmit={() => {
				void store.replaceMatches(worktree, "all");
				store.closeDialog();
			}}
			onClose={() => store.closeDialog()}
		>
			<p className="dialog-note">{describeReplaceAll(plan)}</p>
			<p className="dialog-note">{replacement === "" ? `"${query}" is removed.` : `"${query}" becomes "${replacement}".`}</p>
			{cut !== null && <p className="dialog-note">{cut}</p>}
			{plan.skipped.length > 0 && <p className="dialog-note">{describeSkipped(plan.skipped)}</p>}
		</OperationDialog>
	);
}
