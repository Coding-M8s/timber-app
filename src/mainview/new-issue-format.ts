import type { IssueCreateRequest, IssueCreateResult, IssueCreatePart } from "../shared/issue-create";
import type { IssuePeopleResult } from "../shared/issue-people";
import type { Sprint } from "../shared/issue-lists";
import type { MilestonesResult } from "../shared/issue-milestones";
import type { SuggestedIssue } from "../shared/issue-search";
import type { IssueTracker } from "../shared/model";
import { sameLabel } from "../shared/quick-filters";
import { assigneeMenu, describeChoice } from "./issue-assign-format";
import { NO_PRIORITY, labelsMenu, milestonesNote, priorityMenu, sprintNotSettable } from "./issue-fields-format";
import { TRACKER_NAMES, issueKeyLabel } from "./issue-format";

/**
 * New issue on the issues board (issue 635): the dialog's fields, the
 * choices it offers, the request it sends to `timber __app-issue-create`,
 * and the words for how it went. Pure, so it can be tested without a
 * window. Names are text from the tracker, shown as text only.
 */

export const NEW_ISSUE_LABEL = "New issue";

/** What the dialog holds. An empty text, or no sprint, is a part not asked for. */
export interface NewIssueFields {
	title: string;
	body: string;
	/** A person ID, `me`, or empty for nobody. */
	assignee: string;
	labels: string[];
	priority: string;
	sprint: boolean;
	/** A milestone ID, or empty for none. */
	milestone: string;
}

/**
 * The fields of a new dialog. With Assigned to me or Current sprint on,
 * the issue is assigned to the person or put in the sprint, so it shows on
 * the board as it is filtered now; the dialog shows both before anything
 * runs.
 */
export function newIssueFields(board: { assignedToMe: boolean; inSprint: boolean }): NewIssueFields {
	return { title: "", body: "", assignee: board.assignedToMe ? "me" : "", labels: [], priority: "", sprint: board.inSprint, milestone: "" };
}

/** The request the fields make in `tracker`: the title trimmed, the body as typed, and each part chosen. */
export function newIssueRequest(tracker: IssueTracker, fields: NewIssueFields): IssueCreateRequest {
	const request: IssueCreateRequest = { tracker, title: fields.title.trim(), body: fields.body };
	if (fields.assignee !== "") request.assignee = fields.assignee;
	if (fields.labels.length > 0) request.labels = [...fields.labels];
	if (fields.priority !== "") request.priority = fields.priority;
	if (fields.sprint) request.sprint = "current";
	if (fields.milestone !== "") request.milestone = fields.milestone;
	return request;
}

/** One entry of a select: the value its option takes and the name shown. */
export interface NewIssueChoice {
	value: string;
	name: string;
}

/** What each field offers, and a line under it when the list is not whole or not read. */
export interface NewIssueChoices {
	assignees: NewIssueChoice[];
	assigneeNote: string | null;
	priorities: NewIssueChoice[];
	priorityNote: string | null;
	labels: string[];
	labelNote: string;
	/** The sprint to put the issue in, or null when the board cannot set it. */
	sprint: { name: string } | null;
	sprintNote: string | null;
	milestones: NewIssueChoice[];
	milestoneNote: string | null;
}

/** What the board knows that the choices come from. `sprintShown` is false when the tracker has no sprint set up. */
export interface NewIssueBoard {
	tracker: IssueTracker;
	people: IssuePeopleResult | undefined;
	milestones: MilestonesResult | undefined;
	/** The issues of the list shown, whose labels and priorities are offered. */
	seen: readonly SuggestedIssue[];
	sprint: Sprint | null;
	sprintShown: boolean;
}

const TYPE_LABEL_NOTE = "Pick a label seen on the board, or type any other.";

/**
 * The labels with a typed one added: trimmed, spelled as the board's own
 * label of that name when there is one, and not again when one of that
 * name, case ignored, is chosen already.
 */
export function withTypedLabel(labels: readonly string[], typed: string, offered: readonly string[] = []): string[] {
	const trimmed = typed.trim();
	const name = offered.find(one => sameLabel(one, trimmed)) ?? trimmed;
	if (name === "" || labels.some(one => sameLabel(one, name))) return [...labels];
	return [...labels, name];
}

/** The label boxes: the board's labels in their order, then each chosen one the board does not have, such as one typed. */
export const labelBoxes = (offered: readonly string[], chosen: readonly string[]) =>
	[...offered, ...chosen.filter(label => !offered.some(one => sameLabel(one, label)))];

/** Why the priorities are not all listed. Linear's are always the same five. */
function priorityNote(tracker: IssueTracker): string | null {
	if (tracker === "linear") return null;
	if (tracker === "jira") return "Jira's default priorities and those seen on the board are listed. Set another in Jira once the issue exists.";
	return "Only the priorities seen on the board are listed. Set another in GitHub once the issue exists.";
}

/**
 * The choices of each field, from the board's menus for an issue that
 * has nothing set: no Unassigned, No priority, or No milestone, since a new
 * issue has none of them already and Timber refuses `none` on a create.
 */
export function newIssueChoices(board: NewIssueBoard): NewIssueChoices {
	const { tracker, people, milestones, seen, sprint, sprintShown } = board;
	const assign = assigneeMenu(people, null, tracker);
	const priorities = priorityMenu(null, seen.map(issue => issue.priority), tracker).choices.filter(choice => !sameLabel(choice.name, NO_PRIORITY));
	const listed = milestones?.ok === true && milestones.outcome === "found" ? milestones.milestones : [];
	const notSettable = sprintShown ? sprintNotSettable(sprint) : null;
	return {
		// The signed-in person is `me` either way, so a choice made before the people were read stays chosen after.
		assignees: assign.choices.filter(choice => choice.assignee !== "none").map(choice => ({ value: choice.me ? "me" : choice.assignee, name: describeChoice(choice) })),
		assigneeNote: assign.note,
		priorities: priorities.map(choice => ({ value: choice.value, name: choice.name })),
		priorityNote: priorityNote(tracker),
		labels: labelsMenu([], seen.flatMap(issue => issue.labels ?? []), tracker).choices.map(choice => choice.name),
		labelNote: tracker === "linear" ? `${TYPE_LABEL_NOTE} Linear adds only labels the team already has.` : TYPE_LABEL_NOTE,
		sprint: sprintShown && notSettable === null ? { name: sprint?.name ?? "the current sprint" } : null,
		sprintNote: notSettable,
		milestones: listed.map(one => ({ value: one.id, name: one.name })),
		milestoneNote: milestonesNote(milestones, tracker),
	};
}

/** How Timber's diagnostic of a part not set starts, which the toast already says. */
const CREATED_LEAD_IN = /^The issue was created, but not every part was set: /;

const PART_WORDS: Record<IssueCreatePart, string> = { assignee: "assignee", priority: "priority", sprint: "sprint", milestone: "milestone" };

/** Words joined as a list: "a", "a and b", "a, b, and c". */
function listed(words: readonly string[]): string {
	if (words.length <= 2) return words.join(" and ");
	return `${words.slice(0, -1).join(", ")}, and ${words.at(-1)}`;
}

/**
 * How a create that made the issue went, for the toast, and whether it is
 * a problem: a part Timber did not set, a label the tracker did not take,
 * or a description Timber cut. The issue is kept either way, so the words
 * never ask to make it again.
 */
export function describeNewIssue(result: Extract<IssueCreateResult, { outcome: "created" }>, tracker: IssueTracker, asked: IssueCreateRequest): { text: string; problem: boolean } {
	const made = `Created ${issueKeyLabel(tracker, result.key)} in ${TRACKER_NAMES[tracker]}`;
	const labels = (asked.labels ?? []).filter(label => !result.labels.some(taken => sameLabel(taken, label)));
	const missing = [...result.notSet.map(part => PART_WORDS[part]), ...(labels.length === 0 ? [] : [`${labels.length === 1 ? "label" : "labels"} ${labels.join(", ")}`])];
	const cut = result.bodyCut ? " Its description was cut to 30,000 characters." : "";
	if (missing.length === 0) return { text: `${made}.${cut}`, problem: cut !== "" };
	const why = result.problem === null ? "." : `: ${result.problem.replace(CREATED_LEAD_IN, "")}`;
	const end = /[.!?]$/.test(why) ? "" : ".";
	return { text: `${made}, but Timber did not set its ${listed(missing)}${why}${end} Set them on the board.${cut}`, problem: true };
}

/** The first Timber release with `__app-issue-create`. */
const NEW_ISSUE_TIMBER = "0.5.0";

/** Why the create made nothing, or may have: Timber's words, or, for a Timber without the command, which Timber New issue needs. */
export function describeNewIssueFailure(result: Exclude<IssueCreateResult, { outcome: "created" }>, version: string | null): string {
	if (result.outcome === "failed") return result.message;
	return `New issue needs Timber ${NEW_ISSUE_TIMBER} or later.${version === null ? "" : ` This Timber is ${version}.`}`;
}
