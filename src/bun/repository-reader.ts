import { basename } from "node:path";
import { NOTHING_CONFIGURED, fallbackBaseOf, mayBeRemoteDefault, mayFallBackToUpstream } from "../shared/fallback-base";
import { type BaseCounts, type Repository, type SetupState, type SyncState, type TimberStatus, type Worktree, type WorktreeConflicts, worktreeId } from "../shared/model";
import type { ListedWorktree } from "../shared/timber-ls";
import { syncTargetOf } from "../shared/sync-actions";
import { type ConfiguredBaseReader, createConfiguredBaseReader } from "./configured-base";
import { commonDirectory, hasRef, readBaseCounts, readBranchUpstreams, readConflicts, readRebasingBranch, readRemoteDefaults, readRemoteNames, readRewriter, readUnpushedCount } from "./git-engine";
import { type ReviewRoundsReader, createReviewRoundsReader, readReviewRemote } from "./review-rounds";
import { readSetupState } from "./setup-state";
import { describeTimberStatus } from "./timber";
import { listWorktrees } from "./timber-ls";
import type { ApartBranch } from "./upstream-history";

/** What came of reading the repository that owns a folder. */
export type RepositoryRead =
	| { outcome: "read"; repository: Repository }
	/** Git finds no repository there, or the folder is missing. */
	| { outcome: "not-a-repository" }
	/** It is a repository, but Timber did not list its worktrees. `message` says why. */
	| { outcome: "failed"; message: string };

/**
 * Reads repositories for the sidebar. The worktrees are exactly the ones
 * `timber ls --json` lists, in its order. Git adds only what Timber does not
 * report: how each branch stands against its upstream, how many commits of
 * an unpublished branch no remote has, how each worktree stands against its
 * saved base, which files are in conflict in it, the remotes' names, their
 * cached default branches, and whether this clone has the branch a remote
 * answered as its default.
 * Timber's settings are read only for `fallbackBase`. Everything is read-only.
 */
export interface RepositoryReader {
	/** Read the repository that owns `folder`: its primary checkout, a linked worktree, or a folder inside either. */
	find(folder: string): Promise<RepositoryRead>;
	/**
	 * Read one known repository again. `path` is its primary checkout, the
	 * identity the interface holds. Null when Git finds no repository there, or
	 * when that folder is no longer its primary checkout. When Timber could not
	 * list the worktrees, the repository comes back with `failure` set and no
	 * worktrees, never with part of a list.
	 */
	reload(path: string): Promise<Repository | null>;
}

/**
 * The upstream state of one listed worktree. `branches` is what Git said
 * about every branch, or null when it did not answer. Null on a detached
 * HEAD, and on a branch whose state is not known. The interface tells the two
 * apart by the branch, and says "sync unknown" for the second.
 */
export function syncOf(listed: Pick<ListedWorktree, "branch" | "head">, branches: Map<string, SyncState> | null): SyncState | null {
	if (listed.branch === null || branches === null) return null;
	// A branch with no commit yet has no ref to ask about, and cannot have been published.
	return branches.get(listed.branch) ?? (listed.head === null ? { kind: "unpublished" } : null);
}

/** How many counts against a base run at once for one repository, so many worktrees do not start as many Git processes. */
export const BASE_COUNTS_AT_ONCE = 4;

/**
 * Ask `count` once for each distinct key, in the order given, with at most
 * `atOnce` asks at the same time, and give every item its key's answer.
 */
async function countEach<Item, Answer>(items: readonly Item[], keyOf: (item: Item) => string, count: (item: Item) => Promise<Answer>, atOnce: number): Promise<Answer[]> {
	const keys = items.map(keyOf);
	const distinct = [...new Map(items.map((item, index) => [keys[index]!, item])).entries()];
	const answers = new Map<string, Answer>();
	let next = 0;
	const work = async () => {
		while (next < distinct.length) {
			const [key, item] = distinct[next++]!;
			answers.set(key, await count(item));
		}
	};
	await Promise.all(Array.from({ length: Math.min(atOnce, distinct.length) }, work));
	return keys.map(key => answers.get(key)!);
}

/**
 * Count every listed worktree against its saved base, in the order listed.
 * Worktrees with the same base and head are counted once, and at most
 * `atOnce` counts run at the same time.
 */
export async function countAgainstBases(
	commonGitDir: string,
	listed: readonly Pick<ListedWorktree, "base" | "head">[],
	count: typeof readBaseCounts = readBaseCounts,
	atOnce = BASE_COUNTS_AT_ONCE,
): Promise<(BaseCounts | null)[]> {
	return countEach(listed, ({ base, head }) => JSON.stringify([base, head]), ({ base, head }) => count(commonGitDir, base, head), atOnce);
}

/**
 * The sync states with each unpublished branch's commits that no remote has
 * counted (`unpushed`), in the order given. Only a branch with no upstream
 * and a commit is counted; one Git could not count stays as it was, with no
 * Push. Branches at the same commit are counted once, and at most `atOnce`
 * counts run at the same time.
 */
export async function countUnpushed(
	commonGitDir: string,
	listed: readonly { head: string | null; sync: SyncState | null }[],
	count: typeof readUnpushedCount = readUnpushedCount,
	atOnce = BASE_COUNTS_AT_ONCE,
): Promise<(SyncState | null)[]> {
	const counted = (item: { head: string | null; sync: SyncState | null }) => item.sync?.kind === "unpublished" && item.head !== null;
	const toCount = listed.filter(counted);
	const answers = await countEach(toCount, item => item.head!, item => count(commonGitDir, item.head), atOnce);
	const byHead = new Map(toCount.map((item, index) => [item.head!, answers[index] ?? null]));
	return listed.map(item => {
		const unpushed = counted(item) ? byHead.get(item.head!) ?? null : null;
		return unpushed === null ? item.sync : { kind: "unpublished", unpushed };
	});
}

/** Whether a branch could have been rewritten: it has commits its upstream, a branch of a remote, does not. */
function apartBranch({ branch, head, sync }: { branch: string | null; head: string | null; sync: SyncState | null }): ApartBranch | null {
	if (branch === null || head === null || sync?.kind !== "tracking" || sync.ahead === 0 || sync.upstreamRef === undefined) return null;
	return { branch, head, upstreamRef: sync.upstreamRef, behind: sync.behind };
}

/**
 * The sync states with who rewrote each branch that has commits its upstream
 * does not (`rewrittenBy`), in the order given. Only such a branch has its
 * reflogs read, and at most `atOnce` reads run at the same time.
 */
export async function findRewritten(
	commonGitDir: string,
	listed: readonly { branch: string | null; head: string | null; sync: SyncState | null }[],
	read: typeof readRewriter = readRewriter,
	atOnce = BASE_COUNTS_AT_ONCE,
): Promise<(SyncState | null)[]> {
	const apart = listed.map(apartBranch);
	const answers = await countEach(apart, item => item?.branch ?? "", async item => item === null ? null : read(commonGitDir, item), atOnce);
	return listed.map(({ sync }, index) => {
		const by = answers[index] ?? null;
		return by === null || sync?.kind !== "tracking" ? sync : { ...sync, rewrittenBy: by };
	});
}

/** Where a diverged branch's upstream has the branch's own name on its remote, which is what `timber publish` replaces. */
function ownUpstream({ branch, sync }: { branch: string | null; sync: SyncState | null }): { remote: string; branch: string } | null {
	if (branch === null || sync?.kind !== "tracking" || sync.ahead === 0 || sync.behind === 0) return null;
	const target = syncTargetOf(sync);
	return target !== null && target.upstreamRef === `refs/remotes/${target.remote}/${branch}` ? { remote: target.remote, branch } : null;
}

/**
 * The sync states with `forcePushable` on each branch Force push may update,
 * in the order given: diverged, with an upstream of its own name that cannot
 * be the remote's default branch (`mayBeRemoteDefault`). The default is the
 * cached one, or with none, the one the remote answered when asked (`asked`,
 * by remote name). The cached ones are read only when a branch needs them, and
 * nothing is marked when Git cannot say them.
 */
export async function findForcePushable(
	commonGitDir: string,
	listed: readonly { branch: string | null; sync: SyncState | null }[],
	remotes?: readonly string[] | null,
	read: typeof readRemoteDefaults = readRemoteDefaults,
	asked: ReadonlyMap<string, string> = new Map(),
): Promise<(SyncState | null)[]> {
	const own = listed.map(ownUpstream);
	const defaults = own.some(each => each !== null) ? await read(commonGitDir, remotes) : null;
	return listed.map(({ sync }, index) => {
		const target = own[index];
		if (!target || defaults === null || sync?.kind !== "tracking") return sync;
		const head = defaults.heads.get(target.remote) ?? asked.get(target.remote);
		return mayBeRemoteDefault(target.branch, target.remote, head) ? sync : { ...sync, forcePushable: true };
	});
}

/**
 * The files in conflict in every listed worktree, and the operation that
 * stopped on them, in the order listed (issue 839). Git is asked only about a
 * folder that is there with a modified file, since Timber lists every file in
 * conflict as modified; at most `atOnce` asks run at the same time.
 */
export async function readEveryConflict(
	listed: readonly Pick<ListedWorktree, "path" | "pathExists" | "changes">[],
	read: typeof readConflicts = readConflicts,
	atOnce = BASE_COUNTS_AT_ONCE,
): Promise<(WorktreeConflicts | null)[]> {
	const asked = (item: Pick<ListedWorktree, "pathExists" | "changes">) => item.pathExists && item.changes.kind === "known" && item.changes.modified.length > 0;
	const toRead = listed.filter(asked);
	const answers = await countEach(toRead, item => item.path, item => read(item.path), atOnce);
	const byPath = new Map(toRead.map((item, index) => [item.path, answers[index] ?? null]));
	return listed.map(item => byPath.get(item.path) ?? null);
}

/**
 * The branch being rebased in every listed worktree, in the order listed
 * (issue 1544). Git is asked only about a worktree with no branch whose folder
 * Timber verified, which it has when it could read its status; at most
 * `atOnce` asks run at the same time.
 */
export async function readEveryRebase(
	listed: readonly Pick<ListedWorktree, "path" | "branch" | "pathExists" | "changes">[],
	read: typeof readRebasingBranch = readRebasingBranch,
	atOnce = BASE_COUNTS_AT_ONCE,
): Promise<(string | null)[]> {
	return countEach(listed, item => item.path, async item => item.branch === null && item.pathExists && item.changes.kind === "known" ? read(item.path) : null, atOnce);
}

/** Where the fallback base of one repository is read from. */
export interface FallbackBaseSources {
	commonGitDir: string;
	primaryRoot: string;
	setup: SetupState;
	/** The Timber executable, for reading its settings. */
	timber: string;
	configuredBase: ConfiguredBaseReader;
	remoteDefaults?: typeof readRemoteDefaults;
	/** The remotes' names when they were read already, so `git remote` is not run twice. */
	remotes?: readonly string[] | null;
	/** What remotes with no cached default branch answered when asked for it (`Fetcher.askedDefaults`). */
	asked?: ReadonlyMap<string, string>;
}

/**
 * The repository's `fallbackBase`: read only when its primary checkout may
 * fall back to its own upstream (`mayFallBackToUpstream`), so most reads run
 * nothing more. Git gives the remotes and their cached default branches.
 * Timber's settings, which may name the base, are read only when one of its
 * settings files exists ("none" means nothing is configured), and an
 * unknown setup gives null.
 *
 * With no base from those, the remote's answer is used (`asked`), when this
 * clone has that branch: a clone that fetches only some branches may not, and
 * what reads the fallback base takes it for a ref that is there.
 */
export async function readFallbackBase(worktrees: readonly Worktree[], sources: FallbackBaseSources): Promise<string | null> {
	const primary = worktrees.find(worktree => worktree.primary);
	if (primary === undefined || !mayFallBackToUpstream(primary) || sources.setup === "unknown") return null;
	const defaults = await (sources.remoteDefaults ?? readRemoteDefaults)(sources.commonGitDir, sources.remotes);
	if (defaults === null) return null;
	const configured = sources.setup === "none" ? NOTHING_CONFIGURED : await sources.configuredBase(sources.timber, sources.primaryRoot);
	const offline = fallbackBaseOf(defaults.remotes, defaults.heads, configured);
	if (offline !== null) return offline;
	const answered = fallbackBaseOf(defaults.remotes, sources.asked ?? new Map(), configured);
	return answered !== null && await hasRef(sources.commonGitDir, answered) ? answered : null;
}

/** A repository that Git can read but whose worktrees Timber did not list. Its setup is not told apart then. */
export function failedRepository(path: string, message: string): Repository {
	return { path, name: basename(path) || path, available: true, failure: message, setup: "unknown", fallbackBase: null, worktrees: [] };
}

/** `timber` answers where Timber is, as of the last look (see ./timber.ts). */
export function createRepositoryReader(
	timber: () => Promise<TimberStatus>,
	environment: Record<string, string | undefined> = process.env,
	configuredBase: ConfiguredBaseReader = createConfiguredBaseReader(environment),
	reviewRounds: ReviewRoundsReader = createReviewRoundsReader(),
	/** Whether background fetching is on, so the app's copies of the review remote's reviews are kept current and count. */
	fetchedReviews: () => boolean = () => true,
	/**
	 * What the remotes of the repository at this path answered when asked for
	 * their default branch, by remote name (see ./fetcher.ts). Read from
	 * memory, so a listing never waits on the network.
	 */
	askedDefaults: (repository: string) => ReadonlyMap<string, string> = () => new Map(),
): RepositoryReader {
	/** The latest review round of each listed branch (issue 731), or null when Git could not list the review refs. */
	async function readReviews(commonGitDir: string, primaryRoot: string, setup: SetupState, timber: string, listed: readonly ListedWorktree[]) {
		// With background fetching off the copies are neither updated nor pruned, so only the local review counts.
		const remote = fetchedReviews() ? await readReviewRemote({ timber, commonGitDir, primaryRoot, setup, configuredBase }) : null;
		const branches = listed.flatMap(worktree => worktree.branch === null ? [] : [worktree.branch]);
		return reviewRounds.read(commonGitDir, branches, remote);
	}

	async function find(folder: string): Promise<RepositoryRead> {
		// Git says whether this is a repository at all, so a missing folder is not mistaken for a Timber failure.
		if (await commonDirectory(folder) === null) return { outcome: "not-a-repository" };

		const status = await timber();
		if (status.state !== "ready") return { outcome: "failed", message: describeTimberStatus(status) };
		const listing = await listWorktrees(status.path, folder, environment);
		if (!listing.ok) return { outcome: "failed", message: listing.message };

		const { commonGitDir, primaryWorktreeRoot } = listing.repository;
		// Timber reads its settings with the same environment it lists with, so the same machine defaults count.
		const [upstreams, setup, baseCounts, conflicts, rebasing, remotes] = await Promise.all([
			readBranchUpstreams(commonGitDir),
			readSetupState(primaryWorktreeRoot, environment),
			countAgainstBases(commonGitDir, listing.worktrees),
			readEveryConflict(listing.worktrees),
			readEveryRebase(listing.worktrees),
			readRemoteNames(commonGitDir),
		]);
		const branches = upstreams?.sync ?? null;
		const asked = askedDefaults(primaryWorktreeRoot);
		const counted = await countUnpushed(commonGitDir, listing.worktrees.map(listed => ({ head: listed.head, sync: syncOf(listed, branches) })));
		const rewritten = await findRewritten(commonGitDir, listing.worktrees.map(({ branch, head }, index) => ({ branch, head, sync: counted[index] ?? null })));
		const apart = listing.worktrees.map(({ branch }, index) => ({ branch, sync: rewritten[index] ?? null }));
		const syncs = await findForcePushable(commonGitDir, apart, remotes, readRemoteDefaults, asked);
		const reviews = await readReviews(commonGitDir, primaryWorktreeRoot, setup, status.path, listing.worktrees);
		const worktrees: Worktree[] = listing.worktrees.map((listed, index) => {
			const review = listed.branch === null ? undefined : reviews?.get(listed.branch);
			const conflict = conflicts[index] ?? null;
			const rebased = rebasing[index] ?? null;
			return {
				id: worktreeId(commonGitDir, listed),
				...listed,
				sync: syncs[index] ?? null,
				baseCounts: baseCounts[index] ?? null,
				...(review === undefined ? {} : { review }),
				...(conflict === null ? {} : { conflicts: conflict }),
				...(rebased === null ? {} : { rebasing: rebased }),
			};
		});
		const fallbackBase = await readFallbackBase(worktrees, { commonGitDir, primaryRoot: primaryWorktreeRoot, setup, timber: status.path, configuredBase, remotes, asked });
		return {
			outcome: "read",
			repository: {
				path: primaryWorktreeRoot, name: basename(primaryWorktreeRoot), available: true, failure: null, setup, fallbackBase, worktrees,
				// Only when Git answered: unknown remotes make every local base with a slash show by its full ref.
				...remotes === null ? {} : { remotes },
				// Only when Git answered and no branch tracks a remote: when Git could not say, Fetch now stays offered.
				...upstreams?.tracksARemote === false ? { nothingToFetch: true as const } : {},
			},
		};
	}

	return {
		find,
		async reload(path) {
			const read = await find(path);
			switch (read.outcome) {
				case "not-a-repository":
					return null;
				case "failed":
					return failedRepository(path, read.message);
				case "read":
					return read.repository.path === path ? read.repository : null;
			}
		},
	};
}
