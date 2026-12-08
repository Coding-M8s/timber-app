import type { TimberStatus } from "../shared/model";
import {
	REVIEW_LIST_ARGUMENTS, REVIEW_LIST_COMMAND, type ReviewDeleteRequest, type ReviewDeleteResult, type ReviewList, type ReviewListRequest,
	describeReviewDelete, readReviewDelete, readReviewList, reviewDeleteArguments,
} from "../shared/timber-reviews";
import { runTimberRecord, withReadyTimber } from "./timber-record";

/**
 * `review list` lists the review remote, fetches every review into a
 * scratch namespace, and reads the pull requests in one lookup of 15
 * seconds on GitHub or Bitbucket; `review delete` reads one pull request and
 * pushes one deletion.
 * Anything slower than this is stuck.
 */
export const REVIEWS_TIMEOUT_MS = 120_000;

/** Two thousand reviews of a few hundred bytes each. A longer record is not read. */
const RECORD_LIMIT_BYTES = 2 * 1024 * 1024;

export interface ReviewsOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	environment?: Record<string, string | undefined>;
	timeoutMs?: number;
}

export interface Reviews {
	/** `timber review list --json` in the repository's primary checkout. Changes no ref the person sees: Timber deletes its scratch copies. */
	list(request: ReviewListRequest): Promise<ReviewList>;
	/** `timber review delete --branch <branch> --yes --json`. Deletes the review for everyone; Timber refuses anyone but the pull request's author. */
	delete(request: ReviewDeleteRequest): Promise<ReviewDeleteResult>;
}

const requestOf = (request: unknown): Partial<ReviewDeleteRequest> => (typeof request === "object" && request !== null ? request : {}) as Partial<ReviewDeleteRequest>;

/**
 * The reviews on a repository's review remote, and deleting one, only for a
 * repository in the app's list and only while Timber is ready. Timber is run
 * as an executable plus an argument array, never through a shell, with
 * standard input closed, so it can never ask a question. Nothing it printed
 * is logged here. Never retried: a deletion is for everyone.
 */
export function createReviews(options: ReviewsOptions): Reviews {
	const { timber, isListed, environment = process.env, timeoutMs = REVIEWS_TIMEOUT_MS } = options;
	const run = (executable: string, folder: string, timberArguments: readonly string[], command: string) => runTimberRecord({
		executable, arguments: timberArguments, folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
		command, where: `in ${folder}`, tooLong: "a review record holds.", reportStopped: true,
	});
	return {
		async list(request) {
			const { repository } = requestOf(request);
			if (typeof repository !== "string" || repository === "") return { ok: false, message: "The request for reviews names no repository." };
			return withReadyTimber<ReviewList>({
				timber, isListed, repository, couldNot: `list the reviews of ${repository}`,
				fail: message => ({ ok: false, message }),
				run: async executable => {
					const output = await run(executable, repository, REVIEW_LIST_ARGUMENTS, REVIEW_LIST_COMMAND);
					return output.ok ? readReviewList(output.record, output.diagnostic, output.exitCode) : { ok: false, message: output.message };
				},
			});
		},
		async delete(request) {
			const { repository, branch } = requestOf(request);
			if (typeof repository !== "string" || repository === "") return { ok: false, message: "The request to delete a review names no repository." };
			// Git refuses a branch name that starts with a dash, so it is never read as an option.
			if (typeof branch !== "string" || branch === "" || branch.startsWith("-")) return { ok: false, message: "The request to delete a review names no branch." };
			const command = describeReviewDelete(branch);
			return withReadyTimber<ReviewDeleteResult>({
				timber, isListed, repository, couldNot: `delete the review of ${branch}`,
				fail: message => ({ ok: false, message }),
				run: async executable => {
					const output = await run(executable, repository, reviewDeleteArguments(branch), command);
					if (!output.ok) {
						// Stopped at the time limit, the deletion may have reached the remote.
						return { ok: false, message: output.stopped ? `${output.message} The review may have been deleted: list the reviews again to see.` : output.message };
					}
					return readReviewDelete(output.record, output.diagnostic, output.exitCode, branch);
				},
			});
		},
	};
}
