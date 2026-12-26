import { type IssueRef, isFix, sameIssue } from "./dispatch";
import { type QueuedIssue, type QueuedTask, issueWait, saysBlocked } from "./dispatch-queue";
import { messageOf } from "./error-message";
import type { IssueDetailsRequest, IssueDetailsResult } from "./issue-details";
import type { IssueListRequest, IssueListResult } from "./issue-lists";
import type { IssueSearchRequest, IssueSearchResult, SuggestedIssue } from "./issue-search";
import type { Repository } from "./model";
import { type StartListing, judgeStart } from "./stacked-start";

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
	/** The start it was queued with holds no more (issue 1241), and why (`judgeStart`). */
	dropped?: "gone" | "unoffered";
}

/** The issues Timber found, or why there are none to read. */
function foundIn(result: IssueListResult | IssueSearchResult): SuggestedIssue[] | string {
	if (!result.ok) return result.message;
	if (result.outcome === "found") return result.issues;
	return result.outcome === "failed" ? result.diagnostic : [];
}

/** The issue with what it was last known to wait for, and why that could not be read. */
const unreadOf = ({ tracker, key, title, url, wait }: QueuedIssue, unread: string): QueueReading => ({ tracker, key, title, url, wait, unread, closed: false });

/** What a listed issue says, and whether the start it was queued with still holds. `listing` is null where the repository was not read. */
function readingOf(issue: QueuedIssue, found: SuggestedIssue, listSays: boolean, listing: StartListing | null): QueueReading {
	const verdict = issue.from === undefined ? "keep" : judgeStart(issue.from, found, listing);
	return {
		tracker: issue.tracker, key: issue.key, title: found.title, url: found.url, ...issueWait(found, listSays, issue.wait), closed: found.status.category === "closed",
		...(verdict === "keep" ? {} : { dropped: verdict }),
	};
}

/** The open issues of one tracker as `judgeStart` reads them, or null without the repository. */
const listingOf = (open: IssueListResult, issues: SuggestedIssue[], repository: Repository | null): StartListing | null =>
	repository === null || repository.failure !== null ? null : { issues, truncated: open.ok && open.outcome === "found" && open.truncated, repository };

/** An issue the list of open ones does not have: closed, or past the end of the list. */
async function readMissing(parts: QueueReadParts, repository: string, issue: QueuedIssue, listing: StartListing | null): Promise<QueueReading> {
	const { tracker, key } = issue;
	const details = await parts.readIssueDetails({ repository, tracker, key });
	if (!details.ok) return unreadOf(issue, details.message);
	if (details.outcome !== "found") return unreadOf(issue, details.diagnostic);
	if (details.details.status.category === "closed") return { ...unreadOf(issue, ""), closed: true };
	const found = foundIn(await parts.searchIssues({ repository, tracker, text: key }));
	if (typeof found === "string") return unreadOf(issue, found);
	const same = found.find(other => sameIssue(other, issue));
	return same === undefined ? unreadOf(issue, "It is not among the open issues Timber lists.") : readingOf(issue, same, saysBlocked(found), listing);
}

/**
 * Read every queued issue, one list for each tracker; a quick fix has none.
 * `listed` is the repository as Timber lists it, read only where an issue
 * starts from its blocker's branch. Never throws: what could not be read says
 * why.
 */
export async function readQueue(parts: QueueReadParts, repository: string, tasks: readonly QueuedTask[], listed: Repository | null = null): Promise<QueueReading[]> {
	const readings: QueueReading[] = [];
	const queue = tasks.filter((task): task is QueuedIssue => !isFix(task));
	for (const tracker of new Set(queue.map(issue => issue.tracker))) {
		const answer = await parts.listIssues({ repository, list: "open", tracker }).catch((error: unknown): IssueListResult => ({ ok: false, unsupported: false, message: messageOf(error) }));
		const open = foundIn(answer);
		const listing = typeof open === "string" ? null : listingOf(answer, open, listed);
		for (const issue of queue.filter(one => one.tracker === tracker)) {
			const found = typeof open === "string" ? undefined : open.find(other => sameIssue(other, issue));
			if (typeof open === "string") readings.push(unreadOf(issue, open));
			else if (found !== undefined) readings.push(readingOf(issue, found, saysBlocked(open), listing));
			else readings.push(await readMissing(parts, repository, issue, listing).catch(error => unreadOf(issue, messageOf(error))));
		}
	}
	return readings;
}

/** The queue with what was read, in its own order. An issue that joined since then stays as it is. */
export function withReadings(queue: readonly QueuedTask[], readings: readonly QueueReading[]): QueuedTask[] {
	return queue.map(issue => {
		if (isFix(issue)) return issue;
		const reading = readings.find(other => sameIssue(other, issue));
		if (reading === undefined) return issue;
		const { from, ...rest } = issue;
		const kept = from === undefined || reading.dropped !== undefined ? {} : { from };
		return { ...rest, ...kept, title: reading.title, url: reading.url, wait: reading.wait, unread: reading.unread };
	});
}
