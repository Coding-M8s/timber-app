import { type ModelChoice, hasChoice, readModelChoice } from "./agent-model";
import { type Racer, readRacers } from "./racers";
import { branchProblem } from "./review-link";
import { pasteProblem } from "./terminal";
import { isWorkflowName } from "./workflows";

/**
 * A quick fix (issue 1233): a task Dispatch starts without an issue, from a
 * typed brief on a branch of its own. Pure: what the brief and the branch may
 * be, the branch suggested from a brief, and the fix as it crossed the bridge
 * or sat in the settings file.
 */

/** A quick fix, by its branch. */
export interface FixRef {
	branch: string;
}

/**
 * One quick fix to start: the branch to make, the brief its agent is sent,
 * and the saved agent, with any model and effort. It runs no workflow: a
 * workflow's prompt is about an issue. A race (issue 1244) names `racers` in
 * place of the one agent.
 */
export interface DispatchFix extends FixRef, ModelChoice {
	brief: string;
	/** Null only for a race, whose agents are `racers`. */
	agent: string | null;
	workflow: null;
	racers?: Racer[];
}

/** The most characters a brief holds. It is kept in the settings file. */
export const BRIEF_LIMIT = 4000;

/** Why a brief cannot be sent to an agent, or null. */
export function briefProblem(brief: string): string | null {
	if (brief.trim() === "") return "Type what you want done.";
	if (brief.length > BRIEF_LIMIT) return `The brief is longer than ${BRIEF_LIMIT} characters.`;
	return pasteProblem(brief) === null ? null : "The brief has a control or invisible character. Only line breaks and tabs are allowed.";
}

/** What Timber looks up as an issue rather than takes as a branch: a number, or a tracker's key in any case. */
const READ_AS_ISSUE = /^(#?[0-9]+|[A-Za-z][A-Za-z0-9]*-[0-9]+)$/;

/** Why a branch name cannot name a quick fix, or null. */
export function fixBranchProblem(branch: string): string | null {
	if (branch === "") return "Name the branch.";
	if (branchProblem(branch) !== null) return `${branch} is not a branch name.`;
	return READ_AS_ISSUE.test(branch) ? `Timber reads ${branch} as an issue. Choose another name.` : null;
}

/** The most characters of a suggested branch: short enough that Timber keeps it as it is. */
const SUGGESTED_LIMIT = 40;

/** A name that is a branch and not an issue's, with `quick-fix-` in front when the words alone would be one. */
const asBranch = (name: string) => fixBranchProblem(name) === null ? name : `quick-fix-${name}`;

/** A branch name from the brief's first words, none of `taken`. */
export function suggestBranch(brief: string, taken: ReadonlySet<string>): string {
	const words = brief.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter(word => word !== "");
	let name = "";
	for (const word of words) {
		const next = name === "" ? word.slice(0, SUGGESTED_LIMIT) : `${name}-${word}`;
		if (next.length > SUGGESTED_LIMIT) break;
		name = next;
	}
	const base = name === "" ? "quick-fix" : name;
	let candidate = asBranch(base);
	for (let count = 2; taken.has(candidate); count++) candidate = asBranch(`${base}-${count}`);
	return candidate;
}

/** The most characters of a brief shown as a title. */
const TITLE_LIMIT = 100;

/** A brief as a card's title: on one line, cut short when it is long. */
export function briefTitle(brief: string): string {
	const line = brief.replace(/\s+/g, " ").trim();
	return line.length > TITLE_LIMIT ? `${line.slice(0, TITLE_LIMIT).trimEnd()}\u2026` : line;
}

/** One quick fix, its shape checked, or null. */
export function readDispatchFix(value: unknown): DispatchFix | null {
	if (typeof value !== "object" || value === null) return null;
	const record = value as Record<string, unknown>;
	const { branch, brief, agent, workflow } = record;
	const choice = readModelChoice(record);
	if (typeof branch !== "string" || fixBranchProblem(branch) !== null || typeof brief !== "string" || briefProblem(brief) !== null) return null;
	if (isWorkflowName(workflow) || choice === null) return null;
	if (record.racers !== undefined) {
		const racers = readRacers(record.racers);
		return racers === null || agent !== null || hasChoice(choice) ? null : { branch, brief, agent: null, workflow: null, racers };
	}
	if (typeof agent !== "string" || agent.trim() === "") return null;
	return { branch, brief, agent, workflow: null, ...choice };
}
