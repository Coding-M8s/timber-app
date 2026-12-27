import { isSafeText } from "./safe-text";

/**
 * What an agent that takes over from another is sent (issue 1247): the work
 * as it stands, never the old conversation. Pure. `composeHandover` is for
 * any role (the orchestrator's switch, issue 1249, gives its own sections);
 * `workerHandover` is a worker's.
 */

export interface HandoverSection {
	title: string;
	/** Left out with its title when blank. */
	text: string;
}

/** The most one part holds, in characters. */
export const HANDOVER_SECTION_LIMIT = 3000;
/** The most of the whole, which leaves room in a paste for what the app puts around it. */
export const HANDOVER_LIMIT = 16_000;

const CUT = "\n(Cut here: it is longer than a handover holds.)";

/** Text a paste takes: only line breaks and tabs beside what shows, and no longer than `limit`, which is said. */
export function handoverText(text: string, limit = HANDOVER_SECTION_LIMIT): string {
	const clean = Array.from(text.replace(/\r\n?/g, "\n")).filter(character => character === "\n" || character === "\t" || isSafeText(character)).join("").trim();
	return clean.length <= limit ? clean : `${clean.slice(0, limit - CUT.length).toWellFormed()}${CUT}`;
}

export function composeHandover(lead: string, sections: readonly HandoverSection[]): string {
	const parts = sections.flatMap(({ title, text }) => {
		const body = handoverText(text);
		return body === "" ? [] : [`${title}:\n${body}`];
	});
	return handoverText([lead, ...parts].join("\n\n"), HANDOVER_LIMIT);
}

/** A worker's work as it stands. */
export interface WorkerHandover {
	/** The saved agent that stopped, by its name. */
	from: string;
	/** What the worker was asked to do. */
	brief: string;
	/** Its own last report, or null when it left none. */
	report: string | null;
	/** The branch's commits since its base, newest first, one line each. */
	commits: readonly string[];
	/** The files changed and not committed, as `git status --porcelain` lists them. */
	uncommitted: readonly string[];
	/** The files the commits changed. */
	committed: readonly string[];
	/** What it asked and nobody answered yet. */
	questions: readonly string[];
	/** The open points of a review it did not pass (issue 1245). With it, the agent did not stop at a limit. */
	review?: string;
}

const listed = (lines: readonly string[]) => lines.join("\n");

export function workerHandover({ from, brief, report, commits, committed, uncommitted, questions, review }: WorkerHandover): string {
	const stopped = review === undefined ? "which stopped at its plan limit" : "whose changes a review did not pass";
	return composeHandover(
		`You take over this worktree from ${from}, ${stopped}. You do not have its conversation. Its changes are here: look at them before you change anything, and go on from them.`,
		[
			{ title: "Still open from the review", text: review ?? "" },
			{ title: "The task", text: brief },
			{ title: "Its last report", text: report ?? "It left no report." },
			{ title: "Commits on the branch", text: listed(commits) },
			{ title: "Files those commits changed", text: listed(committed) },
			{ title: "Changes not committed", text: listed(uncommitted) },
			{ title: "Questions it asked that have no answer yet", text: listed(questions.map(question => `- ${question}`)) },
		],
	);
}
