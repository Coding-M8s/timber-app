import { useLayoutEffect, useRef, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { PRIMARY_NO_SETUP, setsUp } from "../../mainview/setup-format";
import { describeWorkflowAgent, workflowsPanelModel } from "../../mainview/workflows-panel-format";
import type { ActionOutcome, NewWorktreeRun } from "../action-plan";
import { useBackCloses } from "../use-back-closes";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import type { Workflows } from "../use-workflows";
import { type PickedWorkflow, type RepositoryWorkflows, pickedWorkflow, readRepositoryWorkflows, runWorkflow, workflowSheet } from "../workflow-plan";
import { ActionSheet } from "./ActionSheet";
import { PullStrip } from "./parts";

export interface WorkflowsPanelProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	workflows: Workflows;
	/** A session started here: the page puts it in its list and opens its terminal. */
	onSession: (session: TerminalSession) => void;
	/** A workflow was started here (issue 918): the page shows its notes and keeps its agent's wait for setup, if it has one, as after New worktree. */
	onWorkflowStarted: (run: Pick<NewWorktreeRun, "notes" | "waiting">) => void;
	/** Go to New worktree with this workflow picked. */
	onNewWorktree: (workflow: string) => void;
}

/**
 * The Workflows view (issue 918): the repository's named workflows as the desktop's side panel lists them, each to
 * start on this worktree or in a new one. Adding and editing them stays on the desktop.
 */
export function WorkflowsPanel({ engine, repository, worktree, workflows, onSession, onWorkflowStarted, onNewWorktree }: WorkflowsPanelProps) {
	const { read, refresh, scrollTop } = workflows;
	const scroller = useRef<HTMLDivElement>(null);
	const { pull, touch } = usePull(scroller, refresh);
	useKeepPlace(scroller);
	useLayoutEffect(() => {
		if (scroller.current) scroller.current.scrollTop = scrollTop.current;
	}, [scrollTop]);
	// The workflow as it was listed when its button was tapped: a later read never changes the steps under a finger.
	const [chosen, setChosen] = useState<PickedWorkflow | null>(null);
	const running = useRef(false);
	const close = () => setChosen(null);
	useBackCloses(chosen !== null, () => {
		if (running.current) return false;
		close();
		return true;
	});
	const listed = read.result;
	// The sheet is beside the list, not in it: a finger moving on the sheet never pulls the list down.
	return (
		<>
			<div ref={scroller} className="scroller" data-panel="workflows" role="region" aria-label="Workflows" onScroll={event => { scrollTop.current = event.currentTarget.scrollTop; }} {...touch}>
				<PullStrip refreshing={read.reading} pull={pull} />
				{read.problem !== null && <WorkflowsProblem message={read.problem} onRetry={refresh} />}
				{listed !== null && <WorkflowRows listed={listed} onStart={name => setChosen(pickedWorkflow(listed, name))} onNewWorktree={onNewWorktree} onRetry={refresh} />}
			</div>
			{chosen !== null && (
				<WorkflowSheet engine={engine} repository={repository} worktree={worktree} chosen={chosen} onSession={onSession} onWorkflowStarted={onWorkflowStarted} onCancel={close} onRunning={now => { running.current = now; }} />
			)}
		</>
	);
}

/** Why the workflows could not be listed, in Timber's words, with Retry. */
export function WorkflowsProblem({ message, onRetry }: { message: string; onRetry: () => void }) {
	return (
		<div className="workflows-problem" role="alert" data-problem="workflows">
			<p className="repository-problem">Could not list the workflows. {message}</p>
			<button type="button" className="button-second" data-action="retry" onClick={onRetry}>Retry</button>
		</div>
	);
}

/** The rows in Timber's order, or why there are none. */
export function WorkflowRows({ listed, onStart, onNewWorktree, onRetry }: { listed: RepositoryWorkflows; onStart: (name: string) => void; onNewWorktree: (name: string) => void; onRetry: () => void }) {
	const model = workflowsPanelModel(listed.list);
	if (model.kind === "failed") return <WorkflowsProblem message={model.message} onRetry={onRetry} />;
	if (model.kind === "empty") return <p className="empty">{model.message}</p>;
	if (model.kind === "reading") return null;
	return (
		<ul className="workflow-list">
			{model.workflows.map(workflow => (
				<li key={workflow.name} className="workflow-item" data-workflow={workflow.name}>
					<span className="row-name">{workflow.name}</span>
					{workflow.description !== null && <span className="workflow-description">{workflow.description}</span>}
					<span className="workflow-description" data-agent="true">{describeWorkflowAgent(workflow.agent, listed.fallback)}</span>
					<div className="workflow-actions">
						<button type="button" className="sync-button" data-action="start-here" aria-label={`Start ${workflow.name} here`} onClick={() => onStart(workflow.name)}>Start here</button>
						<button type="button" className="sync-button" data-action="new-worktree" aria-label={`New worktree with ${workflow.name}`} onClick={() => onNewWorktree(workflow.name)}>New worktree</button>
					</div>
				</li>
			))}
		</ul>
	);
}

interface WorkflowSheetProps extends Pick<WorkflowsPanelProps, "engine" | "repository" | "worktree" | "onSession" | "onWorkflowStarted"> {
	/** The workflow as it was listed when its button was tapped. */
	chosen: PickedWorkflow;
	onCancel: () => void;
	/** Told whether the run is on, which the phone's back gesture waits for. */
	onRunning: (running: boolean) => void;
}

/** The workflow as the desktop has it now, or null when that cannot be read or it is gone. */
const readAgain = (engine: PhoneEngine, repository: string, name: string): Promise<PickedWorkflow | null> =>
	readRepositoryWorkflows(engine, repository).then(listed => pickedWorkflow(listed, name), () => null);

/** What the sheet shows, and running it. A run that stopped reads the workflow again, so the steps are the ones of now, and leaves setup off once it has started. */
function useWorkflowRun({ engine, repository, worktree, chosen, onSession, onWorkflowStarted, onCancel, onRunning }: WorkflowSheetProps) {
	// `version` draws a new sheet after a run that stopped, so Run waits again before it takes a press.
	const [shown, setShown] = useState({ picked: chosen, version: 0 });
	const [setup, setSetup] = useState(true);
	const [running, setRunning] = useState(false);
	const [outcome, setOutcome] = useState<ActionOutcome | null>(null);
	const busy = useRef(false);
	const mark = (now: boolean) => {
		busy.current = now;
		setRunning(now);
		onRunning(now);
	};
	const stopped = async ({ message, setupStarted }: { message: string; setupStarted: boolean }) => {
		const now = await readAgain(engine, repository.path, shown.picked.workflow.name);
		mark(false);
		setShown(before => ({ picked: now ?? before.picked, version: before.version + 1 }));
		if (setupStarted) setSetup(false);
		setOutcome({ tone: "failed", title: null, text: message, files: [], link: null, shell: false });
	};
	const run = async () => {
		if (busy.current) return;
		mark(true);
		setOutcome(null);
		const ended = await runWorkflow(engine, { repository: repository.path, worktree, ...shown.picked, setup });
		if (ended.outcome === "not-started") return stopped(ended);
		mark(false);
		onCancel();
		onWorkflowStarted(ended);
		onSession(ended.session);
	};
	return { ...shown, setup, setSetup, running, outcome, run };
}

/** The sheet that starts a workflow on this worktree: Run setup scripts, each step with its command, and Run. */
export function WorkflowSheet(props: WorkflowSheetProps) {
	const { picked, version, setup, setSetup, running, outcome, run } = useWorkflowRun(props);
	const sheet = workflowSheet(props.worktree, picked.workflow, picked.fallback, setup);
	const takesSetup = setsUp(props.worktree);
	const fields = (
		<>
			<label className="switch-row" data-switch="setup">
				<input type="checkbox" checked={setup && takesSetup} disabled={running || !takesSetup} onChange={event => setSetup(event.target.checked)} />
				<span>Run setup scripts</span>
			</label>
			{!takesSetup && <p className="sheet-note">{PRIMARY_NO_SETUP}</p>}
		</>
	);
	return <ActionSheet key={version} name="workflow" title={sheet.title} notes={sheet.notes} fields={fields} command={sheet.steps} blocker={sheet.blocker} outcome={outcome} running={running} onRun={() => void run()} onCancel={props.onCancel} />;
}
