import { useEffect, useState } from "react";
import { issueCreateCommand } from "../../shared/issue-create";
import { type Sprint, isSprintList } from "../../shared/issue-lists";
import type { IssueTracker, Repository } from "../../shared/model";
import { UNASSIGNED_LABEL } from "../issue-assign-format";
import { NO_MILESTONE_LABEL, NO_PRIORITY } from "../issue-fields-format";
import { TRACKER_NAMES } from "../issue-format";
import { type NewIssueBoard, type NewIssueFields, describeNewIssue, describeNewIssueFailure, newIssueChoices, newIssueFields, newIssueRequest, labelBoxes, withTypedLabel } from "../new-issue-format";
import { type BoardView, type IssueBoard, boardKey, boardView, emptyBoard } from "../store/issue-board";
import { useAppState, useStore, useSubmission } from "../store/react";
import type { AppState, DialogRequest } from "../store/state";
import type { SubmissionOutcome } from "../store/submission";
import { OperationDialog } from "./OperationDialog";

/** The current sprint as the board read it: from the sprint list shown, else from the last sprint read. */
function sprintOf(board: IssueBoard, view: BoardView, tracker: IssueTracker): Sprint | null {
	const shown = view.good?.result.outcome === "found" ? view.good.result : null;
	if (shown !== null && view.list !== null && isSprintList(view.list)) return shown.sprint;
	const read = board.good[boardKey(tracker, "sprint")];
	return read?.result.outcome === "found" ? read.result.sprint : null;
}

/**
 * What the board knows of `tracker` for New issue: who can be assigned, the
 * open milestones, the issues of the list shown, and the current sprint;
 * and whether the board shows only the person's issues, or only the
 * sprint's. A board showing another tracker gives no list, sprint, or
 * toggles.
 */
export function newIssueBoardOf(state: AppState, repository: string, tracker: IssueTracker): NewIssueBoard & { assignedToMe: boolean; inSprint: boolean } {
	const board = state.issueBoards[repository] ?? emptyBoard();
	const { layout } = state;
	const view = boardView(board, layout.issueLists[repository], layout.issueFilters[repository], layout.savedIssueFilters[repository], layout.issueMilestones[repository]);
	const here = view.tracker === tracker;
	const list = here ? view.list : null;
	const found = here && view.good?.result.outcome === "found" ? view.good.result : null;
	return {
		tracker,
		sprint: here ? sprintOf(board, view, tracker) : null,
		people: board.people[tracker],
		milestones: board.milestones[tracker],
		seen: found?.issues ?? [],
		sprintShown: here && !view.hidden.includes("sprint"),
		assignedToMe: list === "assigned" || list === "my-sprint",
		inSprint: list !== null && isSprintList(list),
	};
}

/** One select of the dialog: its label, choices after the empty one, and the line under it. */
function PartSelect({ name, label, empty, value, choices, note, onPick }: {
	name: string;
	label: string;
	empty: string;
	value: string;
	choices: readonly { value: string; name: string }[];
	note: string | null;
	onPick: (value: string) => void;
}) {
	return (
		<label className="field">
			<span className="field-label">{label}</span>
			<select className="field-input" name={name} value={value} onChange={event => onPick(event.target.value)}>
				<option value="">{empty}</option>
				{choices.map(choice => <option key={choice.value} value={choice.value}>{choice.name}</option>)}
			</select>
			{note !== null && note !== "" && <span className="field-hint">{note}</span>}
		</label>
	);
}

/**
 * New issue, opened from the issues board: a title, a description, and the
 * parts Timber sets once the issue exists (assignee, labels, priority,
 * sprint, milestone), offered from what the board read. The `timber
 * __app-issue-create` command shows before it runs. Once the issue is made
 * the dialog closes, a toast names it and anything Timber did not set, and
 * the board reads its lists again. Like every dialog, it is shown only while
 * Timber is ready (`Dialogs`).
 */
export function NewIssueDialog({ request, repository }: { request: Extract<DialogRequest, { kind: "new-issue" }>; repository: Repository }) {
	const store = useStore();
	const state = useAppState();
	const { tracker } = request;
	const board = newIssueBoardOf(state, request.repository, tracker);
	const choices = newIssueChoices(board);
	const [fields, setFields] = useState<NewIssueFields>(() => newIssueFields({ assignedToMe: board.assignedToMe, inSprint: board.inSprint && choices.sprint !== null }));
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	useEffect(() => {
		void store.readIssuePeople(request.repository, tracker);
	}, [store, request.repository, tracker]);

	const issue = newIssueRequest(tracker, fields);
	const command = issueCreateCommand(issue);
	const version = state.timber?.known && state.timber.status.state === "ready" ? state.timber.status.version : null;
	const edit = (change: Partial<NewIssueFields>) => {
		setFields(now => ({ ...now, ...change }));
		submission.clearFailure();
	};
	const run = () => {
		if (issue.title === "") return;
		void submission.submit(async (): Promise<SubmissionOutcome> => {
			const result = await store.createBoardIssue(request.repository, issue);
			if (result.outcome !== "created") return { ok: false, failure: { command, diagnostic: describeNewIssueFailure(result, version), output: null } };
			const said = describeNewIssue(result, tracker, issue);
			return { ok: true, toast: said.text, problem: said.problem };
		});
	};
	const [typedLabel, setTypedLabel] = useState("");
	const labels = labelBoxes(choices.labels, fields.labels);
	const addTyped = () => {
		edit({ labels: withTypedLabel(fields.labels, typedLabel, choices.labels) });
		setTypedLabel("");
	};
		const toggleLabel = (label: string, on: boolean) => edit({ labels: on ? [...fields.labels, label] : fields.labels.filter(one => one !== label) });

	return (
		<OperationDialog
			kind="new-issue"
			title={`New ${TRACKER_NAMES[tracker]} issue in ${repository.name}`}
			command={command}
			commandLabel="Timber command"
			submission={submissionState}
			submitLabel="Create issue"
			runningLabel="Creating the issue"
			failureTitle="Could not create the issue"
			canSubmit={issue.title !== ""}
			className="new-issue-dialog"
			onSubmit={run}
			onClose={() => store.closeDialog()}
		>
			<label className="field">
				<span className="field-label">Title</span>
				<input className="field-input" name="title" value={fields.title} autoComplete="off" autoFocus onChange={event => edit({ title: event.target.value })} />
			</label>
			<label className="field">
				<span className="field-label">Description</span>
				<textarea className="field-input new-issue-body" name="body" rows={5} value={fields.body} onChange={event => edit({ body: event.target.value })} />
				<span className="field-hint">Optional. Markdown.</span>
			</label>
			<div className="new-issue-parts">
				<PartSelect name="assignee" label="Assignee" empty={UNASSIGNED_LABEL} value={fields.assignee} choices={choices.assignees} note={choices.assigneeNote} onPick={assignee => edit({ assignee })} />
				<PartSelect name="priority" label="Priority" empty={NO_PRIORITY} value={fields.priority} choices={choices.priorities} note={choices.priorityNote} onPick={priority => edit({ priority })} />
				<PartSelect name="milestone" label="Milestone" empty={NO_MILESTONE_LABEL} value={fields.milestone} choices={choices.milestones} note={choices.milestoneNote} onPick={milestone => edit({ milestone })} />
				{(choices.sprint !== null || choices.sprintNote !== null) && (
					<div className="field">
						<span className="field-label">Sprint</span>
						{choices.sprint !== null && (
							<label className="done-check">
								<input type="checkbox" name="sprint" checked={fields.sprint} onChange={event => edit({ sprint: event.target.checked })} />
								<span>Put it in {choices.sprint.name}</span>
							</label>
						)}
						{choices.sprintNote !== null && <span className="field-hint">{choices.sprintNote}</span>}
					</div>
				)}
			</div>
			<fieldset className="field new-issue-labels">
				<legend className="field-label">Labels</legend>
				{labels.length > 0 && (
					<div className="new-issue-label-list">
						{labels.map(label => (
							<label key={label} className="done-check">
								<input type="checkbox" name="label" value={label} checked={fields.labels.includes(label)} onChange={event => toggleLabel(label, event.target.checked)} />
								<span>{label}</span>
							</label>
						))}
					</div>
				)}
				<div className="new-issue-label-add">
					<input
						className="field-input"
						name="new-label"
						aria-label="Another label"
						placeholder="Type a label"
						value={typedLabel}
						autoComplete="off"
						spellCheck={false}
						onChange={event => setTypedLabel(event.target.value)}
						onKeyDown={event => {
							// Enter adds the label here, and does not create the issue.
							if (event.key !== "Enter") return;
							event.preventDefault();
							addTyped();
						}}
					/>
					<button type="button" className="button quiet" disabled={typedLabel.trim() === ""} onClick={addTyped}>Add</button>
				</div>
				<span className="field-hint">{choices.labelNote}</span>
			</fieldset>
		</OperationDialog>
	);
}
