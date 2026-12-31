import { readdir, stat } from "node:fs/promises";
import { isAbsolute, join, normalize } from "node:path";
import { messageOf } from "../shared/error-message";
import { parseBranchSync } from "../shared/git-parse";
import { type RemoteBranchesResult, type RemoteWithBranches, parseRemoteBranches, remoteBranchArguments } from "../shared/remote-branches";
import { parseRemoteList, remoteListArguments } from "../shared/remotes";
import {
	type FactsProblem, type LocalBranchesResult, type RepositoryCountsResult, type RepositoryFactsRequest, type StashesResult,
	branchSyncArguments, localBranches, parseObjectSize, parseRefDates, parseStashes, refDatesArguments, sizeArguments, stashArguments,
} from "../shared/repository-facts";
import { type FindRepository, type LaunchFinders, findListedWorktree } from "./listed-worktree";
import { type ReadGitRun, readGit } from "./read-git";

const ANSWER_BYTES = 4 * 1024 * 1024;
/** Every branch with its upstream and worktree: room for tens of thousands. */
const BRANCHES_BYTES = 16 * 1024 * 1024;
const TIME_LIMIT_MS = 15_000;

export interface RepositoryFactsDependencies {
	findRepository: FindRepository | LaunchFinders;
	/** The Git executable. Tests may pass another. */
	git?: string;
}

function runProblem(run: ReadGitRun): string | null {
	if (!run.started) return `Could not run Git: ${messageOf(run.error)}`;
	if (run.timedOut) return "Git took too long.";
	if (run.exitCode !== 0) return run.stderr.trim() || "Git failed.";
	return null;
}

const output = (run: ReadGitRun): string => run.started ? run.stdout : "";

/** When a file was last written, or null when it is not there. */
async function writtenAt(path: string): Promise<number | null> {
	try {
		return (await stat(path)).mtimeMs;
	} catch {
		return null;
	}
}

/**
 * When anything was last fetched, or null before the first fetch: the
 * newest `FETCH_HEAD`. Each worktree has its own, so a fetch run in a linked
 * worktree writes the one under `worktrees/<name>` of the common folder.
 */
async function fetchedAt(worktree: string, commonDir: string): Promise<number | null> {
	const folder = isAbsolute(commonDir) ? commonDir : join(worktree, commonDir);
	const linked = await readdir(join(folder, "worktrees")).catch(() => [] as string[]);
	const times = await Promise.all([join(folder, "FETCH_HEAD"), ...linked.map(name => join(folder, "worktrees", name, "FETCH_HEAD"))].map(writtenAt));
	const known = times.filter(time => time !== null);
	return known.length === 0 ? null : Math.max(...known);
}

/** The reads of Branches, Stashes, Remotes, and Repository in the main process, each by itself. */
export interface RepositoryFacts {
	branches(request: RepositoryFactsRequest): Promise<LocalBranchesResult>;
	stashes(request: RepositoryFactsRequest): Promise<StashesResult>;
	counts(request: RepositoryFactsRequest): Promise<RepositoryCountsResult>;
	remoteBranches(request: RepositoryFactsRequest): Promise<RemoteBranchesResult>;
}

/**
 * The remotes with each follower's worktree in this system's path form, as
 * the worktrees Timber lists are: Git spells `%(worktreepath)` with forward
 * slashes on Windows too, so it would match no listed worktree there.
 */
function inPlatformForm(remotes: RemoteWithBranches[]): RemoteWithBranches[] {
	return remotes.map(remote => ({
		...remote,
		branches: remote.branches.map(branch => ({ ...branch, followers: branch.followers.map(follower => ({ ...follower, worktree: follower.worktree === null ? null : normalize(follower.worktree) })) })),
	}));
}

/**
 * Reads what the Changes view's Branches, Stashes, Remotes, and Repository
 * sections show (issues 836, 1215, and 1618): every local branch with its
 * sync and commit time, the stashes, each remote's branches, and the
 * repository's counts. Each read runs only the Git
 * its section needs, so a folded or hidden one costs nothing. Only a worktree
 * Timber lists. Read-only: Git runs as an executable with argument arrays,
 * without optional locks, with time and byte limits.
 */
export function createRepositoryFacts({ findRepository, git = "git" }: RepositoryFactsDependencies): RepositoryFacts {
	type Run = (args: string[], limitBytes?: number) => Promise<ReadGitRun>;

	/** One section's read, in a listed worktree. Never throws. */
	const reading = <Read>(notRead: string, read: (run: Run, cwd: string) => Promise<Read | FactsProblem>) => async (request: RepositoryFactsRequest): Promise<Read | FactsProblem> => {
		try {
			const found = await findListedWorktree(findRepository, request.repository, request.worktree, notRead);
			if (!found.ok) return { outcome: "not-listed", message: found.message };
			const cwd = request.worktree;
			return await read((args, limitBytes = ANSWER_BYTES) => readGit(args, { git, cwd, timeoutMs: TIME_LIMIT_MS, limitBytes, stderrBytes: 2000 }), cwd);
		} catch (error) {
			return { outcome: "failed", message: messageOf(error) };
		}
	};

	/** When anything was last fetched, from the common folder `rev-parse --git-common-dir` printed. */
	const lastFetch = (cwd: string, common: ReadGitRun) => {
		const commonDir = output(common).trim();
		return commonDir === "" ? null : fetchedAt(cwd, commonDir);
	};

	return {
		remoteBranches: reading("The remote branches were not read.", async (run, cwd) => {
			const [refs, remotes, common] = await Promise.all([run(remoteBranchArguments(), BRANCHES_BYTES), run(remoteListArguments(cwd)), run(["rev-parse", "--git-common-dir"])]);
			// A list cut short would pass for the whole one.
			if (refs.started && refs.truncated) return { outcome: "failed", message: "There are too many branches to list." };
			const problem = runProblem(refs) ?? runProblem(remotes);
			if (problem !== null) return { outcome: "failed", message: problem };
			return { outcome: "read" as const, remotes: inPlatformForm(parseRemoteBranches(output(refs), parseRemoteList(output(remotes)))), fetchedAt: await lastFetch(cwd, common) };
		}),
		branches: reading("The branches were not read.", async run => {
			const [syncs, dates] = await Promise.all([run(branchSyncArguments()), run(refDatesArguments())]);
			const problem = runProblem(syncs) ?? runProblem(dates);
			if (problem !== null) return { outcome: "failed", message: problem };
			return { outcome: "read" as const, branches: localBranches(parseRefDates(output(dates)).dates, parseBranchSync(output(syncs))) };
		}),
		stashes: reading("The stashes were not read.", async run => {
			const stashes = await run(stashArguments());
			const problem = runProblem(stashes);
			if (problem !== null) return { outcome: "failed", message: problem };
			return { outcome: "read" as const, stashes: parseStashes(output(stashes)) };
		}),
		counts: reading("The repository's counts were not read.", async (run, cwd) => {
			const [dates, size, common] = await Promise.all([run(refDatesArguments()), run(sizeArguments()), run(["rev-parse", "--git-common-dir"])]);
			const problem = runProblem(dates);
			if (problem !== null) return { outcome: "failed", message: problem };
			const { localBranches: local, remoteBranches, tags } = parseRefDates(output(dates));
			return {
				outcome: "read" as const,
				counts: {
					localBranches: local,
					remoteBranches,
					tags,
					sizeKib: runProblem(size) === null ? parseObjectSize(output(size)) : null,
					fetchedAt: await lastFetch(cwd, common),
				},
			};
		}),
	};
}
