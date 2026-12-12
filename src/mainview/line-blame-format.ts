import type { LineCommit } from "../shared/line-blame";
import { shortCommit } from "../shared/file-changes";
import { cleanText } from "./backup-format";
import { describeAgo } from "./fetch-format";

/**
 * The words for who last changed the cursor's line, in the text editor's
 * status line and its tooltip. Pure, so they can be tested without a window.
 */

/** A line that is new, or differs from the last commit. */
export const NOT_COMMITTED = "Not committed yet";

/** The setting's words, for Settings, Editor and the Settings search. */
export const LINE_BLAME_TEXT = {
	group: "File tabs",
	label: "Show who last changed the cursor's line",
	hint: "The status line under a file's text shows the author, the age, and the commit, from git blame. Applied at once.",
} as const;

const DAY = 24 * 60 * 60 * 1000;

/** How long ago a commit was made: as `describeAgo` up to a week, then in weeks, months, and years. */
export function describeAge(at: number, now: number): string {
	const days = Math.floor((now - at) / DAY);
	const [count, unit] = days < 30 ? [Math.floor(days / 7), "week"] : days < 365 ? [Math.floor(days / 30), "month"] : [Math.floor(days / 365), "year"];
	if (count < 1) return describeAgo(at, now);
	return `${count} ${unit}${count === 1 ? "" : "s"} ago`;
}

/** What the status line shows for a line's commit. `hash` is apart from `summary`, so a long subject is cut and the hash still shows. */
export interface LineCommitLook {
	summary: string;
	hash: string;
	tooltip: string;
}

export function describeLineCommit(commit: LineCommit, now: number): LineCommitLook {
	const author = cleanText(commit.author) || "Unknown author";
	const subject = cleanText(commit.subject) || "(no message)";
	const date = new Date(commit.at);
	// A date past what a Date can hold, as a broken commit may carry, is not formatted.
	const made = Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });
	return {
		summary: `${author}, ${describeAge(commit.at, now)}: ${subject}`,
		hash: `(${shortCommit(commit.hash)})`,
		tooltip: [commit.hash, author, made, subject, "", "Click to copy the hash"].join("\n"),
	};
}
