import { type AgentSetting, findAgent } from "../shared/agent";
import { type DispatchFix, isFix } from "../shared/dispatch";
import { programByName, savedCommand } from "../shared/dispatch-offer";
import type { IssueCreateRequest, IssueCreateResult } from "../shared/issue-create";
import { saysBlocked } from "../shared/dispatch-queue";
import type { SuggestedIssue } from "../shared/issue-search";
import type { IssueTracker } from "../shared/model";
import { briefProblem, fixBranchProblem, suggestBranch } from "../shared/quick-fix";
import { type DispatchSources, type PlannedStart, STARTS_NOW, plannedStart } from "./dispatch-format";
import { STARTS_WITH_PLACE } from "./dispatch-queue-format";
import type { ModelFields } from "./dispatch-models";

/**
 * The tasks typed into the Dispatch dialog (issue 1233), in words and rows:
 * each becomes a quick fix, or an issue made first. Pure, so it is tested
 * without a window.
 */

export const TASK_TEXT = {
	add: "Add a task",
	brief: "What do you want done?",
	noIssue: "No issue",
	createFirst: "Create an issue first",
	branch: "Branch",
	title: "Issue title",
	body: "The text above is the issue's text.",
	create: "Create issue",
	creating: "Creating the issue",
	remove: "Remove task",
	/** Why Dispatch is off while an issue is not made yet. */
	notCreated: "Create the issue or remove this task to dispatch.",
	noTracker: "No issue tracker is set up here, so no issue can be made.",
	after: "Quick fixes start after the issues.",
} as const;

/** One typed task as the dialog holds it. A branch or title left null follows what is typed. */
export interface TaskDraft {
	id: number;
	text: string;
	kind: "fix" | "issue";
	branch: string | null;
	title: string | null;
	/** A saved agent's name, or undefined for the crew's implementer, else the default agent. */
	agent: string | undefined;
	fields?: ModelFields;
	/** Set while its issue is being made. */
	creating?: boolean;
	/** Why the last try to make its issue did not. */
	failure?: string | undefined;
}

export const newDraft = (id: number): TaskDraft => ({ id, text: "", kind: "fix", branch: null, title: null, agent: undefined });

/** A draft holding a quick fix that started nothing, to be typed over and dispatched again, with what was chosen for it. */
export function draftOf(id: number, { brief, branch, agent, model, effort }: DispatchFix, agents: readonly AgentSetting[]): TaskDraft {
	// A raced one (issue 1244) has no one agent: it is typed over with the usual one.
	const setting = agent === null ? null : findAgent(agents, agent);
	const command = setting === null ? null : savedCommand(setting);
	// The fields belong to the agent's program, as in any row.
	const program = command === null ? null : programByName(command.executable, command.arguments, command.chosen ?? null);
	// Empty ones are set too: left untouched, a crew's implementer would fill them.
	const fields = program === null ? {} : { fields: { agent: program, model: model ?? "", effort: effort ?? "" } };
	return { ...newDraft(id), text: brief, branch, agent: agent ?? undefined, ...fields };
}

/** The drafts once another crew is picked (issue 1237), as `withCrewPicked` has the rows: one that follows the crew drops the model and effort touched on the last one's implementer. */
export const withCrewPickedDrafts = (drafts: readonly TaskDraft[]): TaskDraft[] =>
	drafts.map(({ fields, ...draft }) => draft.agent === undefined || fields === undefined ? draft : { ...draft, fields });

/** The most characters of a suggested issue title. */
const TITLE_LIMIT = 100;

/** An issue title from the typed text: its first line with something on it. */
export const suggestedTitle = (text: string) => (text.split("\n").map(line => line.trim()).find(line => line !== "") ?? "").slice(0, TITLE_LIMIT).trim();

/** The issue a draft would make. */
export const taskIssueRequest = (tracker: IssueTracker, { text, title }: Pick<TaskDraft, "text" | "title">): IssueCreateRequest =>
	({ tracker, title: (title ?? suggestedTitle(text)).trim(), body: text.trim() });

/**
 * The row of an issue just made, before any list of the tracker's has it. It
 * is open and nobody's. Whether it is blocked is said only where the list
 * says it of its issues, so it changes nothing about the other rows.
 */
export function createdIssue(tracker: IssueTracker, { key, url, title }: Extract<IssueCreateResult, { outcome: "created" }>, list: readonly SuggestedIssue[]): SuggestedIssue {
	return {
		tracker, key, url, title, status: { name: "Open", category: "open" }, assignee: null, worktree: null, pullRequests: [], assignedToMe: false,
		blockedBy: [], blocked: saysBlocked(list) ? false : null, labels: [], projectStatus: null, milestone: "none", generatedBranch: null,
	};
}

/** One typed task with what it comes to. */
export interface TaskRow {
	draft: TaskDraft;
	/** Its place among the tasks, from 1, which names its fields. */
	number: number;
	branch: string;
	start: PlannedStart;
	/** Whether it takes a free place, or waits for one. Empty while it cannot start. */
	note: string;
	/** Why Dispatch is off for this task, or null. */
	problem: string | null;
	/** What is dispatched, or null while there is a problem. */
	fix: DispatchFix | null;
}

/** Why a draft's branch cannot be used: `taken` are the worktrees' and the queue's, `typed` the tasks' above it. */
function whyBranch(branch: string, sources: Pick<DispatchSources, "worktrees" | "queue">, typed: ReadonlySet<string>): string | null {
	const problem = fixBranchProblem(branch);
	if (problem !== null) return problem;
	if (sources.worktrees.some(worktree => worktree.branch === branch)) return `A worktree is on the branch ${branch} already.`;
	if (sources.queue.some(task => isFix(task) && task.branch === branch)) return `A quick fix on the branch ${branch} is queued already.`;
	return typed.has(branch) ? `Another task has the branch ${branch}.` : null;
}

/** The fix a draft comes to, or null while something keeps it from starting. */
function fixOf({ text }: TaskDraft, branch: string, { plan, choice }: PlannedStart, problem: string | null): DispatchFix | null {
	const agent = plan.source === "workflow" ? undefined : plan.agent?.name;
	return problem === null && agent !== undefined ? { branch, brief: text.trim(), agent, workflow: null, ...choice } : null;
}

/** The typed tasks' rows. `ahead` is how many ticked issues take a free place before them. */
export function taskRows(drafts: readonly TaskDraft[], sources: DispatchSources, ahead: number): TaskRow[] {
	const used = new Set([...sources.worktrees.flatMap(worktree => worktree.branch ?? []), ...sources.queue.flatMap(task => isFix(task) ? [task.branch] : [])]);
	const typed = new Set<string>();
	let places = ahead;
	const branchOf = ({ branch, text }: TaskDraft) => branch ?? (text.trim() === "" ? "" : suggestBranch(text, new Set([...used, ...typed])));
	/** Why a quick fix cannot start, the first reason there is. Its branch is taken for the tasks under it. */
	const whyNot = ({ text }: TaskDraft, branch: string, start: PlannedStart) => {
		const problem = briefProblem(text.trim()) ?? whyBranch(branch, sources, typed) ?? start.problem;
		typed.add(branch);
		return problem;
	};
	return drafts.map((draft, index): TaskRow => {
		const isQuickFix = draft.kind === "fix";
		const branch = branchOf(draft);
		const start = plannedStart({ workflow: null, agent: draft.agent, fields: draft.fields }, isQuickFix, sources);
		const problem = isQuickFix ? whyNot(draft, branch, start) : TASK_TEXT.notCreated;
		const fix = fixOf(draft, branch, start, problem);
		const note = fix === null ? "" : places++ < sources.free ? STARTS_NOW : STARTS_WITH_PLACE;
		return { draft, number: index + 1, branch, start, note, problem, fix };
	});
}

/**
 * Whether the quick fix typed in again (the first task) is sent on another
 * branch. The runner knows nothing that ties the two, so the dialog dismisses
 * the old line once the new one is taken.
 */
export const replacesFailed = (again: DispatchFix, rows: readonly TaskRow[]) => rows.some(({ draft, fix }) => draft.id === 1 && fix !== null && fix.branch !== again.branch);
