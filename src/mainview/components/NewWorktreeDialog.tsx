import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { DialogKind } from "../../shared/dialog-frames";
import { type SetupWait, waitsForSetup } from "../../shared/setup-wait";
import type { AgentSetting } from "../../shared/agent";
import type { Repository } from "../../shared/model";
import { arenasUnavailable } from "../arena-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import { type NewWorktreeMode, repositoryPick } from "../store/state";
import type { SubmissionState } from "../store/submission";
import { OperationDialog } from "./OperationDialog";
import { ModeSwitch, type PickedBy } from "./worktree-modes/ModeSwitch";
import { useArenaMode } from "./worktree-modes/arena";
import type { AgentLocation, RepositoryPick } from "../../shared/agent-lookup";
import type { AgentSignIn } from "../../shared/agent-sign-in";
import { type AgentPick, type AgentPlan, type WorkflowDecision, agentOptionLabel, agentPickHint, followUps, offersWorkflowPrompt, promptBlocksRun, replacedPrompt, signInChoice, startingAgent, workflowAgentHint } from "./worktree-modes/agent-choice";
import { executableName } from "../../shared/agent-registry";
import { replacementPromptProblem } from "../../shared/open-request";
import { displayText } from "../../shared/timber-record";
import { primaryPlace } from "../sign-in-format";
import { SignInDialog } from "./SignInDialog";
import { WORKFLOW_AGENT_OPTION, createWorktreeDialogController, pickOfOption } from "./worktree-modes/dialog-controller";
import { useExistingBranchMode } from "./worktree-modes/existing-branch";
import type { WorktreeDialogMode } from "./worktree-modes/mode";
import { useNewBranchMode } from "./worktree-modes/new-branch";

interface AgentFieldProps {
	/** The agents saved in Settings, Agents, in menu order. */
	agents: readonly AgentSetting[];
	/** The multiplexers saved in Settings, Multiplexers, offered after the agents. */
	multiplexers?: readonly AgentSetting[];
	/** Whether each agent's executable was found, as last looked for, or null before the first look. */
	locations: readonly AgentLocation[] | null;
	/** Whether each agent is signed in, as last asked, or null before that. */
	signIns: readonly AgentSignIn[] | null;
	/** Where the agent that will start comes from: the pick, the workflow, or an agent picked in the workflow's place. */
	plan: AgentPlan;
	/** The agent the repository names as its default. */
	repositoryAgent: RepositoryPick;
	/** A name, null for None, or undefined for the workflow's own agent. */
	onPick: (pick: AgentPick) => void;
	/** Edit the workflow's prompt. No Prompt field when left out. */
	onPrompt?: ((text: string) => void) | undefined;
	/** Open the Sign in dialog for the chosen agent when it says it is signed out (issue 348). No Sign in when left out. */
	onSignIn?: ((asked: { agent: string; login: string }) => void) | undefined;
}

/**
 * The Agent field, shared by every mode: each saved agent, marked when its
 * executable was not found or cannot start, or it is signed out, then the
 * multiplexers, then None. When the picked workflow decides the agent, it
 * is the default: its own agent, an option named after the workflow and the
 * command it runs, or None for a workflow that turns the agent off. Any other can still be
 * picked in its place (issue 769), and the hint says which starts.
 */
export function AgentField({ agents, multiplexers = [], locations, signIns, plan, repositoryAgent, onPick, onPrompt, onSignIn }: AgentFieldProps) {
	const { value, decided } = agentFieldValue(plan);
	const signIn = onSignIn ? signInChoice(plan, locations, signIns) : null;
	return (
		<>
			<label className="field">
				<span className="field-label">{multiplexers.length > 0 ? "Agent or multiplexer" : "Agent"}</span>
				<select className="field-input" name="agent" value={value} onChange={event => onPick(pickOfOption(event.target.value))}>
					{decided?.kind === "command" && <option value={WORKFLOW_AGENT_OPTION}>{`The ${plan.workflow} workflow's agent (${displayText(executableName(decided.executable))})`}</option>}
					{agents.map(agent => <option key={agent.name} value={agent.name}>{agentOptionLabel(agent, locations, signIns)}</option>)}
					{multiplexers.map(multiplexer => <option key={multiplexer.name} value={multiplexer.name}>{`${multiplexer.name} (multiplexer)`}</option>)}
					<option value="">{decided?.kind === "none" ? "None (set by the workflow)" : "None"}</option>
				</select>
				<span className="field-hint">{plan.source === "pick" ? agentPickHint(agents, locations, plan, repositoryAgent, signIns) : workflowAgentHint(plan, locations, signIns)}</span>
			</label>
			{signIn !== null && (
				<div className="agent-field-sign-in">
					<button type="button" className="button quiet" aria-label={`Sign in to ${signIn.agent}`} onClick={() => onSignIn!(signIn)}>Sign in…</button>
				</div>
			)}
			{onPrompt && offersWorkflowPrompt(plan) && <WorkflowPromptField plan={plan} onPrompt={onPrompt} />}
		</>
	);
}

/** What the Agent field's select shows for a plan, and what the workflow decides when one does. */
function agentFieldValue(plan: AgentPlan): { value: string; decided: WorkflowDecision | null } {
	if (plan.source === "workflow") return { value: plan.kind === "command" ? WORKFLOW_AGENT_OPTION : "", decided: plan };
	return { value: plan.agent?.name ?? "", decided: plan.source === "override" ? plan.decided : null };
}

/**
 * The workflow's prompt. It starts on the prompt read from the workflow's
 * arguments and can be edited. With the workflow's own agent, the edit takes
 * the old prompt's place in its command, and left empty the agent starts
 * without it (issue 1202). With an agent picked in its place, it is sent to
 * that one once it is ready, with Enter, and left empty nothing is sent
 * (issue 769).
 */
function WorkflowPromptField({ plan, onPrompt }: { plan: Extract<AgentPlan, { source: "workflow" | "override" }>; onPrompt: (text: string) => void }) {
	const edited = replacedPrompt(plan);
	const problem = edited === undefined ? null : replacementPromptProblem(edited);
	const hint = plan.source === "workflow"
		? "An edit replaces it for this run only; empty starts the agent without it."
		: `Sent to ${plan.agent?.name ?? "the agent"} with Enter once it is ready; empty sends nothing.`;
	return (
		<label className="field">
			<span className="field-label">Prompt</span>
			<textarea className="field-input workflow-prompt" name="workflow-prompt" rows={3} value={plan.prompt} aria-invalid={problem !== null} onChange={event => onPrompt(event.target.value)} />
			<span className={problem === null ? "field-hint" : "field-hint error"}>{problem ?? `The ${plan.workflow} workflow's prompt, read from its agent's arguments. ${hint}`}</span>
		</label>
	);
}

interface WorktreeDialogFrameProps {
	/** The kind its size and place are remembered by (`DIALOG_KINDS`). "new-worktree" unless given. */
	kind?: DialogKind;
	repository: Repository;
	/** The dialog's title. "New worktree in <repository>" unless given. */
	title?: string;
	modes: readonly WorktreeDialogMode[];
	/** The position of the mode on screen in `modes`. */
	selected: number;
	submission: SubmissionState;
	/** The agents saved in Settings, Agents. */
	agents: readonly AgentSetting[];
	/** The multiplexers saved in Settings, Multiplexers. */
	multiplexers?: readonly AgentSetting[];
	/** Whether each agent's executable was found (`AppState.agentLocations`). */
	agentLocations: readonly AgentLocation[] | null;
	/** Whether each agent is signed in (`AppState.agentSignIns`). Nothing is marked signed out when left out. */
	agentSignIns?: readonly AgentSignIn[] | null;
	/** Where the agent that will start after a worktree is created comes from, for a run with the given workflow. */
	plan: (workflow: string | null) => AgentPlan;
	/** The agent the repository names as its default (`repositoryPick`). */
	repositoryAgent: RepositoryPick;
	/** Whether an agent waits for setup, as Timber's settings were last read (`AppState.setupWaits`). Both ways are said while unread. */
	setupWait?: SetupWait | undefined;
	onSelect: (index: number) => void;
	/** Pick an agent for a run with the given workflow (see `WorktreeDialogController.pickAgent`). */
	onPickAgent: (pick: AgentPick, workflow: string | null) => void;
	/** Edit the workflow's prompt (see `WorktreeDialogController.editPrompt`). */
	onEditPrompt?: (text: string, workflow: string) => void;
	/** Open the Sign in dialog for the chosen agent (issue 348). No Sign in when left out. */
	onSignIn?: (asked: { agent: string; login: string }) => void;
	/** Put aside while a login it started runs (`AppState.signInWait`): closed, with everything in it kept. */
	parked?: boolean;
	/** Run the mode on screen. */
	onSubmit: (mode: WorktreeDialogMode) => void;
	onClose: () => void;
}

/**
 * The worktree dialog as a drawing of its modes: one `OperationDialog` for
 * whichever mode is selected, with the Agent field under the mode's own
 * fields, unless the mode starts its own agents. The switch shows only when
 * there is a choice. It takes the height of what it shows, up to the
 * window's, where its fields scroll (issue 1202); its submit button keeps one
 * width across modes and steps.
 */
export function WorktreeDialogFrame(props: WorktreeDialogFrameProps) {
	const { kind = "new-worktree", repository, modes, selected, submission, agents, agentLocations, agentSignIns = null, onSelect, onPickAgent, onSubmit, onClose } = props;
	const mode = modes[selected] ?? modes[0];
	const focusFields = useFieldsFocus(mode?.label ?? "", mode?.outcome === true);
	if (!mode) return null;
	const plan = props.plan(mode.workflow);
	const agent = startingAgent(plan);
	return (
		<OperationDialog
			kind={kind}
			title={props.title ?? `New worktree in ${repository.name}`}
			className="steady worktree-dialog"
			focusFields={focusFields.request}
			headerAside={modes.length > 1 && (
				<ModeSwitch
					labels={modes.map(candidate => candidate.label)}
					selected={modes.indexOf(mode)}
					disabled={submission.running}
					onSelect={(index, by) => {
						onSelect(index);
						focusFields.picked(by);
					}}
					unavailable={modes.map(candidate => typeof candidate.unavailable === "string")}
					notes={modes.map(candidate => candidate.unavailable)}
				/>
			)}
			command={mode.command}
			followUps={mode.ownFollowUps ?? followUps(agent, mode.agentStart, mode.setupStart, mode.worktree, mode.workflow, props.setupWait ? waitsForSetup(props.setupWait, mode.workflow) : null)}
			failureNote={mode.failureNote}
			submission={submission}
			submitLabel={mode.submitLabel}
			reserveLabels={modes.flatMap(candidate => candidate.submitLabels)}
			runningLabel={mode.runningLabel}
			showElapsed={mode.elapsed === true}
			failureTitle={mode.failureTitle}
			canSubmit={mode.canSubmit && (mode.ownFollowUps !== undefined || !promptBlocksRun(agent, mode.agentStart))}
			onSubmit={() => onSubmit(mode)}
			onClose={onClose}
			parked={props.parked === true}
		>
			{/* Keyed by mode, so a switch mounts the new mode's fields afresh, with none of the last mode's field state. */}
			<Fragment key={mode.label}>{mode.fields}</Fragment>
			{!mode.ownFollowUps && <AgentField agents={agents} multiplexers={props.multiplexers ?? []} locations={agentLocations} signIns={agentSignIns} plan={plan} repositoryAgent={props.repositoryAgent} onPick={pick => onPickAgent(pick, mode.workflow)} onPrompt={props.onEditPrompt && mode.workflow !== null ? text => props.onEditPrompt!(text, mode.workflow!) : undefined} onSignIn={props.onSignIn} />}
		</OperationDialog>
	);
}

/**
 * Whether the form shows again in the same mode, as after New branch's "Back
 * to the form": the mode showed an outcome and now shows its form. Its first
 * field takes the keyboard then, as the button that had it is gone.
 */
export function formShownAgain(before: Pick<WorktreeDialogMode, "label" | "outcome">, after: Pick<WorktreeDialogMode, "label" | "outcome">): boolean {
	return before.label === after.label && before.outcome === true && after.outcome !== true;
}

/**
 * When the frame puts the keyboard in the mode's first field, past the
 * dialog's opening: after a mode is clicked on the switch, and when the
 * form shows again in the same mode. A mode chosen with the arrow keys
 * leaves the keyboard on the switch, so the arrows go on changing it.
 */
function useFieldsFocus(label: string, outcome: boolean) {
	const [request, setRequest] = useState(0);
	const ask = () => setRequest(count => count + 1);
	const shown = useRef({ label, outcome });
	useEffect(() => {
		const after = { label, outcome };
		if (formShownAgain(shown.current, after)) ask();
		shown.current = after;
	}, [label, outcome]);
	return {
		request,
		picked: (by: PickedBy) => {
			if (by === "pointer") ask();
		},
	};
}

/** The position of each mode on the switch. */
const MODE_INDEX: Record<NewWorktreeMode, number> = { new: 0, existing: 1, arena: 2 };

/**
 * The mode the dialog opens on: the one asked for, or New branch when that is
 * Arena and the Timber found has no arenas for apps.
 */
export function openingMode(asked: NewWorktreeMode, arenas: string | null): number {
	return asked === "arena" && arenas !== null ? MODE_INDEX.new : MODE_INDEX[asked];
}

/**
 * The dialog behind the "+" of a repository. Its controller
 * (./worktree-modes/dialog-controller.ts) owns which mode is selected and the
 * agent to start, which all modes share, and runs the one submission. Each
 * mode brings its fields, its command, and what running it means. Add a mode
 * by adding its hook to `modes`.
 */
export function NewWorktreeDialog({ repository, initialMode = "new", selector = "", workflow = null, note = null }: { repository: Repository; initialMode?: NewWorktreeMode; selector?: string; workflow?: string | null; note?: string | null }) {
	const store = useStore();
	const { submission, state } = useSubmission(() => store.closeDialog());
	const [controller] = useState(() =>
		createWorktreeDialogController(store, repository.path, submission, openingMode(initialMode, arenasUnavailable(store.getState().arenas[repository.path]))));
	const { selected, workflows, tag } = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
	const tags = useAppState().preferences.tags;
	// One Tag field for every mode, under its Name field, so the choice stays when another mode shows.
	const tagChoice = { tags, chosen: tag, onPick: controller.pickTag };
	// Read once when the dialog opens: each read runs Timber, and file watching reads the repository again often.
	// The controller reads again after a run fails, when the settings may have changed.
	// The agents are looked for again too, as one may have been installed since the app started, and asked whether
	// they are signed in unless that was asked a moment ago.
	useEffect(() => {
		void controller.readWorkflows();
		void controller.locateAgents();
		controller.readSignIns();
	}, [controller]);
	const modes = [
		useNewBranchMode(repository, submission, workflows, selected === MODE_INDEX.new, tagChoice, workflow),
		useExistingBranchMode(repository, submission, workflows, tagChoice, selector, workflow, note),
		useArenaMode(repository, submission, selected === MODE_INDEX.arena, tagChoice),
	];
	const app = useAppState();
	const { preferences: { agents, multiplexers }, agentLocations, agentSignIns } = app;
	// The agent whose Sign in dialog shows over this one, and the login it shows (issue 348).
	const [signingIn, setSigningIn] = useState<{ agent: string; login: string } | null>(null);
	const place = primaryPlace(repository);
	return (
		<>
		{signingIn !== null && place !== null && (
			<SignInDialog
				agent={signingIn.agent}
				login={signingIn.login}
				place={place}
				onClose={() => setSigningIn(null)}
				onRun={() => {
					setSigningIn(null);
					void store.signInAgent({ agent: signingIn.agent, shown: signingIn.login, repository: place.repository, worktree: place.worktree }, "new-worktree");
				}}
			/>
		)}
		<WorktreeDialogFrame
			repository={repository}
			modes={modes}
			selected={selected}
			submission={state}
			agents={agents}
			multiplexers={multiplexers}
			agentLocations={agentLocations}
			agentSignIns={agentSignIns}
			plan={controller.plan}
			repositoryAgent={repositoryPick(app, repository.path)}
			setupWait={app.setupWaits[repository.path]}
			onSelect={controller.select}
			onPickAgent={controller.pickAgent}
			onEditPrompt={controller.editPrompt}
			{...(place === null ? {} : { onSignIn: setSigningIn })}
			parked={app.dialog === null && app.signInWait !== null}
			onSubmit={mode => void controller.submit(mode)}
			onClose={() => store.closeDialog()}
		/>
		</>
	);
}
