import { reportedLabel } from "../../format";
import { type TagChoice, TagField } from "../TagField";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Repository } from "../../../shared/model";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../../../shared/timber-result";
import { openWorktreeArguments } from "../../../shared/worktree-commands";
import { useStore } from "../../store/react";
import type { Submission } from "../../store/submission";
import { BranchField } from "../BranchField";
import { type ExistingBranchForm, type ExistingBranchFormState, canOpen, createExistingBranchForm, openRequest } from "./existing-branch-form";
import type { WorktreeDialogMode } from "./mode";
import { WorkflowField, type WorkflowOptions, chosenWorkflow } from "./workflow-choice";

/** What whoever opened the dialog says about the text it filled in. */
export interface StartNote {
	selector: string;
	text: string;
}

/** The note, while the field still holds the text it is about. */
function NoteAboutStart({ note, selector }: { note: StartNote | null; selector: string }) {
	return note === null || note.selector !== selector ? null : <p className="dialog-note" role="status">{note.text}</p>;
}

/**
 * The "Existing branch" mode as the dialog shows it, for one state of its
 * form. `repository` is the path of the primary checkout, and `running` is
 * true while the dialog's command runs.
 */
export function existingBranchMode(
	form: ExistingBranchForm,
	state: ExistingBranchFormState,
	repository: string,
	running: boolean,
	workflows: WorkflowOptions = undefined,
	tag: TagChoice | null = null,
	/** Said under the field, or null. */
	note: StartNote | null = null,
): WorktreeDialogMode {
	const { selector, branches, kept } = state;
	// The command and the run take the same workflow, so the footer shows what runs.
	// A kept worktree passes the workflow of the run that failed, as New branch does, also to the setup it owes when that run created it.
	const workflow = kept ? kept.workflow : chosenWorkflow(workflows, state.workflow);

	const fields = (
		<>
			<BranchField label="Branch, ticket, or worktree path" value={selector} branches={branches} disabled={running} autoFocus={false} onChange={form.setSelector} />
			<NoteAboutStart note={note} selector={selector} />
			{/* A kept worktree is there already, and Timber refuses a base for it, so the field goes while the fields name it. */}
			{!kept && (
				<label className="field">
					<span className="field-label">Base</span>
					<input
						className="field-input"
						name="base"
						value={state.base}
						placeholder="Timber's configured base"
						autoComplete="off"
						spellCheck={false}
						disabled={running}
						onChange={event => form.setBase(event.target.value)}
					/>
					<span className="field-hint">Optional. Saved only for a worktree this creates: Timber refuses a base for one that is already there.</span>
				</label>
			)}
			{/* Only a worktree this run creates takes it: one that is there already keeps its own. */}
			{tag && <TagField tags={tag.tags} chosen={tag.chosen} disabled={running} onPick={tag.onPick} />}
			<WorkflowField options={workflows} chosen={workflow} disabled={running} onPick={form.setWorkflow} />
			{kept && (
				<p className="dialog-note" role="status">
					{reportedLabel(kept.worktree)} has its worktree, and it is selected in the list. Nothing needs to be created again.{" "}
					{kept.created
						? "The fields now name that worktree: once the cause is fixed, submit to open it and run its setup in a terminal, or close this dialog."
						: "The fields now name that worktree: once the cause is fixed, submit to open it, or close this dialog. It was already there, so its setup does not run again."}
				</p>
			)}
		</>
	);

	return {
		label: "Existing branch",
		fields,
		// Worded from the same request that `run` sends, so the command shown is the command that runs.
		command: describeTimberCommand(openWorktreeArguments(openRequest(repository, state, workflow), RESULT_FILE_PLACEHOLDER)),
		canSubmit: canOpen(state),
		submitLabel: "Open worktree",
		submitLabels: ["Open worktree"],
		runningLabel: "Opening the worktree",
		failureTitle: kept
			? kept.created ? "The worktree was created, but Timber stopped before setup" : "The worktree was opened, but Timber did not finish"
			: "Could not open the worktree",
		// Only Timber knows whether the text names a worktree that is already there. One kept from a failed run is known.
		agentStart: kept ? (kept.created ? "always" : "never") : "if-created",
		// Only a worktree this dialog creates gets setup: one that was already there is set up (`setupOwed`).
		setupStart: kept ? (kept.created ? "always" : "never") : "if-created",
		worktree: kept?.worktree.path ?? null,
		workflow,
		run: () => form.run(workflow, tag?.chosen),
	};
}

/**
 * "Existing branch": `timber open`. The person types a branch, a ticket key,
 * or a worktree path, or picks a branch from the list. The text goes to
 * Timber without the spaces around it and otherwise as given, and Timber
 * alone decides what it means.
 */
export function useExistingBranchMode(repository: Repository, submission: Submission, workflows: WorkflowOptions, tag: TagChoice | null = null, selector = "", workflow: string | null = null, note: string | null = null): WorktreeDialogMode {
	const store = useStore();
	const [form] = useState(() => createExistingBranchForm(store, repository.path, submission, selector, workflow));
	const state = useSyncExternalStore(form.subscribe, form.getState, form.getState);
	// Read when the dialog opens, and again whenever the repository was read again: the other mode may have made a branch.
	useEffect(() => {
		void form.readBranches();
	}, [form, repository]);
	return existingBranchMode(form, state, repository.path, submission.getState().running, workflows, tag, note === null ? null : { selector, text: note });
}
