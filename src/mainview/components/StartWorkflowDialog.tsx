import { useEffect, useState } from "react";
import { describeAgentCommand, findAgent } from "../../shared/agent";
import type { Worktree } from "../../shared/model";
import { type SetupWait, waitsForSetup } from "../../shared/setup-wait";
import type { Workflow, WorkflowList } from "../../shared/workflows";
import { BEING_REMOVED_REASON } from "../done-format";
import { messageOf } from "../../shared/error-message";
import { worktreeLabel } from "../format";
import { agentAfterSetupNote } from "../setup-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import { type AppState, type DialogRequest, type SessionAgent, isBeingRemoved, repositoryPick } from "../store/state";
import type { SubmissionState } from "../store/submission";
import { AGENTS_NOT_KNOWN, type RunStep, type WorkflowSheetPlan, planWorkflowStart, workflowStart } from "../workflow-start-format";
import { type DefaultAgentWords, WORKFLOWS_EMPTY, defaultAgentWords } from "../workflows-panel-format";
import { OperationDialog } from "./OperationDialog";
import { useListedWorktree } from "./listed-worktree";
import { setupCommand } from "./worktree-modes/agent-choice";

/** Why setup is off for a primary checkout: it has no Run setup either. */
export const PRIMARY_NO_SETUP = "Timber sets up linked worktrees only, so setup scripts do not run in a primary checkout.";

/** Whether it is known which agents are installed: still being looked for, or the look failed. */
export type AgentLook = "looking" | "failed";

/** What the dialog plans from, besides the worktree and the workflow. */
export interface StartWorkflowFacts {
	setup: boolean;
	fallback: DefaultAgentWords;
	/** The saved agents, whose command a default agent's step shows. */
	agents: AppState["preferences"]["agents"];
	/** What Timber's settings say about waiting for setup, or undefined while they are not read. */
	wait: SetupWait | undefined;
}

/** The dialog's plan of one workflow: the shared plan with the window's words and the saved agent's command. */
export function startWorkflowPlan(worktree: Worktree, workflow: Workflow, { setup, fallback, agents, wait }: StartWorkflowFacts): WorkflowSheetPlan {
	const withSetup = setup && !worktree.primary;
	const waits = wait === undefined ? null : waitsForSetup(wait, workflow.name);
	const agentStep = (name: string, own: string | null): RunStep => {
		const saved = own === null ? findAgent(agents, name) : null;
		return {
			note: withSetup ? agentAfterSetupNote(name, "in the worktree", waits) : `Starts ${name} in the worktree:`,
			command: own ?? (saved === null ? null : describeAgentCommand(saved) ?? saved.command),
		};
	};
	return planWorkflowStart(worktree, workflow, fallback, { setup: withSetup ? setupCommand(worktree.path, workflow.name) : null, agentStep });
}

/** The agent the run asks for, as the plan showed it, or null when none starts. `shown` keeps a workflow that changed since from starting. */
export function workflowSessionAgent(workflow: Workflow, fallback: DefaultAgentWords): SessionAgent | null {
	const start = workflowStart(workflow, fallback);
	if (start.kind === "none") return null;
	return start.kind === "workflow"
		? { kind: "workflow", workflow: workflow.name, shown: start.command }
		: { kind: "workflow", workflow: workflow.name, agent: start.name, shown: null };
}

/** The workflow picked in the list, or its first one while the pick is not in it. Null without a list of at least one. */
export function chosenOf(list: WorkflowList | undefined, pick: string | null): Workflow | null {
	if (list === undefined || !list.ok) return null;
	return list.workflows.find(workflow => workflow.name === pick) ?? list.workflows[0] ?? null;
}

export interface StartWorkflowDialogViewProps {
	/** The worktree as the list has it, or null when it left the list. */
	worktree: Worktree | null;
	/** The registered path the dialog was opened for, kept for when the worktree left the list. */
	path: string;
	removing?: boolean;
	/** The repository's workflows, or undefined while they are read. */
	list: WorkflowList | undefined;
	pick: string | null;
	onPick: (name: string) => void;
	onRetry: () => void;
	facts: StartWorkflowFacts;
	onSetup: (setup: boolean) => void;
	agentLook: AgentLook;
	onLookAgain: () => void;
	submission: SubmissionState;
	onSubmit: () => void;
	onClose: () => void;
}

/** Why there is no workflow to pick yet, or at all. */
function ListState({ list, onRetry }: { list: WorkflowList | undefined; onRetry: () => void }) {
	if (list === undefined) return <p className="dialog-note" role="status">Reading the workflows…</p>;
	if (list.ok) return <p className="dialog-note">{WORKFLOWS_EMPTY}</p>;
	return (
		<>
			<p className="dialog-note" role="alert">Could not list the workflows. {list.message}</p>
			<button type="button" className="button quiet small" onClick={onRetry}>Retry</button>
		</>
	);
}

/** Under a blocker about agents not known yet, once the look for them failed. */
function LookAgain({ look, blocker, onLookAgain }: { look: AgentLook; blocker: string | null; onLookAgain: () => void }) {
	if (look !== "failed" || blocker !== AGENTS_NOT_KNOWN) return null;
	return <button type="button" className="button quiet small" onClick={onLookAgain}>Look again</button>;
}

function StartWorkflowFields({ worktree, chosen, plan, blocker, ...props }: StartWorkflowDialogViewProps & { worktree: Worktree; chosen: Workflow; plan: WorkflowSheetPlan; blocker: string | null }) {
	const { list, onPick, facts, onSetup, agentLook, onLookAgain } = props;
	return (
		<>
			<label className="field">
				<span className="field-label">Workflow</span>
				<select className="field-input" name="workflow" value={chosen.name} onChange={event => onPick(event.target.value)}>
					{list?.ok && list.workflows.map(workflow => <option key={workflow.name} value={workflow.name}>{workflow.name}</option>)}
				</select>
			</label>
			<label className="done-check">
				<input type="checkbox" name="setup" checked={facts.setup && !worktree.primary} disabled={worktree.primary} onChange={event => onSetup(event.target.checked)} />
				<span>Run setup scripts</span>
			</label>
			{worktree.primary && <p className="dialog-note">{PRIMARY_NO_SETUP}</p>}
			{plan.notes.map(note => <p key={note} className="dialog-note">{note}</p>)}
			{blocker !== null && <p className="dialog-note" role="alert">{blocker}</p>}
			<LookAgain look={agentLook} blocker={blocker} onLookAgain={onLookAgain} />
			{/* Right above the footer, where its command is. */}
			{plan.steps[0] !== undefined && <p className="dialog-note">{plan.steps[0].note}</p>}
		</>
	);
}

/** What the footer shows: the first step's command, and the steps after it. */
function footerOf(plan: WorkflowSheetPlan | null): { command: string | null; followUps: { note: string; command: string }[] } {
	const [first, ...rest] = plan?.steps ?? [];
	return { command: first?.command ?? null, followUps: rest.flatMap(step => step.command === null ? [] : [{ note: step.note, command: step.command }]) };
}

/** The workflow picked, its plan, and why Start is off. */
function viewOf({ worktree, removing = false, list, pick, facts }: StartWorkflowDialogViewProps) {
	const chosen = chosenOf(list, pick);
	if (worktree === null || chosen === null) return { chosen: null, plan: null, blocker: null };
	const plan = startWorkflowPlan(worktree, chosen, facts);
	return { chosen, plan, blocker: removing ? BEING_REMOVED_REASON : plan.blocker };
}

function titleOf(worktree: Worktree | null, path: string, plan: WorkflowSheetPlan | null): string {
	if (worktree === null) return `${path} is no longer in the list`;
	return plan?.title ?? `Start a workflow in ${worktreeLabel(worktree)}`;
}

/** What Start workflow shows for a given state. It holds no state of its own (see `StartWorkflowDialog` below). */
export function StartWorkflowDialogView(props: StartWorkflowDialogViewProps) {
	const { worktree, path, list, onRetry, submission, onSubmit, onClose } = props;
	const { chosen, plan, blocker } = viewOf(props);
	const { command, followUps } = footerOf(plan);
	return (
		<OperationDialog
			kind="start-workflow"
			title={titleOf(worktree, path, plan)}
			command={command}
			followUps={followUps}
			submission={submission}
			submitLabel="Start"
			runningLabel="Starting the workflow"
			failureTitle="The workflow did not start"
			canSubmit={plan !== null && blocker === null}
			cancelLabel={worktree ? "Cancel" : "Close"}
			onSubmit={onSubmit}
			onClose={onClose}
		>
			{worktree === null && <p className="dialog-note">This worktree left the list while the dialog was open, so there is nothing to start here. Nothing was run.</p>}
			{worktree !== null && (chosen === null || plan === null
				? <ListState list={list} onRetry={onRetry} />
				: <StartWorkflowFields {...props} worktree={worktree} chosen={chosen} plan={plan} blocker={blocker} />)}
		</OperationDialog>
	);
}

/** The repository's workflows, read as the dialog opens and again with Retry, so Start never runs on an earlier read's list. */
function useWorkflowList(repository: string) {
	const store = useStore();
	const [list, setList] = useState<WorkflowList | undefined>(undefined);
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		let gone = false;
		const show = (read: WorkflowList) => {
			if (!gone) setList(read);
		};
		setList(undefined);
		void store.listWorkflows(repository).then(show, error => show({ ok: false, message: messageOf(error) }));
		return () => {
			gone = true;
		};
	}, [store, repository, attempt]);
	return { list, retry: () => setAttempt(count => count + 1) };
}

/** Looks for the agents' executables when they are not known yet, and says how that stands. */
function useAgentLook(known: boolean) {
	const store = useStore();
	const [look, setLook] = useState<AgentLook>("looking");
	const lookAgain = () => {
		setLook("looking");
		void store.locateAgents().then(shown => {
			if (!shown) setLook("failed");
		});
	};
	useEffect(() => {
		if (!known) lookAgain();
	}, []);
	return { look, lookAgain };
}

/**
 * Start workflow for one worktree, from either of its menus (issue 1415): a
 * named workflow on a worktree that is there already. It shows each command,
 * then starts setup and the agent as New worktree does (`startSessionsIn`,
 * which waits for setup when Timber says so) and closes.
 */
export function StartWorkflowDialog({ request }: { request: Extract<DialogRequest, { kind: "start-workflow" }> }) {
	const store = useStore();
	const state = useAppState();
	const { worktree, path, never } = useListedWorktree(store, state, request);
	const { list, retry } = useWorkflowList(request.repository);
	const [pick, setPick] = useState<string | null>(null);
	const [setup, setSetup] = useState(true);
	const fallback = defaultAgentWords(state.preferences.agents, state.agentLocations, repositoryPick(state, request.repository));
	const { look, lookAgain } = useAgentLook(fallback !== null);
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	// So the agent's step says whether it waits for setup.
	useEffect(() => {
		void store.readSetupWait(request.repository);
	}, [store, request.repository]);

	if (never) return null;

	const run = () => {
		const chosen = chosenOf(list, pick);
		if (worktree === null || chosen === null) return;
		const label = worktreeLabel(worktree);
		const sessions = { setup: setup && !worktree.primary, workflow: chosen.name, agent: workflowSessionAgent(chosen, fallback) };
		void submission.submit(async () => {
			const started = store.startSessionsIn(request.repository, { id: worktree.id, path: worktree.path, branch: worktree.branch }, sessions);
			return started
				? { ok: true, toast: `Starting ${chosen.name} in ${label}` }
				: { ok: false, failure: { command: null, diagnostic: `${label} is no longer in the list, so ${chosen.name} did not start.`, output: null } };
		});
	};

	return (
		<StartWorkflowDialogView
			worktree={worktree}
			path={path}
			removing={worktree !== null && isBeingRemoved(state, request.repository, worktree.path)}
			list={list}
			pick={pick}
			onPick={setPick}
			onRetry={retry}
			facts={{ setup, fallback, agents: state.preferences.agents, wait: state.setupWaits[request.repository] }}
			onSetup={setSetup}
			agentLook={look}
			onLookAgain={lookAgain}
			submission={submissionState}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		/>
	);
}
