import { displayText, isFields } from "./timber-record";

/**
 * The milestone a listed issue carries (issue 636): a GitHub milestone, a
 * Jira fix version, or a Linear project, as Timber's issue list record
 * gives it. Apart from ./issue-milestones.ts, which reads the open
 * milestones, so the issue reader (./issue-search.ts) needs nothing of it.
 */

/** The milestone an issue is in: Timber's ID for `--milestone`, and its name. */
export interface IssueMilestone {
	/** A GitHub milestone number, a Jira version ID, or a Linear project ID. */
	id: string;
	name: string;
}

/**
 * What a listed issue says about its milestone: the milestone, `"none"`
 * when Timber says it has none (or could not read it, which Timber does not
 * tell apart), or null when the record has no such field, from a Timber
 * older than milestones, so it is not known.
 */
export type IssueMilestoneField = IssueMilestone | "none" | null;

const NAME_LIMIT = 200;

/** A milestone's name as shown: trimmed, made safe to show, and never empty. */
export function milestoneName(name: string, id: string): string {
	const shown = displayText(name.trim(), NAME_LIMIT);
	return shown === "" ? `Milestone ${id}` : shown;
}

/** Null when the value is not an issue's milestone. Shared with the milestones list (./issue-milestones.ts). */
export function readMilestoneRef(value: unknown): IssueMilestone | null {
	if (!isFields(value) || typeof value.id !== "string" || value.id === "" || value.id.length > 100 || typeof value.name !== "string") return null;
	return { id: value.id, name: milestoneName(value.name, value.id) };
}

/**
 * The `milestone` of a listed issue. Read leniently, like the issue's
 * other additive fields: a missing or unreadable value leaves only this
 * issue's milestone unknown, never the list unread.
 */
export function readIssueMilestone(value: unknown): IssueMilestoneField {
	if (value === null) return "none";
	return readMilestoneRef(value);
}
