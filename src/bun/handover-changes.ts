import { MAX_STATUS_BYTES, committedNamesArguments, isCommitHash, parseNameStatus, parseStatus, savedBaseRef, statusArguments } from "../shared/file-changes";
import { changedPaths } from "../shared/file-overlaps";
import type { Worktree } from "../shared/model";
import type { WorkerLimitParts } from "../shared/worker-limit-runner";
import { readGit } from "./read-git";

/** A Git command of this read is stopped after this long. */
const GIT_MILLISECONDS = 20_000;
/** The most commits, and files of each kind, a handover names. */
const LISTED = 50;

/** The first of them, with how many more there are. */
const some = (lines: readonly string[]) => lines.length <= LISTED ? [...lines] : [...lines.slice(0, LISTED), `and ${lines.length - LISTED} more`];

/**
 * The work in a worktree as a handover names it (issue 1247): the commits since
 * its saved base, the files they changed, and the files not committed. Only
 * reads: Git takes no lock and rewrites no index. A part Git did not answer
 * says so, rather than read as no change.
 */
export function createHandoverChanges(git = "git"): WorkerLimitParts["changes"] {
	const ask = async (cwd: string, args: readonly string[]) => {
		const answer = await readGit(["-c", "core.fsmonitor=false", ...args], { git, cwd, timeoutMs: GIT_MILLISECONDS, limitBytes: MAX_STATUS_BYTES });
		return !answer.started || answer.timedOut || (!answer.truncated && answer.exitCode !== 0) ? null : answer.stdout;
	};
	const unread = ["Git could not say. Look with git."];

	async function sinceBase({ path, base }: Worktree): Promise<{ commits: string[]; committed: string[] }> {
		const saved = savedBaseRef(base);
		// With no base, as on a branch nobody saved one for, only what is not committed is named.
		if (!saved.ok) return { commits: [], committed: [] };
		const point = (await ask(path, ["merge-base", saved.ref, "HEAD"]))?.trim() ?? "";
		if (!isCommitHash(point)) return { commits: unread, committed: unread };
		const [log, names] = await Promise.all([ask(path, ["log", "--format=%h %s", `--max-count=${LISTED + 1}`, `${point}..HEAD`]), ask(path, committedNamesArguments(point))]);
		return {
			commits: log === null ? unread : some(log.split("\n").filter(Boolean)),
			committed: names === null ? unread : some(changedPaths(parseNameStatus(names))),
		};
	}

	return async (_repository, worktree) => {
		const [since, status] = await Promise.all([sinceBase(worktree), ask(worktree.path, statusArguments())]);
		return { ...since, uncommitted: status === null ? unread : some(changedPaths(parseStatus(status))) };
	};
}
