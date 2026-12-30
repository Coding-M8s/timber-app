import { sameCommit } from "./check-return";
import { describePlainCommand } from "./command-line";
import { displayText, isFields } from "./timber-record";

/**
 * "May this pull request be merged" and "merge this exact commit" (issue
 * 1554), from one fresh read of it on GitHub with the person's `gh`. Pure, and
 * about a pull request alone: nothing here knows of a crew, so a landing's
 * pull request can go through the same rules. Whose turn it is, is
 * `inTurnOrder`. The crew's side is ./crew-merge.ts, and the work
 * ./auto-merge-runner.ts.
 */

export type MergeMethod = "merge" | "squash" | "rebase";

/** One pull request as GitHub has it right now. */
export interface MergeFacts {
	url: string;
	number: number;
	state: "open" | "merged" | "closed";
	draft: boolean;
	/** The head commit, whole. */
	head: string;
	baseBranch: string;
	/** Whether its branch is in another repository, as a fork's is. */
	crossRepository: boolean;
	defaultBranch: string;
	/** The default branch's newest commit. */
	defaultTip: string;
	/** How many commits of the default branch the head lacks. */
	behindBy: number;
	/** The default branch does not yet show the merge the app made last. */
	missesLast: boolean;
	/** The person's default merge method for the repository. */
	method: MergeMethod;
	/** The merge commit, once merged. */
	mergeCommit: string | null;
	changesRequested: boolean;
	unresolvedThreads: number;
	/** There are more review threads than one read holds. */
	moreThreads: boolean;
	/** GitHub's `mergeStateStatus`. */
	mergeState: string;
	mergeQueue: boolean;
	/** The head's checks together, or null with none. */
	rollup: string | null;
	/** The names of the checks that passed or were skipped. */
	passed: string[];
	moreChecks: boolean;
}

/** The one read: the pull request by its address. `head` is the commit it is judged for, `last` the app's last merge. */
export const MERGE_QUERY = "query($url: URI!, $head: String!, $last: String!, $withLast: Boolean!) { resource(url: $url) { ... on PullRequest { "
	+ "number url state isDraft headRefOid baseRefName isCrossRepository mergeStateStatus isMergeQueueEnabled mergeCommit { oid } "
	+ "latestOpinionatedReviews(first: 100) { nodes { state } pageInfo { hasNextPage } } "
	+ "reviewThreads(first: 100) { nodes { isResolved } pageInfo { hasNextPage } } "
	+ "commits(last: 1) { nodes { commit { oid statusCheckRollup { state contexts(first: 100) { pageInfo { hasNextPage } "
	+ "nodes { __typename ... on CheckRun { name conclusion } ... on StatusContext { context state } } } } } } } "
	+ "repository { viewerDefaultMergeMethod defaultBranchRef { name target { oid } compare(headRef: $head) { behindBy } "
	+ "last: compare(headRef: $last) @include(if: $withLast) { aheadBy } } } } } }";

export interface MergeReadRequest {
	url: string;
	head: string;
	/** The last merge the app made in the repository, or null. */
	last: string | null;
}

export type MergeRead = { ok: true; facts: MergeFacts } | { ok: false; message: string };

/** Everything after `gh` for the read. */
export const mergeReadArguments = ({ url, head, last }: MergeReadRequest): string[] =>
	["api", "graphql", "-f", `url=${url}`, "-f", `head=${head}`, "-f", `last=${last ?? head}`, "-F", `withLast=${last !== null}`, "-f", `query=${MERGE_QUERY}`];

/** Everything after `gh` to merge exactly the commit that was judged. Never `--admin` or `--auto`, so branch protection is never passed by. */
export const mergeArguments = ({ url, method, head }: Pick<MergeFacts, "url" | "method" | "head">): string[] =>
	["pr", "merge", url, `--${method}`, "--match-head-commit", head];

/** The merge as the card and the log show it. */
export const mergeCommand = (facts: Pick<MergeFacts, "url" | "method" | "head">): string => describePlainCommand(["gh", ...mergeArguments(facts)]);

const METHODS = new Map<unknown, MergeMethod>([["MERGE", "merge"], ["SQUASH", "squash"], ["REBASE", "rebase"]]);
const STATES = new Map<unknown, MergeFacts["state"]>([["OPEN", "open"], ["MERGED", "merged"], ["CLOSED", "closed"]]);
const PASSING: readonly unknown[] = ["SUCCESS", "SKIPPED", "NEUTRAL"];

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields => isFields(value) ? value : {};
const nodes = (value: unknown): Fields[] => {
	const listed = fields(value).nodes;
	return Array.isArray(listed) ? listed.map(fields) : [];
};
const hasMore = (value: unknown) => fields(fields(value).pageInfo).hasNextPage !== false;
const text = (value: unknown) => typeof value === "string" && value !== "" ? value : null;

/** The head commit's checks, or null when the read holds another commit than the head. */
function readChecks(pull: Fields, head: string): Pick<MergeFacts, "rollup" | "passed" | "moreChecks"> | null {
	const [last] = nodes(pull.commits);
	const commit = fields(last?.commit);
	if (commit.oid !== head) return null;
	if (commit.statusCheckRollup === null) return { rollup: null, passed: [], moreChecks: false };
	const { state, contexts } = fields(commit.statusCheckRollup);
	const rollup = text(state);
	if (rollup === null) return null;
	const passed = nodes(contexts).flatMap(each => {
		const [name, ended] = each.__typename === "CheckRun" ? [each.name, each.conclusion] : [each.context, each.state];
		return typeof name === "string" && PASSING.includes(ended) ? [name] : [];
	});
	return { rollup, passed, moreChecks: hasMore(contexts) };
}

/** Where the default branch stands, or null when any of it is missing. */
function readBase(repository: Fields): Pick<MergeFacts, "defaultBranch" | "defaultTip" | "behindBy" | "missesLast" | "method"> | null {
	const ref = fields(repository.defaultBranchRef);
	const defaultBranch = text(ref.name);
	const defaultTip = text(fields(ref.target).oid);
	const behindBy = fields(ref.compare).behindBy;
	const method = METHODS.get(repository.viewerDefaultMergeMethod);
	if (defaultBranch === null || defaultTip === null || typeof behindBy !== "number" || method === undefined) return null;
	return { defaultBranch, defaultTip, behindBy, method, missesLast: ref.last !== undefined && fields(ref.last).aheadBy !== 0 };
}

/** What `gh` answered, or null when anything the rules go by is missing: nothing is ever assumed. */
export function readMergeFacts(reply: unknown): MergeFacts | null {
	const pull = fields(fields(fields(reply).data).resource);
	const { number, isDraft, isCrossRepository, isMergeQueueEnabled } = pull;
	const url = text(pull.url);
	const head = text(pull.headRefOid);
	const baseBranch = text(pull.baseRefName);
	const mergeState = text(pull.mergeStateStatus);
	const state = STATES.get(pull.state);
	if (url === null || head === null || baseBranch === null || mergeState === null || state === undefined || typeof number !== "number") return null;
	if (![isDraft, isCrossRepository, isMergeQueueEnabled].every(flag => typeof flag === "boolean")) return null;
	const base = readBase(fields(pull.repository));
	const checks = readChecks(pull, head);
	if (base === null || checks === null) return null;
	const reviews = nodes(pull.latestOpinionatedReviews);
	const threads = nodes(pull.reviewThreads);
	return {
		url, number, state, head, baseBranch, mergeState, ...base, ...checks,
		draft: isDraft === true, crossRepository: isCrossRepository === true, mergeQueue: isMergeQueueEnabled === true,
		mergeCommit: text(fields(pull.mergeCommit).oid),
		changesRequested: hasMore(pull.latestOpinionatedReviews) || reviews.some(review => review.state === "CHANGES_REQUESTED"),
		unresolvedThreads: threads.filter(thread => thread.isResolved !== true).length,
		moreThreads: hasMore(pull.reviewThreads),
	};
}

/**
 * What to do with a pull request now. `again`: GitHub does not say yet.
 * `wait` with `person` needs them; without, it moves on by itself.
 */
export type MergeVerdict =
	| { kind: "merge" | "rebase" | "conflict" | "merged" | "closed" }
	| { kind: "again"; why: string }
	| { kind: "wait"; why: string; person: boolean };

/** The pull request that was judged ready: its address, and the commit. */
export interface MergeExpected {
	url: string;
	number: number;
	head: string;
}

const person = (why: string): MergeVerdict => ({ kind: "wait", why, person: true });

/** Why the pull request itself bars a merge, whatever its branch and checks say. */
function barredBy(facts: MergeFacts): MergeVerdict | null {
	if (facts.draft) return person("It is a draft.");
	if (facts.crossRepository) return person("Its branch is in another repository.");
	if (facts.baseBranch !== facts.defaultBranch) return person(`It goes into ${displayText(facts.baseBranch, 80)}, not the default branch.`);
	if (facts.changesRequested) return person("Someone requested changes.");
	if (facts.moreThreads) return person("It has too many review threads to read them all.");
	if (facts.unresolvedThreads > 0) return person(facts.unresolvedThreads === 1 ? "1 review thread is unresolved." : `${facts.unresolvedThreads} review threads are unresolved.`);
	return facts.mergeQueue ? person("The repository uses a merge queue.") : null;
}

/** Why its checks bar a merge or a rebase now, or null. */
function barredByChecks({ rollup, moreChecks }: MergeFacts): MergeVerdict | null {
	if (moreChecks) return person("It has too many checks to read them all.");
	return rollup === null || rollup === "SUCCESS" ? null : { kind: "wait", why: "Its checks have not passed.", person: false };
}

const CURRENT: readonly string[] = ["CLEAN", "HAS_HOOKS"];
/** A repository that asks for an up to date branch says `BEHIND`, which a rebase mends. */
const REBASABLE: readonly string[] = [...CURRENT, "BEHIND"];

/** By where its branch stands, once nothing else bars it. */
function byBranch({ behindBy, mergeState }: MergeFacts): MergeVerdict {
	if (behindBy > 0 && REBASABLE.includes(mergeState)) return { kind: "rebase" };
	if (behindBy === 0 && CURRENT.includes(mergeState)) return { kind: "merge" };
	return person(`GitHub does not allow the merge yet (${displayText(mergeState, 40)}), as branch protection or a required review can.`);
}

export function judgeMerge(facts: MergeFacts, expected: MergeExpected): MergeVerdict {
	if (facts.url !== expected.url || facts.number !== expected.number) return person("GitHub answered for another pull request.");
	if (facts.state !== "open") return { kind: facts.state };
	if (!sameCommit(facts.head, expected.head)) return { kind: "wait", why: "A push came after it was ready.", person: false };
	const barred = barredBy(facts);
	if (barred !== null) return barred;
	if (facts.missesLast) return { kind: "again", why: "GitHub does not show the last merge on the default branch yet." };
	if (facts.mergeState === "UNKNOWN") return { kind: "again", why: "GitHub does not say yet whether it can be merged." };
	// Before the checks: GitHub runs none on a pull request with conflicts.
	if (facts.mergeState === "DIRTY") return { kind: "conflict" };
	return barredByChecks(facts) ?? byBranch(facts);
}

/** What says whether a refused merge would be refused again: anything of the pull request that can change the answer. */
export const factsSeen = (facts: MergeFacts): string =>
	JSON.stringify([facts.head, facts.defaultTip, facts.mergeState, facts.rollup, facts.method, facts.draft, facts.changesRequested, facts.unresolvedThreads]);

export interface TurnCandidate {
	/** Since when it has been ready. */
	since: number;
	/** It was brought up to date for its turn, and keeps it until it is merged or needs the person. */
	holds: boolean;
}

/**
 * Whose turn it is, one pull request of a repository at a time: the one that
 * holds the turn, alone, else the longest ready first. The ones after the
 * first are tried only when those before them cannot be merged. A later "land
 * these together" is chosen here.
 */
export function inTurnOrder<Candidate extends TurnCandidate>(candidates: readonly Candidate[]): Candidate[] {
	const holder = candidates.find(candidate => candidate.holds);
	return holder === undefined ? [...candidates].sort((one, other) => one.since - other.since) : [holder];
}
