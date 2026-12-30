import type { FetchSetting } from "../shared/fetch-setting";
import {
	BRANCH_UPSTREAM_FORMAT, type FetchFailure, type FetchResult, type ForcePushMark, type ForcePushMarks, REMOTE_REF_FORMAT, type RepositoryFetch,
	type StaleMark, type TrackedBranch, parseRemoteRefs, parseTrackedBranches, readFetchFailure, remoteTrackingRefspecs, trackedRemotes,
} from "../shared/git-fetch";
import { type GitRun, type RunGit, batchSshCommand } from "./fetch-git";
import type { WatchTarget } from "./repository-watcher";
import { type Schedule, scheduleWithTimer } from "../shared/schedule";
import { messageOf } from "../shared/error-message";
import { REVIEW_REF_FORMAT, reviewRefPatterns, reviewRefspec } from "../shared/review-rounds";
import { REMOTE_HEADS_FORMAT, REMOTE_HEADS_PATTERN, parseRemoteHeads, parseSymrefHead } from "../shared/fallback-base";

/** The first background fetch of a repository waits this long after the app starts or the repository is added. */
export const FIRST_FETCH_MILLISECONDS = 10_000;
/** Each further repository waits this much longer for its first fetch, so they do not all start at once. */
export const STAGGER_MILLISECONDS = 5_000;
/** After failures the wait doubles each time, up to an hour, or up to the interval when that is longer. */
export const MOST_BACKOFF_MILLISECONDS = 60 * 60_000;
/** At most this many repositories are fetched at the same time. */
export const MOST_AT_ONCE = 2;
/** Asking a remote for its default branch is given up after this long. */
export const ASK_DEFAULT_MILLISECONDS = 60_000;

export interface FetcherOptions {
	runGit: RunGit;
	/** The remote-tracking refs of this repository changed, or its marks did: its branches may stand differently now. */
	onChanged: (path: string) => void;
	/** Where a repository's fetching stands changed. */
	onStatus: (status: RepositoryFetch) => void;
	/** The marks saved last time, by repository. */
	marks?: ForcePushMarks;
	/** Remember the marks of every repository, called whenever they change. */
	saveMarks?: (marks: ForcePushMarks) => void;
	/**
	 * The repository's review remote (issue 731), whose reviews a background
	 * fetch copies into the app's own namespace, or null when it cannot be
	 * told. Without it no review is fetched.
	 */
	reviewRemote?: (target: WatchTarget) => Promise<string | null>;
	/** The environment Git runs in, to tell whether the person chose an SSH command. */
	environment?: Record<string, string | undefined>;
	schedule?: Schedule;
	now?: () => number;
	firstFetchMilliseconds?: number;
	staggerMilliseconds?: number;
	mostBackoffMilliseconds?: number;
	mostAtOnce?: number;
}

/**
 * Fetches the repositories in the list, in the background on an interval and
 * when asked, and notices upstreams that were rewritten. Its own fetches
 * write only remote-tracking refs, and, while background fetching is on, the
 * review remote's reviews into `refs/timber/app-reviews/<remote>/`, a
 * namespace of the app's own (see src/shared/review-rounds.ts). A sync
 * action's fetch (`fetchWith`) runs the arguments it showed, in its turn.
 *
 * - One fetch at a time per repository: asking while one runs waits for it.
 *   At most two repositories are fetched at the same time.
 * - Nothing is fetched in the background until `configure` says to, so with
 *   background fetching off nothing reaches the network until `fetchNow`.
 *   While the window is hidden, background fetches wait, and what came due
 *   runs when it shows again.
 * - After a failure the next background fetch waits longer, doubling each
 *   time up to an hour, and nothing ever prompts (see ./fetch-git.ts).
 * - Only remotes that a local branch tracks are fetched, each with its own
 *   refspecs that write `refs/remotes/...`, given on the command line with an
 *   empty `--refmap`, so a refspec that would write a local branch is never
 *   used. `--prune` then removes only remote-tracking refs whose branch is
 *   gone from the remote. No tags, no submodules, no `FETCH_HEAD`, no
 *   automatic maintenance. When no remote is left to fetch that way, as in a
 *   repository with no remote, nothing runs and the answer is
 *   `nothing-to-fetch`, never `fetched`.
 * - After a remote is fetched, one with no cached default branch
 *   (`refs/remotes/<remote>/HEAD`) is asked for it with `git ls-remote`, and
 *   the answer is kept in memory (`askedDefaults`). Nothing is written, and an
 *   ask that fails changes neither the fetch's result nor the last answer.
 * - When the upstream of a local branch moved to a commit its previous commit
 *   is not an ancestor of, the branch is marked force-pushed until the person
 *   saw it (`acknowledge`) or it is no longer true (`forget`).
 */
export interface Fetcher {
	/** Fetch exactly these repositories from now on. */
	sync(targets: readonly WatchTarget[]): void;
	/** Fetch in the background, or not, and how often. Until this is called, nothing is fetched in the background. */
	configure(setting: FetchSetting): void;
	/** Whether the window shows. Background fetches wait while it does not. */
	setVisible(visible: boolean): void;
	/** Fetch one repository now, or wait for the fetch that runs. Works whether or not background fetching is on. */
	fetchNow(path: string): Promise<FetchResult>;
	/**
	 * Run `git <args>` in `cwd` as one fetch of a listed repository, for a sync
	 * action such as Pull (see ./sync-actions.ts). Give the repository's folder
	 * as `cwd`, so a remote given as a relative path is found from the primary
	 * checkout, as the fetcher's own fetches find it. After the fetch that runs,
	 * never beside it, and followed by the same check for rewritten upstreams,
	 * so a force-push it brings in is marked as one a background fetch brings
	 * in. Nothing prompts. One that fails is the repository's latest failure,
	 * as any fetch's is. One that works fetched a single remote, so it is not
	 * counted as a fetch that worked and clears no failure. Null when the
	 * repository is not in the list, and nothing ran.
	 */
	fetchWith(path: string, args: readonly string[], cwd: string): Promise<GitRun | null>;
	/**
	 * Run a task that writes the remote-tracking refs of a listed repository,
	 * such as Push, in the same turn as `fetchWith`: after the fetch that runs,
	 * never beside one, and taking one of the places that limit how many
	 * repositories reach the network at once. Null when the repository is not
	 * in the list, and the task did not run.
	 */
	whileNotFetching<Result>(path: string, task: () => Promise<Result>): Promise<Result | null>;
	/** Where fetching stands for every repository. */
	statuses(): RepositoryFetch[];
	/** What the remotes of a repository with no cached default branch answered when asked for it: the ref by remote name. */
	askedDefaults(path: string): ReadonlyMap<string, string>;
	/** The force-push marks of a repository, by branch. */
	marks(path: string): Readonly<Record<string, ForcePushMark>>;
	/** The force-push marks of every repository. */
	allMarks(): ForcePushMarks;
	/** The person saw this mark. Only the mark of that time goes, so a newer rewrite stays marked. Answers whether one went. */
	acknowledge(path: string, branch: string, at: number): boolean;
	/** These marks are no longer true. Only a mark with the same `at` goes, so a newer one stays. Answers whether any went. */
	forget(path: string, stale: readonly StaleMark[]): boolean;
	/** Forget everything about a repository that left the list, its marks included. */
	remove(path: string): void;
	/** Stop every fetch, running or planned. Git is asked to stop, so it can clean up. */
	stop(): void;
}

interface Entry {
	target: WatchTarget;
	running: Promise<FetchResult> | null;
	failures: number;
	lastFetched: number | null;
	failure: FetchFailure | null;
	cancelTimer: (() => void) | null;
	/** A background fetch came due while the window was hidden. */
	due: boolean;
	/** The person asked for the fetch that is running or waiting its turn, so it runs even when background fetching was turned off meanwhile. */
	asked: boolean;
	/** A fetch or a push for a sync action (`fetchWith`, `whileNotFetching`) that runs. Other fetches of the repository wait for it. */
	single: Promise<unknown> | null;
	/** See `askedDefaults`. */
	defaults: Map<string, string>;
}

export function createFetcher(options: FetcherOptions): Fetcher {
	const {
		runGit,
		onChanged,
		onStatus,
		saveMarks = () => {},
		reviewRemote = async () => null,
		environment = process.env,
		schedule = scheduleWithTimer,
		now = Date.now,
		firstFetchMilliseconds = FIRST_FETCH_MILLISECONDS,
		staggerMilliseconds = STAGGER_MILLISECONDS,
		mostBackoffMilliseconds = MOST_BACKOFF_MILLISECONDS,
		mostAtOnce = MOST_AT_ONCE,
	} = options;
	const entries = new Map<string, Entry>();
	// Kept for repositories that are not fetched right now too, such as ones the development override leaves out.
	const marks: ForcePushMarks = structuredClone(options.marks ?? {});
	let setting: FetchSetting | null = null;
	let visible = true;
	const stopping = new AbortController();

	// At most `mostAtOnce` fetches run; the others wait their turn. A slot that is let go passes straight to the
	// next in line, so a fetch started in between cannot take it as well.
	let active = 0;
	const waiting: (() => void)[] = [];
	async function slot(): Promise<() => void> {
		if (active < mostAtOnce) active++;
		else await new Promise<void>(resolve => waiting.push(resolve));
		return () => {
			const next = waiting.shift();
			if (next) next();
			else active--;
		};
	}

	/** Fetches of repositories that left the list while they ran. One added again waits for its old fetch. */
	const draining = new Map<string, Promise<unknown>>();
	function drop(entry: Entry): void {
		cancel(entry);
		entries.delete(entry.target.path);
		if (!entry.running) return;
		const running = entry.running;
		draining.set(entry.target.path, running);
		void running.finally(() => {
			if (draining.get(entry.target.path) === running) draining.delete(entry.target.path);
		});
	}

	const stopped = () => stopping.signal.aborted;
	const statusOf = (entry: Entry): RepositoryFetch => ({
		repository: entry.target.path,
		fetching: entry.running !== null,
		lastFetched: entry.lastFetched,
		failure: entry.failure,
	});
	const current = (entry: Entry) => !stopped() && entries.get(entry.target.path) === entry;
	const tell = (entry: Entry) => {
		if (current(entry)) onStatus(statusOf(entry));
	};

	/** How long to wait before the next background fetch of a repository, from the end of the last one. */
	function waitAfter(entry: Entry): number {
		const interval = (setting?.intervalMinutes ?? 0) * 60_000;
		if (entry.failures === 0) return interval;
		return Math.min(interval * 2 ** entry.failures, Math.max(interval, mostBackoffMilliseconds));
	}

	function cancel(entry: Entry): void {
		entry.cancelTimer?.();
		entry.cancelTimer = null;
	}

	function plan(entry: Entry, delay: number): void {
		cancel(entry);
		entry.due = false;
		if (stopped() || !setting?.background || entry.running !== null) return;
		entry.cancelTimer = schedule(() => {
			entry.cancelTimer = null;
			if (!current(entry) || !setting?.background) return;
			if (visible) void run(entry, false);
			else entry.due = true;
		}, Math.max(0, delay));
	}

	function changeMarks(path: string, change: (branches: Record<string, ForcePushMark>) => boolean): boolean {
		const branches = { ...marks[path] };
		if (!change(branches)) return false;
		if (Object.keys(branches).length > 0) marks[path] = branches;
		else delete marks[path];
		saveMarks(structuredClone(marks));
		return true;
	}

	async function read(args: readonly string[]): Promise<string | null> {
		const answer = await runGit(args, { network: false, signal: stopping.signal });
		return answer.exitCode === 0 ? answer.stdout : null;
	}

	async function remoteRefs(gitDir: string): Promise<Map<string, string> | null> {
		const output = await read(["--git-dir", gitDir, "for-each-ref", `--format=${REMOTE_REF_FORMAT}`, "refs/remotes"]);
		return output === null ? null : parseRemoteRefs(output);
	}

	/** Whether `before` is an ancestor of `after`. Null when Git could not say, for example because a commit is missing. */
	async function fastForward(gitDir: string, before: string, after: string): Promise<boolean | null> {
		const answer = await runGit(["--git-dir", gitDir, "merge-base", "--is-ancestor", before, after], { network: false, signal: stopping.signal });
		return answer.exitCode === 0 ? true : answer.exitCode === 1 ? false : null;
	}

	/** The environment Git fetches in: SSH that never asks, unless the person set their own SSH command. */
	async function sshEnvironment(gitDir: string): Promise<Record<string, string>> {
		// `git config` answers 1 when the key is not set.
		const sshCommand = await runGit(["--git-dir", gitDir, "config", "--get", "core.sshCommand"], { network: false, signal: stopping.signal });
		return batchSshCommand(environment, sshCommand.exitCode === 0 ? sshCommand.stdout : null);
	}

	/** Whether a fetch of every remote stops before the next one: the app stops, the repository left the list, or background fetching was turned off. */
	function cutOff(entry: Entry, asked: boolean): boolean {
		return stopped() || !current(entry) || (!asked && !entry.asked && !setting?.background);
	}

	/**
	 * Fetch one remote into its remote-tracking refs, and Git's answer, or null
	 * when it has none to fetch into. `reviews` adds the refspec that copies
	 * its reviews into the app's own namespace, never alone: `--prune` then
	 * also drops a copy whose review is gone from the remote. Git runs in the
	 * repository's folder, as a fetch typed in its primary checkout does, so a
	 * remote given as a relative path, such as `../origin.git`, is found.
	 */
	async function fetchRemote(target: WatchTarget, remote: string, env: Record<string, string>, reviews: boolean): Promise<GitRun | null> {
		const gitDir = target.commonDir;
		const configured = await read(["--git-dir", gitDir, "config", "--get-all", `remote.${remote}.fetch`]);
		const refspecs = remoteTrackingRefspecs((configured ?? "").split("\n"));
		if (refspecs.length === 0) return null;
		const review = reviews ? reviewRefspec(remote) : null;
		return runGit([
			"--git-dir", gitDir, "-c", "credential.interactive=false", "fetch",
			"--prune", "--no-prune-tags", "--no-tags", "--no-write-fetch-head", "--recurse-submodules=no", "--no-auto-gc", "--refmap=",
			"--", remote, ...refspecs, ...(review === null ? [] : [review]),
		], { network: true, signal: stopping.signal, env, cwd: target.path });
	}

	/**
	 * Ask a remote with no cached default branch for it, and keep the answer,
	 * or forget the last one when the pointer is there or the remote names no
	 * default. Answers whether what is kept changed. The pointer is read as the
	 * listing reads it, after the fetch: a prune can leave it pointing at
	 * nothing, which the listing takes for none.
	 */
	async function askDefault(entry: Entry, remote: string, env: Record<string, string>): Promise<boolean> {
		const { path, commonDir } = entry.target;
		const cached = await read(["--git-dir", commonDir, "for-each-ref", `--format=${REMOTE_HEADS_FORMAT}`, REMOTE_HEADS_PATTERN]);
		if (cached === null) return false;
		let head: string | null = null;
		if (!parseRemoteHeads(cached).has(remote)) {
			const answer = await runGit(["--git-dir", commonDir, "-c", "credential.interactive=false", "ls-remote", "--symref", "--", remote, "HEAD"],
				{ network: true, signal: stopping.signal, env, cwd: path, limitMilliseconds: ASK_DEFAULT_MILLISECONDS });
			if (answer.exitCode !== 0) return false;
			head = parseSymrefHead(answer.stdout, remote);
		}
		if ((entry.defaults.get(remote) ?? null) === head) return false;
		if (head === null) entry.defaults.delete(remote);
		else entry.defaults.set(remote, head);
		return true;
	}

	/** The review remote whose reviews a fetch copies now: only while background fetching is on, and only when Timber's choice can be told. */
	async function reviewRemoteNow(entry: Entry): Promise<string | null> {
		if (!setting?.background) return null;
		try {
			return await reviewRemote(entry.target);
		} catch {
			return null;
		}
	}

	/** The app's copies of a remote's reviews, as one text to compare before and after a fetch, or null without one. */
	async function reviewCopies(gitDir: string, remote: string | null): Promise<string | null> {
		if (remote === null) return null;
		const [, fetched] = reviewRefPatterns(remote);
		return fetched === undefined ? null : read(["--git-dir", gitDir, "for-each-ref", `--format=${REVIEW_REF_FORMAT}`, fetched]);
	}

	/**
	 * One fetch of every tracked remote of a repository, and what came of it.
	 * `asked` is true when the person asked for it: a background fetch stops
	 * before the next remote once background fetching is turned off, unless
	 * the person asked for it meanwhile. `cutShort` says that a remote was
	 * left out that way, or because the repository left the list. `ran`
	 * counts the remotes Git was asked to fetch.
	 */
	async function fetchAll(entry: Entry, asked: boolean): Promise<{ failure: FetchFailure | null; cutShort: boolean; ran: number }> {
		const gitDir = entry.target.commonDir;
		const unreadable = (): FetchFailure => ({ kind: "failed", message: `Git could not read the repository at ${entry.target.path}.`, at: now() });
		const listed = await read(["--git-dir", gitDir, "for-each-ref", `--format=${BRANCH_UPSTREAM_FORMAT}`, "refs/heads"]);
		const before = listed === null ? null : await remoteRefs(gitDir);
		if (listed === null || before === null) return { failure: unreadable(), cutShort: false, ran: 0 };
		const branches = parseTrackedBranches(listed);
		const env = await sshEnvironment(gitDir);
		const reviewsFrom = await reviewRemoteNow(entry);
		const reviewsBefore = await reviewCopies(gitDir, reviewsFrom);

		let failure: FetchFailure | null = null;
		let cutShort = false;
		let ran = 0;
		let answered = false;
		for (const remote of trackedRemotes(branches)) {
			// The repository left the list, or background fetching was turned off, while an earlier remote was fetched.
			if (cutOff(entry, asked)) {
				cutShort = true;
				break;
			}
			const answer = await fetchRemote(entry.target, remote, env, remote === reviewsFrom);
			if (answer === null) continue;
			ran++;
			if (answer.exitCode !== 0) failure ??= readFetchFailure(answer.stderr, now());
			else if (!cutOff(entry, asked) && await askDefault(entry, remote, env)) answered = true;
		}
		// A new answer can change what a row offers, and a moved review copy may bring a round nobody saw.
		const after = await afterFetch(entry, branches, before, async () => answered || reviewsFrom !== null && await reviewCopies(gitDir, reviewsFrom) !== reviewsBefore);
		if (after === "unreadable") return { failure: failure ?? unreadable(), cutShort, ran };
		// A repository that left the list meanwhile keeps no marks and reports nothing.
		if (after === "left") return { failure, cutShort: true, ran };
		return { failure, cutShort, ran };
	}

	/**
	 * After a fetch: mark rewritten upstreams and report the repository changed
	 * when a remote-tracking ref or a mark changed. `before` is every
	 * remote-tracking ref from before the fetch.
	 */
	async function afterFetch(entry: Entry, branches: readonly TrackedBranch[], before: Map<string, string>, otherwiseChanged: () => Promise<boolean> = async () => false): Promise<"done" | "unreadable" | "left"> {
		const after = await remoteRefs(entry.target.commonDir);
		if (after === null) return "unreadable";
		if (!current(entry)) return "left";
		const marked = await noteRewrites(entry, branches, before, after);
		const changed = before.size !== after.size || [...after].some(([ref, object]) => before.get(ref) !== object);
		// What else changed, such as a review copy that moved, has the repository read again, as for a moved branch.
		if ((changed || marked || await otherwiseChanged()) && current(entry)) onChanged(entry.target.path);
		return "done";
	}

	/** One task of a sync action, in the repository's single turn: after every fetch and sync action of it that runs, never beside one. */
	async function inSingleTurn<Result>(entry: Entry, task: () => Promise<Result>): Promise<Result> {
		for (let busy = entry.single ?? entry.running; busy !== null; busy = entry.single ?? entry.running) await busy.catch(() => {});
		const job = (async (): Promise<Result> => {
			await draining.get(entry.target.path)?.catch(() => {});
			const release = await slot();
			try {
				return await task();
			} finally {
				release();
			}
		})();
		const single = job.finally(() => {
			if (entry.single === single) entry.single = null;
		});
		entry.single = single;
		return job;
	}

	/** One fetch for a sync action, with the person's own arguments, in its turn (see `fetchWith`). */
	function fetchSingle(entry: Entry, args: readonly string[], cwd: string): Promise<GitRun> {
		return inSingleTurn(entry, async (): Promise<GitRun> => {
			const gitDir = entry.target.commonDir;
			const listed = await read(["--git-dir", gitDir, "for-each-ref", `--format=${BRANCH_UPSTREAM_FORMAT}`, "refs/heads"]);
			const before = listed === null ? null : await remoteRefs(gitDir);
			const env = await sshEnvironment(gitDir);
			const answer = await runGit(args, { network: true, signal: stopping.signal, env, cwd });
			if (listed !== null && before !== null) await afterFetch(entry, parseTrackedBranches(listed), before);
			// A failure shows on the repository's header as any fetch's does, until a fetch works. One that worked
			// fetched a single remote, so it neither counts as a fetch of all of them nor clears an earlier failure.
			if (answer.exitCode !== 0 && !stopped() && current(entry)) {
				entry.failure = readFetchFailure(answer.stderr, now());
				tell(entry);
			}
			return answer;
		});
	}

	/**
	 * Mark each branch whose upstream was rewritten, and forget marks that are
	 * no longer true: the branch is gone, tracks another upstream, or its
	 * upstream is gone. Answers whether any mark changed.
	 */
	async function noteRewrites(entry: Entry, branches: readonly TrackedBranch[], before: Map<string, string>, after: Map<string, string>): Promise<boolean> {
		const rewritten = new Map<string, boolean | null>();
		for (const { upstream } of branches) {
			const previous = before.get(upstream);
			const next = after.get(upstream);
			if (previous === undefined || next === undefined || previous === next || rewritten.has(upstream)) continue;
			rewritten.set(upstream, await fastForward(entry.target.commonDir, previous, next) === false);
		}
		// The repository may have left the list while Git answered.
		if (!current(entry)) return false;
		const at = now();
		return changeMarks(entry.target.path, marked => {
			let changed = false;
			for (const [branch, mark] of Object.entries(marked)) {
				const tracked = branches.find(candidate => candidate.branch === branch);
				if (tracked && tracked.upstream === mark.upstream && after.has(mark.upstream)) continue;
				delete marked[branch];
				changed = true;
			}
			for (const { branch, object: branchObject, upstream, upstreamName } of branches) {
				if (rewritten.get(upstream) !== true) continue;
				marked[branch] = { upstream, upstreamName, object: after.get(upstream)!, branchObject, at };
				changed = true;
			}
			return changed;
		});
	}

	/**
	 * The answer for a fetch that does not run after all, or null when it runs:
	 * while it waited its turn, the repository may have left the list, or
	 * background fetching been turned off.
	 */
	function waitedOutResult(entry: Entry): FetchResult | null {
		if (!current(entry)) return { outcome: "not-listed", message: `${entry.target.path} is no longer in this app's list. Nothing was fetched.` };
		if (!entry.asked && !setting?.background) return { outcome: "not-listed", message: "Background fetching was turned off. Nothing was fetched." };
		return null;
	}

	/**
	 * After a fetch of every remote, its turn given back: record what came of
	 * it, tell the window, plan the next background fetch, and answer.
	 */
	function finish(entry: Entry, failure: FetchFailure | null, cutShort: boolean, ran: number): FetchResult {
		if (cutShort && failure === null) {
			// Not every remote was fetched, so it does not count as a fetch that worked; the last one stands.
			entry.running = null;
			entry.asked = false;
			tell(entry);
			if (current(entry)) plan(entry, waitAfter(entry));
			return { outcome: "not-listed", message: "Fetching stopped before every remote was fetched, because background fetching was turned off or the repository left the list." };
		}
		// No remote to fetch: nothing reached the network, so it is not a fetch that worked, and an old failure no longer applies.
		const nothing = failure === null && ran === 0;
		entry.failure = failure;
		if (nothing) {
			entry.failures = 0;
		} else if (failure === null) {
			entry.failures = 0;
			entry.lastFetched = now();
		} else {
			entry.failures++;
		}
		entry.running = null;
		entry.asked = false;
		tell(entry);
		if (current(entry)) plan(entry, waitAfter(entry));
		const fetch = statusOf(entry);
		if (nothing) return { outcome: "nothing-to-fetch", fetch };
		return failure === null ? { outcome: "fetched", fetch } : { outcome: "failed", fetch };
	}

	/** Start a fetch, or join the one that runs. `asked` is true for Fetch now, false for a background fetch. */
	function run(entry: Entry, asked: boolean): Promise<FetchResult> {
		if (asked) entry.asked = true;
		if (entry.running) return entry.running;
		cancel(entry);
		entry.due = false;
		const running = (async (): Promise<FetchResult> => {
			// The same repository, removed and added again while its fetch ran: one fetch at a time all the same.
			await draining.get(entry.target.path)?.catch(() => {});
			// A fetch for a sync action goes first when it started first.
			while (entry.single !== null) await entry.single.catch(() => {});
			const release = await slot();
			const waitedOut = waitedOutResult(entry);
			if (waitedOut !== null) {
				release();
				entry.running = null;
				entry.asked = false;
				tell(entry);
				return waitedOut;
			}
			const asked = entry.asked;
			entry.asked = false;
			let failure: FetchFailure | null;
			let cutShort = false;
			let ran = 0;
			try {
				({ failure, cutShort, ran } = await fetchAll(entry, asked));
			} catch (error) {
				failure = { kind: "failed", message: messageOf(error), at: now() };
			} finally {
				release();
			}
			return finish(entry, failure, cutShort, ran);
		})();
		entry.running = running;
		tell(entry);
		return running;
	}

	/** Plan the first background fetch of every repository that has none planned, a little apart. */
	function planAll(): void {
		let first = 0;
		for (const entry of entries.values()) {
			if (entry.running !== null || entry.cancelTimer !== null) continue;
			if (entry.lastFetched === null && entry.failure === null) {
				plan(entry, firstFetchMilliseconds + staggerMilliseconds * first++);
			} else {
				const ended = Math.max(entry.lastFetched ?? 0, entry.failure?.at ?? 0);
				plan(entry, ended + waitAfter(entry) - now());
			}
		}
	}

	return {
		sync(targets) {
			const wanted = new Map(targets.map(target => [target.path, target]));
			for (const entry of [...entries.values()]) {
				const target = wanted.get(entry.target.path);
				if (target && target.commonDir === entry.target.commonDir) continue;
				drop(entry);
			}
			for (const target of wanted.values()) {
				if (entries.has(target.path)) continue;
				entries.set(target.path, { target, running: null, failures: 0, lastFetched: null, failure: null, cancelTimer: null, due: false, asked: false, single: null, defaults: new Map() });
			}
			planAll();
		},

		configure(next) {
			const before = setting;
			setting = { ...next };
			if (stopped()) return;
			if (!next.background) {
				for (const entry of entries.values()) {
					cancel(entry);
					entry.due = false;
				}
				return;
			}
			// A new interval counts from the end of the last fetch.
			if (before?.background && before.intervalMinutes !== next.intervalMinutes) {
				for (const entry of entries.values()) cancel(entry);
			}
			planAll();
		},

		setVisible(next) {
			if (visible === next) return;
			visible = next;
			if (!visible || stopped()) return;
			for (const entry of entries.values()) {
				if (entry.due && setting?.background) void run(entry, false);
			}
		},

		async fetchNow(path) {
			const entry = entries.get(path);
			if (!entry || stopped()) return { outcome: "not-listed", message: `${path} is not a repository in this app's list. Nothing was fetched.` };
			return run(entry, true);
		},

		async fetchWith(path, args, cwd) {
			const entry = entries.get(path);
			if (!entry || stopped()) return null;
			return fetchSingle(entry, args, cwd);
		},

		async whileNotFetching(path, task) {
			const entry = entries.get(path);
			if (!entry || stopped()) return null;
			return inSingleTurn(entry, task);
		},

		statuses: () => [...entries.values()].map(statusOf),

		askedDefaults: path => new Map(entries.get(path)?.defaults),

		marks: path => structuredClone(marks[path] ?? {}),

		allMarks: () => structuredClone(marks),

		acknowledge(path, branch, at) {
			return changeMarks(path, marked => {
				if (marked[branch]?.at !== at) return false;
				delete marked[branch];
				return true;
			});
		},

		forget(path, stale) {
			return changeMarks(path, marked => {
				let changed = false;
				for (const { branch, at } of stale) {
					if (marked[branch]?.at !== at) continue;
					delete marked[branch];
					changed = true;
				}
				return changed;
			});
		},

		remove(path) {
			const entry = entries.get(path);
			if (entry) drop(entry);
			changeMarks(path, marked => {
				const had = Object.keys(marked).length > 0;
				for (const branch of Object.keys(marked)) delete marked[branch];
				return had;
			});
		},

		stop() {
			stopping.abort();
			for (const entry of entries.values()) cancel(entry);
			for (const resolve of waiting.splice(0)) resolve();
		},
	};
}
