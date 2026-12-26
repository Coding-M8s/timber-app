import type { KeyboardEvent } from "react";
import type { AgentSetting } from "../../shared/agent";
import type { AgentLocation } from "../../shared/agent-lookup";
import type { AgentSignIn } from "../../shared/agent-sign-in";
import type { NotOffered } from "../../shared/dispatch-offer";
import { issueCreateCommand } from "../../shared/issue-create";
import type { IssueTracker } from "../../shared/model";
import { TASK_TEXT, type TaskDraft, type TaskRow, suggestedTitle, taskIssueRequest } from "../dispatch-task-format";
import { DispatchAgentFields } from "./DispatchAgentFields";

export interface DispatchTasksProps {
	rows: readonly TaskRow[];
	/** The tracker an issue is made in, or null with none. */
	tracker: IssueTracker | null;
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	signIns: readonly AgentSignIn[] | null;
	notOffered: readonly NotOffered[];
	onAdd: () => void;
	onChange: (id: number, change: Partial<TaskDraft>) => void;
	onRemove: (id: number) => void;
	onCreate: (row: TaskRow) => void;
}

/** Enter in a title makes no issue and dispatches nothing: only the buttons do. */
const stayOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
	if (event.key === "Enter") event.preventDefault();
};

/** A quick fix's branch, agent, model, and effort. */
function fixFields(props: DispatchTasksProps, { draft, number, branch, start }: TaskRow) {
	return (
		<div className="dispatch-task-fields">
			<label className="field">
				<span className="field-label">{TASK_TEXT.branch}</span>
				<input className="field-input" aria-label={`${TASK_TEXT.branch} for task ${number}`} value={branch} autoComplete="off" spellCheck={false} onChange={event => props.onChange(draft.id, { branch: event.target.value })} />
			</label>
			<div className="field dispatch-task-agent">
				<span className="field-label">Agent and model</span>
				<DispatchAgentFields
					start={start} label={field => `${field} for task ${number}`} disabled={false}
					agents={props.agents} locations={props.locations} signIns={props.signIns} notOffered={props.notOffered}
					onAgent={agent => props.onChange(draft.id, { agent: agent ?? undefined })} onFields={fields => props.onChange(draft.id, { fields })}
				/>
			</div>
		</div>
	);
}

/** The issue to make first: its title, the command, and the one button that runs it. */
function issueFields({ tracker, onChange, onCreate }: DispatchTasksProps, row: TaskRow) {
	const { draft, number } = row;
	if (tracker === null) return <p className="field-hint">{TASK_TEXT.noTracker}</p>;
	const request = taskIssueRequest(tracker, draft);
	return (
		<>
			<label className="field">
				<span className="field-label">{TASK_TEXT.title}</span>
				<input className="field-input" aria-label={`${TASK_TEXT.title} for task ${number}`} value={draft.title ?? suggestedTitle(draft.text)} autoComplete="off" onKeyDown={stayOnEnter} onChange={event => onChange(draft.id, { title: event.target.value })} />
				<span className="field-hint">{TASK_TEXT.body}</span>
			</label>
			<pre className="dialog-command" aria-label={`Command that ${TASK_TEXT.create} runs`}>{issueCreateCommand(request)}</pre>
			<div>
				<button type="button" className="button" disabled={draft.creating || request.title === ""} onClick={() => onCreate(row)}>{draft.creating ? TASK_TEXT.creating : TASK_TEXT.create}</button>
			</div>
		</>
	);
}

/** One typed task. Its fields stay as they were typed while its issue is made. */
function task(props: DispatchTasksProps, row: TaskRow) {
	const { draft, number, note, problem } = row;
	const kind = (value: TaskDraft["kind"], words: string) => (
		<label className="done-check">
			<input type="radio" name={`dispatch-task-${draft.id}`} checked={draft.kind === value} onChange={() => props.onChange(draft.id, { kind: value, failure: undefined })} />
			<span>{words}</span>
		</label>
	);
	return (
		<li key={draft.id}>
			<fieldset className="dispatch-task" disabled={draft.creating}>
				<label className="field">
					<span className="field-label">{TASK_TEXT.brief}</span>
					<textarea className="field-input" aria-label={`${TASK_TEXT.brief} Task ${number}`} rows={3} value={draft.text} onChange={event => props.onChange(draft.id, { text: event.target.value, failure: undefined })} />
				</label>
				<div className="dispatch-task-kind" role="radiogroup" aria-label={`Issue for task ${number}`}>
					{kind("fix", TASK_TEXT.noIssue)}
					{kind("issue", TASK_TEXT.createFirst)}
					<button type="button" className="text-button" aria-label={`${TASK_TEXT.remove} ${number}`} onClick={() => props.onRemove(draft.id)}>{TASK_TEXT.remove}</button>
				</div>
				{draft.kind === "fix" ? fixFields(props, row) : issueFields(props, row)}
				{note !== "" && <span className="dispatch-note">{note}</span>}
				{row.start.crewNote !== null && <span className="dispatch-note">{row.start.crewNote}</span>}
				{problem !== null && <span className="dispatch-note" role="status">{problem}</span>}
				{draft.failure !== undefined && <span className="dispatch-note dispatch-task-failure" role="alert">{draft.failure}</span>}
			</fieldset>
		</li>
	);
}

/** The typed tasks under the Dispatch dialog's issues (issue 1233), and the button that adds one. */
export function DispatchTasks(props: DispatchTasksProps) {
	return (
		<section className="dispatch-tasks" aria-label="Tasks">
			{props.rows.length > 0 && (
				<>
					<p className="field-hint">{TASK_TEXT.after}</p>
					<ul>{props.rows.map(row => task(props, row))}</ul>
				</>
			)}
			<div><button type="button" className="button quiet" onClick={props.onAdd}>{TASK_TEXT.add}</button></div>
		</section>
	);
}
