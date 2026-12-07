import { type IssueSprintChange, type IssueUpdate, type IssueUpdateResult, issueUpdateCommand } from "../shared/bots";
import type { IssueMilestoneField } from "../shared/issue-milestone";
import { type MilestonesResult, NO_MILESTONE } from "../shared/issue-milestones";
import type { Sprint } from "../shared/issue-lists";
import type { IssueTracker } from "../shared/model";
import { sameLabel } from "../shared/quick-filters";
import { TRACKER_NAMES, issueKeyLabel } from "./issue-format";

/**
 * Setting an issue's priority, sprint, milestone, and labels from the
 * issues board's details panel (issue 634): each field's menu, the command
 * a choice runs, and the words for how it went. Pure, so it can be tested
 * without a window. Each choice runs one `timber __app-issue-update
 * --tracker=<tracker> <option> -- <key>`, shown before it runs. Names are
 * text from the tracker, shown as text only.
 */

export type EditableField = "priority" | "sprint" | "milestone" | "labels";

/** One change a menu entry makes: the field, the value its option takes, and the name shown. A label is added or taken off. */
export type IssueFieldChange =
	| { field: "priority"; value: string; name: string }
	| { field: "sprint"; value: IssueSprintChange; name: string }
	| { field: "milestone"; value: string; name: string }
	| { field: "labels"; value: string; name: string; add: boolean };

/** One entry of a field's menu: the value its option takes, the name shown, and whether the issue has it now. */
export interface FieldChoice {
	value: string;
	name: string;
	current: boolean;
}

/** A field's menu: its title, its entries, a line under them, and whether several can be on (labels). */
export interface FieldMenu {
	field: EditableField;
	title: string;
	choices: FieldChoice[];
	note: string | null;
	multiple: boolean;
}

export const FIELD_NAMES: Record<EditableField, string> = { priority: "Priority", sprint: "Sprint", milestone: "Milestone", labels: "Labels" };
export const NO_PRIORITY = "No priority";
export const NO_MILESTONE_LABEL = "No milestone";

/** Linear's priorities, as `issuePriorityValues` labels them: the same on every workspace. */
const LINEAR_PRIORITIES = ["Urgent", "High", "Medium", "Low", NO_PRIORITY];

/** Jira's default priorities. A site can rename them; Timber then answers that it has no such priority, and nothing changes. */
const JIRA_PRIORITIES = ["Highest", "High", "Medium", "Low", "Lowest"];

/** The priorities a tracker usually has, offered before any issue shows them. GitHub's are a Project field's own options. */
const KNOWN_PRIORITIES: Record<IssueTracker, readonly string[]> = { github: [], jira: JIRA_PRIORITIES, linear: LINEAR_PRIORITIES };

/** Common priority names, most pressing first, to order the names seen; any other name comes after them, by name. */
const PRIORITY_ORDER = ["blocker", "critical", "urgent", "highest", "p0", "high", "p1", "medium", "p2", "low", "p3", "lowest", "p4", "trivial", "no priority"];

const rank = (name: string) => {
	const at = PRIORITY_ORDER.indexOf(name.toLowerCase());
	return at < 0 ? PRIORITY_ORDER.length : at;
};
const byPriority = (one: string, other: string) => rank(one) - rank(other) || one.localeCompare(other, undefined, { sensitivity: "base" });

/** Names once each, compared without case, the first spelling kept. */
function distinct(names: readonly string[]): string[] {
	const kept: string[] = [];
	for (const name of names) if (!kept.some(one => sameLabel(one, name))) kept.push(name);
	return kept;
}

/**
 * The Priority menu of an issue whose priority is `current` (null for
 * none): the tracker's usual priorities (Linear's fixed five, Jira's
 * defaults) and every other one seen on the board's issues. Timber lists
 * no tracker's priorities, so a Jira site's own or a GitHub Project's
 * options show only once an issue on the board has them, and the menu
 * says so. Timber has no way to clear a priority but Linear's No priority.
 */
export function priorityMenu(current: string | null, seen: readonly (string | null | undefined)[], tracker: IssueTracker): FieldMenu {
	const named = seen.filter((name): name is string => typeof name === "string");
	const known = KNOWN_PRIORITIES[tracker];
	const names = distinct([...known, ...(current === null ? [] : [current]), ...named]).sort(byPriority);
	const now = current ?? (tracker === "linear" ? NO_PRIORITY : null);
	const choices = names.map(name => ({ value: name, name, current: now !== null && sameLabel(name, now) }));
	const note = tracker === "linear" ? null : tracker === "jira"
		? "Jira's default priorities and those seen on the board are listed. Open the issue in Jira to set another."
		: `Only the priorities seen on the board are listed. Open the issue in ${TRACKER_NAMES[tracker]} to set another.`;
	return { field: "priority", title: FIELD_NAMES.priority, choices, note, multiple: false };
}

/** How pressing a priority is, for its mark on a card and in the List: its color and how many of its three bars are filled. */
export type PriorityLevel = "urgent" | "high" | "medium" | "low";

const LEVELS: Readonly<Record<string, PriorityLevel>> = {
	blocker: "urgent", critical: "urgent", urgent: "urgent", highest: "urgent", p0: "urgent",
	high: "high", p1: "high",
	medium: "medium", p2: "medium", normal: "medium",
	low: "low", lowest: "low", p3: "low", p4: "low", trivial: "low", minor: "low",
};
const BARS: Record<PriorityLevel, number> = { urgent: 3, high: 3, medium: 2, low: 1 };

/**
 * An issue's priority mark, as the mock draws it beside the key: its name,
 * how pressing it is, and how many bars are filled. A name this does not
 * know is drawn as medium, its name still said; none (or No priority, or a
 * Timber that does not say) has no mark.
 */
export function priorityMark(priority: string | null | undefined): { name: string; level: PriorityLevel; bars: number } | null {
	if (typeof priority !== "string" || sameLabel(priority, NO_PRIORITY)) return null;
	const level = LEVELS[priority.trim().toLowerCase()] ?? "medium";
	return { name: priority, level, bars: BARS[level] };
}

/** What the board knows of the issue and the current sprint: the sprint its list is of, and whether the issue is in it (null when unknown). */
export interface SprintState {
	sprint: Sprint | null;
	inSprint: boolean | null;
}

/** The words for no sprint: Jira's backlog, Linear's no cycle, GitHub's empty iteration. */
const NO_SPRINT: Record<IssueTracker, string> = { github: "No iteration", jira: "Backlog", linear: "No cycle" };

/**
 * Why the sprint cannot be set from the board, or null when it can: a
 * GitHub sprint read from `[github].milestone` is set with Milestone, and
 * a Jira sprint from `sprint_jql` names no board for Timber to set.
 */
export function sprintNotSettable(sprint: Sprint | null): string | null {
	if (sprint?.source === "github-milestone") return "The sprint is a milestone here: set it with Milestone.";
	if (sprint?.source === "jira-jql") return "The sprint is a saved Jira query here, so Timber cannot put issues in it. Set [jira].board to set the sprint.";
	return null;
}

/**
 * The Sprint menu: the current sprint, named when the board read it, and
 * no sprint. Each is checked only when the board knows where the issue
 * is: its sprint list was read whole.
 */
export function sprintMenu(state: SprintState, tracker: IssueTracker): FieldMenu {
	const name = state.sprint?.name ?? "Current sprint";
	const choices: FieldChoice[] = [
		{ value: "current", name, current: state.inSprint === true },
		{ value: "none", name: NO_SPRINT[tracker], current: state.inSprint === false },
	];
	return { field: "sprint", title: FIELD_NAMES.sprint, choices, note: null, multiple: false };
}

/** The chip's words for the sprint: its name when the issue is in it, no sprint when it is not, or null when the board does not know. */
export function describeSprint(state: SprintState, tracker: IssueTracker): string | null {
	if (state.inSprint === null) return null;
	return state.inSprint ? state.sprint?.name ?? "Current sprint" : NO_SPRINT[tracker];
}

/**
 * The Milestone menu: the open milestones Timber listed, the issue's own
 * when it is not among them, then No milestone. On Jira a milestone is a
 * fix version, and setting one replaces the issue's others, so the menu
 * says so.
 */
export function milestoneFieldMenu(milestones: MilestonesResult | undefined, current: IssueMilestoneField, tracker: IssueTracker): FieldMenu {
	const listed = milestones?.ok === true && milestones.outcome === "found" ? milestones.milestones : [];
	const own = current !== null && current !== NO_MILESTONE && !listed.some(one => one.id === current.id) ? [current] : [];
	const choices: FieldChoice[] = [...listed, ...own].map(one => ({ value: one.id, name: one.name, current: current !== null && current !== NO_MILESTONE && current.id === one.id }));
	choices.push({ value: NO_MILESTONE, name: NO_MILESTONE_LABEL, current: current === NO_MILESTONE });
	const notes = [
		milestonesNote(milestones, tracker),
		tracker === "jira" ? "A milestone is a fix version: setting one replaces the issue's other fix versions." : null,
	].filter(line => line !== null && line !== "");
	return { field: "milestone", title: FIELD_NAMES.milestone, choices, note: notes.length === 0 ? null : notes.join(" "), multiple: false };
}

/** Why the open milestones are not all in the menu, or null when they are. */
export function milestonesNote(milestones: MilestonesResult | undefined, tracker: IssueTracker): string | null {
	if (milestones === undefined) return "Reading the open milestones.";
	if (!milestones.ok) return milestones.message;
	if (milestones.outcome === "failed") return `Timber could not list the milestones in ${TRACKER_NAMES[tracker]}: ${milestones.diagnostic}`;
	return milestones.truncated ? `${TRACKER_NAMES[tracker]} has more open milestones than Timber lists.` : null;
}

/**
 * The Labels menu: every label seen on the board and the issue's own, by
 * name, those the issue has checked. Each entry adds or takes off one
 * label. Timber lists no tracker's labels, so the menu says where the
 * others are; Linear takes only labels it already has.
 */
export function labelsMenu(current: readonly string[], seen: readonly string[], tracker: IssueTracker): FieldMenu {
	const names = distinct([...current, ...seen]).sort((one, other) => one.localeCompare(other, undefined, { sensitivity: "base" }));
	const choices = names.map(name => ({ value: name, name, current: current.some(one => sameLabel(one, name)) }));
	return { field: "labels", title: FIELD_NAMES.labels, choices, note: `Only the labels seen on the board are listed. Open the issue in ${TRACKER_NAMES[tracker]} to add another.`, multiple: true };
}

/** The change a menu entry makes. A label entry takes the label off when the issue has it. */
export function changeOf(menu: Pick<FieldMenu, "field">, choice: FieldChoice): IssueFieldChange {
	if (menu.field === "labels") return { field: "labels", value: choice.value, name: choice.name, add: !choice.current };
	if (menu.field === "sprint") return { field: "sprint", value: choice.value === "none" ? "none" : "current", name: choice.name };
	return { field: menu.field, value: choice.value, name: choice.name };
}

/** The update a change runs. */
export function fieldUpdate(tracker: IssueTracker, change: IssueFieldChange): IssueUpdate {
	switch (change.field) {
		case "priority": return { tracker, priority: change.value };
		case "sprint": return { tracker, sprint: change.value };
		case "milestone": return { tracker, milestone: change.value };
		case "labels": return change.add ? { tracker, addLabels: [change.value] } : { tracker, removeLabels: [change.value] };
	}
}

/** The command a change runs, as it is shown before it runs. */
export const fieldCommand = (tracker: IssueTracker, key: string, change: IssueFieldChange) => issueUpdateCommand(key, fieldUpdate(tracker, change));

/** The line at the foot of a menu: the command of the entry with the keyboard or the pointer, or that the issue has it now and it runs nothing. */
export function describeFieldMenuCommand(tracker: IssueTracker, key: string, menu: FieldMenu, shown: FieldChoice | undefined): string {
	if (shown === undefined) return "";
	if (shown.current && !menu.multiple) return `${shown.name} is set now. Choosing it runs nothing.`;
	return `Runs ${fieldCommand(tracker, key, changeOf(menu, shown))}`;
}

/** Whether choosing an entry runs anything: a label always does, the others only when the issue does not have them now. */
export const choiceRuns = (menu: Pick<FieldMenu, "multiple">, choice: FieldChoice) => menu.multiple || !choice.current;

/** The field chip's name for screen readers and its tooltip. */
export function describeFieldButton(field: EditableField, value: string, busy: boolean): { label: string; title: string } {
	const name = FIELD_NAMES[field];
	return { label: `${name}: ${value}. ${busy ? "Setting" : "Change it"}`, title: busy ? `Setting the ${name.toLowerCase()}` : `Change the ${name.toLowerCase()}` };
}

/** What a change did, in the past tense, once Timber says it was made. */
function describeDone(change: IssueFieldChange, label: string, tracker: IssueTracker): string {
	const where = TRACKER_NAMES[tracker];
	switch (change.field) {
		case "priority": return `Set ${label} to ${change.name} priority in ${where}.`;
		case "sprint": return change.value === "current" ? `Put ${label} in ${change.name} in ${where}.` : `Took ${label} out of the sprint in ${where}.`;
		case "milestone": return change.value === NO_MILESTONE ? `Removed the milestone of ${label} in ${where}.` : `Set the milestone of ${label} to ${change.name} in ${where}.`;
		case "labels": return change.add ? `Added ${change.name} to ${label} in ${where}.` : `Took ${change.name} off ${label} in ${where}.`;
	}
}

/** Whether Timber says the change was made. A label counts when the tracker took it. */
function madeIn(result: Extract<IssueUpdateResult, { outcome: "updated" }>, change: IssueFieldChange): boolean {
	if (change.field === "labels") return (change.add ? result.labels.added : result.labels.removed).some(one => sameLabel(one, change.value));
	return result[change.field].outcome === "set";
}

/** Why Timber wrote nothing because of the value asked for, or null when that is not why. */
function refusedValue(result: IssueUpdateResult, change: IssueFieldChange, label: string, tracker: IssueTracker): string | null {
	if (result.outcome !== "failed" || result.detail === null) return null;
	const where = TRACKER_NAMES[tracker];
	const { detail } = result;
	if (change.field === "priority" && detail.priority.outcome === "unknown-priority") return `${where} has no priority ${change.name} for ${label}. Nothing was changed.`;
	if (change.field === "sprint" && detail.sprint.outcome === "no-sprint") return `${where} has no single current sprint to put ${label} in. Nothing was changed.`;
	if (change.field === "milestone" && detail.milestone.outcome === "unknown-milestone") return `${label} cannot take the milestone ${change.name} in ${where}. Nothing was changed.`;
	return null;
}

/** How a change went, for the toast, and whether it is a problem. */
export function describeFieldChanged(result: IssueUpdateResult, tracker: IssueTracker, key: string, change: IssueFieldChange): { text: string; problem: boolean } {
	const label = issueKeyLabel(tracker, key);
	if (result.outcome === "updated") {
		return madeIn(result, change) ? { text: describeDone(change, label, tracker), problem: false } : { text: `Timber did not change the ${FIELD_NAMES[change.field].toLowerCase()} of ${label}.`, problem: true };
	}
	const refused = refusedValue(result, change, label, tracker);
	if (refused !== null) return { text: refused, problem: true };
	const unknown = result.reason === "stopped" || result.reason === "offline" || result.reason === "unreadable" || (result.reason === "failed" && result.detail === null);
	return { text: unknown ? `${result.message} It may have been changed: the board reads it again.` : result.message, problem: true };
}
