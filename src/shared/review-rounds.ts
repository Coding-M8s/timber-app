import type { Repository, ReviewRound, Worktree } from "./model";
import { cleanLine } from "./safe-text";

/**
 * Which branches have a review round the person has not seen yet (issue 731).
 * Pure, so it can be tested without Git: the main process reads the refs
 * (see src/bun/review-rounds.ts) and the fetcher fetches them (see
 * src/bun/fetcher.ts).
 *
 * Timber keeps a branch's review on `refs/timber/reviews/<branch>` and its own
 * fetched copy on `refs/timber/review-remotes/<remote>/<branch>`, which it
 * reads to tell that a review was deleted on the remote. The app never writes
 * either. Its background fetch copies the review remote's reviews into a
 * namespace of its own, `refs/timber/app-reviews/<remote>/`, which Timber
 * never reads, so a round pushed by someone else is seen before the Review
 * tab syncs. A ref's commit holds `rounds/<n>/review.json` for each round.
 */

/** Where Timber keeps the local review of each branch. */
export const LOCAL_REVIEWS = "refs/timber/reviews/";
/** Where the app's background fetch keeps the review remote's reviews, one folder per remote. */
export const FETCHED_REVIEWS = "refs/timber/app-reviews/";

/** A remote name that is safe as one part of a ref and as a refspec: no slash, no leading dot or dash, nothing Git refuses in a ref. */
const SAFE_REMOTE = /^(?!\.)(?!-)[A-Za-z0-9._-]{1,100}$/;

function safeRemote(remote: string): boolean {
	return SAFE_REMOTE.test(remote) && !remote.endsWith(".lock") && !remote.includes("..") && !remote.endsWith(".");
}

/**
 * The refspec that copies a remote's reviews into the app's own namespace,
 * forced, since a review deleted and published again starts over. It never
 * names `refs/timber/reviews/*` or Timber's fetched copies as a destination,
 * so the person's decisions not yet pushed are never moved. Null for a remote
 * whose name cannot be one part of a ref.
 */
export function reviewRefspec(remote: string): string | null {
	return safeRemote(remote) ? `+${LOCAL_REVIEWS}*:${FETCHED_REVIEWS}${remote}/*` : null;
}

/**
 * The review remote, as Timber chooses it: the configured `remote`, else
 * `origin`, else the only remote. Null when none fits, or when the configured
 * one is not a remote of the repository.
 */
export function reviewRemoteOf(configured: string | null, remotes: readonly string[]): string | null {
	if (configured !== null) return remotes.includes(configured) ? configured : null;
	if (remotes.includes("origin")) return "origin";
	return remotes.length === 1 ? remotes[0]! : null;
}

/** How Git is asked for the review refs and their commits: the full name and the object, with a NUL between. */
export const REVIEW_REF_FORMAT = "%(refname)%00%(objectname)";

/**
 * The patterns `git for-each-ref` is given for a repository's review refs:
 * the local reviews, and the review remote's fetched ones when it is known.
 */
export function reviewRefPatterns(remote: string | null): string[] {
	return remote !== null && safeRemote(remote) ? [LOCAL_REVIEWS, `${FETCHED_REVIEWS}${remote}/`] : [LOCAL_REVIEWS];
}

/**
 * Parse `git for-each-ref --format=<REVIEW_REF_FORMAT>` over
 * `reviewRefPatterns(remote)` into the commits that hold each branch's
 * review: the local one and the fetched one, each once. A ref of another
 * remote, and a line that does not fit, is left out.
 */
export function parseReviewRefs(output: string, remote: string | null): Map<string, string[]> {
	const fetched = remote !== null && safeRemote(remote) ? `${FETCHED_REVIEWS}${remote}/` : null;
	const commits = new Map<string, string[]>();
	for (const line of output.split("\n")) {
		const [ref, object, ...rest] = line.split("\0");
		if (ref === undefined || object === undefined || rest.length > 0 || !/^[0-9a-f]{40,64}$/.test(object)) continue;
		const branch = reviewBranch(ref, fetched);
		if (branch === null) continue;
		const known = commits.get(branch) ?? [];
		if (!known.includes(object)) commits.set(branch, [...known, object]);
	}
	return commits;
}

/** The branch a review ref is of: a local review, or one under `fetched`, the review remote's copies. Null for any other ref. */
function reviewBranch(ref: string, fetched: string | null): string | null {
	const prefix = ref.startsWith(LOCAL_REVIEWS) ? LOCAL_REVIEWS : fetched !== null && ref.startsWith(fetched) ? fetched : null;
	return prefix === null || ref.length === prefix.length ? null : ref.slice(prefix.length);
}

/** A round's folder name as Timber writes it: 1 to 999,999, with no leading zero. */
const ROUND = /^[1-9][0-9]{0,5}$/;

/**
 * The latest round in `git ls-tree --name-only <commit> rounds/`, whose
 * names are `rounds/<n>`, or null when there is none.
 */
export function latestRound(output: string): number | null {
	let latest: number | null = null;
	for (const line of output.split("\n")) {
		const name = line.startsWith("rounds/") ? line.slice("rounds/".length) : "";
		if (!ROUND.test(name)) continue;
		const round = Number(name);
		if (latest === null || round > latest) latest = round;
	}
	return latest;
}

/** The longest `ranBy` kept for a tooltip. */
const BY_LIMIT = 80;

/**
 * Who ran a round, from its review.json, as one safe line, or null when the
 * document cannot be read or does not say. It is someone else's text.
 */
export function roundAuthor(document: string): string | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(document);
	} catch {
		return null;
	}
	const ranBy = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>).ranBy : undefined;
	if (typeof ranBy !== "string") return null;
	const line = cleanLine(ranBy.replace(/\s+/g, " ").trim());
	if (line === "") return null;
	const characters = Array.from(line);
	return characters.length > BY_LIMIT ? `${characters.slice(0, BY_LIMIT - 1).join("")}…` : line;
}

/** The last round the person saw of each branch's review, by repository (its primary checkout), then by branch. */
export type SeenReviews = Record<string, Record<string, number>>;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Read saved seen rounds. A convenience: an entry that cannot be read is left out, and the rest is kept. */
export function readSeenReviews(value: unknown): SeenReviews {
	const seen: SeenReviews = {};
	if (!isRecord(value)) return seen;
	for (const [repository, branches] of Object.entries(value)) {
		if (repository === "" || repository === "__proto__" || !isRecord(branches)) continue;
		const kept: Record<string, number> = {};
		for (const [branch, round] of Object.entries(branches)) {
			if (branch !== "" && branch !== "__proto__" && typeof round === "number" && Number.isSafeInteger(round) && round >= 1) kept[branch] = round;
		}
		if (Object.keys(kept).length > 0) seen[repository] = kept;
	}
	return seen;
}

/** What says that the person saw a round of a branch's review: its Review tab showed it. */
export interface ReviewSeen {
	/** The path of the repository's primary checkout. */
	repository: string;
	branch: string;
	round: number;
}

/** The sentence of a new round: its tooltip and its part of the row's description. */
export function describeNewReview(review: ReviewRound): string {
	return review.by === null ? `New review round ${review.round}` : `New review round ${review.round} by ${review.by}`;
}

/**
 * A repository as read, with `newReview` on each worktree whose branch's
 * latest round is newer than the last one seen, and the seen rounds of that
 * repository as they should be kept. An entry goes when its branch's
 * worktree has no review any more, so a review published again marks its
 * row from round 1. A round older than the one seen is not marked and keeps
 * the entry: a listing read just before a sync brought a newer round must
 * not undo the person having seen it. A worktree whose review could not be
 * read (`review` undefined) keeps its entry and shows no mark, and so do
 * branches with no worktree.
 */
export function withNewReviews(repository: Repository, seen: Readonly<Record<string, number>> | undefined): { repository: Repository; seen: Record<string, number> } {
	const kept: Record<string, number> = { ...seen };
	if (repository.failure !== null) return { repository, seen: kept };
	const worktrees = repository.worktrees.map((worktree): Worktree => {
		const { branch, review } = worktree;
		if (branch === null || review === undefined) return worktree;
		const last = Object.hasOwn(kept, branch) ? kept[branch] : undefined;
		if (review === null) {
			delete kept[branch];
			return worktree;
		}
		return last === undefined || review.round > last ? { ...worktree, newReview: review } : worktree;
	});
	return { repository: { ...repository, worktrees }, seen: kept };
}
