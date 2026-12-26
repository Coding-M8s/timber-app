import { type IssueRef, isFix, sameIssue } from "./dispatch";
import { type QueuedIssue, type QueuedTask, issueWait, saysBlocked } from "./dispatch-queue";
import { messageOf } from "./error-message";
import type { IssueDetailsRequest, IssueDetailsResult } from "./issue-details";
import type { IssueListRequest, IssueListResult } from "./issue-lists";
import type { IssueSearchRequest, IssueSearchResult, SuggestedIssue } from "./issue-search";

/**
 * Reading what the queued issues wait for (issue 1092), with the reads the
 * issues board already makes: the tracker's open issues, and for one not
 * among them, since the list is cut off, its details and a search for its
 * key. Read-only.
 */
export interface QueueReadParts {
	listIssues(request: IssueListRequest): Promise<IssueListResult>;
	readIssueDetails(request: IssueDetailsRequest): Promise<IssueDetailsResult>;
	searchIssues(request: IssueSearchRequest): Promise<IssueSearchResult>;
}

/** What was read of one queued issue. With `closed`, the rest does not matter. */
export interface QueueReading extends IssueRef, Pick<QueuedIssue, "title" | "url" | "wait" | "unread"> {
	closed: boolean;
}

/** The issues Timber found, or why there are none to read. */
function foundIn(result: IssueListResult | IssueSearchResult): SuggestedIssue[] | string {
	if (!result.ok) return result.message;
	if (result.outcome === "found") return result.issues;
	return result.outcome === "failed" ? result.diagnostic : [];
}

/** The issue with what it was last known to wait for, and why that could not be read. */
const unreadOf = ({ tracker, key, title, url, wait }: QueuedIssue, unread: string): QueueReading => ({ tracker, key, title, url, wait, unread, closed: false });

/** What a listed issue says. */
const readingOf = (issue: QueuedIssue, found: SuggestedIssue, listSays: boolean): QueueReading => ({
	tracker: issue.tracker, key: issue.key, title: found.title, url: found.url, ...issueWait(found, listSays, issue.wait), closed: found.status.category === "closed",
});

/** An issue the list of open ones does not have: closed, or past the end of the list. */
async function readMissing(parts: QueueReadParts, repository: string, issue: QueuedIssue): Promise<QueueReading> {
	const { tracker, key } = issue;
	const details = await parts.readIssueDetails({ repository, tracker, key });
	if (!details.ok) return unreadOf(issue, details.message);
	if (details.outcome !== "found") return unreadOf(issue, details.diagnostic);
	if (details.details.status.category === "closed") return { ...unreadOf(issue, ""), closed: true };
	const found = foundIn(await parts.searchIssues({ repository, tracker, text: key }));
	if (typeof found === "string") return unreadOf(issue, found);
	const same = found.find(other => sameIssue(other, issue));
	return same === undefined ? unreadOf(issue, "It is not among the open issues Timber lists.") : readingOf(issue, same, saysBlocked(found));
}

/** Read every queued issue, one list for each tracker; a quick fix has none. Never throws: what could not be read says why. */
export async function readQueue(parts: QueueReadParts, repository: string, tasks: readonly QueuedTask[]): Promise<QueueReading[]> {
	const readings: QueueReading[] = [];
	const queue = tasks.filter((task): task is QueuedIssue => !isFix(task));
	for (const tracker of new Set(queue.map(issue => issue.tracker))) {
		const open = await parts.listIssues({ repository, list: "open", tracker }).then(foundIn, messageOf);
		for (const issue of queue.filter(one => one.tracker === tracker)) {
			const found = typeof open === "string" ? undefined : open.find(other => sameIssue(other, issue));
			if (typeof open === "string") readings.push(unreadOf(issue, open));
			else if (found !== undefined) readings.push(readingOf(issue, found, saysBlocked(open)));
			else readings.push(await readMissing(parts, repository, issue).catch(error => unreadOf(issue, messageOf(error))));
		}
	}
	return readings;
}

/** The queue with what was read, in its own order. An issue that joined since then stays as it is. */
export function withReadings(queue: readonly QueuedTask[], readings: readonly QueueReading[]): QueuedTask[] {
	return queue.map(issue => {
		if (isFix(issue)) return issue;
		const reading = readings.find(other => sameIssue(other, issue));
		return reading === undefined ? issue : { ...issue, title: reading.title, url: reading.url, wait: reading.wait, unread: reading.unread };
	});
}
