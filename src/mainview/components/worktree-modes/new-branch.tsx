import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { type Suggestions, NameField } from "./name-field";
import { createIssueSuggestions, listedHere, suggestionTracker } from "./issue-suggestions";
import type { PreloadedList } from "./issue-preload";
import type { IssueTracker, Repository } from "../../../shared/model";
import { useStore } from "../../store/react";
import type { AppStore } from "../../store/store";
import type { IssueListResult } from "../../../shared/issue-lists";
import type { Submission } from "../../store/submission";
import type { WorktreeDialogMode } from "./mode";
import { type NewBranchModel, type NewBranchState, canCreate, createNewBranchModel, describeStep, reportedLabel, shownCommand } from "./new-branch-model";
import { TrackerField, chosenTracker } from "./tracker-choice";
import { WorkflowField, type WorkflowOptions, chosenWorkflow } from "./workflow-choice";
import { type TagChoice, TagField } from "../TagField";

/**
 * The "New branch" mode drawn from its model (see ./new-branch-model.ts).
 * A plain function, so every state can be rendered in a test.
 *
 * Timber always runs with --no-setup --no-editor --no-agent. The frame
 * (../NewWorktreeDialog.tsx) owns the Agent field, and starts setup and the
 * picked agent itself once this mode reports the worktree it created. Two things in the agreed mock
 * are left out on purpose: the editor checkbox, and a line predicting the
 * branch and folder, which would mean guessing what only Timber knows.
 */
export function newBranchMode(
	model: NewBranchModel,
	state: NewBranchState,
	repository: Repository,
	submission: Pick<Submission, "clearFailure" | "getState">,
	workflows: WorkflowOptions = undefined,
	suggestions: Suggestions | null = null,
	tag: TagChoice | null = null,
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
		command: shownCommand(repository.path, state, workflow, tracker),
		canSubmit: step.kind === "setup" || canCreate(fields),
		...describeStep(step),
		// `timber new` creates the worktree when it works, and "Run setup" finishes one this mode created.
		agentStart: "always",
		// From the form, only Timber's answer says whether there are setup scripts. Once the worktree exists, setup is the command itself.
		setupStart: step.kind === "form" ? "if-skipped" : "never",
		worktree: step.kind === "form" ? null : step.worktree.path,
		outcome: step.kind !== "form",
		workflow: step.kind === "form" ? workflow : step.workflow,
		run: () => model.run(workflow, tracker, tag?.chosen),
		fields: step.kind === "form"
			? (
				<>
					<NameField
						value={fields.name}
						suggestions={suggestions}
						disabled={submission.getState().running}
						onChange={name => edit({ name })}
					/>
					{tag && <TagField tags={tag.tags} chosen={tag.chosen} disabled={submission.getState().running} onPick={tag.onPick} />}
					<TrackerField options={state.trackers} chosen={tracker} disabled={submission.getState().running} onPick={pick => edit({ tracker: pick })} />
					<label className="field">
						<span className="field-label">Start from</span>
						<input
							className="field-input"
							name="base"
							value={fields.base}
							placeholder="Timber's configured base"
							autoComplete="off"
							spellCheck={false}
							onChange={event => edit({ base: event.target.value })}
						/>
						<span className="field-hint">Optional. A branch to start from instead.</span>
					</label>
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
 * step, reads no issues.
 */
export function suggestingTracker(active: boolean, state: Pick<NewBranchState, "step" | "trackers" | "fields">): IssueTracker | null {
	return active && state.step.kind === "form" ? suggestionTracker(state.trackers, state.fields.tracker) : null;
}

/**
 * The read of one list the suggestions preload (`open`, `assigned`, or
 * `my-sprint`), through the store, which keeps it for the next dialog, with
 * only the issues a pick can name here (see `listedHere`). The trackers are read by the time a tracker is known, so
 * this repository's GitHub name is known too.
 */
export function preloadedList(store: Pick<AppStore, "readSuggestionList">, repository: string, model: Pick<NewBranchModel, "getState">) {
	return async (tracker: IssueTracker, list: PreloadedList): Promise<IssueListResult> => {
		return listedHere(await store.readSuggestionList({ repository, list, tracker }), githubRepositoryOf(model));
	};
}

/** The same list as the store kept it, read ahead while the repository was selected, so the dialog opens with it. Undefined when none was kept. */
export function keptList(store: Pick<AppStore, "keptSuggestionList">, repository: string, model: Pick<NewBranchModel, "getState">) {
	return (tracker: IssueTracker, list: PreloadedList): IssueListResult | undefined => {
		const kept = store.keptSuggestionList({ repository, list, tracker });
		return kept && listedHere(kept, githubRepositoryOf(model));
	};
}

function githubRepositoryOf(model: Pick<NewBranchModel, "getState">): string | null {
	const { trackers } = model.getState();
	return trackers?.ok ? trackers.githubRepository : null;
}

/** The mode for creating a worktree on a new branch with `timber new`, in `repository`. `active` is whether it is the mode shown. */
export function useNewBranchMode(repository: Repository, submission: Submission, workflows: WorkflowOptions, active: boolean, tag: TagChoice | null = null): WorktreeDialogMode {
	const store = useStore();
	const [model] = useState(() => createNewBranchModel(store, repository.path));
	const state = useSyncExternalStore(model.subscribe, model.getState, model.getState);
	// Read once when the dialog opens: each read runs Timber and Git, and file watching reads the repository again often.
	useEffect(() => {
		void model.readTrackers();
	}, [model]);
	const [suggestions] = useState(() => createIssueSuggestions({
		search: request => store.searchIssues(request),
		// Read once when a tracker is first wanted and filtered as the Name is typed, as Existing branch lists the branches.
		preload: preloadedList(store, repository.path, model),
		kept: keptList(store, repository.path, model),
		repository: repository.path,
	}));
	const shown = useSyncExternalStore(suggestions.subscribe, suggestions.getState, suggestions.getState);
	const tracker = suggestingTracker(active, state);
	// Typing never waits for this: the field has its new text already, the preloaded matches show at once, and a search's follow when Timber answers.
	// Before the first paint, so a dialog opened with the issues read ahead shows them at once.
	useLayoutEffect(() => {
		suggestions.type(state.fields.name, tracker);
	}, [suggestions, state.fields.name, tracker]);
	useEffect(() => () => suggestions.pause(), [suggestions]);
	return newBranchMode(model, state, repository, submission, workflows, { controller: suggestions, state: shown }, tag);
}
