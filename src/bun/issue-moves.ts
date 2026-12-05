import { ISSUE_TRACKERS } from "../shared/issue-trackers";
import { MOVE_SUPPORT_COMMAND, type MoveSupportResult, moveSupportArguments, readMoveSupport } from "../shared/issue-moves";
import type { IssueTracker, TimberStatus } from "../shared/model";
import { runTimberRecord, withReadyTimber } from "./timber-record";

/** Timber refuses the probe before it reads a login, so it answers at once; anything this slow is stuck. */
export const MOVE_SUPPORT_TIMEOUT_MS = 15_000;

/** The probe's record is one small line. */
const RECORD_LIMIT_BYTES = 64 * 1024;

export interface MoveSupportReaderOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	environment?: Record<string, string | undefined>;
	timeoutMs?: number;
}

export interface MoveSupportReader {
	read(repository: string, tracker: IssueTracker): Promise<MoveSupportResult>;
}

/**
 * Run `timber __app-issue-update --tracker=<tracker> --any-direction --
 * <key>` in a repository's primary checkout, which Timber refuses before
 * reading a login or contacting the tracker, since there is no `--status`,
 * and read which moves the Timber found makes (../shared/issue-moves.ts).
 * Timber is run as an executable plus an argument array, never through a
 * shell, with standard input closed.
 */
export async function readMoveSupportIn(
	executable: string, folder: string, tracker: IssueTracker, environment: Record<string, string | undefined> = process.env, timeoutMs = MOVE_SUPPORT_TIMEOUT_MS,
): Promise<MoveSupportResult> {
	const output = await runTimberRecord({
		executable, arguments: moveSupportArguments(tracker), folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
		command: MOVE_SUPPORT_COMMAND, where: `in ${folder}`, tooLong: "its answer holds. Nothing was read.",
	});
	if (!output.ok) return { ok: false, message: output.message };
	return readMoveSupport(output.record, output.diagnostic, output.exitCode);
}

/** Reading only for a repository in the app's list and a tracker the app knows, and only while Timber is ready. */
export function createMoveSupportReader(options: MoveSupportReaderOptions): MoveSupportReader {
	const { timber, isListed, environment, timeoutMs } = options;
	const fail = (message: string): MoveSupportResult => ({ ok: false, message });
	return {
		async read(repository, tracker) {
			if (typeof repository !== "string" || repository === "") return fail("The request names no repository.");
			if (!(ISSUE_TRACKERS as readonly string[]).includes(tracker)) return fail("The request names no tracker this app knows.");
			return withReadyTimber({
				timber, isListed, repository, couldNot: `read which moves Timber makes in ${repository}`, fail,
				run: executable => readMoveSupportIn(executable, repository, tracker, environment ?? process.env, timeoutMs),
			});
		},
	};
}
