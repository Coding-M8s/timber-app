import type { IssueListResult } from "../shared/issue-lists";
import type { IssueTrackers } from "../shared/issue-trackers";
import type { IssueTracker } from "../shared/model";

/**
 * The issues a phone may read the details of, read the statuses of, or move
 * (issue 919): those `listIssues` answered to a phone while the bridge runs.
 * The desktop's tracker login reaches far more issues than a phone needs, so
 * a phone never names one freely. Kept in memory only: after the bridge
 * starts again, the phone's next list fills it.
 */
export interface ListedIssues {
	/** Keep the issues an answer found. */
	add(repository: string, result: IssueListResult): void;
	/**
	 * Whether the issue was listed and is the one Timber would read. A GitHub
	 * Project can hold issues of other repositories, and Timber looks a number
	 * up in this one, so there the listed address must be this repository's.
	 */
	allows(issue: { repository: string; tracker: IssueTracker; key: string }): Promise<boolean>;
	/** `allows` for every one of a repository's issues at once (issue 1094), with one read of its trackers. */
	allowsAll(repository: string, issues: readonly { tracker: IssueTracker; key: string }[]): Promise<boolean>;
}

/** The most issues kept, over every repository. The ones listed longest ago go first. */
export const MAX_LISTED_ISSUES = 5000;

/** An address as it is compared: without case, and with no slash at its end, as the window takes one either way. */
const addressOf = (url: string) => url.toLowerCase().replace(/\/$/, "");

/** Jira and Linear keys are compared without case, as Timber reads them. */
const idOf = (repository: string, tracker: IssueTracker, key: string) => JSON.stringify([repository, tracker, tracker === "github" ? key : key.toUpperCase()]);

export function createListedIssues(readTrackers: (repository: string) => Promise<IssueTrackers>, limit = MAX_LISTED_ISSUES): ListedIssues {
	/** Every address listed for a key: a Project can list the same number of two repositories. */
	const listed = new Map<string, Set<string>>();
	async function allowsAll(repository: string, issues: readonly { tracker: IssueTracker; key: string }[]): Promise<boolean> {
		const held = issues.map(({ tracker, key }) => ({ tracker, key, urls: listed.get(idOf(repository, tracker, key)) }));
		if (held.some(({ urls }) => urls === undefined)) return false;
		const numbers = held.filter(({ tracker }) => tracker === "github");
		if (numbers.length === 0) return true;
		const trackers = await readTrackers(repository);
		if (!trackers.ok || trackers.githubRepository === null) return false;
		const { githubRepository } = trackers;
		return numbers.every(({ key, urls }) => urls!.has(addressOf(`https://github.com/${githubRepository}/issues/${key}`)));
	}
	return {
		add(repository, result) {
			if (!result.ok || result.outcome !== "found") return;
			for (const { tracker, key, url } of result.issues) {
				const id = idOf(repository, tracker, key);
				const urls = listed.get(id) ?? new Set();
				urls.add(addressOf(url));
				// Taken out and put back, so it is the newest.
				listed.delete(id);
				listed.set(id, urls);
			}
			for (const id of listed.keys()) {
				if (listed.size <= limit) break;
				listed.delete(id);
			}
		},
		allows: ({ repository, tracker, key }) => allowsAll(repository, [{ tracker, key }]),
		allowsAll,
	};
}
