import type { IssueUpdate, IssueUpdateDetail } from "../../shared/bots";
import { NO_MILESTONE } from "../../shared/issue-milestones";
import type { SuggestedIssue } from "../../shared/issue-search";
import type { IssueTracker } from "../../shared/model";
import { sampleMilestones } from "./mock-issue-milestones";

/**
 * Priority, sprint, milestone, and label changes acted out on the sample
 * issues (issue 634), as `timber __app-issue-update` would make them: a
 * value the pretend tracker does not have is refused and nothing is
 * written; anything else shows on the next read of the lists and the
 * details panel.
 */

/** The priorities of each sample tracker: Jira's defaults and Linear's fixed five. GitHub's samples have no Project Priority field. */
const SAMPLE_PRIORITIES: Readonly<Record<IssueTracker, readonly string[]>> = {
	github: [],
	jira: ["Highest", "High", "Medium", "Low", "Lowest"],
	linear: ["Urgent", "High", "Medium", "Low", "No priority"],
};

/** The current sprint each sample tracker names, as its sprint list does. */
const SAMPLE_SPRINT: Readonly<Record<IssueTracker, string>> = { github: "Sprint 14", jira: "TIM Sprint 14", linear: "Cycle 14" };

/** Sample priorities: Jira's and Linear's names, and none on GitHub without a Project's Priority field. */
export const samplePriority = (tracker: IssueTracker, key: string): string | null =>
	tracker === "jira" ? (key === "TIM-91" ? "High" : "Medium") : tracker === "linear" ? "Low" : null;

/** What was set here on one sample issue. A field left out keeps the sample's. */
interface Changed {
	priority?: string;
	milestone?: SuggestedIssue["milestone"];
	added: string[];
	removed: string[];
	/** Taken out of the sprint with `--sprint=none`; put back with `current`. */
	outOfSprint: boolean;
}

type FieldParts = Pick<IssueUpdateDetail, "priority" | "sprint" | "milestone">;

const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

/** The priority part: set when the pretend tracker has the name, compared without case. */
function priorityPart(tracker: IssueTracker, asked: string | undefined): FieldParts["priority"] {
	if (asked === undefined) return { outcome: "not-asked", name: null };
	const name = SAMPLE_PRIORITIES[tracker].find(one => same(one, asked));
	return name === undefined ? { outcome: "unknown-priority", name: asked } : { outcome: "set", name };
}

/** The sprint part: every sample tracker has a current sprint. */
const sprintPart = (tracker: IssueTracker, asked: IssueUpdate["sprint"]): FieldParts["sprint"] =>
	asked === undefined ? { outcome: "not-asked", name: null } : { outcome: "set", name: asked === "current" ? SAMPLE_SPRINT[tracker] : null };

/** The milestone part: set when the ID is one of the tracker's samples, or `none`. */
function milestonePart(tracker: IssueTracker, asked: string | undefined): FieldParts["milestone"] {
	if (asked === undefined) return { outcome: "not-asked", id: null, name: null };
	if (asked === NO_MILESTONE) return { outcome: "set", id: null, name: null };
	const milestone = sampleMilestones[tracker].find(one => one.id === asked);
	return milestone === undefined ? { outcome: "unknown-milestone", id: asked, name: null } : { outcome: "set", id: milestone.id, name: milestone.name };
}

/** The pretend tracker's answer about each field an update asks for, and whether it refuses one, so nothing is written. */
function partsOf(tracker: IssueTracker, update: IssueUpdate): { parts: FieldParts; refused: boolean } {
	const parts: FieldParts = { priority: priorityPart(tracker, update.priority), sprint: sprintPart(tracker, update.sprint), milestone: milestonePart(tracker, update.milestone) };
	const refused = parts.priority.outcome === "unknown-priority" || parts.milestone.outcome === "unknown-milestone";
	return { parts: refused ? notAttempted(parts) : parts, refused };
}

/** The parts that were fine but did not run, because another was refused. */
function notAttempted(parts: FieldParts): FieldParts {
	const was = <Part extends { outcome: string }>(part: Part): Part => part.outcome === "set" ? { ...part, outcome: "not-attempted" } : part;
	return { priority: was(parts.priority), sprint: was(parts.sprint), milestone: was(parts.milestone) };
}

/** What was set on an issue, with the parts the tracker took. */
function withParts(now: Changed, parts: FieldParts, sprint: IssueUpdate["sprint"]): Changed {
	const { priority, milestone } = parts;
	return {
		...now,
		...(priority.outcome === "set" ? { priority: priority.name! } : {}),
		...(milestone.outcome === "set" ? { milestone: milestone.id === null ? "none" as const : { id: milestone.id, name: milestone.name! } } : {}),
		outOfSprint: parts.sprint.outcome === "set" ? sprint === "none" : now.outOfSprint,
	};
}

/** What was set on an issue, with labels added and taken off: a label is on the issue or off it, never both. */
function withLabels(now: Changed, add: readonly string[], remove: readonly string[]): Changed {
	const without = (labels: readonly string[], gone: readonly string[]) => labels.filter(one => !gone.some(other => same(one, other)));
	return { ...now, added: [...without(now.added, remove), ...without(add, now.added)], removed: [...without(now.removed, add), ...without(remove, now.removed)] };
}

export function createMockIssueFields() {
	const changes = new Map<string, Changed>();
	const keyOf = (tracker: IssueTracker, key: string) => `${tracker}:${tracker === "github" ? key : key.toUpperCase()}`;
	const changedOf = (tracker: IssueTracker, key: string): Changed => changes.get(keyOf(tracker, key)) ?? { added: [], removed: [], outOfSprint: false };
	return {
		/** Make an update's field changes on a sample issue, unless the pretend tracker refuses one: its parts, and whether it refused. */
		change(tracker: IssueTracker, key: string, update: IssueUpdate): { parts: FieldParts; refused: boolean } {
			const answer = partsOf(tracker, update);
			if (!answer.refused) changes.set(keyOf(tracker, key), withLabels(withParts(changedOf(tracker, key), answer.parts, update.sprint), update.addLabels ?? [], update.removeLabels ?? []));
			return answer;
		},
		/** A listed sample issue as the tracker has it now, with its priority, as Timber lists one. */
		listed(issue: SuggestedIssue): SuggestedIssue {
			const now = changedOf(issue.tracker, issue.key);
			const labels = issue.labels === null ? null : [...issue.labels.filter(one => !now.removed.some(gone => same(gone, one))), ...now.added.filter(one => !issue.labels!.some(had => same(had, one)))];
			return { ...issue, priority: now.priority ?? samplePriority(issue.tracker, issue.key), milestone: now.milestone ?? issue.milestone, labels };
		},
		/** Whether a sample issue was taken out of the sprint here. */
		outOfSprint: (issue: Pick<SuggestedIssue, "tracker" | "key">) => changedOf(issue.tracker, issue.key).outOfSprint,
		/** A sample issue's priority as the details panel reads it now. */
		priorityOf: (tracker: IssueTracker, key: string) => changedOf(tracker, key).priority ?? samplePriority(tracker, key),
	};
}
