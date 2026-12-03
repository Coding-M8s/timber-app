import { isAbsolute } from "node:path";
import type { TimberStatus } from "../shared/model";
import { APP_REVIEWERS_ARGUMENTS, APP_REVIEWERS_COMMAND, type ReviewersLookup, type ReviewersRequest, readReviewersRecord } from "../shared/reviewers";
import { runTimberRecord, withReadyTimber } from "./timber-record";

/**
 * Timber stops its network part after 10 seconds and reading code owners
 * from Git after 10 seconds of its own. Finding the worktree comes on top,
 * so anything this slow is stuck.
 */
export const READ_REVIEWERS_TIMEOUT_MS = 30_000;

/**
 * At most 3,000 entries of a few hundred bytes each. Anything past this is
 * not a record Timber would print, and is not read.
 */
const RECORD_LIMIT_BYTES = 2 * 1024 * 1024;

export interface ReviewerReaderOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	environment?: Record<string, string | undefined>;
	/** How long Timber may take. Thirty seconds by default. */
	timeoutMs?: number;
}

export interface ReviewerReader {
	/** Who can review the pull request of one worktree of a repository from the list. */
	read(request: ReviewersRequest): Promise<ReviewersLookup>;
}

/**
 * Run `timber __app-reviewers -- <worktree>` in a repository's primary
 * checkout and read its record. Timber is run as an executable plus an
 * argument array, never through a shell, and the path comes after `--`, so
 * it is never read as an option. Standard input is closed, so Timber can
 * never ask for a login. It reads the host with its own login and changes no
 * file or ref.
 *
 * Nothing Timber printed is logged here: names are other people's text, and
 * a diagnostic is shown only.
 */
export async function readReviewers(
	executable: string,
	folder: string,
	worktree: string,
	environment: Record<string, string | undefined> = process.env,
	timeoutMs: number = READ_REVIEWERS_TIMEOUT_MS,
): Promise<ReviewersLookup> {
	const output = await runTimberRecord({
		executable, arguments: [...APP_REVIEWERS_ARGUMENTS, worktree], folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
		command: APP_REVIEWERS_COMMAND, where: `for ${worktree}`, tooLong: "a reviewers record holds. Who can review was not read.",
	});
	if (!output.ok) return output;
	return readReviewersRecord(output.record, output.diagnostic, output.exitCode, worktree);
}

/**
 * Reading who can review, only for a repository in the app's list, only for
 * a full worktree path, and only while Timber is ready. Timber itself refuses
 * a path that is not a registered worktree of that repository.
 */
export function createReviewerReader(options: ReviewerReaderOptions): ReviewerReader {
	const { timber, isListed, environment, timeoutMs } = options;
	return {
		async read(request) {
			// The request comes over the bridge, so its shape is checked and not assumed.
			const { repository, worktree } = (typeof request === "object" && request !== null ? request : {}) as Partial<ReviewersRequest>;
			if (typeof repository !== "string" || repository === "") return { ok: false, message: "The request for reviewers names no repository." };
			if (typeof worktree !== "string" || !isAbsolute(worktree)) return { ok: false, message: "The request for reviewers names no full worktree path." };
			return withReadyTimber({
				timber, isListed, repository, couldNot: `read who can review ${worktree}`,
				fail: message => ({ ok: false, message }),
				run: executable => readReviewers(executable, repository, worktree, environment ?? process.env, timeoutMs),
			});
		},
	};
}
