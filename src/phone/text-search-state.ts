import type { TextMatch, TextSearchCut, WorktreeTextSearchResult } from "../shared/worktree-text-search";

/**
 * What the text search of the phone's Files tab (issue 915) shows, from the answers it gets. Pure, so it is tested
 * without a page.
 */

/** The answer on screen: its query, so a row is marked for what was asked, not for what is typed now. */
export interface TextFound {
	query: string;
	wholeWord: boolean;
	matches: readonly TextMatch[];
	cut: TextSearchCut | null;
}

export interface TextState {
	/** The last answer, kept while a newer search runs. */
	found: TextFound | null;
	/** A search is waiting for the typing to pause or is running. */
	searching: boolean;
	/** Why the last search gave no answer: it failed, or the worktree is not listed. Shown as an alert. */
	problem: string | null;
	/** The newest search was stopped twice, as another phone's search stops this one. */
	interrupted: boolean;
}

export const idleText = (): TextState => ({ found: null, searching: false, problem: null, interrupted: false });

export const INTERRUPTED = "The search was interrupted. Pull down to search again.";

/** The state after an answer to the newest search. `stopped` is not an answer: the caller asks again or calls `interrupted`. */
export function withTextAnswer(before: TextState, query: string, wholeWord: boolean, answer: Exclude<WorktreeTextSearchResult, { outcome: "stopped" }>): TextState {
	if (answer.outcome === "found") return { found: { query, wholeWord, matches: answer.matches, cut: answer.cut }, searching: false, problem: null, interrupted: false };
	return { ...before, searching: false, problem: answer.message, interrupted: false };
}

export const textInterrupted = (before: TextState): TextState => ({ ...before, searching: false, problem: null, interrupted: true });

export type TextAnswer = Exclude<WorktreeTextSearchResult, { outcome: "stopped" }>;

/**
 * Asks for a search, and once more when its answer is "stopped" while it is still the newest search, as another
 * phone's search stops this one. Null when a newer search or the end of the screen made the answer not count; "interrupted"
 * when the second ask was stopped too.
 */
export async function askText(ask: () => Promise<WorktreeTextSearchResult>, stillNewest: () => boolean): Promise<TextAnswer | "interrupted" | null> {
	for (let attempt = 0; attempt < 2; attempt++) {
		const answer = await ask();
		if (!stillNewest()) return null;
		if (answer.outcome !== "stopped") return answer;
	}
	return "interrupted";
}
