import { type AgentSetting, findAgent } from "./agent";
import { readReviewerSnapshot } from "./review-loop";
import { type ModelChoice, applyModelChoice, choiceOf, readModelChoice } from "./agent-model";
import { type AgentSignInKinds, whyAgentMayNot } from "./agent-rules";
import type { CrewMergeView } from "./crew-merge";
import type { Role } from "./crews";
import { agentOfSetting, fallbackProblem, providerUncertain } from "./worker-limit";
import { describeCommandLine } from "./command-line";
import type { DispatchTask } from "./dispatch";
import { type ProgramOf, savedCommand, whyAppStartsNoAgent } from "./dispatch-offer";
import { CREW_VARIABLE, REPORT_FILE } from "./crew";
import { ISSUE_TRACKERS, issueLinkSelector } from "./issue-trackers";
import { type RaceHere, judgeRace, raceBranchProblem } from "./race";
import { type Racer, racersOf, readRacers, whyRaceTooWide } from "./racers";
import type { IssueTracker } from "./model";
import type { ChecksSummary, PullRequestState } from "./pull-requests";
import { briefProblem, fixBranchProblem } from "./quick-fix";
import { pasteProblem } from "./terminal";
import { isFields } from "./timber-record";

/**
 * The orchestrator's plan (issue 1238). The orchestrator proposes it with
 * `timber crew propose`, the person edits and approves it on the
 * Orchestration board, and only then does `timber crew delegate` start a
 * worker inside it. Pure: what a plan file and a saved plan may hold, how a
 * worker is named, and whether a task is inside the plan. The work itself is
 * ./crew-plan-runner.ts.
 */

/** Why a decision was refused: it names a plan that is no longer the one there. */
export const PLAN_CHANGED = "The plan changed. Look at it again before you decide.";

/** Why a task of the plan waits while the orchestrator is paused. */
export const PAUSED = "The orchestrator is paused.";

/** The most tasks one plan holds. */
export const CREW_ROW_LIMIT = 20;
/** The longest task title and new issue title, in characters. */
export const CREW_TITLE_LIMIT = 200;
/** The longest body of an issue the plan creates, in characters. */
export const CREW_BODY_LIMIT = 8000;
/** The longest comment sent back with a plan, in characters. */
export const CREW_COMMENT_LIMIT = 4000;
/** The most outside-plan tasks that wait for the person at once. */
export const CREW_ASK_LIMIT = 20;

/** A task's issue: an existing one, one made at approval, or none, with the branch it gets. */
export type RowIssue =
	| { kind: "use"; tracker: IssueTracker; key: string }
	| { kind: "new"; tracker: IssueTracker | null; title: string; body: string }
	| { kind: "none"; branch: string };

/** One task of a plan. */
export interface CrewRow extends ModelChoice {
	/** Stays with the row while it is edited and moved. */
	id: number;
	title: string;
	brief: string;
	issue: RowIssue;
	/** A saved agent's name, or "" for none, as for a race. */
	agent: string;
	/** Who takes over when the task's agent stops at its plan limit (issue 1247), a saved agent of another provider. Approving the plan approves it. */
	fallback?: Role;
	/** The person made this task a race (issue 1244): these agents try it, and they keep one. */
	racers?: Racer[];
	/** Why its issue may have been made already, though Timber did not say which. It holds approval until the person decides. */
	unsure?: string;
	/** The request id of the `delegate` that queued it. Once set, the row is used up. */
	delegatedBy?: string;
	/** Set for a worker the person added while it ran (issue 1341). `before` is the task the plan had for it, which Remove puts back. */
	added?: { before?: CrewRow };
	/** The person's "Do not merge this one" (issue 1554). */
	noMerge?: true;
}

/** A plan that waits for the person. `id` is its `propose` request's. */
export interface ProposedPlan {
	id: string;
	session: string;
	goal: string;
	rows: CrewRow[];
	/** Goes up with every change of the saved rows: a decision names the one it saw, so none is made on rows that changed since. */
	revision: number;
	/** Who reviews each task's pull request (issue 1245), as they were when the plan was proposed, so approval covers what runs. Left out with the review loop off. */
	reviewer?: Role;
	/** Set once the person's edits were saved, so an approval that needed a second try still says it changed. */
	changed?: true;
	/** The request a decision answers, once the plan was proposed again by another orchestrator (issue 1557). `id` else. */
	request?: string;
}

/** The request the decision of a proposed plan answers. */
export const requestOf = ({ id, request }: Pick<ProposedPlan, "id" | "request">): string => request ?? id;

export interface ApprovedPlan {
	id: string;
	goal: string;
	rows: CrewRow[];
	/** The review loop's reviewer (issue 1245). With none, no worker of the plan is reviewed, as for one approved before the loop. */
	reviewer?: Role;
	/**
	 * The person's "Merge when ready" (issue 1554): the app merges the plan's
	 * ready pull requests (./auto-merge-runner.ts). Only a decision or a press
	 * of the person's sets it.
	 */
	merge?: true;
}

/** A `delegate` outside the approved plan, which waits for the person. `id` is its request's. */
export interface CrewAsk extends ModelChoice {
	id: string;
	session: string;
	/** As Timber wrote it, such as `GH-12` or `worker:docs`. */
	worker: string;
	brief: string;
	agent: string;
	/** Why it is outside the plan. */
	reason: string;
}

/** How a worker's work stands beside what it said (issue 1242). Each is null when there is none, or it is not known. */
export interface CrewResult {
	/** The worker's own report. */
	report: string | null;
	branch: string | null;
	pullRequest: { number: number; url: string; state: string } | null;
	checks: "passed" | "failed" | "pending" | null;
}

export const NO_RESULT: CrewResult = { report: null, branch: null, pullRequest: null, checks: null };

/** Where a worker's open pull request stands (issue 1376, ./crew-pull.ts). */
export type PullStanding = "opened" | "ready" | "stuck";

/** Why a pull request is stuck. */
export type StuckWhy = "checks" | "review" | "pending";

/** What `timber crew wait` returns about one worker. */
export type CrewEvent =
	| ({ type: "opened" | "ready" | "stuck" | "finished" | "failed"; worker: string; text: string; reason?: StuckWhy } & Partial<CrewResult>)
	| { type: "question"; worker: string; questionId: string; text: string };

/**
 * What was seen and told of one worker's pull request (issue 1376), so each
 * moment is told once, also after a restart.
 */
export interface CrewPullRecord {
	worker: string;
	/** The worker's worktree. With `pull` left out too, the record was made for a worker an older version told of. */
	worktree?: string;
	pull?: { number: number; url: string; state: PullRequestState };
	standing?: PullStanding;
	reason?: StuckWhy;
	/** The head commit and its checks as last read, and since when a read showed them so. */
	read?: { commit: string; checks: ChecksSummary; since: number };
	/** The commit `ready` was told for. */
	ready?: string;
	/** What `stuck` was told for, until it is stuck no more. */
	stuck?: string;
}

/** A question `wait` was given, and the orchestrator's session it went to. */
export interface AskedQuestion {
	id: string;
	session: string;
}

export interface CrewReply {
	id: string;
	session: string;
	text: string;
	/** The reply to an `add` (issue 1343), which says nothing of a plan the orchestrator proposed. */
	add?: true;
}

/**
 * A task a session asked to have in the plan with `timber crew add` (issue
 * 1343), which waits for the person. `id` is its request's.
 */
export interface CrewAddRequest extends ModelChoice {
	id: string;
	session: string;
	/** The asking session's name, and the path of its worktree. */
	from: string;
	path: string;
	/** As `delegate` and `send` name it. */
	worker: string;
	/** "" where no file was sent. */
	brief: string;
	/** The saved agent it would start on, or "" for none, as for a worker that runs. */
	agent: string;
	/** Who takes over at its agent's plan limit, as a plan's row has it. */
	fallback?: Role;
	/** A worker for it runs already: approving adds that one, and nothing is started. */
	running?: true;
}

/**
 * A plan handed to a chat picked as the orchestrator after the one that
 * proposed it (issue 1557), until that chat proposes it again.
 */
export interface HandedOnPlan {
	/** The session it was handed to. */
	session: string;
	/**
	 * What the person decided before it was proposed again, with the plan as it
	 * was shown then: the reply that proposal gets.
	 */
	decided?: { decision: "changed" | "rejected"; text: string; goal: string; rows: CrewRow[] };
}

/** What the app keeps of a repository's plan, over a restart. */
export interface CrewPlanSaved {
	proposed?: ProposedPlan;
	/** Left out unless a plan waits to be proposed again. */
	handedOn?: HandedOnPlan;
	approved?: ApprovedPlan;
	asks: CrewAsk[];
	/** What `timber crew add` asked for and the person has not decided (issue 1343). Left out with none. */
	adds?: CrewAddRequest[];
	/** Replies decided but not yet seen read, newest last: the request id, the session that sent it, and the reply file's whole text. */
	replies: CrewReply[];
	/** What `wait` has not delivered, oldest first. */
	events: CrewEvent[];
	/** The `wait` request whose reply holds `events[0]`. */
	sent?: { session: string; id: string };
	/** Delegated workers whose agent was seen with a place, so the loss of it means they finished. */
	running: string[];
	/** Workers already told of, until delegated again. */
	reported: string[];
	/** The pull requests of the workers (issue 1376), newest last. Always written, so a plan with none is an older version's. */
	pulls: CrewPullRecord[];
	/** The questions `wait` was given (issue 1242), so each goes once to one orchestrator. */
	asked: AskedQuestion[];
	/** The questions the orchestrator left to the person. */
	passed: string[];
	paused?: true;
}

export const noCrewPlan = (): CrewPlanSaved => ({ asks: [], replies: [], events: [], running: [], reported: [], pulls: [], asked: [], passed: [] });

/** The most replies and events kept. */
export const CREW_KEPT = 50;

/** Whether nothing of a plan is left to keep. */
export const isEmptyCrewPlan = (plan: CrewPlanSaved) => plan.proposed === undefined && plan.approved === undefined && plan.paused === undefined && plan.adds === undefined
	&& plan.handedOn === undefined
	&& [plan.asks, plan.replies, plan.events, plan.running, plan.reported, plan.pulls, plan.asked, plan.passed].every(list => list.length === 0);

/** A worker's name under Timber's rule for one with no issue. */
const WORKER_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** Why a branch cannot name a task with no issue, or null. */
export function crewBranchProblem(branch: string): string | null {
	return fixBranchProblem(branch) ?? (WORKER_NAME.test(branch) ? null : "A branch for a task with no issue holds up to 64 letters, digits, dots, dashes and underscores, and starts with a letter or digit.");
}

/** A worker as `delegate` and `send` name it: an issue, or `worker:<name>`. */
export type WorkerSelector = { name: string } | { tracker: IssueTracker | null; key: string };

export function parseWorker(worker: string): WorkerSelector | null {
	const named = /^worker:(.+)$/.exec(worker);
	if (named) return WORKER_NAME.test(named[1]!) ? { name: named[1]! } : null;
	const number = /^(?:GH-|github:)([1-9][0-9]*)$/i.exec(worker);
	if (number) return issueLinkSelector("github", number[1]!) === null ? null : { tracker: "github", key: number[1]! };
	const tracked = /^(linear|jira):(.+)$/i.exec(worker);
	const tracker = tracked ? tracked[1]!.toLowerCase() as IssueTracker : null;
	const key = tracked ? tracked[2]! : worker;
	return issueLinkSelector(tracker ?? "linear", key) === null ? null : { tracker, key };
}

/** The name `delegate`, `wait` and `status` give an issue's worker. */
export const issueWorker = (tracker: IssueTracker, key: string) => tracker === "github" ? `GH-${key}` : `${tracker}:${key.toUpperCase()}`;

/** A row's worker, or null while its issue is not made. */
export function rowWorker({ issue }: Pick<CrewRow, "issue">): string | null {
	if (issue.kind === "new") return null;
	return issue.kind === "none" ? `worker:${issue.branch}` : issueWorker(issue.tracker, issue.key);
}

/** Whether two names are one worker. A bare key is the same worker as that key with its tracker. */
export function sameWorker(one: string, other: string): boolean {
	const first = parseWorker(one);
	const second = parseWorker(other);
	if (first === null || second === null) return false;
	if ("name" in first || "name" in second) return "name" in first && "name" in second && first.name === second.name;
	return first.key.toUpperCase() === second.key.toUpperCase() && (first.tracker === null || second.tracker === null || first.tracker === second.tracker);
}

/** Whether one of the names is the worker's. */
export const namesWorker = (workers: readonly string[], worker: string) => workers.some(each => sameWorker(each, worker));

/** Each worker among the names once, under the name it first has. */
export const eachWorkerOnce = (workers: readonly string[]) => workers.filter((worker, at) => !namesWorker(workers.slice(0, at), worker));

/** Whether two briefs say the same, whatever their line breaks and spaces. */
export const sameBrief = (one: string, other: string) => one.split(/\s+/).filter(Boolean).join(" ") === other.split(/\s+/).filter(Boolean).join(" ");

/**
 * What a delegated task's agent is sent: a line of the app's own, then the
 * brief. The line also keeps a brief that starts with `!` or `/` from being
 * read as a shell or slash command by an agent's program.
 */
export function delegatedBrief(issue: { tracker: IssueTracker; key: string } | null, brief: string): string {
	return `${delegatedLine(issue)}\n\n${brief}\n\n${REPORT_BRIEF}`;
}

/** The app's line above the brief. */
export function delegatedLine(issue: { tracker: IssueTracker; key: string } | null): string {
	const about = issue === null ? "" : ` It is for issue ${issueWorker(issue.tracker, issue.key)}.`;
	return `Task from the orchestrator, approved in the Timber app.${about}`;
}

/** What a delegated task's brief ends with (issue 1242): how to ask, and how to leave the report. The app reads nothing an agent prints. */
export const REPORT_BRIEF = `If you need an answer to go on, write the question to a file and run \`timber crew ask <file>\`. Before you open a pull request, or before you stop without one, write a short report of what you did and what is left, under 4 KB, to the file \`${REPORT_FILE}\` in the folder the ${CREW_VARIABLE} variable names, such as with \`cat > "$${CREW_VARIABLE}/${REPORT_FILE}"\`, and write it again after more work. Without that variable, skip the report.`;

/** The task Dispatch starts for a row that has its issue or its branch. */
export function rowTask(row: CrewRow): DispatchTask | null {
	const worker = rowWorker(row);
	if (worker === null) return null;
	const { issue, agent, brief } = row;
	const shared = { agent: row.racers === undefined ? agent : null, workflow: null, brief, delegated: worker, ...choiceOf(row), ...racersOf(row) };
	return issue.kind === "none" ? { branch: issue.branch, ...shared } : issue.kind === "use" ? { tracker: issue.tracker, key: issue.key, ...shared } : null;
}

export interface RowRules {
	agents: readonly AgentSetting[];
	programOf: ProgramOf;
	kinds: AgentSignInKinds;
	/** What a race is also held to before approval. Left out, a race's agents are judged alone. */
	here?: RaceHere;
}

/** Why a task's race cannot run in this repository, whoever its agents are, or null. */
function raceHereProblem(racers: readonly Racer[] | undefined, here: RaceHere | undefined): string | null {
	if (racers === undefined || here === undefined) return null;
	const wide = here.limit === null ? null : whyRaceTooWide(racers.length, here.limit);
	return wide === null ? here.noArenas : `${wide} Raise it or pick fewer agents.`;
}

/** Why the app may not start an agent for a task by itself, or cannot start it as chosen, or null. */
export function rowAgentProblem(choice: Pick<CrewRow, "agent" | "model" | "effort" | "racers">, { agents, programOf, kinds, here }: RowRules): string | null {
	if (choice.racers !== undefined) {
		const judged = judgeRace(choice.racers, agents, { programOf, kinds, tools: here?.tools ?? null, by: "app" });
		return judged.ok ? null : judged.why;
	}
	if (choice.agent === "") return "Pick an agent.";
	const setting = findAgent(agents, choice.agent);
	if (setting === null) return `There is no agent named ${choice.agent} in Settings, Agents.`;
	const barred = whyAppStartsNoAgent(setting, programOf, { agentFollowUpsOff: [], agentSignInKinds: kinds });
	if (barred !== null) return barred;
	const command = savedCommand(setting);
	const problem = command === null ? null : applyModelChoice(command.executable, command.arguments, command.chosen, choiceOf(choice)).problem;
	return problem === null || problem === undefined ? null : `${setting.name} cannot start as chosen: ${problem}.`;
}

const fallbackIn = (fallback: Role, { agents }: RowRules) => findAgent(agents, fallback.agent);

/** What the plan card says of a task's fallback before approval: what would start, and whether Timber asks first. */
export function fallbackNote(agent: string, fallback: Role, rules: RowRules): string {
	const setting = fallbackIn(fallback, rules);
	const command = setting === null ? null : savedCommand(setting);
	if (setting === null || command === null) return "";
	const runs = applyModelChoice(command.executable, command.arguments, command.chosen, choiceOf(fallback)).arguments;
	const line = describeCommandLine([command.executable, ...runs]);
	const choices = { agentFollowUpsOff: [], agentSignInKinds: rules.kinds };
	const id = agentOfSetting(setting, rules.programOf);
	const why = whyAgentMayNot({ agent: id, name: setting.name, act: "start", by: "app", inApprovedPlan: true }, choices);
	const from = findAgent(rules.agents, agent);
	const open = providerUncertain(id, choices) || (from !== null && providerUncertain(agentOfSetting(from, rules.programOf), choices));
	if (why === null && !open) return `At a limit Timber starts it by itself: ${line}`;
	return `At a limit Timber asks you first. ${why ?? "It cannot tell whose key one of them uses."} It would run: ${line}`;
}

/** Why a row holds approval back, or null. */
export function rowProblem(row: CrewRow, rules: RowRules): string | null {
	if (row.unsure !== undefined) return row.unsure;
	if (row.issue.kind === "new" && row.issue.tracker === null) return "Pick the tracker the issue is made in.";
	// An issue names its arena itself.
	const unnamed = row.racers === undefined || row.issue.kind !== "none" ? null : raceBranchProblem(row.issue.branch);
	if (unnamed !== null) return unnamed;
	return raceHereProblem(row.racers, rules.here) ?? rowAgentProblem(row, rules) ?? (row.fallback === undefined || row.racers !== undefined ? null : fallbackProblem(row.agent, row.fallback, rules));
}

type Read<Value> = { ok: true; value: Value } | { ok: false; reason: string };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

const isLine = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && value.length <= CREW_TITLE_LIMIT && !value.includes("\n") && pasteProblem(value) === null;

/** An issue body or a comment: any text a paste takes, or none at all. */
export const isBody = (value: unknown, limit: number): value is string => typeof value === "string" && value.length <= limit && (value.trim() === "" || pasteProblem(value) === null);

const isTracker = (value: unknown): value is IssueTracker => (ISSUE_TRACKERS as readonly unknown[]).includes(value);

/** A row's issue as the window or the settings file holds it. */
type Fields = Record<string, unknown>;

function readUsedIssue({ tracker, key }: Fields): Read<RowIssue> {
	return isTracker(tracker) && typeof key === "string" && issueLinkSelector(tracker, key) !== null
		? { ok: true, value: { kind: "use", tracker, key } }
		: no(`${String(key)} is not an issue of that tracker.`);
}

function readNewIssue({ tracker, title, body }: Fields): Read<RowIssue> {
	if (!isLine(title)) return no(`A new issue needs a title of one line, at most ${CREW_TITLE_LIMIT} characters.`);
	if (!isBody(body, CREW_BODY_LIMIT)) return no(`The body of a new issue is at most ${CREW_BODY_LIMIT} characters, with no control characters.`);
	return tracker === null || isTracker(tracker) ? { ok: true, value: { kind: "new", tracker, title, body } } : no("A new issue names a tracker the app does not know.");
}

const NO_CHOICE = "A task names no issue choice.";

function readBranchIssue({ branch }: Fields): Read<RowIssue> {
	if (typeof branch !== "string") return no(NO_CHOICE);
	const problem = crewBranchProblem(branch);
	return problem === null ? { ok: true, value: { kind: "none", branch } } : no(problem);
}

const ISSUE_READERS = new Map<unknown, (value: Fields) => Read<RowIssue>>([["use", readUsedIssue], ["new", readNewIssue], ["none", readBranchIssue]]);

function readRowIssue(value: unknown): Read<RowIssue> {
	if (!isFields(value)) return no(NO_CHOICE);
	return ISSUE_READERS.get(value.kind)?.(value) ?? no(NO_CHOICE);
}

/** The words of a task: its title and brief, checked. */
function readWords(value: Record<string, unknown>): Read<{ title: string; brief: string }> {
	const { title, brief } = value;
	if (!isLine(title)) return no(`Each task needs a title of one line, at most ${CREW_TITLE_LIMIT} characters.`);
	if (typeof brief !== "string") return no(`${title}: the brief is missing.`);
	const problem = briefProblem(brief);
	return problem === null ? { ok: true, value: { title, brief } } : no(`${title}: ${problem}`);
}

/** What the app notes on a row. */
function appMarks({ unsure, delegatedBy, added, noMerge }: Fields, saved: boolean): Pick<CrewRow, "unsure" | "delegatedBy" | "added" | "noMerge"> {
	return { ...(typeof unsure === "string" ? { unsure } : {}), ...(saved && typeof delegatedBy === "string" ? { delegatedBy } : {}), ...(saved ? readAdded(added) : {}), ...(saved && noMerge === true ? { noMerge } : {}) };
}

/** A row's mark of an added worker. An old task that cannot be read is dropped from it. */
function readAdded(value: unknown): Pick<CrewRow, "added"> {
	if (!isFields(value)) return {};
	const before = value.before === undefined ? null : readRow(value.before, true);
	return { added: before?.ok ? { before: before.value } : {} };
}

/** A row's fallback: nothing when it has none, and null when it has one that cannot be read. */
function readFallback(value: unknown): { fallback?: Role } | null {
	if (value === undefined) return {};
	if (!isFields(value) || typeof value.agent !== "string" || value.agent === "") return null;
	const choice = readModelChoice(value);
	return choice === null ? null : { fallback: { agent: value.agent, ...choice } };
}

/** A row's `racers`: nothing when it has none, and null when they cannot be read or stand beside one agent. */
function readRowRace({ racers, agent, model, effort }: Fields): Pick<CrewRow, "racers"> | null {
	if (racers === undefined) return {};
	const read = readRacers(racers);
	return read === null || agent !== "" || model !== undefined || effort !== undefined ? null : { racers: read };
}

/** One row as the window or the settings file holds it. `saved` also reads what only the app sets. `unsure` crosses the bridge both ways: the window drops it once the person chose what to do. */
function readRow(value: unknown, saved: boolean): Read<CrewRow> {
	if (!isFields(value) || !Number.isInteger(value.id)) return no("The plan holds a task the app cannot read.");
	const words = readWords(value);
	if (!words.ok) return words;
	const issue = readRowIssue(value.issue);
	if (!issue.ok) return issue;
	const choice = readModelChoice(value);
	if (typeof value.agent !== "string" || choice === null) return no(`${words.value.title}: its agent, model or effort cannot be read.`);
	const fallback = readFallback(value.fallback);
	if (fallback === null) return no(`${words.value.title}: who takes over at a limit cannot be read.`);
	const race = readRowRace(value);
	if (race === null) return no(`${words.value.title}: its race cannot be read.`);
	return { ok: true, value: { id: value.id as number, ...words.value, issue: issue.value, agent: value.agent, ...choice, ...fallback, ...race, ...appMarks(value, saved) } };
}

/** Whether two tasks would make one worker. Tasks whose issue is not made yet are each their own. */
function namedTwice(rows: readonly CrewRow[]): string | null {
	const workers = rows.flatMap(row => rowWorker(row) ?? []);
	return workers.find((worker, index) => workers.slice(0, index).some(other => sameWorker(other, worker))) ?? null;
}

/** A plan's rows, as they crossed the bridge (`saved` false) or sat in the settings file. */
export function readRows(value: unknown, saved = false): Read<CrewRow[]> {
	if (!Array.isArray(value) || value.length === 0) return no("The plan has no tasks.");
	if (value.length > CREW_ROW_LIMIT) return no(`A plan holds at most ${CREW_ROW_LIMIT} tasks.`);
	const rows: CrewRow[] = [];
	for (const entry of value) {
		const row = readRow(entry, saved);
		if (!row.ok) return row;
		rows.push(row.value);
	}
	const twice = namedTwice(rows);
	if (twice !== null) return no(`Two tasks are for ${twice}.`);
	return new Set(rows.map(row => row.id)).size === rows.length ? { ok: true, value: rows } : no("The plan holds one task twice.");
}

/** A task of the orchestrator's plan file, before the app fills in its agent. */
export interface PlanTask extends ModelChoice {
	title: string;
	brief: string;
	issue: RowIssue;
	agent?: string;
}

/** How a plan file names a task's issue: exactly one of `issue`, `newIssue` and `branch`. */
function readTaskIssue(task: Record<string, unknown>, title: string): Read<RowIssue> {
	const { issue, newIssue, branch } = task;
	if ([issue, newIssue, branch].filter(value => value !== undefined).length !== 1) return no(`${title}: give exactly one of "issue", "newIssue" and "branch".`);
	if (branch !== undefined) return readRowIssue({ kind: "none", branch });
	if (newIssue !== undefined) {
		const { title: heading, body = "", tracker = null } = isFields(newIssue) ? newIssue : {};
		return readRowIssue({ kind: "new", tracker, title: heading, body });
	}
	const worker = typeof issue === "string" ? parseWorker(issue) : null;
	return worker !== null && "key" in worker && worker.tracker !== null
		? { ok: true, value: { kind: "use", tracker: worker.tracker, key: worker.key } }
		: no(`${title}: write the issue as GH-12, linear:ENG-12 or jira:ENG-12.`);
}

function readTask(value: unknown): Read<PlanTask> {
	if (!isFields(value)) return no("Each task is an object.");
	const words = readWords(value);
	if (!words.ok) return words;
	const issue = readTaskIssue(value, words.value.title);
	if (!issue.ok) return issue;
	const choice = readModelChoice(value);
	const { agent } = value;
	if (choice === null || (agent !== undefined && typeof agent !== "string")) return no(`${words.value.title}: its agent, model or effort cannot be read.`);
	return { ok: true, value: { ...words.value, issue: issue.value, ...(agent === undefined ? {} : { agent }), ...choice } };
}

/** The plan format, as the orchestrator is told it and as a refusal repeats it. */
export const PLAN_FORMAT = `{"goal": "...", "tasks": [{"title": "...", "brief": "...", "issue": "GH-12"}, {"title": "...", "brief": "...", "newIssue": {"title": "...", "body": "..."}}, {"title": "...", "brief": "...", "branch": "fix-typo"}]}`;

/** The file `timber crew propose` sent. */
export function parsePlanFile(text: string): Read<{ goal: string; tasks: PlanTask[] }> {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return no(`The plan is not JSON. Write it as ${PLAN_FORMAT}`);
	}
	if (!isFields(value) || !Array.isArray(value.tasks) || value.tasks.length === 0) return no(`The plan has no tasks. Write it as ${PLAN_FORMAT}`);
	if (value.tasks.length > CREW_ROW_LIMIT) return no(`A plan holds at most ${CREW_ROW_LIMIT} tasks.`);
	const tasks: PlanTask[] = [];
	for (const entry of value.tasks) {
		const task = readTask(entry);
		if (!task.ok) return task;
		tasks.push(task.value);
	}
	const goal = isBody(value.goal, CREW_COMMENT_LIMIT) ? value.goal : "";
	const twice = namedTwice(tasks.map((task, id) => ({ ...task, id, agent: task.agent ?? "" })));
	return twice === null ? { ok: true, value: { goal, tasks } } : no(`Two tasks are for ${twice}.`);
}

/**
 * A proposed plan as the file `propose` takes, so another orchestrator can
 * propose it again (issue 1249). From the saved rows: an issue a half finished
 * approval made is used, not made twice, and one that may exist says so.
 */
export function planFileOf({ goal, rows }: Pick<ProposedPlan, "goal" | "rows">) {
	const issueOf = ({ issue }: CrewRow) => {
		if (issue.kind === "use") return { issue: issueWorker(issue.tracker, issue.key) };
		return issue.kind === "none" ? { branch: issue.branch } : { newIssue: { title: issue.title, body: issue.body, ...(issue.tracker === null ? {} : { tracker: issue.tracker }) } };
	};
	const tasks = rows.map(row => ({ title: row.title, brief: row.brief, ...issueOf(row), ...(row.racers === undefined ? { agent: row.agent, ...choiceOf(row) } : racersOf(row)), ...(row.unsure === undefined ? {} : { mayExist: row.unsure }) }));
	return { ...(goal === "" ? {} : { goal }), tasks };
}

/** What the orchestrator is told where the app reviews the pull requests (issue 1245). */
export const ORCHESTRATOR_REVIEWS = "The app has a reviewer read each task's pull request and sends points to fix back to its worker, so do not send review points yourself.";

/** What the orchestrator is told where the person has the app merge (issue 1554). */
export const ORCHESTRATOR_MERGES = "The person has the app merge each task's pull request once it is ready. Do not merge any, and hand a task that needs another's work on the default branch out only once `timber crew status --json` shows that one as merged.";

/** The approved plan as the orchestrator is sent it: each task with its worker and the brief to delegate. */
export function approvedPlanText({ goal, rows, reviewer, merge }: Pick<ApprovedPlan, "goal" | "rows" | "reviewer" | "merge">): string {
	const tasks = rows.map(row => ({ worker: rowWorker(row), title: row.title, brief: row.brief, ...(row.racers === undefined ? { agent: row.agent, ...choiceOf(row) } : racersOf(row)) }));
	return JSON.stringify({ ...(goal === "" ? {} : { goal }), ...(reviewer === undefined ? {} : { review: ORCHESTRATOR_REVIEWS }), ...(merge === undefined ? {} : { merging: ORCHESTRATOR_MERGES }), tasks });
}

/** Whether the person changed what was proposed. */
export const rowsChanged = (proposed: readonly CrewRow[], approved: readonly CrewRow[]) => JSON.stringify(proposed) !== JSON.stringify(approved);

/** Whether a row and a task of a plan file name the same work. */
function sameTask({ issue, title }: CrewRow, task: PlanTask): boolean {
	if (title !== task.title) return false;
	// An issue that was to be made has a key once it was, so its title is all the two share.
	if (issue.kind === "new" || task.issue.kind === "new") return true;
	if (issue.kind === "none") return task.issue.kind === "none" && task.issue.branch === issue.branch;
	return task.issue.kind === "use" && task.issue.key === issue.key && (task.issue.tracker === null || task.issue.tracker === issue.tracker);
}

/** Whether a plan file proposes the same tasks as a plan shows (issue 1557), whatever it says of each. */
export const samePlanTasks = (rows: readonly CrewRow[], tasks: readonly PlanTask[]): boolean =>
	rows.length === tasks.length && rows.every((row, at) => sameTask(row, tasks[at]!));

/** What a `delegate` asks for. */
export interface Delegation {
	worker: string;
	brief: string;
	role?: string;
	agent?: string;
	model?: string;
}

/** Where a task outside the plan waits, and the button that starts it: the plan card's words, and a waiting note's (issue 1555). */
export const OUTSIDE_PLAN = { heading: "Outside the plan", start: "Start it" } as const;

/** The approved, unused row a `delegate` is for, and why it is not inside the plan when it is not. */
export function matchDelegation(plan: ApprovedPlan | undefined, asked: Delegation): { row: CrewRow | null; outside: string | null } {
	const out = (outside: string, row: CrewRow | null = null) => ({ row, outside });
	if (plan === undefined) return out("No plan is approved.");
	const row = plan.rows.find(candidate => {
		const worker = rowWorker(candidate);
		return worker !== null && sameWorker(worker, asked.worker);
	});
	if (row === undefined) return out(`${asked.worker} is not in the approved plan.`);
	if (row.delegatedBy !== undefined) return out(`${asked.worker} was handed out once already.`, row);
	if (row.racers !== undefined && (asked.agent !== undefined || asked.model !== undefined)) return out(`The plan races ${asked.worker}: delegate it with no agent or model.`, row);
	if (asked.agent !== undefined && asked.agent !== row.agent) return out(`The plan gives ${asked.worker} to ${row.agent}, not ${asked.agent}.`, row);
	if (asked.model !== undefined && asked.model !== row.model) return out(`The plan does not set the model ${asked.model} for ${asked.worker}.`, row);
	return sameBrief(asked.brief, row.brief) ? { row, outside: null } : out(`The brief differs from the one approved for ${asked.worker}.`, row);
}

function readAsk(value: unknown): CrewAsk | null {
	if (!isFields(value)) return null;
	const { id, session, worker, brief, agent, reason } = value;
	const choice = readModelChoice(value);
	const texts = [id, session, worker, brief, agent, reason];
	if (choice === null || !texts.every(text => typeof text === "string") || parseWorker(worker as string) === null || briefProblem(brief as string) !== null) return null;
	return { id, session, worker, brief, agent, reason, ...choice } as CrewAsk;
}

function readAdd(value: unknown): CrewAddRequest | null {
	if (!isFields(value)) return null;
	const { id, session, from, path, worker, brief, agent, running } = value;
	const choice = readModelChoice(value);
	const fallback = readFallback(value.fallback);
	const texts = [id, session, from, path, worker, brief, agent];
	if (choice === null || fallback === null || !texts.every(text => typeof text === "string") || parseWorker(worker as string) === null) return null;
	return { id, session, from, path, worker, brief, agent, ...choice, ...fallback, ...(running === true ? { running: true as const } : {}) } as CrewAddRequest;
}

const listOf = <Value>(value: unknown, read: (entry: unknown) => Value | null): Value[] => Array.isArray(value) ? value.flatMap(entry => read(entry) ?? []).slice(-CREW_KEPT) : [];
const readText = (value: unknown) => typeof value === "string" ? value : null;

function readApproved(value: unknown): ApprovedPlan | null {
	if (!isFields(value) || typeof value.id !== "string" || typeof value.goal !== "string") return null;
	const rows = readRows(value.rows, true);
	const reviewer = readReviewerSnapshot(value.reviewer);
	return rows.ok ? { id: value.id, goal: value.goal, rows: rows.value, ...(reviewer === undefined ? {} : { reviewer }) } : null;
}

function readProposed(value: unknown): ProposedPlan | null {
	const plan = readApproved(value);
	const session = isFields(value) ? value.session : undefined;
	if (plan === null || typeof session !== "string") return null;
	const { revision, changed, request } = value as Record<string, unknown>;
	return { ...plan, session, revision: Number.isInteger(revision) ? revision as number : 0, ...(changed === true ? { changed: true as const } : {}), ...(typeof request === "string" ? { request } : {}) };
}

function readHandedOn(value: unknown): HandedOnPlan | null {
	if (!isFields(value) || typeof value.session !== "string") return null;
	const { session, decided } = value;
	if (!isFields(decided)) return { session };
	const { decision, text, goal } = decided;
	const rows = readRows(decided.rows, true);
	if ((decision !== "changed" && decision !== "rejected") || typeof text !== "string" || typeof goal !== "string" || !rows.ok) return { session };
	return { session, decided: { decision, text, goal, rows: rows.value } };
}

const readReply = (value: unknown): CrewReply | null => isFields(value) && typeof value.id === "string" && typeof value.session === "string" && typeof value.text === "string"
	? { id: value.id, session: value.session, text: value.text, ...(value.add === true ? { add: true as const } : {}) }
	: null;
function readPull(value: unknown): CrewResult["pullRequest"] {
	if (!isFields(value)) return null;
	const { number, url, state } = value;
	return typeof number === "number" && typeof url === "string" && typeof state === "string" ? { number, url, state } : null;
}

const readResult = ({ report, branch, pullRequest, checks }: Fields): CrewResult => ({
	report: readText(report), branch: readText(branch), pullRequest: readPull(pullRequest),
	checks: checks === "passed" || checks === "failed" || checks === "pending" ? checks : null,
});

const isStuckWhy = (value: unknown): value is StuckWhy => value === "checks" || value === "review" || value === "pending";

/** The events about a worker that carry how its work stands. */
const RESULT_EVENTS: readonly unknown[] = ["opened", "ready", "stuck", "finished"];

function readEvent(value: unknown): CrewEvent | null {
	if (!isFields(value) || typeof value.worker !== "string" || typeof value.text !== "string") return null;
	const { type, worker, text, questionId } = value;
	if (type === "question") return typeof questionId === "string" ? { type, worker, questionId, text } : null;
	if (type === "failed") return { type, worker, text };
	if (!RESULT_EVENTS.includes(type)) return null;
	const reason = isStuckWhy(value.reason) ? { reason: value.reason } : {};
	return { type: type as "opened" | "ready" | "stuck" | "finished", worker, text, ...reason, ...readResult(value) };
}

const readAsked = (value: unknown): AskedQuestion | null => isFields(value) && typeof value.id === "string" && typeof value.session === "string" ? { id: value.id, session: value.session } : null;

const STANDINGS: readonly unknown[] = ["opened", "ready", "stuck"];

function readSeen(value: unknown): CrewPullRecord["read"] {
	if (!isFields(value)) return undefined;
	const { commit, checks, since } = value;
	return typeof commit === "string" && typeof since === "number" && ["passing", "failing", "pending", "none"].includes(checks as string)
		? { commit, checks: checks as ChecksSummary, since }
		: undefined;
}

function readPullRecord(value: unknown): CrewPullRecord | null {
	if (!isFields(value) || typeof value.worker !== "string") return null;
	const { worker, worktree, standing, reason, ready, stuck } = value;
	const pull = readPull(value.pull);
	const read = readSeen(value.read);
	return {
		worker,
		...(typeof worktree === "string" ? { worktree } : {}),
		...(pull === null ? {} : { pull: pull as NonNullable<CrewPullRecord["pull"]> }),
		...(STANDINGS.includes(standing) ? { standing: standing as PullStanding } : {}),
		...(isStuckWhy(reason) ? { reason } : {}),
		...(read === undefined ? {} : { read }),
		...(typeof ready === "string" ? { ready } : {}),
		...(typeof stuck === "string" ? { stuck } : {}),
	};
}

/** The records of pull requests. A plan from before them has one, with nothing seen, for each worker it told of. */
const readPulls = (value: unknown, reported: readonly string[]): CrewPullRecord[] =>
	value === undefined ? reported.map(worker => ({ worker })) : listOf(value, readPullRecord);

/** A repository's plan from the settings file. A part that cannot be read is dropped on its own. Null with nothing left. */
export function readCrewPlanSaved(value: unknown): CrewPlanSaved | null {
	if (!isFields(value)) return null;
	const proposed = readProposed(value.proposed);
	const handedOn = readHandedOn(value.handedOn);
	const read = readApproved(value.approved);
	// Only an approved plan says to merge: a proposed one is read by the same reader, and never does.
	const approved = read !== null && isFields(value.approved) && value.approved.merge === true ? { ...read, merge: true as const } : read;
	const { sent } = value;
	const adds = listOf(value.adds, readAdd);
	const reported = listOf(value.reported, readText);
	const plan: CrewPlanSaved = {
		...(adds.length === 0 ? {} : { adds }),
		...(proposed === null ? {} : { proposed }),
		...(handedOn === null ? {} : { handedOn }),
		...(approved === null ? {} : { approved }),
		asks: listOf(value.asks, readAsk),
		replies: listOf(value.replies, readReply),
		events: listOf(value.events, readEvent),
		...(isFields(sent) && typeof sent.session === "string" && typeof sent.id === "string" ? { sent: { session: sent.session, id: sent.id } } : {}),
		running: listOf(value.running, readText),
		reported,
		pulls: readPulls(value.pulls, reported),
		asked: listOf(value.asked, readAsked),
		passed: listOf(value.passed, readText),
		...(value.paused === true ? { paused: true as const } : {}),
	};
	return isEmptyCrewPlan(plan) ? null : plan;
}

/** Where a worker's pull request stands, as `status` says it. `running` is one with none yet, whose end is not told. */
export interface WorkerPull {
	worker: string;
	state: "running" | "opened" | "ready" | "stuck" | "merged" | "closed";
}

/** A repository's plan as the window shows it. */
export interface CrewPlanView {
	repository: string;
	paused: boolean;
	/** A decision is being carried out, as issues are being made. */
	deciding: boolean;
	/**
	 * `heard` is false once the session that proposed it ended, so no decision reaches it. `review` says before
	 * approval who reviews, how often, and how the review is published.
	 */
	proposed: (ProposedPlan & { heard: boolean; review?: string; handedOn?: true }) | null;
	/** A decided plan still waits to be proposed again, so the next orchestrator hears it (issue 1557). Left out otherwise. */
	unheard?: true;
	/** Where the pull requests of the approved plan's workers stand (`planUnderWay` in ./plan-standing.ts). Left out with none. */
	workerPulls?: WorkerPull[];
	approved: ApprovedPlan | null;
	asks: CrewAsk[];
	/** `heard` is false once the session that asked ended. Left out with none. */
	adds?: (CrewAddRequest & { heard: boolean })[];
	/** Where merging by itself stands (issue 1554, ./crew-merge.ts). Left out with no approved plan. */
	merge?: CrewMergeView;
}

/** What the person decided of a plan. `planId` is the plan they saw: the proposed one, or for `clear` the approved one. */
export type CrewPlanDecision =
	| { repository: string; planId: string; decision: "approve"; revision: number; rows: CrewRow[]; merge?: true }
	| { repository: string; planId: string; decision: "send-back"; revision: number; comment: string }
	| { repository: string; planId: string; decision: "clear" };

/** What the person decided of a task outside the plan. */
export interface CrewAskDecision {
	repository: string;
	id: string;
	approve: boolean;
}

export interface CrewPauseRequest {
	repository: string;
	paused: boolean;
}

export type CrewDecisionAnswer = { outcome: "done" } | { outcome: "refused"; message: string };

/** A decision as it crossed the bridge, its shape checked, or why nothing is done. Rows are checked on their own (`readRows`). */
export function readPlanDecision(value: unknown): (CrewPlanDecision extends infer Each ? Each extends { decision: "approve" } ? Omit<Each, "rows"> & { rows: unknown } : Each : never) | null {
	if (!isFields(value)) return null;
	const { repository, planId, decision, revision, rows, comment, merge } = value;
	if (typeof repository !== "string" || typeof planId !== "string") return null;
	if (decision === "clear") return { repository, planId, decision };
	if (!Number.isInteger(revision)) return null;
	const seen = revision as number;
	if (decision === "approve") return { repository, planId, decision, revision: seen, rows, ...(merge === true ? { merge } : {}) };
	return decision === "send-back" && isBody(comment, CREW_COMMENT_LIMIT) ? { repository, planId, decision, revision: seen, comment } : null;
}

/** The longest reply that sends an approved plan back, in bytes, which leaves room for what `status` says beside it. */
export const CREW_PLAN_BYTE_LIMIT = 96 * 1024;

/** Add to a list kept short. */
export const keptLast = <Value>(list: readonly Value[], ...added: Value[]) => [...list, ...added].slice(-CREW_KEPT);

/** A plan with the reply to a request, the last word for it. */
export const withCrewReply = (plan: CrewPlanSaved, { id, session }: { id: string; session: string }, text: string, add = false): CrewPlanSaved =>
	({ ...plan, replies: keptLast(plan.replies.filter(each => each.id !== id), { id, session, text, ...(add ? { add: true as const } : {}) }) });
