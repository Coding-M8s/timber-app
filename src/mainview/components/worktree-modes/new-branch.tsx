import { reportedLabel } from "../../format";
import { useEffect, useState, useSyncExternalStore } from "react";
import { type Suggestions, NameField } from "./name-field";
import { linkedSuggestionTracker, pickOf, pickedBranch } from "./issue-link";
import { suggestionTracker } from "./issue-suggestions";
import { useNameSuggestions } from "./name-suggestions";
import type { IssueTracker, Repository } from "../../../shared/model";
import { useStore } from "../../store/react";
import type { Submission } from "../../store/submission";
import type { WorktreeDialogMode } from "./mode";
import { type NewBranchModel, type NewBranchState, canCreate, createNewBranchModel, describeStep, shownCommand } from "./new-branch-model";
import { TrackerField, chosenTracker } from "./tracker-choice";
import { WorkflowField, type WorkflowOptions, chosenWorkflow } from "./workflow-choice";
import { type TagChoice, TagField } from "../TagField";
import { blocksCreate } from "../../base-read-format";
import { type BaseReading, NO_BASE_READ, StartFromField, useBaseRead } from "./start-from-field";
import { baseArgument } from "../../../shared/rebase-command";


/**
 * The "New branch" mode drawn from its model (see ./new-branch-model.ts).
 * A plain function, so every state can be rendered in a test.
 *
 * Timber always runs with --no-setup --no-editor --no-agent. The frame
 * (../NewWorktreeDialog.tsx) owns the Agent field, and starts setup and the
 * picked agent itself once this mode reports the worktree it created. Two things in the agreed mock
 * are left out on purpose: the editor checkbox, and a line predicting the
 * branch and folder, which would mean guessing what only Timber knows. A
 * picked issue's branch name is Timber's own (`generatedBranch`).
 */
export function newBranchMode(
	model: NewBranchModel,
	state: NewBranchState,
	repository: Repository,
	submission: Pick<Submission, "clearFailure" | "getState">,
	workflows: WorkflowOptions = undefined,
	suggestions: Suggestions | null = null,
	tag: TagChoice | null = null,
	base: BaseReading = NO_BASE_READ,
): WorktreeDialogMode {
	const { fields, step } = state;
	const edit = (change: Partial<NewBranchState["fields"]>) => {
		model.edit(change);
		submission.clearFailure();
	};
	// The command and the run take the same workflow, so the footer shows what runs.
	const workflow = chosenWorkflow(workflows, fields.workflow);
	// So does the tracker: the footer shows the name with the prefix the run passes.
	const tracker = chosenTracker(state.trackers, fields.tracker);
	return {
		label: "New branch",
		command: shownCommand(repository.path, state, workflow, tracker, base.read),
		canSubmit: step.kind === "setup" || (canCreate(fields) && !blocksCreate(base.read, base.pending)),
		...describeStep(step),
		// `timber new` creates the worktree when it works, and "Run setup" finishes one this mode created.
		agentStart: "always",
		// From the form, only Timber's answer says whether there are setup scripts. Once the worktree exists, setup is the command itself.
		setupStart: step.kind === "form" ? "if-skipped" : "never",
		worktree: step.kind === "form" ? null : step.worktree.path,
		outcome: step.kind !== "form",
		workflow: step.kind === "form" ? workflow : step.workflow,
		run: () => model.run(workflow, tracker, tag?.chosen, base.read),
		fields: step.kind === "form"
			? (
				<>
					<NameField
						value={fields.name}
						suggestions={suggestions}
						disabled={submission.getState().running}
						onChange={name => edit({ name })}
						onPick={(_name, issue) => edit(pickOf(issue))}
						link={fields.link}
						onUnlink={() => edit({ link: null })}
					/>
					{tag && <TagField tags={tag.tags} chosen={tag.chosen} disabled={submission.getState().running} onPick={tag.onPick} />}
					<TrackerField options={state.trackers} chosen={tracker} disabled={submission.getState().running} onPick={pick => edit({ tracker: pick })} />
					<StartFromField
						repository={repository.path}
						entry={fields.base}
						read={base.read}
						disabled={submission.getState().running}
						onEntry={entry => edit({ base: entry })}
						onSynced={base.reread}
					/>
					<WorkflowField options={workflows} chosen={workflow} disabled={submission.getState().running} onPick={pick => edit({ workflow: pick })} />
				</>
			)
			: (
				<div className="dialog-outcome">
					<p className="dialog-outcome-text">
						{reportedLabel(step.worktree)} was created and is in the list, but Timber stopped before its setup.
					</p>
					<p className="dialog-outcome-text path">{step.worktree.path}</p>
					<p className="dialog-outcome-text">
						Run setup runs every setup script in that worktree
						{step.workflow === null ? "" : `, with the ${step.workflow} workflow`}, in a terminal of its own, and closes this dialog. Nothing is created again.
					</p>
					<button
						type="button"
						className="text-button"
						onClick={() => {
							model.backToForm();
							submission.clearFailure();
						}}
					>
						Back to the form
					</button>
				</div>
			),
	};
}

/**
 * The tracker issue suggestions come from, or null for none: only while the
 * mode shows its form, so a dialog opened on another mode, or at its setup
 * step, reads no issues, and not while a linked name is edited.
 */
export function suggestingTracker(active: boolean, state: Pick<NewBranchState, "step" | "trackers" | "fields">): IssueTracker | null {
	if (!active || state.step.kind !== "form") return null;
	const { name, link, tracker } = state.fields;
	return linkedSuggestionTracker(name, link, suggestionTracker(state.trackers, tracker));
}

/** The mode for creating a worktree on a new branch with `timber new`, in `repository`. `active` is whether it is the mode shown. */
export function useNewBranchMode(repository: Repository, submission: Submission, workflows: WorkflowOptions, active: boolean, tag: TagChoice | null = null, workflow: string | null = null): WorktreeDialogMode {
	const store = useStore();
	const [model] = useState(() => createNewBranchModel(store, repository.path, workflow));
	const state = useSyncExternalStore(model.subscribe, model.getState, model.getState);
	// Read once when the dialog opens: each read runs Timber and Git, and file watching reads the repository again often.
	useEffect(() => {
		void model.readTrackers();
	}, [model]);
	const suggestions = useNameSuggestions(store, repository.path, model, state.fields.name, suggestingTracker(active, state), pickedBranch);
	const base = useBaseRead(store, repository.path, baseArgument(state.fields.base) ?? "");
	return newBranchMode(model, state, repository, submission, workflows, suggestions, tag, base);
}
