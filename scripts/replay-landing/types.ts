// What the parts of the replay hand each other (issue 1537).
import type { MergeAnswer, MergeInput } from "../../src/shared/landing";

/** Where a case comes from: two groups of commits on main, or a pull request before and after its rebase. */
export type CaseKind = "main" | "pull";

/** What a merge may see of a case: the conflicted files alone. */
export interface CaseInput {
	id: string;
	kind: CaseKind;
	files: MergeInput[];
}

/** What only the scorer sees. */
export interface CaseAnswer {
	id: string;
	/** The landed commit: a checkout of it holds every file but the merged ones as they landed. */
	commit: string;
	/** The landed text of each conflicted file; null when it was removed. */
	files: { path: string; text: string | null }[];
	/** What GitHub's CI said of the landed commit: its state in lower case, or "none" when it ran none. */
	ci: string;
}

/** A pair whose sides merge without a conflict, though not to what landed: it may fail typecheck together. */
export interface CleanPair {
	id: string;
	kind: CaseKind;
	/** Commits in the scratch clone: each side alone, and both merged. */
	ours: string;
	theirs: string;
	merged: string;
}

export interface Cases {
	/** The commit of main that was read. */
	main: string;
	/** The scratch clone the commits are in. */
	clone: string;
	/** Which cases there are, in order. Their texts stay in the cache's files until one is asked for. */
	inputs: { id: string; kind: CaseKind }[];
	/** One case's texts, read anew each time: nothing keeps them. */
	input(id: string): CaseInput;
	answer(id: string): CaseAnswer;
	cleanPairs: CleanPair[];
	/** How many of what was looked at became no case, by source and reason. */
	left: { kind: CaseKind; reason: string; count: number }[];
	/** Names to keep out of everything written: people's names, logins, and email addresses. */
	people: string[];
}

/**
 * How one conflicted file came out. `exact`: byte for byte what landed. `equivalent`: what landed but for
 * formatting or the order of independent additions to one list. `wrong`: anything else.
 */
export type FileOutcome = "exact" | "equivalent" | "wrong" | "refused";

export interface FileScore {
	path: string;
	outcome: FileOutcome;
	/** Why it was refused, or what the difference is. */
	reason?: string;
	/** A wrong Markdown file whose additions only stand under other headings than they landed under. */
	mark?: "own headings";
	rules: string[];
	answer: MergeAnswer;
}

/** `right` once equivalent results passed their checks, or the result is exact; `unchecked` before that. */
export type CaseOutcome = "right" | "unchecked" | "wrong" | "refused";

export interface CaseScore {
	id: string;
	kind: CaseKind;
	outcome: CaseOutcome;
	/** Whether every file is byte for byte what landed. */
	exact: boolean;
	files: FileScore[];
	/** What vouches for the result: the landed commit's CI, or the checks run on it. */
	evidence: string;
}

/** A score as it is kept while other cases are scored: without the merge's texts. */
export type KeptScore = Omit<CaseScore, "files"> & { files: Omit<FileScore, "answer">[] };
