import { type SuggestedIssue, SEARCH_TEXT_LIMIT, issueMatch } from "./issue-search";
import { LABEL_NAME_LIMIT } from "./issue-lists";

/**
 * The issues board's quick filters: search, Label, Blocked, and people.
 * They narrow the list already read, in the app, and are remembered per
 * repository in the layout. Pure.
 *
 * Every kind that is set must match (and), and among people any one does
 * (or). Unassigned is the person `null`.
 */
export interface QuickFilters {
	/** Matched against any part of the key, a leading `#` left out, or every word of the title (`matchesSearch`). Empty matches every issue. */
	text: string;
	/** One label, matched without case, as the trackers match it. Null for every label. */
	label: string | null;
	/** Only the issues Timber says are blocked. */
	blocked: boolean;
	/** The assignees to show, by name, with null for Unassigned. Empty shows everyone's. */
	people: (string | null)[];
}

/** How many people the filter remembers: more than a board shows buttons for. */
const PEOPLE_LIMIT = 50;
/** A person's name as an issue gives it is at most this long (see ./issues.ts). */
const PERSON_LIMIT = 200;

export const noQuickFilters = (): QuickFilters => ({ text: "", label: null, blocked: false, people: [] });

export const hasQuickFilters = (filters: QuickFilters) => filters.text.trim() !== "" || filters.label !== null || filters.blocked || filters.people.length > 0;

/** Whether two labels are the same label, as the trackers match them. */
export const sameLabel = (one: string, other: string) => one.toLocaleLowerCase() === other.toLocaleLowerCase();

/**
 * Whether an issue matches typed text: any part of its key, so `123`
 * finds `ABU-123` and `30` finds 630, or, as suggestions match
 * (`issueMatch`), every word of its title, case ignored.
 */
export function matchesSearch(issue: Pick<SuggestedIssue, "key" | "title">, text: string): boolean {
	const typed = text.trim().replace(/^#/, "").toLowerCase();
	return (typed !== "" && issue.key.toLowerCase().includes(typed)) || issueMatch(issue, text) !== null;
}

/** Whether an issue shows under the quick filters. */
export function matchesQuickFilters(issue: SuggestedIssue, filters: QuickFilters): boolean {
	if (filters.text.trim() !== "" && !matchesSearch(issue, filters.text)) return false;
	if (filters.label !== null && !(issue.labels ?? []).some(label => sameLabel(label, filters.label!))) return false;
	if (filters.blocked && issue.blocked !== true) return false;
	return filters.people.length === 0 || filters.people.includes(issue.assignee);
}

export const filterIssues = (issues: readonly SuggestedIssue[], filters: QuickFilters) => issues.filter(issue => matchesQuickFilters(issue, filters));

const byName = (one: string, other: string) => one.localeCompare(other, undefined, { sensitivity: "base" });

/**
 * The labels to choose from: each label of the issues once, by name, and
 * the chosen one, so it can still be cleared when none carries it. The
 * chosen one keeps its own spelling, so the select shows it; any other
 * is spelled as it first shows.
 */
export function labelChoices(issues: readonly SuggestedIssue[], chosen: string | null): string[] {
	const labels: string[] = [];
	for (const label of [...(chosen === null ? [] : [chosen]), ...issues.flatMap(issue => issue.labels ?? [])]) {
		if (!labels.some(one => sameLabel(one, label))) labels.push(label);
	}
	return labels.sort(byName);
}

/** The assignees to choose from, by name, and any chosen one no issue has now, so it can still be cleared. Unassigned is offered apart. */
export function personChoices(issues: readonly SuggestedIssue[], chosen: readonly (string | null)[]): string[] {
	const names = new Set<string>();
	for (const name of [...issues.map(issue => issue.assignee), ...chosen]) if (name !== null) names.add(name);
	return [...names].sort(byName);
}

/** The people chosen with one added or taken away. */
export function togglePerson(people: readonly (string | null)[], person: string | null): (string | null)[] {
	return people.includes(person) ? people.filter(one => one !== person) : [...people, person];
}

/** Whether the issues say anything about a field: false when every issue's is unknown, as from an older Timber. */
export const knowsLabels = (issues: readonly SuggestedIssue[]) => issues.some(issue => issue.labels !== null);
export const knowsBlocked = (issues: readonly SuggestedIssue[]) => issues.some(issue => issue.blocked !== null);

const isText = (value: unknown, limit: number): value is string => typeof value === "string" && Array.from(value).length <= limit;

/**
 * Read remembered quick filters from outside, such as the settings file.
 * Never fails: a part that cannot be read is left at its default. Null when
 * nothing in it is set, so it need not be remembered.
 */
export function readQuickFilters(value: unknown): QuickFilters | null {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
	const { text, label, blocked, people } = value as Record<string, unknown>;
	const filters = noQuickFilters();
	if (isText(text, SEARCH_TEXT_LIMIT)) filters.text = text;
	if (isText(label, LABEL_NAME_LIMIT) && label.trim() !== "") filters.label = label;
	if (blocked === true) filters.blocked = true;
	if (Array.isArray(people)) {
		const read = people.filter((person): person is string | null => person === null || (isText(person, PERSON_LIMIT) && person.trim() !== ""));
		filters.people = read.filter((person, index) => read.indexOf(person) === index).slice(0, PEOPLE_LIMIT);
	}
	return hasQuickFilters(filters) ? filters : null;
}

export function sameQuickFilters(one: QuickFilters, other: QuickFilters): boolean {
	return one.text === other.text && one.label === other.label && one.blocked === other.blocked
		&& one.people.length === other.people.length && one.people.every((person, index) => other.people[index] === person);
}
