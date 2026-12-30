import { lstat, readFile, realpath } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";
import { OPERATION_MARKERS, operationOf } from "../shared/commit-staged";
import { isCommitHash, savedBaseRef } from "../shared/file-changes";
import { BRANCH_LIST_FORMAT, BRANCH_SYNC_FORMAT, countUnmergedFiles, parseBranchList, parseBranchSync, parseLeftRightCount, parseRebaseHeadName, tracksARemote } from "../shared/git-parse";
import { REMOTE_HEADS_FORMAT, REMOTE_HEADS_PATTERN, parseRemoteHeads, parseRemoteNames } from "../shared/fallback-base";
import type { BaseCounts, BranchSuggestion, SavedBase, SyncState, WorktreeConflicts } from "../shared/model";
import { readGit } from "./read-git";
import { type ApartBranch, readRewrittenBy } from "./upstream-history";

/** These queries take well under a second. One this slow is stuck, and answers as if Git could not. */
const GIT_QUERY_TIMEOUT_MS = 30_000;

/**
 * Read-only Git queries.
 *
 * Timber lists the worktrees (see ./timber-ls.ts). Git is asked directly only
 * for what Timber does not report: which repository a folder belongs to, how
 * each branch stands against its upstream, how each worktree stands against
 * its saved base, which files are in conflict in it, which branch is being rebased in it, and which branches there are to offer for picking. Git is always invoked as an
 * executable plus an argument array, never through a shell, and nothing here
 * changes a repository.
 */
async function git(args: readonly string[]): Promise<string | null> {
	// These run in the background, so they must not take the index lock (see ./read-git.ts).
	try {
		const answer = await readGit(args, { timeoutMs: GIT_QUERY_TIMEOUT_MS });
		return answer.started && answer.exitCode === 0 ? answer.stdout : null;
	} catch {
		return null;
	}
}

/**
 * The common Git directory of the repository that owns `path`, with links
 * resolved, or null when `path` is not inside a Git repository. Every worktree
 * of one repository answers with the same directory.
 */
export async function commonDirectory(path: string): Promise<string | null> {
	const output = await git(["-C", path, "rev-parse", "--path-format=absolute", "--git-common-dir"]);
	const directory = output?.replace(/\r?\n$/, "");
	if (!directory) return null;
	try {
		return await realpath(directory);
	} catch {
		return directory;
	}
}

/**
 * How every local branch of a repository stands against its upstream, by
 * exact branch name, as of the last fetch. `commonGitDir` is the repository's
 * common Git directory, so this works whatever state its folders are in.
 * Null when Git could not answer.
 */
export async function readBranchSync(commonGitDir: string): Promise<Map<string, SyncState> | null> {
	return (await readBranchUpstreams(commonGitDir))?.sync ?? null;
}

/**
 * What one look at every local branch's upstream tells: how each branch
 * stands (as `readBranchSync`), and whether any of them tracks a branch of a
 * remote, which is what Fetch now fetches. Null when Git could not answer.
 */
export async function readBranchUpstreams(commonGitDir: string): Promise<{ sync: Map<string, SyncState>; tracksARemote: boolean } | null> {
	const output = await git(["--git-dir", commonGitDir, "for-each-ref", `--format=${BRANCH_SYNC_FORMAT}`, "refs/heads"]);
	return output === null ? null : { sync: parseBranchSync(output), tracksARemote: tracksARemote(output) };
}

/**
 * How many commits reachable from `head` no remote-tracking branch has, as of
 * the last fetch: what publishing a branch with no upstream would push. Only
 * a full commit hash reaches Git, so it cannot be read as an option. Null when
 * `head` is not one or Git could not count.
 */
export async function readUnpushedCount(commonGitDir: string, head: string | null): Promise<number | null> {
	if (head === null || !isCommitHash(head)) return null;
	const output = await git(["--git-dir", commonGitDir, "rev-list", "--count", head, "--not", "--remotes", "--"]);
	const match = output === null ? null : /^(\d+)\r?\n?$/.exec(output);
	return match ? Number(match[1]) : null;
}

/**
 * Who rewrote a branch that has commits its upstream does not, as the reflogs
 * of the two tell (see ./upstream-history.ts), or null when nobody did or
 * they cannot say.
 */
export function readRewriter(commonGitDir: string, apart: ApartBranch): Promise<"them" | "you" | null> {
	return readRewrittenBy(args => git(["--git-dir", commonGitDir, ...args]), apart);
}

/**
 * How a worktree's commit stands against its saved base, counted by Git in
 * the repository's common Git directory, so it needs nothing from the
 * worktree's folder. (Timber reports the base of a missing folder as stale,
 * so the sidebar has no counts for one.)
 * Null when there is nothing to count: no base Git can compare with (see
 * `savedBaseRef`), or a head that is not a full commit hash, as on a branch
 * with no commit yet. "unreadable" when Git could not count, as when the base
 * ref no longer exists. Only a canonical ref or a full hash reaches Git, so
 * neither can be read as an option.
 */
export async function readBaseCounts(commonGitDir: string, base: SavedBase | null, head: string | null): Promise<BaseCounts | null> {
	const ref = savedBaseRef(base);
	if (!ref.ok || head === null || !isCommitHash(head)) return null;
	const output = await git(["--git-dir", commonGitDir, "rev-list", "--left-right", "--count", `${ref.ref}...${head}`, "--"]);
	const counted = output === null ? null : parseLeftRightCount(output);
	return counted === null ? { kind: "unreadable" } : { kind: "counted", ...counted };
}

/**
 * The files in conflict in a worktree's index, and the operation that stopped
 * on them (issue 839). `worktree` is the folder of a worktree Timber lists.
 * One `git ls-files -u` reads the index only; only when it lists a file does
 * `git rev-parse --git-path` name the files Git keeps for an operation in
 * progress, which a linked worktree keeps in its own Git folder. Null when no
 * file is in conflict, or when Git could not say. The operation is null when
 * none is in progress, or when Git could not name where it keeps them.
 */
export async function readConflicts(worktree: string): Promise<WorktreeConflicts | null> {
	const unmerged = await git(["-C", worktree, "ls-files", "-u", "-z"]);
	const files = unmerged === null ? 0 : countUnmergedFiles(unmerged);
	if (files === 0) return null;
	const named = await git(["-C", worktree, "rev-parse", ...OPERATION_MARKERS.flatMap(marker => ["--git-path", marker])]);
	const paths = named?.split("\n").filter(line => line !== "") ?? [];
	if (paths.length !== OPERATION_MARKERS.length) return { files, operation: null };
	const present = await Promise.all(paths.map(path => lstat(isAbsolute(path) ? path : join(worktree, path)).then(() => true, () => false)));
	return { files, operation: operationOf(present) };
}

/** Where each of Git's two rebase backends keeps the branch it is rebasing. */
const REBASE_HEAD_NAMES = ["rebase-merge/head-name", "rebase-apply/head-name"];
const REBASE_ORIGINS = ["rebase-merge/orig-head", "rebase-apply/orig-head"];

/**
 * The branch being rebased in a worktree (issue 1544), whose HEAD is detached
 * for the length of the rebase. `worktree` is the folder of a worktree Timber
 * lists. `git rev-parse --git-path` names the files, which a linked worktree
 * keeps in its own Git folder. Null when no branch is being rebased there, as
 * for a rebase of a detached HEAD, or when Git could not say.
 */
export async function readRebasingBranch(worktree: string): Promise<string | null> {
	return readRebaseFile(worktree, REBASE_HEAD_NAMES, parseRebaseHeadName);
}

/** The commit the branch being rebased in a worktree was at before the rebase (issue 1554), or null when no rebase is in progress there. */
export async function readRebaseOrigin(worktree: string): Promise<string | null> {
	return readRebaseFile(worktree, REBASE_ORIGINS, text => text.trim() || null);
}

/** The first of a paused rebase's files that says something, as `read` understands it. */
async function readRebaseFile(worktree: string, files: readonly string[], read: (text: string) => string | null): Promise<string | null> {
	const named = await git(["-C", worktree, "rev-parse", ...files.flatMap(file => ["--git-path", file])]);
	for (const path of named?.split("\n").filter(line => line !== "") ?? []) {
		const text = await readFile(isAbsolute(path) ? path : join(worktree, path), "utf8").catch(() => null);
		const said = text === null ? null : read(text);
		if (said !== null) return said;
	}
	return null;
}

/**
 * The branches of a repository to offer for picking: local branches, then
 * remote-tracking branches as of the last fetch. `folder` is the primary
 * checkout or any of its worktrees. Null when Git could not answer.
 */
export async function readBranches(folder: string): Promise<BranchSuggestion[] | null> {
	const output = await git(["-C", folder, "for-each-ref", `--format=${BRANCH_LIST_FORMAT}`, "refs/heads", "refs/remotes"]);
	return output === null ? null : parseBranchList(output);
}

/** The commit a worktree's HEAD is at (issue 1554), or null when it has none or Git could not answer. */
export async function readHeadCommit(worktree: string): Promise<string | null> {
	const output = await git(["-C", worktree, "rev-parse", "--verify", "--quiet", "HEAD"]);
	return output?.trim() || null;
}

/**
 * The subject line of the last commit in a worktree, or null when it has no
 * commit or Git could not answer. `worktree` is the folder of a worktree
 * Timber lists. A subject that is empty reads as null.
 */
export async function readHeadSubject(worktree: string): Promise<string | null> {
	const output = await git(["-C", worktree, "log", "-1", "--format=%s", "HEAD", "--"]);
	const subject = output?.replace(/\r?\n$/, "") ?? "";
	return subject === "" ? null : subject;
}

/**
 * The development override for the repository list: the paths in
 * TIMBER_APP_REPOS, joined by the platform path separator. Null when it is
 * not set, and the app then uses its saved list.
 */
export function overrideRepositoryPaths(environment: Record<string, string | undefined> = process.env): string[] | null {
	const configured = (environment.TIMBER_APP_REPOS ?? "").split(delimiter).map(path => path.trim()).filter(Boolean);
	return configured.length > 0 ? configured : null;
}

/**
 * The remotes of a repository and each one's cached default branch (see
 * `parseRemoteHeads`), for telling what a worktree with no saved base is
 * rebased onto. `known` is the remotes' names when they were read already.
 * Null when Git could not answer. Read-only, and offline.
 */
export async function readRemoteDefaults(commonGitDir: string, known?: readonly string[] | null): Promise<{ remotes: string[]; heads: Map<string, string> } | null> {
	const [remotes, refs] = await Promise.all([
		known ? [...known] : readRemoteNames(commonGitDir),
		git(["--git-dir", commonGitDir, "for-each-ref", `--format=${REMOTE_HEADS_FORMAT}`, REMOTE_HEADS_PATTERN]),
	]);
	if (remotes === null || refs === null) return null;
	return { remotes, heads: parseRemoteHeads(refs) };
}

/** Whether the repository has a ref of exactly this full name. Read-only. */
export async function hasRef(commonGitDir: string, ref: string): Promise<boolean> {
	return await git(["--git-dir", commonGitDir, "show-ref", "--verify", "--quiet", ref]) !== null;
}

/** The names of a repository's remotes, from `git remote`, or null when Git could not answer. Read-only, and offline. */
export async function readRemoteNames(commonGitDir: string): Promise<string[] | null> {
	const names = await git(["--git-dir", commonGitDir, "remote"]);
	return names === null ? null : parseRemoteNames(names);
}
