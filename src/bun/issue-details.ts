import { type IssueDetailsRequest, type IssueDetailsResult, readIssueDetailsRecord } from "../shared/issue-details";
import type { IssueTracker } from "../shared/model";
import { ISSUE_STATUSES_TIMEOUT_MS, type IssueStatusReaderOptions, checkedDetailsRequest, runIssueDetails } from "./issue-statuses";
import { withReadyTimber } from "./timber-record";

export interface IssueDetailsReader {
	read(request: IssueDetailsRequest): Promise<IssueDetailsResult>;
}

/**
 * Run `timber __app-issue <key> --details --tracker <tracker>` in a
 * repository's primary checkout and read the whole issue, for the issues
 * board's details panel. Run as the board's statuses read runs it
 * (./issue-statuses.ts): read-only, with standard input closed, and nothing
 * it printed logged.
 */
export async function readIssueDetails(
	executable: string,
	folder: string,
	tracker: IssueTracker,
	key: string,
	environment: Record<string, string | undefined> = process.env,
	timeoutMs: number = ISSUE_STATUSES_TIMEOUT_MS,
): Promise<IssueDetailsResult> {
	const output = await runIssueDetails(executable, folder, tracker, key, environment, timeoutMs);
	if (!output.ok) return { ok: false, unsupported: false, message: output.message };
	return readIssueDetailsRecord(output.record, output.diagnostic, output.exitCode, tracker, key);
}

/** Reading only for a repository in the app's list, only a tracker the app knows and a key of its shape, and only while Timber is ready. */
export function createIssueDetailsReader(options: IssueStatusReaderOptions): IssueDetailsReader {
	const { timber, isListed, environment, timeoutMs } = options;
	const fail = (message: string): IssueDetailsResult => ({ ok: false, unsupported: false, message });
	return {
		async read(request) {
			const checked = checkedDetailsRequest(request, "The issue's details");
			if (typeof checked === "string") return fail(checked);
			const { repository, tracker, key } = checked;
			return withReadyTimber({
				timber, isListed, repository, couldNot: `read the details of ${key} in ${repository}`, fail,
				run: executable => readIssueDetails(executable, repository, tracker, key, environment ?? process.env, timeoutMs),
			});
		},
	};
}
