import { type CommitHistoryResult, type CommitSummary, HISTORY_LIMIT } from "../shared/commit-history";

/**
 * The commits a phone has loaded of a worktree's history (issue 818), as pages are added to it. Pure, so the rules
 * for putting a page into the list are tested without a page.
 */
export interface CommitList {
	/** In the order the desktop sends them, which starts with the commit HEAD was on. */
	commits: CommitSummary[];
	/** The commit the list starts from, for the next page: the desktop goes on from it whatever HEAD is by then. Null for a list with no commits. */
	tips: string[] | null;
	/** Older commits follow the last one. */
	more: boolean;
}

/** An answer about the history. "stopped" is not one: `historyReader` asks again. */
export type HistoryAnswer = Exclude<CommitHistoryResult, { outcome: "stopped" }>;

/** Said when the same page was stopped twice, as another phone's read of the same worktree stops this one. */
export const HISTORY_INTERRUPTED = "Another phone was reading this history. Try again.";

/** Asks for a page, and once more when its answer is "stopped". */
async function askTwice(ask: () => Promise<CommitHistoryResult>): Promise<HistoryAnswer> {
	for (let attempt = 0; attempt < 2; attempt++) {
		const answer = await ask();
		if (answer.outcome !== "stopped") return answer;
	}
	return { outcome: "failed", message: HISTORY_INTERRUPTED };
}

/** Reads a page of the history: the first one with no tips, or the one after `skip` commits of the history `tips` started. */
export type ReadPage = (tips: string[] | null, skip: number) => Promise<HistoryAnswer>;

/**
 * The reads of one history, one at a time: on the desktop a page read of a worktree stops the one still running, so
 * the newest page read again must not stop the next page, nor the other way around.
 */
export function historyReader(ask: (tips: string[] | null, skip: number) => Promise<CommitHistoryResult>): ReadPage {
	let last: Promise<unknown> = Promise.resolve();
	return (tips, skip) => {
		const mine = last.then(() => askTwice(() => ask(tips, skip)));
		last = mine.catch(() => undefined);
		return mine;
	};
}

/** The list an answer holds, with no commits for a worktree that has none yet, or null when it holds none. */
export function listIn(answer: HistoryAnswer): CommitList | null {
	if (answer.outcome === "empty") return { commits: [], tips: null, more: false };
	return answer.outcome === "read" ? { commits: answer.commits, tips: answer.tips, more: answer.more } : null;
}

/** Why an answer holds no list, or null when it does. */
export const historyProblem = (answer: HistoryAnswer): string | null => "message" in answer ? answer.message : null;

/** Whether the next page may be asked for: older commits follow, and the list is not at the desktop's limit. */
export const wantsMore = (list: CommitList): boolean => list.more && list.commits.length < HISTORY_LIMIT;

/** The list cut to the desktop's limit: commits made on top shift the pages, so the last one may pass it. What is cut off follows. */
const upToLimit = (list: CommitList): CommitList => list.commits.length <= HISTORY_LIMIT ? list : { ...list, commits: list.commits.slice(0, HISTORY_LIMIT), more: true };

/** How many commits of `page` were made on top of the commit `tip`, one after the other, or null when that is not all that happened. */
function commitsOnTop(page: readonly CommitSummary[], tip: string | undefined): number | null {
	const count = page.findIndex(commit => commit.hash === tip);
	if (count < 0) return null;
	const straight = page.slice(0, count).every((commit, index) => commit.parents.length === 1 && commit.parents[0] === page[index + 1]!.hash);
	return straight ? count : null;
}

/**
 * The list after the newest page is read again, as by a pull to refresh or an event. While HEAD is where it was the
 * list stays the same object. When commits were only added on top, they go to the front and what was loaded stays, so
 * the rows under the reader do not go; the history from the new tip is then exactly that list, so the next page goes
 * on after it. After anything else, such as a rebase, an amend, a merge, or more than a page of commits, the page
 * takes the list's place.
 */
export function mergeFirstPage(list: CommitList | null, page: CommitList): CommitList {
	if (list === null) return page;
	const added = commitsOnTop(page.commits, list.tips?.[0]);
	if (added === null) return page;
	return added === 0 ? list : upToLimit({ commits: [...page.commits.slice(0, added), ...list.commits], tips: page.tips, more: list.more });
}

/**
 * What the answer to the next page of `before` makes of the list on screen now: the list with the page added, or why
 * it was not read. Neither when another list took its place meanwhile, since the page is not that list's.
 */
export function nextPageAnswered(now: CommitList | null, before: CommitList, answer: HistoryAnswer): { list: CommitList | null; problem: string | null } {
	if (now !== before) return { list: null, problem: null };
	const page = listIn(answer);
	return { list: page === null ? null : appendPage(before, page), problem: historyProblem(answer) };
}

/** The list with its next page added. */
const appendPage = (list: CommitList, page: CommitList): CommitList => upToLimit({ commits: [...list.commits, ...page.commits], tips: page.tips, more: page.more });
