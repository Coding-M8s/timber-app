import { ISSUE_TRACKERS } from "../shared/issue-trackers";
import { type IssueStatusesRequest, type IssueStatusesResult, isIssueKeyOf, issueDetailsArguments, readIssueStatusesRecord } from "../shared/issue-statuses";
import { APP_ISSUE_COMMAND } from "../shared/issues";
import type { IssueTracker, TimberStatus } from "../shared/model";
import { runTimberRecord, withReadyTimber } from "./timber-record";

/** Timber stops its own network part after 20 seconds, so anything this slow is stuck. */
export const ISSUE_STATUSES_TIMEOUT_MS = 30_000;

/**
 * The details record holds an issue's description and its latest 50
 * comments, so it can be large, but never this large. Anything past it is
 * not a record Timber would print, and is not read.
 */
const RECORD_LIMIT_BYTES = 8 * 1024 * 1024;

export interface IssueStatusReaderOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	environment?: Record<string, string | undefined>;
	/** How long Timber may take. Thirty seconds by default. */
	timeoutMs?: number;
}

export interface IssueStatusReader {
	read(request: IssueStatusesRequest): Promise<IssueStatusesResult>;
}

/**
 * Run `timber __app-issue <key> --details --tracker <tracker>` in a
 * repository's primary checkout and read the statuses its record allows.
 * Timber is run as an executable plus an argument array, never through a
 * shell, with standard input closed, so it can never ask for a login. Every
 * request it makes is a read: it changes no file, ref, or issue, and does
 * not take the repository's turn.
 *
 * Nothing Timber printed is logged here: the record holds other people's text.
 */
export async function readIssueStatuses(
	executable: string,
	folder: string,
	tracker: IssueTracker,
	key: string,
	environment: Record<string, string | undefined> = process.env,
	timeoutMs: number = ISSUE_STATUSES_TIMEOUT_MS,
): Promise<IssueStatusesResult> {
	const output = await runTimberRecord({
		executable, arguments: issueDetailsArguments(tracker, key), folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
		command: `${APP_ISSUE_COMMAND} --details`, where: `in ${folder}`, tooLong: "an issue's details hold. Nothing was read.",
	});
	if (!output.ok) return { ok: false, unsupported: false, message: output.message };
	return readIssueStatusesRecord(output.record, output.diagnostic, output.exitCode, tracker, key);
}

/** Reading only for a repository in the app's list, only a tracker the app knows and a key of its shape, and only while Timber is ready. */
export function createIssueStatusReader(options: IssueStatusReaderOptions): IssueStatusReader {
	const { timber, isListed, environment, timeoutMs } = options;
	const fail = (message: string): IssueStatusesResult => ({ ok: false, unsupported: false, message });
	return {
		async read(request) {
			// The request comes over the bridge, so its shape is checked and not assumed.
			const { repository, tracker, key } = (typeof request === "object" && request !== null ? request : {}) as Partial<IssueStatusesRequest>;
			if (typeof repository !== "string" || repository === "") return fail("The issue's statuses name no repository.");
			if (typeof tracker !== "string" || !(ISSUE_TRACKERS as readonly string[]).includes(tracker)) return fail("The issue's statuses name no tracker this app knows.");
			if (typeof key !== "string" || !isIssueKeyOf(tracker as IssueTracker, key)) return fail("The issue's statuses name no issue key of that tracker.");
			return withReadyTimber({
				timber, isListed, repository, couldNot: `read the statuses of ${key} in ${repository}`, fail,
				run: executable => readIssueStatuses(executable, repository, tracker as IssueTracker, key, environment ?? process.env, timeoutMs),
			});
		},
	};
}
