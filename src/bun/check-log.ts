import { checkLogArguments, checkLogCommand, readCheckLog } from "../shared/check-log";
import type { TimberStatus } from "../shared/model";
import { runTimberRecord, withReadyTimber } from "./timber-record";

/** Timber stops its own network part after 15 seconds; anything this slow is stuck. */
export const READ_CHECK_LOG_TIMEOUT_MS = 20_000;
/** A log is at most 16 KiB, which JSON may write several times as long. */
const RECORD_LIMIT_BYTES = 256 * 1024;

export interface CheckLogReaderOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	environment?: Record<string, string | undefined>;
}

/**
 * The end of a failing check's log (issue 1246), by `timber __app-pr log` in
 * the repository's primary checkout, or null when there is none. Read-only.
 * Nothing Timber printed is logged here: a log may hold secrets.
 */
export function createCheckLogReader({ timber, isListed, environment = process.env }: CheckLogReaderOptions) {
	return (repository: string, url: string): Promise<string | null> => withReadyTimber<string | null>({
		timber, isListed, repository, couldNot: `read a check's log in ${repository}`,
		fail: () => null,
		async run(executable) {
			const output = await runTimberRecord({
				executable, arguments: checkLogArguments(url), folder: repository, environment,
				timeoutMs: READ_CHECK_LOG_TIMEOUT_MS, limitBytes: RECORD_LIMIT_BYTES,
				command: checkLogCommand(url), where: `in ${repository}`, tooLong: "a check log record holds.",
			});
			return output.ok ? readCheckLog(output.record, output.diagnostic, output.exitCode, url) : null;
		},
	});
}
