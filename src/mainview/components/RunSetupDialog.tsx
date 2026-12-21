import type { Worktree } from "../../shared/model";
import { worktreeLabel } from "../format";
import { RUN_SETUP_NOTE, describeRunSetupTitle } from "../setup-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import { type DialogRequest, isBeingRemoved } from "../store/state";
import { BEING_REMOVED_REASON } from "../done-format";
import type { SubmissionState } from "../store/submission";
import { OperationDialog } from "./OperationDialog";
import { useListedWorktree } from "./listed-worktree";
import { setupCommand } from "./worktree-modes/agent-choice";

export interface RunSetupDialogViewProps {
	/** The worktree as the list has it, or null when it left the list. */
	worktree: Worktree | null;
	/** The registered path the dialog was opened for, kept for when the worktree left the list. */
	path: string;
	/** Timber is removing the worktree, so nothing starts there. */
	removing?: boolean;
	submission: SubmissionState;
	onSubmit: () => void;
	onClose: () => void;
}

/** What Run setup shows for a given state. It holds no state of its own (see `RunSetupDialog` below). */
export function RunSetupDialogView({ worktree, path, removing = false, submission, onSubmit, onClose }: RunSetupDialogViewProps) {
	const label = worktree ? worktreeLabel(worktree) : path;
	return (
		<OperationDialog
			kind="run-setup"
			title={worktree ? describeRunSetupTitle(label) : `${label} is no longer in the list`}
			command={setupCommand(worktree?.path ?? path, null)}
			submission={submission}
			submitLabel="Run setup"
			runningLabel="Starting setup"
			failureTitle="Setup did not start"
			canSubmit={worktree !== null && worktree.pathExists && !removing}
			cancelLabel={worktree ? "Cancel" : "Close"}
			onSubmit={onSubmit}
			onClose={onClose}
		>
			{worktree ? (
				<>
					<p className="dialog-note">{RUN_SETUP_NOTE}</p>
					{!worktree.pathExists && <p className="dialog-note">The worktree's folder is missing, so there is nothing to set up.</p>}
					{removing && <p className="dialog-note">{BEING_REMOVED_REASON}</p>}
				</>
			) : (
				<p className="dialog-note">This worktree left the list while the dialog was open, so there is nothing to set up here. Nothing was run.</p>
			)}
		</OperationDialog>
	);
}

/**
 * Run setup for one worktree, from its menu or the palette: the deliberate
 * way to run its setup scripts again, for example after `timber new
 * --no-setup` in a terminal or after setup failed. It shows the exact
 * `timber open --setup` command, then starts it in
 * a session of its own in the worktree (`startSessionsIn`) and closes. How
 * setup goes shows in that session. No agent starts.
 */
export function RunSetupDialog({ request }: { request: Extract<DialogRequest, { kind: "run-setup" }> }) {
	const store = useStore();
	const state = useAppState();
	const { worktree, path, never } = useListedWorktree(store, state, request);
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());

	if (never) return null;

	const run = () => {
		if (!worktree) return;
		const label = worktreeLabel(worktree);
		void submission.submit(async () => {
			const started = store.startSessionsIn(request.repository, { id: worktree.id, path: worktree.path, branch: worktree.branch }, { setup: true, agent: null });
			return started
				? { ok: true, toast: `Setup started in ${label}` }
				: { ok: false, failure: { command: setupCommand(worktree.path, null), diagnostic: `${label} is no longer in the list, so setup did not start.`, output: null } };
		});
	};

	return (
		<RunSetupDialogView
			worktree={worktree}
			path={path}
			removing={worktree !== null && isBeingRemoved(state, request.repository, worktree.path)}
			submission={submissionState}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		/>
	);
}
