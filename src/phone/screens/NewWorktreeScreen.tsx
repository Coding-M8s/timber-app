import { useEffect, useRef, useState } from "react";
import type { SuggestedIssue } from "../../shared/issue-search";
import type { Repository } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { type Tag, WORK_TAG_ID, tagColorVariable } from "../../shared/worktree-tags";
import { ModeSwitch } from "../../mainview/components/worktree-modes/ModeSwitch";
import { NameField } from "../../mainview/components/worktree-modes/name-field";
import { WorkflowField } from "../../mainview/components/worktree-modes/workflow-choice";
import { describeWorkflowAgent } from "../../mainview/workflows-panel-format";
import { TrackerField } from "../../mainview/components/worktree-modes/tracker-choice";
import { type WorkflowStart, workflowStart } from "../../mainview/workflow-start-format";
import { type NewWorktreeInput, type NewWorktreeProgress, type NewWorktreeRun, type StartChoice, SETUP_NOTE, defaultStart, keptStart, runNewWorktree, setupCommandFor, startChoices, startKey, startLabel, startNote } from "../action-plan";
import { useAgents } from "../use-agents";
import { START_MODES, type StartFrom } from "../start-from";
import { createLabel, newWorktreeInput, targetCommand, targetOf } from "../start-target";
import { type StartFromSources, useStartFrom } from "../use-start-from";
import { useWorkflows } from "../use-workflows";
import { type PickedWorkflow, pickProblem, pickedWorkflow, workflowOptions } from "../workflow-plan";
import { BranchPicker } from "./BranchPicker";
import { FormScroller, ScreenHeader, type Status } from "./parts";
import { WorkflowsProblem } from "./WorkflowsPanel";

export interface NewWorktreeScreenProps {
	engine: PhoneEngine;
	repository: Repository;
	/** The workflow picked when the screen opens, as from a row of the Workflows view (issue 918). None without it. */
	workflow?: string | undefined;
	tags: readonly Tag[];
	status: Status;
	/** The Name to start with: an issue's selector, from Start work on the issues screen (issue 919). */
	startName?: string | undefined;
	/** What Start from holds at first: the branch of the worktree the screen was opened from (issue 820). Left out for Timber's configured base. */
	startBase?: string | undefined;
	onBack: () => void;
	/** The worktree is made (or may be): read the repository again. */
	onChanged: () => void;
	/** Everything ended well: back to Workspace, with what did not start and any agent still waiting for setup. */
	onDone: (run: NewWorktreeRun) => void;
}

const PROGRESS: Record<NewWorktreeProgress, string> = {
	creating: "Creating…",
	tagging: "Setting the tag…",
	setup: "Starting setup…",
	starting: "Starting…",
};

/**
 * The start the person chose, kept while the agents allow it, and otherwise the default; with every choice to show.
 * A workflow that sets an agent or turns it off decides, and then there is no choice (`choices` is null). With one that
 * sets none, the default is the agent its row names: the repository's default agent, or none.
 */
function useStartChoice(agents: readonly string[], picked: PickedWorkflow | null): { start: StartChoice | WorkflowStart; choices: StartChoice[] | null; choose: (choice: StartChoice) => void } {
	const [chosen, choose] = useState<StartChoice | null>(null);
	const own = picked === null ? defaultStart(agents) : workflowStart(picked.workflow, picked.fallback);
	if (picked !== null && picked.workflow.agent.kind !== "not-set") return { start: own, choices: null, choose };
	return { start: keptStart(chosen, agents) ?? own, choices: startChoices(agents), choose };
}

/**
 * The Workflow field's pick, from `initial` on, and the list it is picked from: undefined while it is read. `ready` is
 * false while a pick is made and the list is not there or does not have it, so no worktree is made without the workflow
 * the person picked; `problem` says why.
 */
function useWorkflowPick(engine: PhoneEngine, repository: string, initial: string | undefined) {
	const [pick, setPick] = useState<string | null>(initial ?? null);
	const { read, refresh } = useWorkflows(engine, repository, true, 0);
	const options = workflowOptions(read);
	const picked = pickedWorkflow(read.result, pick);
	return { options, picked, workflow: pick ?? undefined, ready: pick === null || picked !== null, problem: pickProblem(options, pick), refresh, setPick };
}

/** Create worktree: the step it is on while it runs, and how it ended when it stopped. Done goes on, with the notes. */
function useCreate(engine: PhoneEngine, from: StartFrom, input: NewWorktreeInput, onChanged: () => void, onDone: (run: NewWorktreeRun) => void) {
	const [step, setStep] = useState<NewWorktreeProgress | null>(null);
	const [ended, setEnded] = useState<{ from: StartFrom; run: NewWorktreeRun } | null>(null);
	const create = async () => {
		setEnded(null);
		setStep("creating");
		const run = await runNewWorktree(engine, input, setStep);
		setStep(null);
		if (run.changed) onChanged();
		if (run.problem === null) return onDone(run);
		setEnded({ from, run });
	};
	// How a run ended is said only with the mode it started in, never under another mode's field.
	return { step, ended: ended?.from === from ? ended.run : null, create };
}

/** The Name's words on the phone: the desktop's, without its list of issue forms, which the list under the field shows. */
const NAME_HINT = "A branch name, a sentence, or an issue.";

/** Put the phone's keyboard away when it is in `box`. A field elsewhere keeps it. */
function dropKeyboard(box: HTMLElement | null): void {
	box?.querySelector<HTMLElement>(":focus")?.blur();
}

/**
 * Name, with the desktop's issue suggestions floating under it. The list
 * closes when Name loses the keyboard, and a tap outside the field takes the
 * keyboard away, since a phone's browser leaves it on a tap on plain space.
 * A pick fills Name with the issue's branch name and keeps the keyboard there,
 * to edit it, as in the window. One that fills in the issue's selector, with
 * nothing to edit, puts the keyboard away.
 */
function NameBox({ sources, disabled, problem }: { sources: StartFromSources; disabled: boolean; problem: string | null }) {
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const away = (event: PointerEvent) => {
			if (!box.current?.contains(event.target as Node)) dropKeyboard(box.current);
		};
		document.addEventListener("pointerdown", away);
		return () => document.removeEventListener("pointerdown", away);
	}, []);
	const picked = (_name: string, issue: SuggestedIssue) => {
		if (!sources.pickIssue(issue)) dropKeyboard(box.current);
	};
	return (
		<div ref={box} data-field="name">
			<NameField value={sources.picks.name} suggestions={sources.suggestions} disabled={disabled} hint={NAME_HINT} onChange={sources.setName} onPick={picked} link={sources.picks.link} onUnlink={sources.unlink} />
			{problem !== null && <p className="field-error" role="alert" data-problem="name">{problem}</p>}
		</div>
	);
}

/** The field of the mode chosen: Name for New branch, or Branch for Existing branch. Only that field is drawn, so a problem shows under it. */
function SourceField({ sources, disabled, problem }: { sources: StartFromSources; disabled: boolean; problem: string | null }) {
	const { picks } = sources;
	if (picks.from === "name") return <NameBox sources={sources} disabled={disabled} problem={problem} />;
	return <BranchPicker text={sources.branchText} listed={sources.listed} open={sources.listOpen} picked={picks.branch} disabled={disabled} problem={problem} onText={sources.setBranchText} onPick={sources.pickBranch} onFocus={() => picks.branch === null && sources.openList()} />;
}

/** Said under Start from while it holds the branch the screen was opened from. */
const FROM_COMMITS_NOTE = "Starts from the last commit there. Changes that are not committed stay in that worktree.";

/** Start from, as in the desktop's New branch mode: a branch to start from instead of Timber's configured base. Timber judges it. */
function StartFromField({ base, startBase, disabled, onChange }: { base: string; startBase: string; disabled: boolean; onChange: (base: string) => void }) {
	return (
		<label className="field" data-field="base">
			<span className="field-label">Start from</span>
			<input id="start-from" className="field-input" name="base" value={base} placeholder="Timber's configured base" disabled={disabled} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={event => onChange(event.target.value)} />
			<span className="field-hint">{startBase !== "" && base === startBase ? FROM_COMMITS_NOTE : "Optional. A branch to start from instead."}</span>
		</label>
	);
}

/** The fields of New branch under its Name: Tracker, and Start from (issue 820). Nothing in the other mode. */
function NameFields({ sources, startBase = "", disabled }: { sources: StartFromSources; startBase: string | undefined; disabled: boolean }) {
	const { picks } = sources;
	if (picks.from !== "name") return null;
	return (
		<>
			<TrackerField options={sources.trackers} chosen={picks.tracker} disabled={disabled} onPick={sources.setTracker} />
			<StartFromField base={picks.base} startBase={startBase} disabled={disabled} onChange={sources.setBase} />
		</>
	);
}

/** The bar at the bottom: Cancel, and Create worktree with its step while it runs. */
function FormFoot({ label, running, ready, onCancel, onCreate }: { label: string; running: boolean; ready: boolean; onCancel: () => void; onCreate: () => void }) {
	return (
		<div className="form-foot">
			<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onCancel}>Cancel</button>
			<button type="button" className="button-main" data-action="create" disabled={running || !ready} onClick={onCreate}>{label}</button>
		</div>
	);
}

/** New worktree in one repository: the mode (New branch or Existing branch) and its field, Tag, Tracker, Start from, Workflow, Start, Run setup scripts, the command it will run on the desktop, and Cancel and Create worktree in a bar at the bottom. */
export function NewWorktreeScreen({ engine, repository, workflow: initialWorkflow, tags, status, startName, startBase, onBack, onChanged, onDone }: NewWorktreeScreenProps) {
	const { agents } = useAgents(engine);
	const [tag, setTag] = useState(WORK_TAG_ID);
	const workflows = useWorkflowPick(engine, repository.path, initialWorkflow);
	const { workflow } = workflows;
	const starts = useStartChoice(agents, workflows.picked);
	const { start } = starts;
	const [setup, setSetup] = useState(true);
	const sources = useStartFrom(engine, repository.path, startName, startBase);
	const { picks } = sources;
	const target = targetOf(picks);
	const { step, ended, create } = useCreate(engine, picks.from, newWorktreeInput(repository.path, target, { tag, start, setup, workflow }), onChanged, onDone);
	const running = step !== null;

	return (
		<main className="screen" data-screen="new-worktree">
			<ScreenHeader title="New worktree" detail={repository.name} status={status} disabled={running} onBack={onBack} />
			<FormScroller>
				<ModeSwitch labels={START_MODES.map(each => each.label)} selected={START_MODES.findIndex(each => each.id === picks.from)} disabled={running} onSelect={index => sources.setFrom(START_MODES[index]!.id)} />
				<SourceField sources={sources} disabled={running} problem={ended?.problem ?? null} />
				<TagChips tags={tags} chosen={tag} disabled={running} onChoose={setTag} />
				<NameFields sources={sources} startBase={startBase} disabled={running} />
				<WorkflowFields workflows={workflows} starts={starts} disabled={running} />
				<SetupSwitch checked={setup} disabled={running} onChange={setSetup} />
				<Commands command={targetCommand(repository.path, picks, workflow)} from={picks.from} start={start} setup={setup} workflow={workflow} />
				<Notes ended={ended} />
			</FormScroller>
			<FormFoot label={footLabel(step, picks.from)} running={running} ready={target !== null && workflows.ready} onCancel={onBack} onCreate={() => void create()} />
		</main>
	);
}

/** The words of Create worktree: what it makes, or how far it got while it runs. */
function footLabel(step: NewWorktreeProgress | null, from: StartFrom): string {
	return step === null ? createLabel(from) : PROGRESS[step];
}

function SetupSwitch({ checked, disabled, onChange }: { checked: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
	return (
		<label className="switch-row" data-switch="setup">
			<input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
			<span>Run setup scripts</span>
		</label>
	);
}

/** What did not go as hoped when the worktree was made, one line each. */
function Notes({ ended }: { ended: NewWorktreeRun | null }) {
	return <>{(ended?.notes ?? []).map((note, index) => <p key={index} className="commit-blocker" data-note="new-worktree">{note}</p>)}</>;
}

function TagChips({ tags, chosen, disabled, onChoose }: { tags: readonly Tag[]; chosen: string; disabled: boolean; onChoose: (id: string) => void }) {
	return (
		<div className="field" data-field="tag">
			<div className="commit-label">Tag</div>
			<div className="chips">
				{tags.map(each => (
					<button key={each.id} type="button" className="chip" data-tag={each.id} aria-pressed={each.id === chosen} disabled={disabled} style={each.id === chosen ? { borderColor: tagColorVariable(each.color) } : undefined} onClick={() => onChoose(each.id)}>
						<span className="chip-dot" aria-hidden="true" style={{ background: tagColorVariable(each.color) }} />
						{each.name}
					</button>
				))}
			</div>
		</div>
	);
}

/** The Workflow field, when the repository has workflows, and Start under it: the chips, or what the workflow decides. */
function WorkflowFields({ workflows, starts, disabled }: { workflows: ReturnType<typeof useWorkflowPick>; starts: ReturnType<typeof useStartChoice>; disabled: boolean }) {
	const { picked } = workflows;
	const { start, choices, choose } = starts;
	return (
		<>
			<WorkflowPick workflows={workflows} disabled={disabled} />
			{picked !== null && choices === null && <WorkflowAgentLine picked={picked} />}
			{choices !== null && <StartChips choices={choices} chosen={startKey(start)} disabled={disabled} onChoose={choose} />}
		</>
	);
}

/** The desktop's Workflow field, and why the worktree cannot be made with the one picked, with Retry when the list could not be read. */
export function WorkflowPick({ workflows, disabled }: { workflows: Pick<ReturnType<typeof useWorkflowPick>, "options" | "workflow" | "problem" | "refresh" | "setPick">; disabled: boolean }) {
	const { options, workflow, problem, refresh, setPick } = workflows;
	if (problem !== null && options?.ok === false) return <WorkflowsProblem message={problem} onRetry={refresh} />;
	return (
		<>
			<WorkflowField options={options} chosen={workflow ?? null} disabled={disabled} onPick={setPick} />
			{problem !== null && <p className="field-error" role="alert" data-problem="workflow">{problem}</p>}
		</>
	);
}

/** In place of the Start chips when the workflow sets its agent or turns it off: what starts, in the Workflows view's words. */
function WorkflowAgentLine({ picked }: { picked: PickedWorkflow }) {
	return (
		<div className="field" data-field="start">
			<div className="commit-label">Start</div>
			<p className="sheet-note" data-note="workflow-agent">{describeWorkflowAgent(picked.workflow.agent, picked.fallback)}</p>
		</div>
	);
}

function StartChips({ choices, chosen, disabled, onChoose }: { choices: StartChoice[]; chosen: string; disabled: boolean; onChoose: (choice: StartChoice) => void }) {
	return (
		<div className="field" data-field="start">
			<div className="commit-label">Start</div>
			<div className="chips">
				{choices.map(choice => (
					<button key={startKey(choice)} type="button" className="chip chip-start" data-start={startKey(choice)} aria-pressed={startKey(choice) === chosen} disabled={disabled} onClick={() => onChoose(choice)}>{startLabel(choice)}</button>
				))}
			</div>
		</div>
	);
}

/** Runs on the desktop: `timber new` as sent, or `timber open` for the branch; then setup's command when Run setup scripts is on, then what starts. */
function Commands({ command, from, start, setup, workflow }: { command: string | null; from: StartFrom; start: StartChoice | WorkflowStart; setup: boolean; workflow: string | undefined }) {
	const started = startNote(start, setup);
	return (
		<>
			<div className="commit-label">Runs on the desktop</div>
			{command === null ? <p className="sheet-note" data-note="no-command">Pick a branch to see the command.</p> : <pre className="commands" data-commands={from === "branch" ? "open" : "new"}>{command}</pre>}
			{setup && (
				<>
					<p className="sheet-note">{SETUP_NOTE}</p>
					<pre className="commands" data-commands="setup">{setupCommandFor(null, workflow)}</pre>
				</>
			)}
			{started !== null && <p className="sheet-note" data-note="start">{started}</p>}
			{start.kind === "workflow" && <pre className="commands" data-commands="workflow-agent">{start.command}</pre>}
		</>
	);
}
