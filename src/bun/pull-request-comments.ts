import type { TimberStatus } from "../shared/model";
import { type PullRequestComments, type PullRequestCommentsRequest, appPrCommentsArguments, appPrCommentsCommand, readPullRequestCommentsRecord } from "../shared/pull-request-comments";
import { type FindRepository, findListedWorktree } from "./listed-worktree";
import { runTimberRecord, withReadyTimber } from "./timber-record";

/** Timber stops its own network part after 15 seconds. Reading the repository comes on top, so anything this slow is stuck. */
export const READ_PULL_REQUEST_COMMENTS_TIMEOUT_MS = 30_000;

/** Bodies can be long: Timber reads at most 10 pages of 100. Anything past this is not a record Timber would print, and is not read. */
const RECORD_LIMIT_BYTES = 32 * 1024 * 1024;

export interface PullRequestCommentsReaderOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	/** The repository with its worktrees as Timber lists them now, for the worktree's branch. */
	findRepository: FindRepository;
	environment?: Record<string, string | undefined>;
	/** How long Timber may take. Thirty seconds by default. */
	timeoutMs?: number;
}

export interface PullRequestCommentsReader {
	/** The review comments on the open pull request of one worktree's branch. */
	read(request: PullRequestCommentsRequest): Promise<PullRequestComments>;
}

/**
 * Run `timber __app-pr comments --branch <branch> --json` in a repository's
 * primary checkout and read its record. Timber is run as an executable plus
 * an argument array, never through a shell, and the branch is an argument of
 * its own. Standard input is closed, so Timber can never ask for a login. It
 * reads GitHub or Bitbucket with its own login and changes no file or ref.
 *
 * Nothing Timber printed is logged here: comments are other people's text,
 * and a diagnostic is shown only.
 */
export async function readPullRequestComments(
	executable: string,
	folder: string,
	branch: string,
	environment: Record<string, string | undefined> = process.env,
	timeoutMs: number = READ_PULL_REQUEST_COMMENTS_TIMEOUT_MS,
): Promise<PullRequestComments> {
	const output = await runTimberRecord({
		executable, arguments: appPrCommentsArguments(branch), folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
		command: appPrCommentsCommand(branch), where: `in ${folder}`, tooLong: "a comments record holds. The comments were not read.",
	});
	if (!output.ok) return output;
	return readPullRequestCommentsRecord(output.record, output.diagnostic, output.exitCode, branch);
}

/**
 * Reading review comments, only for a worktree Timber lists for a repository
 * in the app's list, and only while Timber is ready. The branch is the one
 * the listing names for that worktree now, never one the window sent; a
 * detached HEAD has no pull request, and Timber is not run for it.
 */
export function createPullRequestCommentsReader(options: PullRequestCommentsReaderOptions): PullRequestCommentsReader {
	const { timber, isListed, findRepository, environment, timeoutMs } = options;
	return {
		async read(request) {
			// The request comes over the bridge, so its shape is checked and not assumed.
			const { repository, worktree } = (typeof request === "object" && request !== null ? request : {}) as Partial<PullRequestCommentsRequest>;
			if (typeof repository !== "string" || repository === "") return { ok: false, message: "The request for review comments names no repository." };
			if (typeof worktree !== "string" || worktree === "") return { ok: false, message: "The request for review comments names no worktree." };
			return withReadyTimber<PullRequestComments>({
				timber, isListed, repository, couldNot: `read the review comments of ${worktree}`,
				fail: message => ({ ok: false, message }),
				run: async executable => {
					const found = await findListedWorktree(findRepository, repository, worktree, "No review comments were read.");
					if (!found.ok) return { ok: false, message: found.message };
					const { branch } = found.worktree;
					if (branch === null) return { ok: true, outcome: "none", branch: null };
					return readPullRequestComments(executable, repository, branch, environment ?? process.env, timeoutMs);
				},
			});
		},
	};
}
