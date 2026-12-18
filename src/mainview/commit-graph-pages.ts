/**
 * The pages of the Changes view's commit graph as the component keeps them
 * (issue 836): what each answer of `readCommitHistory` makes of them. Pure,
 * so it is tested without a window.
 */

import { type CommitHistoryResult, type CommitSummary, HISTORY_LIMIT } from "../shared/commit-history";
import { type GraphLanes, type GraphRow, NO_LANES, type RefColor, layOutPage } from "./commit-graph-lanes";

/** The pages read so far, laid out, and where reading stands. */
export interface Pages {
	commits: CommitSummary[];
	rows: GraphRow[];
	lanes: GraphLanes;
	/** The tips the first page pinned, for the pages after it. Null before it. */
	tips: string[] | null;
	more: boolean;
	reading: boolean;
	/** Why the last read failed, or a message when the worktree is not listed. */
	problem: string | null;
	/** The worktree has no commit, or the branch asked for is gone. */
	empty: boolean;
}

/** Before the first page: reading it. */
export const NO_PAGES: Pages = { commits: [], rows: [], lanes: NO_LANES, tips: null, more: false, reading: true, problem: null, empty: false };

/** Whether another page may be read now: none is being read, Git has more, and the graph is not at `HISTORY_LIMIT`. */
export const wantsMore = (pages: Pages): boolean => !pages.reading && pages.more && pages.commits.length < HISTORY_LIMIT;

/** Where a read starts from: nothing for the first page, else the pages so far, reading, without the last problem. */
export const pagesReading = (before: Pages): Pages => ({ ...before, reading: true, problem: null });

/**
 * The pages after an answer to a read made from `before`. A stopped read
 * leaves them as they were, ready to be asked again; a failure keeps them
 * with its reason; a read page is laid out after the lanes `before` left.
 */
export function pagesAfter(before: Pages, answer: CommitHistoryResult, refColor: RefColor): Pages {
	switch (answer.outcome) {
		case "stopped": return { ...before, reading: false };
		case "empty": return { ...NO_PAGES, reading: false, empty: true };
		case "read": {
			const laid = layOutPage(before.lanes, answer.commits, refColor);
			return { commits: [...before.commits, ...answer.commits], rows: [...before.rows, ...laid.rows], lanes: laid.lanes, tips: answer.tips, more: answer.more, reading: false, problem: null, empty: false };
		}
		default: return { ...before, reading: false, problem: answer.message };
	}
}
