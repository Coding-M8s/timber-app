import type { AgentSetting } from "../../shared/agent";
import { type AgentLocation, lookupOf } from "../../shared/agent-lookup";
import type { IssueTracker } from "../../shared/model";
import type { Workflow } from "../../shared/workflows";
import { DEFAULT_EFFORT, DISPATCH_TEXT, type DispatchRow, type RowChoice, describeFixedEffort, describeFixedModel, describeNotOffered, describeUnlisted, dispatchCommands, dispatchSubmitLabel, fieldOf, openIssuesHeading, tickedRows } from "../../mainview/dispatch-format";
import type { ModelFields } from "../../mainview/dispatch-models";
import { RACE_TEXT } from "../../mainview/race-format";
import { joinNames } from "../../mainview/start-work-format";
import { boardTrackerChoices, boardTrackerOption, describeTruncated } from "../../mainview/issue-board-format";
import { DispatchCrewField, DispatchLimitField, DispatchWorkflowOptions } from "../../mainview/components/DispatchFields";
import { agentOptionLabel } from "../../mainview/components/worktree-modes/agent-choice";
import { ModelField } from "../../mainview/components/worktree-modes/model-field";
import { workflowOfOption } from "../../mainview/components/worktree-modes/workflow-choice";
import { describeWorkflowAgent } from "../../mainview/workflows-panel-format";
import { TICK_FOR_COMMAND, offeredWorkflows, whyNotThere } from "../dispatch-plan";
import { type DispatchForm, type DispatchFormInput, useDispatchForm } from "../use-dispatch";
import { RaceChoice, type Racing } from "./DispatchRace";
import { Quiet } from "./IssuesScreen";
import { FormScroller, ScreenHeader, type Status } from "./parts";

export interface DispatchScreenProps extends Omit<DispatchFormInput, "connected"> {
	status: Status;
	onBack: () => void;
}

/**
 * Dispatch issues from the phone (issue 1094), opened from a repository's Orchestration board: the desktop dialog's
 * issues, notes, and commands, in New worktree's parts. Names are sent, with a digest of what was
 * shown, and the desktop does the work.
 */
export function DispatchScreen({ status, onBack, ...input }: DispatchScreenProps) {
	const form = useDispatchForm({ ...input, connected: status !== "not-connected" });
	const { repository } = input;
	return (
		<main className="screen" data-screen="dispatch">
			<ScreenHeader title="Dispatch issues" detail={repository.name} status={status} disabled={form.running} onBack={onBack} />
			<FormScroller>
				<p className="sheet-note">{DISPATCH_TEXT}</p>
				<TrackerPick form={form} />
				<DispatchCrewField state={form.dispatches} pick={form.crew} disabled={form.running} onPick={form.pickCrew} />
				<OpenIssues form={form} />
				{form.rows.length > 0 && <DispatchLimitField limit={form.limit} disabled={form.running} onLimit={form.setLimit} />}
				<Commands commands={dispatchCommands(repository.path, form.issues, form.racing?.agents)} steps={form.followUps} raced={tickedRows(form.rows).filter(row => row.race !== null).map(row => row.label)} />
				{form.tooLarge !== null && <p className="field-error" role="alert" data-problem="size">{form.tooLarge}</p>}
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

/** An agent the phone offers for a row: its name, its label, marked when it cannot start, and why then. */
export interface AgentChip {
	name: string;
	label: string;
	why: string | null;
}

/** Each saved agent Dispatch offers, one that is not there to start off and saying why. */
export function agentChips(agents: readonly AgentSetting[], locations: readonly AgentLocation[] | null): AgentChip[] {
	return agents.map(agent => ({ name: agent.name, label: agentOptionLabel(agent, locations), why: whyNotThere(agent.name, lookupOf(locations, agent)) }));
}

type RowsForm = Pick<DispatchForm, "found" | "rows" | "tracker" | "workflows" | "agents" | "locations" | "notOffered" | "running" | "change" | "pickWorkflow"> & Partial<Pick<DispatchForm, "racing">>;

/** One row for each issue read. Holds no state. */
export function IssueRows({ form: { found, rows, tracker, workflows, agents, locations, notOffered, running, change, pickWorkflow, racing } }: { form: RowsForm }) {
	const offered = offeredWorkflows(workflows.read);
	const chips = agentChips(agents.filter(({ name }) => !notOffered.some(agent => agent.name === name)), locations);
	return (
		<section aria-labelledby="dispatch-issues">
			<h2 id="dispatch-issues" className="commit-label dispatch-heading">{openIssuesHeading(rows.length)}</h2>
			<ul className="dispatch-issues">
				{rows.map(row => <IssueChoice key={row.key} row={row} workflows={offered.workflows} agents={chips} racing={racing} disabled={running} onChange={next => change(row.key, next)} onWorkflow={workflow => pickWorkflow(row.key, workflow)} />)}
			</ul>
			{describeNotOffered(notOffered).map(line => <p key={line} className="field-hint">{line}</p>)}
			{chips.flatMap(({ name, why }) => why === null ? [] : [<p key={name} className="field-hint" data-unusable={name}>{why}</p>])}
			{found?.truncated === true && tracker !== null && <p className="field-hint">{describeTruncated("open", tracker)}</p>}
			{offered.unread !== null && <p className="field-hint" role="status">Workflows could not be read, so none can be picked. {offered.unread}</p>}
		</section>
	);
}

export interface IssueChoiceProps {
	row: DispatchRow;
	workflows: readonly Workflow[];
	agents: readonly AgentChip[];
	/** Left out, the issue cannot be raced. */
	racing?: Racing | undefined;
	disabled: boolean;
	onChange: (change: Partial<RowChoice>) => void;
	onWorkflow: (workflow: string | null) => void;
}

/** One issue: its tick, key, title, and note, and once ticked, its workflow, agent, model, and effort, or its race. Holds no state. */
export function IssueChoice(props: IssueChoiceProps) {
	const { row, racing, disabled, onChange } = props;
	const alone = row.ticked && row.race === null;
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
			{row.ticked && racing !== undefined && <RaceChoice row={row} racing={racing} disabled={disabled} onChange={onChange} />}
			{alone && <WorkflowPick {...props} />}
			{alone && <AgentPick {...props} />}
			{alone && <ModelPicks {...props} />}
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

/** What a workflow that sets the agent comes to, as a chip beside the saved agents, or null where none sets it. */
function workflowChip({ row: { plan }, disabled, onChange }: IssueChoiceProps) {
	const own = plan.source === "workflow" ? plan : plan.source === "override" ? plan.decided : null;
	if (own === null) return null;
	return (
		<button type="button" className="chip chip-start" data-agent="" aria-pressed={plan.source === "workflow"} disabled={disabled} onClick={() => onChange({ agent: null })}>{own.kind === "command" ? "The workflow's agent" : "None, as the workflow says"}</button>
	);
}

/** The desktop's agents to pick from, on the crew's implementer or the repository's default at first, and the workflow's own where it sets one. */
function AgentPick(props: IssueChoiceProps) {
	const { row: { issue, plan }, workflows, agents, disabled, onChange } = props;
	const own = plan.source === "workflow" && plan.kind === "command" ? workflows.find(({ name }) => name === plan.workflow) : undefined;
	const chosen = plan.source === "workflow" ? null : plan.agent?.name ?? null;
	return (
		<div className="field" role="group" aria-label={fieldOf("Agent", issue.tracker, issue.key)} data-field="agent">
			<div className="commit-label">Agent</div>
			{own !== undefined && <p className="sheet-note" data-note="workflow-agent">{describeWorkflowAgent(own.agent, null)}</p>}
			<div className="chips">
				{workflowChip(props)}
				{agents.map(({ name, label, why }) => <button key={name} type="button" className="chip chip-start" data-agent={name} aria-pressed={name === chosen} disabled={disabled || why !== null} onClick={() => onChange({ agent: name })}>{label}</button>)}
			</div>
		</div>
	);
}

/** The Model and Effort of a row whose agent takes them, or what its command fixes (the desktop dialog's own fields). */
function ModelPicks({ row: { key, issue, model: pick }, disabled, onChange }: IssueChoiceProps) {
	if (pick === null) return null;
	const set = (next: Partial<ModelFields>) => onChange({ fields: { ...pick.fields, ...next } });
	return (
		<div className="dispatch-model" data-model={key}>
			<div className="commit-label">Model</div>
			{pick.fixedModel === null
				? <ModelField value={pick.fields.model} onChange={model => set({ model, effort: "" })} suggestions={pick.suggestions} toolName={pick.name} disabled={disabled} placeholder={pick.placeholder} ariaLabel={fieldOf("Model", issue.tracker, issue.key)} unmatched={describeUnlisted(pick.name)} />
				: <p className="sheet-note" data-note="fixed-model">{describeFixedModel(pick.fixedModel)}</p>}
			{pick.fixedEffort !== null && <p className="sheet-note" data-note="fixed-effort">{describeFixedEffort(pick.fixedEffort)}</p>}
			{pick.levels.length > 0 && (
				<select name="dispatch-effort" className="field-input dispatch-effort" aria-label={fieldOf("Effort", issue.tracker, issue.key)} value={pick.level} disabled={disabled} onChange={event => set({ effort: event.target.value })}>
					{pick.defaultLevel && <option value="">{DEFAULT_EFFORT}</option>}
					{pick.levels.map(level => <option key={level} value={level}>{level}</option>)}
				</select>
			)}
		</div>
	);
}

/** Runs on the desktop: each ticked issue's `timber new` or `timber arena new`, in the order they start, then setup and the agents. */
function Commands({ commands, steps, raced }: { commands: readonly string[]; steps: ReadonlyArray<{ note: string; command: string }>; raced: readonly string[] }) {
	return (
		<>
			<div className="commit-label">Runs on the desktop</div>
			{commands.length === 0 && <p className="sheet-note" data-note="no-command">{TICK_FOR_COMMAND}</p>}
			{commands.map(command => <pre key={command} className="commands" data-commands="new">{command}</pre>)}
			{steps.map(({ note, command }) => (
				<div key={`${note}\n${command}`} className="dispatch-step">
					<p className="sheet-note">{note}</p>
					<pre className="commands" data-commands="then">{command}</pre>
				</div>
			))}
			{raced.length > 0 && <p className="sheet-note" data-note="raced">{RACE_TEXT.then(joinNames(raced))}</p>}
		</>
	);
}
