import { type TagChoice, TagField } from "./TagField";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { SuggestedIssue } from "../../shared/issue-search";
import type { Repository } from "../../shared/model";
import { issueKeyLabel } from "../issue-format";
import { assignOption, branchPrefix, describeQuestion, describeReassign, startWorkChoice } from "../start-work-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import { type DialogRequest, repositoryPick } from "../store/state";
import type { Submission } from "../store/submission";
import { WorktreeDialogFrame } from "./NewWorktreeDialog";
import { createWorktreeDialogController } from "./worktree-modes/dialog-controller";
import type { WorktreeDialogMode } from "./worktree-modes/mode";
import { focusIssueTitle } from "./IssueViews";
import { reportedLabel } from "./worktree-modes/new-branch-model";
import { type StartWorkModel, type StartWorkState, createStartWorkModel, describeStartWorkStep, startWorkCommand } from "./worktree-modes/start-work-model";
import { WorkflowField, type WorkflowOptions, chosenWorkflow } from "./worktree-modes/workflow-choice";
import { blocksCreate } from "../base-read-format";
import { type BaseReading, NO_BASE_READ, StartFromField, useBaseRead } from "./worktree-modes/start-from-field";
import { baseArgument } from "../../shared/rebase-command";

/**
 * The Start work dialog's one mode drawn from its model
 * (./worktree-modes/start-work-model.ts). A plain function, so every state
 * can be rendered in a test.
 */
export function startWorkMode(
	model: StartWorkModel,
	state: StartWorkState,
	repository: Repository,
	issue: SuggestedIssue,
	selector: string,
	submission: Pick<Submission, "clearFailure" | "getState">,
	workflows: WorkflowOptions = undefined,
	tag: TagChoice | null = null,
	base: BaseReading = NO_BASE_READ,
): WorktreeDialogMode {
	const { fields, step, question } = state;
	const running = submission.getState().running;
	const edit = (change: Partial<StartWorkState["fields"]>) => {
		model.edit(change);
		submission.clearFailure();
	};
	// The command and the run take the same workflow, so the footer shows what runs.
	const workflow = chosenWorkflow(workflows, fields.workflow);
	const label = issueKeyLabel(issue.tracker, issue.key);
	const asked = describeQuestion(question, issue.tracker, issue.key);
	const reassign = describeReassign(question, issue.tracker, issue.key);
	const prefix = branchPrefix(issue.tracker, issue.key);
	return {
		label: "Start work",
		command: startWorkCommand(repository.path, selector, state, workflow, base.read),
		canSubmit: step.kind === "setup" || !blocksCreate(base.read, base.pending),
		...describeStartWorkStep(state),
		// `timber new` creates the worktree when it works, and "Run setup" finishes one this mode created.
		agentStart: "always",
		setupStart: step.kind === "form" ? "if-skipped" : "never",
		worktree: step.kind === "form" ? null : step.worktree.path,
		workflow: step.kind === "form" ? workflow : step.workflow,
		run: () => model.run(workflow, tag?.chosen, base.read),
		fields: step.kind === "form"
			? (
				<>
					<div className="start-work-issue">
						<span className="issue-card-key">{label}</span>
						<span className="start-work-title">{issue.title}</span>
						<span className="field-hint">{issue.assignee === null ? "Unassigned" : `Assigned to ${issue.assignee}`} · {issue.status.name}</span>
					</div>
					{asked.length > 0 && (
						<div className="start-work-question" role="status">
							{asked.map(line => <p key={line} className="dialog-note">{line}</p>)}
						</div>
					)}
					{reassign !== null && (
						<>
							<label className="done-check">
								<input
									type="checkbox"
									name="reassign"
									checked={question.reassign}
									disabled={running}
									onChange={event => {
										model.setReassign(event.target.checked);
										submission.clearFailure();
									}}
								/>
								<span>{reassign.label}</span>
							</label>
							<p className="dialog-note">{reassign.hint}</p>
						</>
					)}
					<label className="field">
						<span className="field-label">Branch</span>
						<input
							className="field-input"
							name="branch"
							value={fields.branch}
							placeholder={`Timber's name for ${label}`}
							autoComplete="off"
							spellCheck={false}
							autoFocus
							disabled={running}
							onChange={event => edit({ branch: event.target.value })}
						/>
						<span className="field-hint">Optional. Timber names the branch from the issue's title. A name typed here must start with {prefix}, and the worktree stays linked to {label}.</span>
					</label>
					{tag && <TagField tags={tag.tags} chosen={tag.chosen} disabled={running} onPick={tag.onPick} />}
					<StartFromField repository={repository.path} entry={fields.base} read={base.read} disabled={running} onEntry={entry => edit({ base: entry })} onSynced={base.reread} />
					<WorkflowField options={workflows} chosen={workflow} disabled={running} onPick={pick => edit({ workflow: pick })} />
				</>
			)
			: (
				<div className="dialog-outcome">
					<p className="dialog-outcome-text">
						{reportedLabel(step.worktree)} was created, linked to {label}, and is in the list, but Timber stopped before its setup
						{step.assigned || assignOption(question) === undefined ? "." : `, so ${label} was not assigned to you.`}
					</p>
					<p className="dialog-outcome-text path">{step.worktree.path}</p>
					<p className="dialog-outcome-text">
						Run setup runs every setup script in that worktree
						{step.workflow === null ? "" : `, with the ${step.workflow} workflow`}, in a terminal of its own, and closes this dialog. Nothing is created again.
					</p>
				</div>
			),
	};
}

/**
 * Start work, opened from a card on the issues board: `timber new` for the
 * card's issue, kept as the board had it when the dialog opened. The frame,
 * the Agent field, setup, and the agent that starts afterwards are the New
 * worktree dialog's. Like every dialog, it is shown only while Timber is
 * ready (`Dialogs`).
 */
export function StartWorkDialog({ request, repository }: { request: Extract<DialogRequest, { kind: "start-work" }>; repository: Repository }) {
	const store = useStore();
	const state = useAppState();
	const trackers = state.issueBoards[request.repository]?.trackers;
	const githubRepository = trackers?.ok ? trackers.githubRepository : null;
	const [choice] = useState(() => startWorkChoice(request.issue, githubRepository));
	const selector = choice?.ok ? choice.selector : null;
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	const [controller] = useState(() => createWorktreeDialogController(store, repository.path, submission));
	// Off, "Show the new worktree after Start work" leaves the board open (issue 701).
	const [model] = useState(() => createStartWorkModel(store, repository.path, request.issue, selector ?? "", () => !store.getState().preferences.focusAfterStartWork));
	const { workflows, tag } = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
	const modelState = useSyncExternalStore(model.subscribe, model.getState, model.getState);
	const base = useBaseRead(store, repository.path, baseArgument(modelState.fields.base) ?? "");
	useEffect(() => {
		if (selector === null) store.closeDialog();
		else {
			void controller.readWorkflows();
			void controller.locateAgents();
			controller.readSignIns();
		}
	}, [controller, selector, store]);
	if (selector === null) return null;

	const submit = async (chosen: WorktreeDialogMode) => {
		const stays = !store.getState().preferences.focusAfterStartWork;
		// In the background the board stays, and the keyboard goes to the issue's title, which stays on the card
		// when the board, read again, swaps its Start work for Open worktree. After the dialog has given it back.
		if (await controller.submit(chosen) && stays) setTimeout(() => focusIssueTitle(request.issue.url), 0);
	};
	const mode = startWorkMode(model, modelState, repository, request.issue, selector, submission, workflows, { tags: state.preferences.tags, chosen: tag, onPick: controller.pickTag }, base);
	return (
		<WorktreeDialogFrame
			kind="start-work"
			title={`Start work on ${issueKeyLabel(request.issue.tracker, request.issue.key)} in ${repository.name}`}
			repository={repository}
			modes={[mode]}
			selected={0}
			submission={submissionState}
			agents={state.preferences.agents}
			multiplexers={state.preferences.multiplexers}
			agentLocations={state.agentLocations}
			agentSignIns={state.agentSignIns}
			plan={controller.plan}
			repositoryAgent={repositoryPick(state, repository.path)}
			setupWait={state.setupWaits[repository.path]}
			onSelect={controller.select}
			onPickAgent={controller.pickAgent}
			onEditPrompt={controller.editPrompt}
			onSubmit={chosen => void submit(chosen)}
			onClose={() => store.closeDialog()}
		/>
	);
}
