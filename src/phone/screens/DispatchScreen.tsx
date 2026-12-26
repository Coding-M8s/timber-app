import type { IssueTracker } from "../../shared/model";
import type { Workflow } from "../../shared/workflows";
import { DISPATCH_TEXT, type DispatchRow, type RowChoice, describeNotOffered, dispatchCommands, dispatchSubmitLabel, fieldOf, openIssuesHeading } from "../../mainview/dispatch-format";
import { boardTrackerChoices, boardTrackerOption, describeTruncated } from "../../mainview/issue-board-format";
import { DispatchLimitField, DispatchWorkflowOptions } from "../../mainview/components/DispatchFields";
import { workflowOfOption } from "../../mainview/components/worktree-modes/workflow-choice";
import { describeWorkflowAgent } from "../../mainview/workflows-panel-format";
import { TICK_FOR_COMMAND, offeredWorkflows } from "../dispatch-plan";
import { type DispatchForm, type DispatchFormInput, useDispatchForm } from "../use-dispatch";
import type { RunStep } from "../workflow-plan";
import { Quiet } from "./IssuesScreen";
import { Chevron, ConnectionStatus, FormScroller, type Status } from "./parts";

export interface DispatchScreenProps extends Omit<DispatchFormInput, "connected"> {
	status: Status;
	onBack: () => void;
}

/**
 * Dispatch issues from the phone (issue 1094), opened from a repository's Orchestration board: the desktop dialog's
 * issues, notes, and commands, in New worktree's parts. Only names are sent, and the desktop does the work.
 */
export function DispatchScreen({ status, onBack, ...input }: DispatchScreenProps) {
	const form = useDispatchForm({ ...input, connected: status !== "not-connected" });
	const { repository } = input;
	return (
		<main className="screen" data-screen="dispatch">
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Back" onClick={onBack} disabled={form.running}><Chevron back size={20} /></button>
				<div className="worktree-title">
					<h1>Dispatch issues</h1>
					<span className="row-detail">{repository.name}</span>
				</div>
				<ConnectionStatus status={status} />
			</header>
			<FormScroller>
				<p className="sheet-note">{DISPATCH_TEXT}</p>
				<TrackerPick form={form} />
				<OpenIssues form={form} />
				{form.rows.length > 0 && <DispatchLimitField limit={form.limit} disabled={form.running} onLimit={form.setLimit} />}
				<Commands commands={dispatchCommands(repository.path, form.issues)} steps={form.followUps} />
				{form.refused !== null && <p className="field-error" role="alert" data-problem="dispatch">{form.refused}</p>}
			</FormScroller>
			<div className="form-foot">
				<button type="button" className="button-second" data-action="cancel" disabled={form.running} onClick={onBack}>Cancel</button>
				<button type="button" className="button-main" data-action="dispatch" disabled={!form.ready} onClick={form.submit}>{form.running ? "Dispatching\u2026" : dispatchSubmitLabel(form.issues.length)}</button>
			</div>
		</main>
	);
}

/** Tracker, only with two or more set up. */
function TrackerPick({ form: { board: { trackers }, tracker, running, pickTracker } }: { form: DispatchForm }) {
	const choices = boardTrackerChoices(trackers);
	if (choices.length === 0 || tracker === null) return null;
	return (
		<label className="field">
			<span className="field-label">Tracker</span>
			<select id="dispatch-tracker" className="field-input" value={tracker} disabled={running} onChange={event => pickTracker(event.target.value as IssueTracker)}>
				{choices.map(one => <option key={one} value={one}>{boardTrackerOption(trackers, one)}</option>)}
			</select>
		</label>
	);
}

/** The open issues, or, in the issues board's words, why there are none to show. */
function OpenIssues({ form }: { form: DispatchForm }) {
	const { body } = form;
	if (body.kind === "loading") return <p className="sheet-note" role="status">Reading the open issues.</p>;
	if (body.kind !== "quiet") return <IssueRows form={form} />;
	return (
		<>
			<Quiet body={body} />
			<button type="button" className="button-second" data-action="refresh" onClick={form.refresh}>Refresh</button>
		</>
	);
}

/** One row for each issue read. Holds no state. */
export function IssueRows({ form: { found, rows, tracker, workflows, agents, notOffered, implementer, implementerBarred, running, change, pickWorkflow } }: { form: Pick<DispatchForm, "found" | "rows" | "tracker" | "workflows" | "agents" | "notOffered" | "implementer" | "implementerBarred" | "running" | "change" | "pickWorkflow"> }) {
	const offered = offeredWorkflows(workflows.read);
	const startable = agents.agents.filter(name => !notOffered.some(agent => agent.name === name));
	return (
		<section aria-labelledby="dispatch-issues">
			<h2 id="dispatch-issues" className="commit-label dispatch-heading">{openIssuesHeading(rows.length)}</h2>
			<ul className="dispatch-issues">
				{rows.map(row => <IssueChoice key={row.key} row={row} workflows={offered.workflows} agents={startable} implementer={implementer} implementerBarred={implementerBarred} disabled={running} onChange={next => change(row.key, next)} onWorkflow={workflow => pickWorkflow(row.key, workflow)} />)}
			</ul>
			{describeNotOffered(notOffered).map(line => <p key={line} className="field-hint">{line}</p>)}
			{found?.truncated === true && tracker !== null && <p className="field-hint">{describeTruncated("open", tracker)}</p>}
			{offered.unread !== null && <p className="field-hint" role="status">Workflows could not be read, so none can be picked. {offered.unread}</p>}
		</section>
	);
}

export interface IssueChoiceProps {
	row: DispatchRow;
	workflows: readonly Workflow[];
	/** The agents the desktop offers, by name. */
	agents: readonly string[];
	/** The implementer of the repository's crew (issue 1231), by name. */
	implementer?: string | undefined;
	/** Whether its provider's rules keep that implementer out of the role. */
	implementerBarred?: boolean;
	disabled: boolean;
	onChange: (change: Partial<RowChoice>) => void;
	onWorkflow: (workflow: string | null) => void;
}

/** One issue: its tick, key, title, and note, and once ticked, its workflow and its agent. Holds no state. */
export function IssueChoice(props: IssueChoiceProps) {
	const { row, disabled, onChange } = props;
	return (
		<li className="dispatch-issue" data-dispatch-issue={row.key}>
			<label className="dispatch-tick">
				<input type="checkbox" checked={row.ticked} disabled={disabled || !row.open} onChange={event => onChange({ ticked: event.target.checked })} />
				<span className="dispatch-text">
					<span><span className="dispatch-key">{row.label}</span> {row.issue.title}</span>
					<span className="field-hint" data-dispatch-note="true">{row.note}</span>
					{row.crewNote !== null && <span className="field-hint" data-dispatch-crew="true">{row.crewNote}</span>}
				</span>
			</label>
			{row.ticked && <WorkflowPick {...props} />}
			{row.ticked && <AgentPick {...props} />}
			{row.problem !== null && <p className="field-error" role="status" data-problem="agent">{row.problem}</p>}
		</li>
	);
}

function WorkflowPick({ row: { issue, workflow }, workflows, disabled, onWorkflow }: IssueChoiceProps) {
	if (workflows.length === 0) return null;
	return (
		<label className="field">
			<span className="field-label">Workflow</span>
			<select name="dispatch-workflow" className="field-input" aria-label={fieldOf("Workflow", issue.tracker, issue.key)} value={workflow ?? ""} disabled={disabled} onChange={event => onWorkflow(workflowOfOption(event.target.value))}>
				<DispatchWorkflowOptions workflows={workflows} />
			</select>
		</label>
	);
}

const WORKFLOWS_AGENT = "The workflow's agent";

/**
 * Over a workflow's own agent the desktop takes the crew's agents alone: the
 * label rule's for this issue (issue 1240) and the implementer. Those and the
 * workflow's own are what there is to pick. Null where any agent can be.
 */
function crewPick({ row: { plan, problem, ruleAgent }, agents, implementer, implementerBarred, disabled, onChange }: IssueChoiceProps) {
	const overWorkflow = plan.source !== "pick" && (plan.source === "workflow" ? plan.kind : plan.decided.kind) === "command";
	// The one an untouched row starts.
	const first = ruleAgent ?? implementer;
	if (first === undefined || !overWorkflow) return null;
	// A barred implementer is offered only while the row starts on it, to say why.
	const names = new Set([first, ...implementer === undefined || implementerBarred ? [] : [implementer]]);
	const chosen = plan.source === "override" ? plan.agent?.name : undefined;
	const chip = (name: string, pressed: boolean, agent: string | null | undefined) => (
		<button key={name} type="button" className="chip chip-start" data-agent={name} aria-pressed={pressed} disabled={disabled} onClick={() => onChange({ agent })}>{name}</button>
	);
	return (
		<div className="chips">
			{[...names].filter(name => agents.includes(name)).map(name => chip(name, name === chosen, name === first ? undefined : name))}
			{chip(WORKFLOWS_AGENT, plan.source === "workflow" && problem === null, null)}
		</div>
	);
}

/** The workflow's own agent by name, or the desktop's agents to pick from, on the crew's agent or the repository's default at first. */
function AgentPick(props: IssueChoiceProps) {
	const { row: { issue, plan }, workflows, agents, disabled, onChange } = props;
	const own = plan.source === "workflow" && plan.kind === "command" ? workflows.find(({ name }) => name === plan.workflow) : undefined;
	const chosen = plan.source === "workflow" ? null : plan.agent?.name ?? null;
	const crew = crewPick(props);
	return (
		<div className="field" role="group" aria-label={fieldOf("Agent", issue.tracker, issue.key)} data-field="agent">
			<div className="commit-label">Agent</div>
			{own !== undefined && <p className="sheet-note" data-note="workflow-agent">{describeWorkflowAgent(own.agent, null)}</p>}
			{crew ?? (own === undefined && <div className="chips">{agents.map(name => <button key={name} type="button" className="chip chip-start" data-agent={name} aria-pressed={name === chosen} disabled={disabled} onClick={() => onChange({ agent: name })}>{name}</button>)}</div>)}
		</div>
	);
}

/** Runs on the desktop: each ticked issue's `timber new`, in the order they start, then setup and the agents. */
function Commands({ commands, steps }: { commands: readonly string[]; steps: readonly RunStep[] }) {
	return (
		<>
			<div className="commit-label">Runs on the desktop</div>
			{commands.length === 0 && <p className="sheet-note" data-note="no-command">{TICK_FOR_COMMAND}</p>}
			{commands.map(command => <pre key={command} className="commands" data-commands="new">{command}</pre>)}
			{steps.map(({ note, command }) => (
				<div key={`${note}\n${command}`} className="dispatch-step">
					<p className="sheet-note">{note}</p>
					{command !== null && <pre className="commands">{command}</pre>}
				</div>
			))}
		</>
	);
}
