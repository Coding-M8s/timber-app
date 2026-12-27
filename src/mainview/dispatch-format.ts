import type { PlannedRace, PlannedRacer, RaceSources, RacerDraft } from "./race-format";
import { raceProblem, racersOfPlan } from "./race-format";
import { judgeRacer, raceCommands } from "../shared/race";
import { mergeBaseCommand } from "../shared/stacked-start";
import { type AgentSetting, findAgent } from "../shared/agent";
import { type ModelChoice, choiceOf } from "../shared/agent-model";
import { type AgentLocation, type RepositoryPick, describeNoDefaultAgent, whyNoDefaultAgent } from "../shared/agent-lookup";
import {
	type DispatchFailure, type DispatchIssue, type DispatchState, type DispatchTask, type DispatchedWorker, type Implementer, type ImplementerRule, type IssueRef, type TaskRef,
	dispatchWorktreeRequest, isFix, sameIssue, sameTask, worktreeOfIssue,
} from "../shared/dispatch";
import { type NotOffered, programByName, whyCommandNotOffered } from "../shared/dispatch-offer";
import { describeNotDispatched } from "../shared/agent-rules";
import { issueWait, saysBlocked } from "../shared/dispatch-queue";
import type { SuggestedIssue } from "../shared/issue-search";
import type { IssueTracker, Repository, Worktree } from "../shared/model";
import { type SetupWait, waitsForSetup } from "../shared/setup-wait";
import type { ArenaModelSuggestions } from "./arena-models-format";
import { newWorktreeCommand } from "./base-read-format";
import { type AgentPlan, plannedAgent, setupCommand, startingAgent } from "./components/worktree-modes/agent-choice";
import { type WorkflowOptions, chosenWorkflow } from "./components/worktree-modes/workflow-choice";
import { deletedRole, roleHolder, ruleHolder, whyCrewAgentMissing } from "../shared/crew-role-words";
import { type ModelFields, type ModelPick, modelAsked, whyChoiceDropped } from "./dispatch-models";
import { PLAN_UNKNOWN, STARTS_WITH_PLACE, describeWait } from "./dispatch-queue-format";
import { type StackFrom, type StartListing, isLocalStart, offeredStart } from "../shared/stacked-start";
import { worktreeLabel } from "./format";
import { TRACKER_NAMES, issueKeyLabel } from "./issue-format";
import { type LabelMatch, NO_LABEL_MATCH, describeLabelMatch, matchLabelRule } from "./label-rules-format";
import { agentAfterSetupNote, describeAgentHeldBack } from "./setup-format";
import { describeBlock, joinNames, otherAssignee, startWorkChoice } from "./start-work-format";

/**
 * Dispatch (issue 1091) in the window: the dialog's rows, what each would
 * start, the commands, and the board's words about how it went. Pure, so it
 * is tested without a window.
 */

export const DISPATCH_LABEL = "Dispatch\u2026";
export const dispatchTitle = (repository: string) => `Dispatch in ${repository}`;
/** Beside a quick fix that started nothing: Dispatch opens with it typed in. */
export const DISPATCH_AGAIN = "Edit and dispatch again";
export const PICK_ANOTHER_AGENT = "Pick another agent.";
export const DISPATCH_TEXT = "Each issue gets its own worktree and one agent, which runs the workflow you choose.";
/** Said after it at the desktop, where a task can be typed (issue 1233). */
export const QUICK_FIX_TEXT = "A quick fix needs no issue: its agent is sent what you type.";
export const STARTS_NOW = "Starts now";
export const LEFT_OUT = "Left out";
export const HAS_WORKTREE = "Has a worktree";
/** Where the command goes while no issue is ticked and no quick fix is typed. */
export const NOTHING_TICKED = "Tick an issue or add a task to see the command it runs.";

/** The Dispatch button's words: how many issues it starts. */
export const dispatchSubmitLabel = (count: number) => count === 0 ? "Dispatch" : `Dispatch ${count}`;

/**
 * What the person chose for one issue. `agent` is a saved agent's name, null
 * for the workflow's own, or undefined while untouched: the agent of the
 * crew's label rule for the issue (issue 1240), else the crew's implementer
 * (issue 1231), else the workflow's own or the default agent.
 */
export interface RowChoice {
	ticked: boolean;
	/** Which tick it was, counted up: the issues start in this order. */
	turn?: number;
	workflow: string | null;
	agent: string | null | undefined;
	/** The Model and Effort fields, once one was touched. */
	fields?: ModelFields;
	/** Set once the person chose to start it from its blocker's branch (issue 1241). */
	stacked?: boolean;
	/** Set while the person races it (issue 1244): its agents, in place of the row's one. */
	racers?: RacerDraft[] | undefined;
}

/** A row nobody touched: not ticked, and, as Start work begins, no workflow. */
export const UNTOUCHED: RowChoice = { ticked: false, workflow: null, agent: undefined };

/** The dialog's choices, by `rowKey`. */
export type RowChoices = Readonly<Record<string, RowChoice>>;

export const rowKey = (issue: IssueRef) => `${issue.tracker}:${issue.key}`;

/** What every row is read against. */
export interface DispatchSources {
	/** This repository's github.com "owner/name", or null. */
	githubRepository: string | null;
	worktrees: readonly Worktree[];
	/** The repository's primary checkout and remotes, which a start from a blocker's branch reads (issue 1241). */
	repository?: Pick<Repository, "path" | "remotes">;
	/** The tasks whose worktree is being made or comes next. */
	starting: readonly TaskRef[];
	/** The tasks already in the queue, those in `starting` too. */
	queue: readonly TaskRef[];
	/** How many more issues can start at once, with the limit in the dialog. */
	free: number;
	/** What a race (issue 1244) is judged against. Left out where nothing can be raced. */
	race?: RaceSources;
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	repositoryAgent: RepositoryPick;
	workflows: WorkflowOptions;
	/** The saved agents Dispatch does not offer (issue 1232), as the desktop judged them. */
	notOffered: readonly NotOffered[];
	/** The implementer of the crew this Dispatch starts on (issues 1231 and 1237), as the desktop judged it. */
	implementer?: Implementer | undefined;
	/** That crew's label rules in order (issue 1240), as the desktop judged them. */
	labelRules?: readonly ImplementerRule[] | undefined;
	/** Each arena tool's models as read so far, by `--tool` value. */
	models?: Readonly<Record<string, ArenaModelSuggestions>>;
}

export interface DispatchRow {
	key: string;
	issue: SuggestedIssue;
	/** The issue's key as the app writes it: "#41", "TIM-88". */
	label: string;
	/** Whether it can be ticked. When not, `note` says why. */
	open: boolean;
	ticked: boolean;
	/** Which tick it was, for the order they start in. */
	turn: number;
	note: string;
	workflow: string | null;
	/** The agent of the label rule the issue follows (issue 1240), or null. */
	ruleAgent: string | null;
	/** The blocker's branch it can start from (issue 1241), or null. */
	offer: StackFrom | null;
	/** The offer, once chosen. */
	from: StackFrom | null;
	/** Its race (issue 1244) while it is raced, or null. */
	race: PlannedRace | null;
	plan: AgentPlan;
	/** The Model and Effort fields of a ticked row whose agent takes a model, or null (issue 1226). */
	model: ModelPick | null;
	/** What those come to: nothing for the agent's own. */
	choice: ModelChoice;
	/** The agent's command with the choice, or null without one. */
	command: string | null;
	/** Why Dispatch does not start the agent a ticked row would start, or null (issue 1232). */
	barred: string | null;
	/** Whether the row's agent is the crew's, by a label rule or as the implementer. */
	fromCrew: boolean;
	/** What a ticked row says of the crew: the label that chose its agent, and what is not used as the crew has it. Null for nothing. */
	crewNote: string | null;
	/** Why a ticked row has no agent to start as chosen, or null when it has one. Dispatch is off meanwhile. */
	problem: string | null;
}

/** Why an issue cannot be ticked, or null when it can. */
export function whyNotTickable(issue: SuggestedIssue, sources: Pick<DispatchSources, "githubRepository" | "worktrees" | "starting" | "queue">): string | null {
	// A blocked issue can be ticked: it waits in the queue.
	const choice = startWorkChoice({ ...issue, blocked: false }, sources.githubRepository);
	if (choice === null || worktreeOfIssue(sources.worktrees, issue) !== undefined) return HAS_WORKTREE;
	if (sources.starting.some(other => sameTask(other, issue))) return "Being dispatched";
	if (sources.queue.some(other => sameTask(other, issue))) return "Queued";
	const other = otherAssignee(issue);
	if (other !== null) return `Assigned to ${other}`;
	return choice.ok ? null : choice.reason;
}

/** Why a plan starts no agent, or null when it starts one: the workflow turns it off, or there is no default agent. */
function whyNoAgent(plan: AgentPlan, sources: Pick<DispatchSources, "agents" | "locations" | "repositoryAgent">): string | null {
	if (startingAgent(plan) !== null) return null;
	if (plan.source === "workflow") return `The ${plan.workflow} workflow turns the agent off. Pick an agent.`;
	const why = describeNoDefaultAgent(whyNoDefaultAgent(sources.agents, sources.locations, sources.repositoryAgent));
	return sources.agents.length === 0 ? why : `${why} Pick an agent.`;
}

const planOf = ({ workflow, agent }: { workflow: string | null; agent: string | undefined }, sources: DispatchSources) =>
	plannedAgent(sources.agents, sources.locations, agent, sources.workflows, workflow, sources.repositoryAgent, [], agent);

/** What was chosen for a row, or for a typed task, apart from its workflow. */
type Chosen = Pick<RowChoice, "agent"> & { fields?: ModelFields | undefined };

/** What a row starts, and the crew's part in it. */
interface RowPlan {
	plan: AgentPlan;
	/** The role the agent comes from untouched. */
	crew: Implementer | ImplementerRule | null;
	/** The role whose model and effort the row's agent starts at, picked by name too. */
	filled: Implementer | ImplementerRule | null;
	/** Whether no agent was picked for the row, the workflow's own included, so the crew decides. */
	untouched: boolean;
}

/**
 * What a row starts. A pick wins, then the workflow's own agent when it was
 * asked for, then the agent of the label rule the issue follows, then the
 * crew's implementer. A deleted implementer counts as none.
 */
function rowPlan({ agent }: Chosen, workflow: string | null, sources: DispatchSources, rule: ImplementerRule | null): RowPlan {
	const own = planOf({ workflow, agent: undefined }, sources);
	if (agent === null && own.source === "workflow") return { plan: own, crew: null, filled: null, untouched: false };
	const implementer = sources.implementer === undefined || sources.implementer.deleted ? null : sources.implementer;
	const picked = agent ?? undefined;
	const first = rule ?? implementer;
	const crew = picked === undefined ? first : null;
	const name = picked ?? first?.agent;
	return { plan: name === undefined ? own : planOf({ workflow, agent: name }, sources), crew, filled: [rule, implementer].find(role => role !== null && role.agent === name) ?? null, untouched: picked === undefined };
}

/** Why the crew's agent for a row cannot start as it is, as a sentence, or null. Another agent never takes its place by itself. */
function whyNotCrewAgent(role: Implementer | ImplementerRule, { agents, locations }: DispatchSources): string | null {
	const { agent, why } = role;
	if (why !== undefined) return `${why} ${PICK_ANOTHER_AGENT}`;
	const holder = "label" in role ? ruleHolder(role.label) : roleHolder("implementer");
	const saved = findAgent(agents, agent);
	if (saved === null) return `${agent}, ${holder}, is not an agent the desktop can start. ${PICK_ANOTHER_AGENT}`;
	const missing = whyCrewAgentMissing(holder, saved, locations);
	return missing === null ? null : `${missing} ${PICK_ANOTHER_AGENT}`;
}

/** That the implementer a row would have started on is deleted, or null. */
function deletedImplementerNote({ plan, crew, untouched }: RowPlan, { implementer }: DispatchSources): string | null {
	if (!implementer?.deleted || !untouched || crew !== null) return null;
	return `${deletedRole("implementer", implementer.agent)}, so ${plan.source === "workflow" ? "the workflow's choice stands" : "the default agent is used"}.`;
}

/** That the model or effort of the role a row's agent starts at is left out, or null. */
function droppedNote(choice: Chosen, { plan, filled }: RowPlan, sent: ModelChoice): string | null {
	if (filled === null || choice.fields !== undefined) return null;
	const dropped = whyChoiceDropped(plan, choiceOf(filled), sent);
	return dropped === null ? null : `The ${"label" in filled ? "label rule" : "crew"}'s model or effort is left out for ${filled.agent}: ${dropped}.`;
}

/** What a ticked row says of the crew, each sentence that applies. */
function crewNote(choice: Chosen, planned: RowPlan, match: LabelMatch, sent: ModelChoice, sources: DispatchSources): string | null {
	// Once an agent is picked for the row, the label chose nothing.
	const label = planned.untouched ? describeLabelMatch(match, planned.crew !== null ? "implementer" : planned.plan.source === "workflow" ? "workflow" : "default") : null;
	const notes = [label, deletedImplementerNote(planned, sources), droppedNote(choice, planned, sent)].filter(note => note !== null);
	return notes.length === 0 ? null : notes.join(" ");
}

/** Why Dispatch does not start a plan's agent, or null: the saved agent picked, or the workflow's own command, judged here by its name. */
function whyBarred(plan: AgentPlan, notOffered: readonly NotOffered[]): string | null {
	if (plan.source !== "workflow") {
		const found = notOffered.find(({ name }) => name === plan.agent?.name);
		return found === undefined ? null : describeNotDispatched(found.name, found.why);
	}
	if (plan.kind !== "command") return null;
	const why = whyCommandNotOffered({ executable: plan.executable, arguments: plan.args, chosen: undefined }, programByName, {});
	return why === null ? null : describeNotDispatched(`the ${plan.workflow} workflow's agent`, why);
}

/** One line for each reason, naming the saved agents it keeps out of the list. */
export function describeNotOffered(notOffered: readonly NotOffered[]): string[] {
	return [...new Set(notOffered.map(({ why }) => why))].map(why => describeNotDispatched(joinNames(notOffered.filter(agent => agent.why === why).map(agent => agent.name)), why));
}

/** What an issue's row or a quick fix's would start, from its workflow and agent and the Model and Effort fields. */
export interface PlannedStart {
	plan: AgentPlan;
	model: ModelPick | null;
	choice: ModelChoice;
	command: string | null;
	barred: string | null;
	fromCrew: boolean;
	crewNote: string | null;
	problem: string | null;
}

type AskedOfRow = Omit<PlannedStart, "plan" | "fromCrew">;

/** A row that is not ticked asks for nothing. */
const NOT_ASKED: AskedOfRow = { model: null, choice: {}, command: null, barred: null, crewNote: null, problem: null };

/** What a ticked row asks of its agent, and what stands in its way. */
function askedOfRow(choice: Chosen, planned: RowPlan, match: LabelMatch, sources: DispatchSources): AskedOfRow {
	const { plan, crew, filled } = planned;
	const asked = modelAsked(plan, choice.fields, sources.models ?? {}, filled === null ? {} : choiceOf(filled));
	const barred = whyBarred(plan, sources.notOffered);
	const problem = barred !== null
		? `${barred} ${PICK_ANOTHER_AGENT}`
		: (crew === null ? null : whyNotCrewAgent(crew, sources)) ?? whyNoAgent(plan, sources) ?? asked.problem;
	return { model: asked.pick, choice: asked.choice, command: asked.command, barred, crewNote: crewNote(choice, planned, match, asked.choice, sources), problem };
}

/** One agent of a race (issue 1244): planned as a row with that agent picked and no workflow, then judged for the arena. */
function plannedRacer({ agent, fields }: RacerDraft, sources: DispatchSources, race: RaceSources): PlannedRacer {
	const { model, choice, problem } = plannedStart({ workflow: null, agent, fields }, true, sources);
	const judged = judgeRacer({ agent, ...choice }, sources.agents, { programOf: programByName, kinds: race.kinds, tools: race.tools, by: race.by });
	return { agent, model, choice, problem: race.barred?.(agent) ?? (judged.ok ? problem : judged.why) };
}

/** A race as its fields show it, and why it cannot start. */
export function plannedRace(drafts: readonly RacerDraft[], sources: DispatchSources, race: RaceSources): PlannedRace {
	const racers = drafts.map(draft => plannedRacer(draft, sources, race));
	return { racers, problem: raceProblem(racers, race) };
}

/** `ticked` is false for a row that starts nothing: its plan shows, with no model and no problem. A typed task has no labels, so no `match`. */
export function plannedStart(choice: Chosen & Pick<RowChoice, "workflow">, ticked: boolean, sources: DispatchSources, match: LabelMatch = NO_LABEL_MATCH): PlannedStart {
	const planned = rowPlan(choice, choice.workflow, sources, match.why === null ? match.rule : null);
	return { plan: planned.plan, fromCrew: planned.crew !== null, ...(ticked ? askedOfRow(choice, planned, match, sources) : NOT_ASKED) };
}

/** The blocker's branch a row can start from (issue 1241), and the same once it is chosen. A row that cannot be ticked has none. */
function startFrom(issue: SuggestedIssue, listing: StartListing | null, ticked: boolean, stacked: boolean | undefined): Pick<DispatchRow, "offer" | "from"> {
	const offer = listing === null ? null : offeredStart(issue, listing);
	return { offer, from: ticked && stacked === true ? offer : null };
}

/** How many of the workers at once a row takes. */
export const placesOfRow = ({ race }: Pick<DispatchRow, "race">) => race?.racers.length ?? 1;

/** The dialog's rows, in the tracker's order. */
export function dispatchRows(issues: readonly SuggestedIssue[], choices: RowChoices, sources: DispatchSources): DispatchRow[] {
	const listSays = saysBlocked(issues);
	const waitOf = ({ issue, from }: DispatchRow) => describeWait({ ...issue, ...issueWait(issue, listSays), ...(from === null ? {} : { from }) });
	const listing = sources.repository === undefined ? null : { issues, truncated: false, repository: { ...sources.repository, worktrees: sources.worktrees as Worktree[] } };
	const rows = issues.map((issue): DispatchRow => {
		const key = rowKey(issue);
		const choice = choices[key] ?? UNTOUCHED;
		const closed = whyNotTickable(issue, sources);
		const ticked = closed === null && choice.ticked;
		const workflow = chosenWorkflow(sources.workflows, choice.workflow);
		const match = matchLabelRule(issue.labels, sources);
		const start = plannedStart({ workflow, agent: choice.agent, fields: choice.fields }, ticked, sources, match);
		const ruleAgent = match.why === null ? match.rule?.agent ?? null : null;
		const race = ticked && choice.racers !== undefined && sources.race !== undefined ? plannedRace(choice.racers, sources, sources.race) : null;
		// A raced row runs no workflow, and its own agent's problems are not its race's.
		const raced = race === null ? {} : { workflow: null, problem: race.problem, barred: null, command: null, crewNote: null };
		return { key, issue, label: issueKeyLabel(issue.tracker, issue.key), open: closed === null, ticked, turn: choice.turn ?? 0, note: closed ?? describeBlock(issue)?.mark ?? LEFT_OUT, workflow, ruleAgent, ...startFrom(issue, closed === null ? listing : null, ticked, choice.stacked), ...start, ...raced, race };
	});
	// Only the ticked ones that wait for nothing take the free places, in the order they were ticked.
	const ready = tickedRows(rows).filter(row => waitOf(row) === null);
	// A race takes a place for each agent, and nothing passes one that waits for them.
	const fits = new Set<DispatchRow>();
	let taken = 0;
	for (const row of ready) {
		taken += placesOfRow(row);
		if (taken > sources.free) break;
		fits.add(row);
	}
	return rows.map(row => row.ticked ? { ...row, note: waitOf(row) ?? (fits.has(row) ? STARTS_NOW : STARTS_WITH_PLACE) } : row);
}

export const CREW_LABEL = "Crew";

/** The "Start from" choice of a blocked issue (issue 1241): waiting, which is how it starts, or the blocker's branch. */
export const START_FROM_LABEL = "Start from";
export const waitForBlocker = (blocker: string) => `Wait for ${blocker}`;
export const startFromBranch = (from: StackFrom) => isLocalStart(from) ? `${from.branch} (not published yet)` : from.branch;
export const CREW_HINT = "For this Dispatch. Crews are made and changed in Settings, Orchestration.";

/**
 * The choices once another crew is picked: a row that follows the crew drops
 * the model and effort touched on the last one's implementer. A row whose
 * agent was picked keeps its own.
 */
export function withCrewPicked(choices: RowChoices): RowChoices {
	return Object.fromEntries(Object.entries(choices).map(([key, { fields, ...choice }]) => [key, choice.agent === undefined || fields === undefined ? choice : { ...choice, fields }]));
}

/** The ticked rows, in the order they were ticked. */
export const tickedRows = (rows: readonly DispatchRow[]) => rows.filter(row => row.ticked).sort((one, other) => one.turn - other.turn);

/** The choices with one row changed. A new tick comes after those before it. */
export function withChoice(choices: RowChoices, key: string, change: Partial<RowChoice>): RowChoices {
	const turn = change.ticked === true ? { turn: 1 + Math.max(0, ...Object.values(choices).map(choice => choice.turn ?? 0)) } : {};
	return { ...choices, [key]: { ...choices[key] ?? UNTOUCHED, ...change, ...turn } };
}

/** What picking a workflow changes: a workflow that sets the agent starts its own, until another is picked in its place. */
export function workflowPicked(workflow: string | null, sources: DispatchSources): Partial<RowChoice> {
	return planOf({ workflow, agent: undefined }, sources).source === "workflow" ? { workflow, agent: undefined } : { workflow };
}

/** The ticked rows, as the request names them: only names, and the model and effort chosen, what the row shows. */
export function dispatchedIssues(rows: readonly DispatchRow[]): DispatchIssue[] {
	return tickedRows(rows).map(({ issue: { tracker, key }, workflow, plan, choice, from, race }) => ({
		tracker, key, workflow, ...(race === null ? { agent: plan.source === "workflow" ? null : plan.agent?.name ?? null, ...choice } : { agent: null, racers: racersOfPlan(race) }), ...(from === null ? {} : { from }),
	}));
}

/** The commands Dispatch runs, one line per task in the order they run, from the same request and argument builder the runner uses. */
export function dispatchCommands(repository: string, tasks: readonly DispatchTask[], agents: readonly AgentSetting[] = []): string[] {
	return tasks.flatMap(task => {
		if (task.racers !== undefined) return raceCommands(task, agents);
		const request = dispatchWorktreeRequest(repository, task);
		if (request === null) return [];
		return [newWorktreeCommand(request, null), ...(isFix(task) || task.from === undefined ? [] : [mergeBaseCommand(task.from)])];
	});
}

/** A quick fix as what starts after the worktrees names it: its branch, its agent, and its command. */
export interface FixFollowUp {
	branch: string;
	brief: string;
	agent: string;
	command: string;
}

/** What starts after the worktrees: each command once, with the issues and quick fixes it starts for. */
export function dispatchFollowUps(rows: readonly DispatchRow[], wait: SetupWait | undefined, fixes: readonly FixFollowUp[] = []): { note: string; command: string }[] {
	const lines = new Map<string, { command: string; labels: string[]; note: (issues: string) => string }>();
	const add = (id: string, label: string, command: string, note: (issues: string) => string) => {
		const line = lines.get(id) ?? { command, labels: [], note };
		line.labels.push(label);
		lines.set(id, line);
	};
	// A race's (issue 1244) setup is run by `arena new`, and its agents by the arena's own launch.
	const ticked = tickedRows(rows).filter(row => row.race === null);
	for (const { label, workflow } of [...ticked, ...fixes.map(fix => ({ label: fix.branch, workflow: null }))]) {
		add(`setup ${workflow ?? ""}`, label, setupCommand(null, workflow), issues => `Then, if Timber left setup scripts to run, runs them in a terminal in the worktree of ${issues}:`);
	}
	const agentLine = (name: string, workflow: string | null, label: string, command: string) => {
		const waits = wait === undefined ? null : waitsForSetup(wait, workflow);
		add(`agent ${name} ${waits} ${command}`, label, command, issues => agentAfterSetupNote(name, `in the worktree of ${issues}`, waits));
	};
	for (const { label, workflow, plan, command: chosen, barred } of ticked) {
		const agent = barred === null ? startingAgent(plan) : null;
		if (agent === null) continue;
		agentLine(agent.label, workflow, label, chosen ?? agent.command);
		if (agent.prompt !== undefined) add(`prompt ${workflow} ${agent.label}`, label, agent.prompt, issues => `Then sends the ${workflow} workflow's prompt to ${agent.label} for ${issues} once it is ready, with Enter:`);
	}
	for (const { branch, brief, agent, command } of fixes) {
		agentLine(agent, null, branch, command);
		add(`brief ${branch}`, branch, brief, () => `Then sends this to ${agent} for ${branch} once it is ready, with Enter:`);
	}
	return [...lines.values()].map(({ command, labels, note }) => ({ note: note(joinNames(labels)), command }));
}

const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** The toast once Dispatch began. */
export const describeDispatching = (issues: number, fixes = 0) => `Dispatching ${[...issues > 0 ? [counted(issues, "issue", "issues")] : [], ...fixes > 0 ? [counted(fixes, "quick fix", "quick fixes")] : []].join(" and ")}`;

/** A task as the board names it: the issue's key as the app writes it, or the quick fix's branch. */
export const taskLabel = (task: TaskRef) => isFix(task) ? task.branch : issueKeyLabel(task.tracker, task.key);

/** The board's line while worktrees are made, or null when none is. */
export function describeStarting(state: Pick<DispatchState, "starting" | "queue"> | undefined): string | null {
	// One Start now was pressed on says so in its own line of the queue.
	const pressed = (task: TaskRef) => state?.queue.some(line => line.now && sameTask(line, task)) === true;
	const shown = (state?.starting ?? []).filter(task => !pressed(task));
	const labels = shown.map(taskLabel);
	if (labels.length === 0) return null;
	const [first, ...rest] = labels;
	if (state?.starting[0] !== undefined && pressed(state.starting[0])) return `Next: ${labels.join(", ")}.`;
	// One that starts though its plan's limits could not be read says so (issue 1230).
	const unknown = state?.queue.some(line => line.limitUnknown === true && sameTask(line, shown[0]!)) === true;
	return `Creating the worktree for ${first}.${unknown ? ` ${PLAN_UNKNOWN}.` : ""}${rest.length === 0 ? "" : ` Next: ${rest.join(", ")}.`}`;
}

/** Whether a failure still says something. A quick fix that started nothing keeps its line, which is where its brief still is. */
function stands(failure: DispatchFailure, worktrees: readonly Worktree[]): boolean {
	if (failure.kind === "closed" || failure.kind === "linked") return true;
	if (failure.kind === "not-created") return isFix(failure) || worktreeOfIssue(worktrees, failure) === undefined;
	return worktrees.some(worktree => worktree.path === failure.worktree);
}

/** The failures that still say something: an issue that has a worktree by now, or whose worktree is gone, is past its failure. */
export function standingFailures(state: Pick<DispatchState, "failures"> | undefined, worktrees: readonly Worktree[]): DispatchFailure[] {
	return (state?.failures ?? []).filter(failure => stands(failure, worktrees));
}

/** Whether two say the same of the same task. */
export const sameFailure = (one: DispatchFailure, other: DispatchFailure) => one.kind === other.kind && ("message" in one ? one.message : null) === ("message" in other ? other.message : null) && sameTask(one, other);

/** Why a task left the queue with nothing started. */
function describeLeft(failure: DispatchFailure & { kind: "closed" | "linked" }): string {
	const label = isFix(failure) ? `Quick fix ${failure.branch}` : issueKeyLabel(failure.tracker, failure.key);
	if (failure.kind === "closed") return `${label} left the queue: it was closed in ${isFix(failure) ? "its tracker" : TRACKER_NAMES[failure.tracker]}. Nothing was started.`;
	return `${label} left the queue: ${isFix(failure) ? "a worktree is on its branch" : "it has a worktree"} now. The queue started no agent in it.`;
}

/** What went wrong for an issue or a quick fix, in a sentence or two, with Timber's reason as it gave it. */
export function describeDispatchFailure(failure: DispatchFailure, worktrees: readonly Worktree[]): string {
	if (failure.kind === "closed" || failure.kind === "linked") return describeLeft(failure);
	const label = isFix(failure) ? `Quick fix ${failure.branch}` : issueKeyLabel(failure.tracker, failure.key);
	if (failure.kind === "not-created") {
		// Timber's own words offer --reassign, which Dispatch never passes: Start work asks for that.
		if (failure.assignees !== undefined && !isFix(failure)) return `${label} was not dispatched: it is assigned to ${joinNames(failure.assignees)} in ${TRACKER_NAMES[failure.tracker]}. Nothing was created or assigned.`;
		return `${label} was not dispatched: ${failure.message}`;
	}
	const worktree = worktrees.find(candidate => candidate.path === failure.worktree);
	const name = worktree === undefined ? failure.worktree : worktreeLabel(worktree);
	switch (failure.kind) {
		case "stopped": return `${label}: Timber created ${name} but stopped before setup, so no agent started: ${failure.message} Choose Run setup in the worktree's menu, then start the agent from the + menu.`;
		case "setup": return `${label}: setup did not start in ${name}: ${failure.message}`;
		case "agent": return `${label}: the agent did not start in ${name}: ${failure.message}`;
		case "held-back": return `${label}: ${describeAgentHeldBack("the agent", name, failure.message)}`;
		case "not-saved": return `${label}: the app could not save the ${isFix(failure) ? "quick fix, so its card may go at the next launch" : "workflow and agent it was dispatched with, so its tile may not name them"}: ${failure.message}`;
		case "merge-base": return `${label}: gh was not told to open its pull request against the blocker's branch in ${name}: ${failure.message}`;
		case "not-assigned": return `${label} was not assigned to you, but its agent starts in ${name}: ${failure.message}`;
	}
}

/** The worker Dispatch made in a worktree: the issue's while the worktree still links it, or a quick fix's while it links none. */
export function dispatchedWorkerOf(state: Pick<DispatchState, "workers"> | undefined, worktree: Worktree): DispatchedWorker | null {
	const { issue } = worktree;
	return state?.workers.find(worker => worker.worktree === worktree.path && (issue?.kind === "linked" ? !isFix(worker) && sameIssue(worker, issue) : isFix(worker))) ?? null;
}

/** The dialog's heading over the list. */
export const openIssuesHeading = (count: number) => `Open issues, ${count}`;

/** A field's name for a screen reader, with its issue or quick fix. */
export const fieldOf = (field: "Workflow" | "Agent" | "Model" | "Effort" | "Remove" | "Race" | typeof START_FROM_LABEL, tracker: IssueTracker, key: string) => `${field} for ${issueKeyLabel(tracker, key)}`;

export const DEFAULT_EFFORT = "Default effort";
export const describeFixedModel = (model: string) => `Model fixed by the command: ${model}`;
export const describeFixedEffort = (effort: string) => `Effort fixed by the command: ${effort}`;
/** Where the Model list has no match. Timber's arena checks a model; Dispatch passes it to the agent as typed. */
export const describeUnlisted = (name: string) => `No ${name} model Timber lists matches. What is typed goes to ${name}.`;
