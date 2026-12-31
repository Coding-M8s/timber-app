import { useState } from "react";
import type { Stash } from "../../shared/repository-facts";
import { type StashAction, type StashActionResult, describeStashCommands, planStashAction, stashName, stashParts } from "../../shared/stash-actions";
import { commitDate } from "../commit-graph-format";
import { worktreeLabel } from "../format";
import { useAppState, useStore, useSubmission } from "../store/react";
import { OperationDialog } from "./OperationDialog";
import { STASH_VERBS, describeInstead, describeStashEffect, stashActionOutcome, stashFailureTitle } from "./stash-action-dialog-parts";

export interface StashActionDialogRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree it runs in (`Worktree.id`). */
	worktree: string;
	action: StashAction;
	/** The stash as the list showed it. */
	stash: Stash;
}

/**
 * Asks before a Pop, Apply, or Drop of a stash: the worktree it changes, the
 * stash, and the exact commands. Drop is destructive. Once it ran and did not
 * go as asked, as on a conflict, it says so and is not offered again.
 */
export function StashActionDialog({ request }: { request: StashActionDialogRequest }) {
	const store = useStore();
	const state = useAppState();
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	const [ended, setEnded] = useState<{ result: StashActionResult | null; over: boolean }>({ result: null, over: false });
	const { action, stash } = request;
	const worktree = state.repositories.flatMap(repository => repository.worktrees).find(other => other.id === request.worktree);
	const where = worktree === undefined ? request.worktree : worktreeLabel(worktree);
	const { branch, message } = stashParts(stash.message);
	const instead = describeInstead(action, stash.hash);
	const verbs = STASH_VERBS[action];

	const run = () => {
		void submission.submit(async () => {
			const result = await store.stashAction(request.worktree, action, { index: stash.index, hash: stash.hash });
			const { outcome, over } = stashActionOutcome(action, result);
			setEnded({ result, over });
			return outcome;
		});
	};

	return (
		<OperationDialog
			kind="stash-action"
			title={`${verbs.submit} ${stashName(stash.index)}`}
			command={describeStashCommands(planStashAction(action, stash).commands)}
			submission={submissionState}
			submitLabel={verbs.submit}
			runningLabel={verbs.running}
			failureTitle={stashFailureTitle(action, ended.result)}
			canSubmit={!ended.over}
			cancelLabel={ended.over ? "Close" : "Cancel"}
			destructive={action === "drop"}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		>
			<p className="dialog-note">{describeStashEffect(action, where, stash.index)}</p>
			<p className="dialog-note">{`${message}${branch === null ? "" : `, on ${branch}`}, ${commitDate(stash.at)}. All worktrees of this repository share the stashes.`}</p>
			{instead !== null && <p className="dialog-note">{instead}</p>}
		</OperationDialog>
	);
}
