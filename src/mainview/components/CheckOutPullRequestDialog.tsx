import { useEffect, useState, useSyncExternalStore } from "react";
import { type SetupWait, waitsForSetup } from "../../shared/setup-wait";
import type { LinkedPullRequest } from "../../shared/issue-search";
import type { OpenWorktreeRequest, ReportedWorktree } from "../../shared/model";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../../shared/timber-result";
import { openWorktreeArguments, setupOwed } from "../../shared/worktree-commands";
import { CHECK_OUT_LABEL, type CheckOutAgents, type CheckOutChoice, checkOutChoice, checkOutPlan, checkOutRequest, describeCheckedOut, describePullRequest, describeUnlisted, firstOption } from "../check-out-format";
import { issueKeyLabel } from "../issue-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import type { DialogRequest } from "../store/state";
import type { AppStore } from "../store/store";
import type { SubmissionOutcome, SubmissionState } from "../store/submission";
import { AgentField } from "./NewWorktreeDialog";
import { OperationDialog } from "./OperationDialog";
import type { AgentSignIn } from "../../shared/agent-sign-in";
import { type AgentPick, type AgentPlan, type AgentStart, type StartingAgent, followUps, promptBlocksRun, startingAgent, withEditedPrompt } from "./worktree-modes/agent-choice";
import { createWorktreeDialogController, editedPromptOf, overrideOf } from "./worktree-modes/dialog-controller";
import { type KeptWorktree, finishesCreation } from "./worktree-modes/existing-branch-form";
import { WorkflowField, type WorkflowOptions, chosenWorkflow, workflowPart } from "./worktree-modes/workflow-choice";
import { type TagChoice, TagField } from "./TagField";
import { reviewTagId } from "../../shared/worktree-tags";

/** What a check out takes besides its request, all optional. */
export interface CheckOutRun {
	/** The tag the worktree gets, if Timber creates it. */
	tag?: string;
	/** The workflow's agent, which starts in the worktree once this run, or the kept one, created it (see `checkOutPlan`). */
	agent?: StartingAgent | null;
	/** The worktree a failed run of this dialog left, while the dialog still names it. */
	kept?: KeptWorktree | null;
	/** Hears of the worktree a failed run left, with the workflow that run passed. */
	onKept?: (kept: KeptWorktree) => void;
}

/**
 * Run `timber open --issue <issue> -- <branch>` once for a pull request, and
 * on success show the worktree on its Pull request tab. The store reads the
 * repository again after every outcome and selects the worktree Timber
 * reported (`openWorktree`). When Timber left setup scripts in a worktree it
 * created, they run in a session of their own there (`setupOwed`), as
 * Existing branch does, with the
 * request's workflow, since Timber does not remember it. A workflow's agent
 * starts beside it in a worktree this dialog created, without waiting for
 * setup. The Pull request tab shows after those sessions start, since
 * starting one shows the Workspace tab. A failure stays in the dialog with
 * Timber's reason, and nothing is tried again. A failure that left a
 * worktree reports it (`onKept`), so the next run, which then only opens
 * it, still runs its setup and starts the agent when the failed run created
 * it, as Existing branch does.
 */
export async function runCheckOut(
	store: Pick<AppStore, "openWorktree" | "startSessionsIn" | "showTab" | "getState">,
	request: OpenWorktreeRequest,
	pullRequest: LinkedPullRequest,
	{ tag, agent = null, kept = null, onKept }: CheckOutRun = {},
): Promise<SubmissionOutcome> {
	const result = await store.openWorktree(request, tag);
	if (result.outcome === "cancelled") return { ok: false, failure: { command: null, diagnostic: "timber open was cancelled before anything was changed.", output: null } };
	// Opening again a worktree an earlier run created finishes that creation, though Timber now finds it there.
	const finishing = finishesCreation(kept, result.worktree);
	const created = result.created || finishing;
	// A worktree Timber kept although it failed is already selected in the list (`openWorktree`); the failure stays here.
	if (result.outcome === "failed") {
		if (result.worktree !== null) onKept?.({ worktree: result.worktree, created, workflow: request.workflow ?? null });
		return { ok: false, failure: result.failure };
	}
	// Only a new worktree gets setup: Timber left its scripts, or it stopped before setup in the run that created it.
	const setup = setupOwed(result, finishing);
	return showCheckedOut(store, request, describeCheckedOut(pullRequest, result.worktree, created), result.worktree, setup, created ? agent : null);
}

/** Whether the repository's list, as read last, has the worktree. */
function isListed(store: Pick<AppStore, "getState">, repository: string, worktree: ReportedWorktree): boolean {
	const listed = store.getState().repositories.find(candidate => candidate.path === repository);
	return listed?.worktrees.some(candidate => candidate.id === worktree.id || candidate.path === worktree.path) ?? false;
}

/**
 * After `timber open` worked: start setup and `agent`, when given, in the
 * worktree, then show its Pull request tab. When the list does not have the
 * worktree, the toast says what did not start instead.
 */
function showCheckedOut(
	store: Pick<AppStore, "startSessionsIn" | "showTab" | "getState">,
	request: OpenWorktreeRequest,
	toast: string,
	worktree: ReportedWorktree,
	setup: boolean,
	agent: StartingAgent | null,
): SubmissionOutcome {
	// Not in the list, for example because reading it again failed: there is no tab to show, and nothing has a pane to start in.
	if (!isListed(store, request.repository, worktree)) return { ok: true, toast: `${toast} ${describeUnlisted(setup, agent?.label ?? null)}` };
	if (setup || agent !== null) store.startSessionsIn(request.repository, worktree, { setup, ...workflowPart(request.workflow ?? null), agent: agent?.session ?? null });
	store.showTab("pull-request");
	return { ok: true, toast };
}

export interface CheckOutDialogViewProps {
	repository: string;
	/** The card's key, as the board shows it. */
	keyLabel: string;
	choice: CheckOutChoice;
	picked: number;
	onPick: (index: number) => void;
	submission: SubmissionState;
	/** The Tag field, starting on Review (issue 409). None when left out. */
	tag?: TagChoice;
	/** The repository's workflows: undefined while they are read, and no field then. */
	workflows?: WorkflowOptions;
	/** The Workflow field as picked, or null for None. What the command passes depends on the list (see `chosenWorkflow`). */
	workflowPick?: string | null;
	onPickWorkflow?: (pick: string | null) => void;
	/** The worktree a failed run left, while the dialog still names it. */
	kept?: KeptCheckOut | null;
	/** Whether an agent waits for setup, as Timber's settings were last read (`AppState.setupWaits`). Both ways are said while unread. */
	setupWait?: SetupWait | undefined;
	/** The agents the Agent field offers in place of a workflow's own (issue 769). None when left out. */
	saved?: CheckOutAgents | null;
	/** Whether each agent is signed in, as last asked, or null before that. */
	signIns?: readonly AgentSignIn[] | null;
	/** What the person picked in place of each workflow's agent, by workflow name. */
	overrides?: Readonly<Record<string, string | null>>;
	/** Pick an agent in place of `workflow`'s own (see `WorktreeDialogController.pickAgent`). */
	onPickAgent?: (pick: AgentPick, workflow: string) => void;
	/** The workflow's prompt as edited, by workflow name. */
	prompts?: Readonly<Record<string, string>>;
	/** Edit that prompt (see `WorktreeDialogController.editPrompt`). */
	onEditPrompt?: (text: string, workflow: string) => void;
	onSubmit: () => void;
	onClose: () => void;
}

/**
 * A worktree a failed check out left, with the agent that run planned: the
 * next run starts that one, as it passes the same workflow, also when the
 * list can no longer say what the workflow sets.
 */
export interface KeptCheckOut extends KeptWorktree {
	agent: StartingAgent | null;
}

/** A kept run with the agent `plan` now names, after a pick in the Agent field: the worktree stays, so its setup still runs. Null stays null. */
export function keptWithPlan(kept: KeptCheckOut | null, plan: AgentPlan): KeptCheckOut | null {
	return kept === null ? null : { ...kept, agent: startingAgent(plan) };
}

/** The agent a run of the dialog starts in a worktree it created: the kept run's, or else the one `plan` names (`checkOutPlan`). */
export function checkOutAgent(plan: AgentPlan, kept: KeptCheckOut | null): StartingAgent | null {
	return kept ? kept.agent : startingAgent(plan);
}

/**
 * The workflow a run of the dialog passes: the one a failed run that left a
 * worktree passed, since Timber does not remember it, or else the pick, while
 * the list has it.
 */
export function checkOutWorkflow(workflows: WorkflowOptions, pick: string | null, kept: KeptWorktree | null): string | null {
	return kept ? kept.workflow : chosenWorkflow(workflows, pick);
}

/** Check out PR's Agent field, while a workflow decides the agent: New worktree's, offering the saved agents in the workflow's place. */
function CheckOutAgentField({ plan, saved, signIns, onPickAgent = () => {}, onEditPrompt }: { plan: Exclude<AgentPlan, { source: "pick" }>; saved: CheckOutAgents | null; signIns: readonly AgentSignIn[] | null; onPickAgent?: ((pick: AgentPick, workflow: string) => void) | undefined; onEditPrompt?: ((text: string, workflow: string) => void) | undefined }) {
	const onPrompt = onEditPrompt && ((text: string) => onEditPrompt(text, plan.workflow));
	return <AgentField agents={saved?.agents ?? []} multiplexers={saved?.multiplexers ?? []} locations={saved?.locations ?? null} signIns={signIns} plan={plan} repositoryAgent={null} onPick={pick => onPickAgent(pick, plan.workflow)} onPrompt={onPrompt} />;
}

/** What the dialog shows for one state. It holds no state of its own (see `CheckOutPullRequestDialog`). */
export function CheckOutDialogView(props: CheckOutDialogViewProps) {
	const { repository, keyLabel, choice, picked, onPick, submission, tag, workflows, workflowPick = null, onPickWorkflow = () => {}, kept = null, saved = null, overrides = {}, onSubmit, onClose } = props;
	const option = choice.options[picked] ?? choice.options[0]!;
	// The command and the run take the same workflow, so the footer shows what runs.
	const workflow = checkOutWorkflow(workflows, workflowPick, kept);
	const plan = withEditedPrompt(checkOutPlan(workflows, workflow, saved, overrideOf(overrides, workflow)), editedPromptOf(props.prompts ?? {}, workflow));
	const command = describeTimberCommand(openWorktreeArguments(checkOutRequest(repository, choice, option.pullRequest, workflow), RESULT_FILE_PLACEHOLDER));
	const several = choice.options.length > 1;
	// A worktree a failed run created gets its setup and agent on the next run, which only opens it; one that was already there gets neither.
	const agent = checkOutAgent(plan, kept);
	const waits = props.setupWait ? waitsForSetup(props.setupWait, workflow) : null;
	// Only Timber's answer says whether a first run creates the worktree; a kept one is known.
	const start: AgentStart = kept === null ? "if-created" : kept.created ? "always" : "never";
	const lines = followUps(agent, start, start, kept?.worktree.path ?? null, workflow, waits);
	return (
		<OperationDialog
			kind="check-out-pull-request"
			title={`Check out a pull request of ${keyLabel}`}
			command={command}
			submission={submission}
			submitLabel={CHECK_OUT_LABEL}
			runningLabel="Opening the pull request's branch"
			failureTitle="Could not check out the pull request"
			canSubmit={option.refused === null && !promptBlocksRun(agent, start)}
			followUps={option.refused === null ? lines : []}
			onSubmit={onSubmit}
			onClose={onClose}
		>
			{several ? (
				<fieldset className="review-agents">
					<legend className="field-label">Pull request</legend>
					{choice.options.map((candidate, index) => {
						const { name, notes } = describePullRequest(candidate.pullRequest);
						return (
							<label key={candidate.pullRequest.url} className="review-agent">
								<input type="radio" name="check-out-pull-request" checked={index === picked} onChange={() => onPick(index)} />
								<span className="review-agent-name">{name}</span>
								<span className="review-agent-state">{candidate.refused === null ? notes.join(", ") : ["cannot be opened here", ...notes].join(", ")}</span>
							</label>
						);
					})}
				</fieldset>
			) : (
				<p className="dialog-note check-out-pull-request">
					<span className="review-agent-name">{describePullRequest(option.pullRequest).name}</span>
					{describePullRequest(option.pullRequest).notes.length > 0 && <span className="review-agent-state"> ({describePullRequest(option.pullRequest).notes.join(", ")})</span>}
				</p>
			)}
			<WorkflowField options={workflows} chosen={workflow} disabled={submission.running} onPick={onPickWorkflow} />
			{/* The Agent field shows only while a workflow decides the agent: otherwise none starts. Another can be picked in its place. */}
			{plan.source !== "pick" && <CheckOutAgentField plan={plan} saved={saved} signIns={props.signIns ?? null} onPickAgent={props.onPickAgent} onEditPrompt={props.onEditPrompt} />}
			{tag && <TagField tags={tag.tags} chosen={tag.chosen} disabled={submission.running} onPick={tag.onPick} />}
			{option.refused !== null
				? <p className="dialog-note" role="status">{option.refused}</p>
				: <p className="dialog-note">Opens the pull request's branch in its own worktree and links it to {keyLabel}, then shows its Pull request tab. Timber never asks anything here: what it cannot decide, it says.</p>}
		</OperationDialog>
	);
}

/**
 * Check out PR, opened from a card on the issues board. The card's issue and
 * its pull requests are kept as the board had them when it opened. The
 * workflows are read as New worktree reads them (`readWorkflows` of its
 * controller), when the dialog opens and after a run that failed. Like
 * every dialog, it is shown only while Timber is ready (`Dialogs`).
 */
export function CheckOutPullRequestDialog({ request }: { request: Extract<DialogRequest, { kind: "check-out-pull-request" }> }) {
	const store = useStore();
	const state = useAppState();
	const trackers = state.issueBoards[request.repository]?.trackers;
	const [choice] = useState(() => checkOutChoice(request.issue, trackers?.ok ? trackers.githubRepository : null));
	const [picked, setPicked] = useState(() => (choice === null ? 0 : firstOption(choice)));
	// A pull request checked out here is one to review, so it starts on Review while that tag exists.
	const [tag, setTag] = useState(() => reviewTagId(state.preferences.tags));
	const [workflowPick, setWorkflowPick] = useState<string | null>(null);
	const [kept, setKept] = useState<KeptCheckOut | null>(null);
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());
	// Its workflows and the overrides of their agents are used, never its shared pick: with no workflow that decides, none starts. It keeps its own tag.
	const [controller] = useState(() => createWorktreeDialogController(store, request.repository, submission));
	const { workflows, overrides, prompts } = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
	const saved: CheckOutAgents = { agents: state.preferences.agents, multiplexers: state.preferences.multiplexers, locations: state.agentLocations };
	/** The plan a run with `workflow` starts, with the picks and the prompt as the controller holds them now. */
	const planFor = (workflow: string | null) => {
		const now = controller.getState();
		return withEditedPrompt(checkOutPlan(workflows, workflow, saved, overrideOf(now.overrides, workflow)), editedPromptOf(now.prompts, workflow));
	};

	useEffect(() => {
		if (choice === null) store.closeDialog();
		else {
			void controller.readWorkflows();
			// For the marks of the agents the Agent field offers in place of a workflow's.
			void controller.locateAgents();
			controller.readSignIns();
		}
	}, [choice, controller, store]);
	if (choice === null) return null;

	/** Another pull request or workflow names another run: the kept worktree and the failure on screen go. */
	const edit = () => {
		setKept(null);
		submission.clearFailure();
	};

	const run = () => {
		const option = choice.options[picked];
		// A second submit while one runs does nothing, so it reads nothing either.
		if (!option || option.refused !== null || submission.getState().running) return;
		const workflow = checkOutWorkflow(workflows, workflowPick, kept);
		// The agent as planned when the person submitted, as New worktree does.
		const agent = checkOutAgent(planFor(workflow), kept);
		const onKept = (worktree: KeptWorktree) => setKept({ ...worktree, agent });
		void submission.submit(() => runCheckOut(store, checkOutRequest(request.repository, choice, option.pullRequest, workflow), option.pullRequest, { tag, agent, kept, onKept }))
			.then(worked => {
				// Reading runs Timber, so the list is read again only when a failure may have come from the settings.
				if (!worked) void controller.readWorkflows();
			});
	};

	return (
		<CheckOutDialogView
			repository={request.repository}
			keyLabel={issueKeyLabel(request.issue.tracker, request.issue.key)}
			choice={choice}
			picked={picked}
			onPick={index => {
				setPicked(index);
				edit();
			}}
			submission={submissionState}
			tag={{ tags: state.preferences.tags, chosen: tag, onPick: setTag }}
			workflows={workflows}
			workflowPick={workflowPick}
			onPickWorkflow={pick => {
				setWorkflowPick(pick);
				edit();
			}}
			kept={kept}
			setupWait={state.setupWaits[request.repository]}
			saved={saved}
			signIns={state.agentSignIns}
			overrides={overrides}
			onPickAgent={(pick, workflow) => {
				controller.pickAgent(pick, workflow);
				// A kept run starts the agent picked now, and keeps its worktree, so its setup still runs.
				if (kept !== null) setKept(keptWithPlan(kept, planFor(workflow)));
			}}
			prompts={prompts}
			onEditPrompt={(text, workflow) => {
				controller.editPrompt(text, workflow);
				if (kept !== null) setKept(keptWithPlan(kept, planFor(workflow)));
			}}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		/>
	);
}
