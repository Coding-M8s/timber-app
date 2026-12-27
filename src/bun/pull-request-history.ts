import type { TimberStatus } from "../shared/model";
import { type PullRequestHistoryAnswer, appPrHistoryArguments, appPrHistoryCommand, readPullRequestHistoryRecord } from "../shared/pull-request-history";
import { runTimberRecord, withReadyTimber } from "./timber-record";

/** Timber stops its own network part after 15 seconds. Reading the repository comes on top, so anything this slow is stuck. */
export const READ_PULL_REQUEST_HISTORY_TIMEOUT_MS = 30_000;

/** The record is one pull request's dates: anything near this is not one. */
const RECORD_LIMIT_BYTES = 64 * 1024;

export interface PullRequestHistoryReaderOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	environment?: Record<string, string | undefined>;
	/** How long Timber may take. Thirty seconds by default. */
	timeoutMs?: number;
}

/**
 * Reading `timber __app-pr history --branch <branch> --json` for a repository
 * in the app's list, in its primary checkout, only while Timber is ready.
 * Timber is run as an executable plus an argument array, with standard input
 * closed, and changes no file or ref. The branch need not have a worktree any
 * more.
 */
export function createPullRequestHistoryReader({ timber, isListed, environment = process.env, timeoutMs = READ_PULL_REQUEST_HISTORY_TIMEOUT_MS }: PullRequestHistoryReaderOptions) {
	return (repository: string, branch: string): Promise<PullRequestHistoryAnswer> => withReadyTimber<PullRequestHistoryAnswer>({
		timber, isListed, repository, couldNot: `read the history of ${branch}`,
		fail: message => ({ ok: false, message }),
		run: async executable => {
			const output = await runTimberRecord({
				executable, arguments: appPrHistoryArguments(branch), folder: repository, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
				command: appPrHistoryCommand(branch), where: `in ${repository}`, tooLong: "a history record holds. It was not read.",
			});
			if (!output.ok) return output;
			return readPullRequestHistoryRecord(output.record, output.diagnostic, output.exitCode, branch);
		},
	});
}
