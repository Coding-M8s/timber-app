import { useEffect, useId, useRef } from "react";
import type { Workflow } from "../../shared/workflows";
import { useAppState, useStore } from "../store/react";
import { type AppState, repositoryPick, selectedWorktree } from "../store/state";
import type { AppStore } from "../store/store";
import {
	ADD_WORKFLOW_LABEL, WORKFLOWS_CLOSE_LABEL, WORKFLOWS_NO_WORKTREE, type WorkflowsPanelModel, addWorkflowRequest, defaultAgentWords, describeWorkflowAgent, editWorkflowRequest,
	newWorktreeWithWorkflow, opensNow, workflowScopeOf, workflowsPanelModel,
} from "../workflows-panel-format";
import { PanelEmpty, PanelError, PanelLoading } from "./SidePanelStates";
import { SidePanelShell, useSidePanelFocus } from "./SidePanel";

/*
 * The side panel's Workflows view (issue 831): the named workflows of the
 * selected worktree's repository, from its `.timber.toml` and the machine's
 * defaults, in Timber's order, each with its description and the agent it
 * starts. A row opens New worktree with the workflow picked, or its form in
 * Settings; Add a workflow, under the list, opens a new one's form.
 */

/**
 * Reads the list as the view shows a repository, and again when Settings
 * closes, as it may have saved a workflow. Not on every reload of the
 * repository, nor as other dialogs close: each read runs Timber.
 */
function useWorkflowsReading(store: AppStore, repository: string | null, settingsOpen: boolean): void {
	const wasOpen = useRef(settingsOpen);
	useEffect(() => {
		if (repository !== null) void store.readWorkflowList(repository);
	}, [store, repository]);
	useEffect(() => {
		const closed = wasOpen.current && !settingsOpen;
		wasOpen.current = settingsOpen;
		if (closed && repository !== null) void store.readWorkflowList(repository);
	}, [store, repository, settingsOpen]);
}

/**
 * Edit: the workflow's form in the settings of the scope that sets it,
 * found by reading the repository's own settings, which runs Timber. A
 * dialog that came up meanwhile is left alone.
 */
async function editWorkflow(store: AppStore, repository: string, workflow: string): Promise<void> {
	const read = await store.readTimberSettings({ scope: "repository", repository });
	if (opensNow(store.getState())) store.openDialog(editWorkflowRequest(repository, workflow, workflowScopeOf(read, workflow)));
}

function AddWorkflowButton({ store, repository, focusTarget }: { store: AppStore; repository: string; focusTarget: boolean }) {
	return (
		<button type="button" className="button small" data-side-panel-focus={focusTarget ? "state" : undefined} onClick={() => store.openDialog(addWorkflowRequest(repository))}>
			{ADD_WORKFLOW_LABEL}
		</button>
	);
}

function WorkflowRow({ store, repository, workflow, agent, first }: { store: AppStore; repository: string; workflow: Workflow; agent: string; first: boolean }) {
	return (
		<li className="chops-panel-item workflows-item" data-workflow={workflow.name}>
			<div className="workflows-item-text">
				<span className="workflows-item-name mono">{workflow.name}</span>
				{workflow.description !== null && <span className="workflows-item-description">{workflow.description}</span>}
				<span className="workflows-item-agent">{agent}</span>
			</div>
			<div className="workflows-item-actions">
				<button type="button" className="button quiet small" data-side-panel-focus={first ? "" : undefined} aria-label={`New worktree with ${workflow.name}`} onClick={() => store.openDialog(newWorktreeWithWorkflow(repository, workflow.name))}>
					New worktree
				</button>
				<button type="button" className="button quiet small" aria-label={`Edit ${workflow.name}`} onClick={() => void editWorkflow(store, repository, workflow.name)}>Edit</button>
			</div>
		</li>
	);
}

/** The view's body: grey rows while reading, Timber's reason with Retry, the empty view, or the workflows and Add a workflow under them. */
function WorkflowsBody({ store, state, repository, model }: { store: AppStore; state: AppState; repository: string; model: WorkflowsPanelModel }) {
	switch (model.kind) {
		case "reading":
			return <PanelLoading label="Reading the workflows" rows={4} />;
		case "failed":
			return (
				<>
					<PanelError title="Could not list the workflows" detail={model.message} onRetry={() => void store.readWorkflowList(repository)} />
					<div className="workflows-add"><AddWorkflowButton store={store} repository={repository} focusTarget={false} /></div>
				</>
			);
		case "empty":
			return <PanelEmpty icon="workflows" title="No workflows in this repository" text={model.message} action={<AddWorkflowButton store={store} repository={repository} focusTarget />} />;
		case "listed": {
			const fallback = defaultAgentWords(state.preferences.agents, state.agentLocations, repositoryPick(state, repository));
			return (
				<>
					<ul className="chops-panel-list workflows-list" aria-label="Workflows">
						{model.workflows.map((workflow, index) => (
							<WorkflowRow key={workflow.name} store={store} repository={repository} workflow={workflow} agent={describeWorkflowAgent(workflow.agent, fallback)} first={index === 0} />
						))}
					</ul>
					<div className="workflows-add"><AddWorkflowButton store={store} repository={repository} focusTarget={false} /></div>
				</>
			);
		}
	}
}

export function WorkflowsPanel() {
	const store = useStore();
	const state = useAppState();
	const titleId = useId();
	useSidePanelFocus("workflows");
	const selected = selectedWorktree(state);
	const repository = selected?.repository.path ?? null;
	useWorkflowsReading(store, repository, state.dialog?.kind === "settings");
	return (
		<SidePanelShell view="workflows" className="workflows-panel" bodyClassName="workflows-panel-body" titleId={titleId} context={selected?.repository.name ?? null} closeLabel={WORKFLOWS_CLOSE_LABEL}>
			{repository === null
				? <PanelEmpty icon="workflows" title="No worktree selected" text={WORKFLOWS_NO_WORKTREE} />
				: <WorkflowsBody store={store} state={state} repository={repository} model={workflowsPanelModel(state.workflowLists[repository])} />}
		</SidePanelShell>
	);
}
