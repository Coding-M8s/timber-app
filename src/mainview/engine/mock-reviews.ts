import type { Engine } from "../../shared/engine";
import type { Repository, TimberStatus } from "../../shared/model";
import type { PullRequestHost, PullRequestState } from "../../shared/pull-requests";
import { type ReviewAuthorshipFailure, readReviewDelete, readReviewList } from "../../shared/timber-reviews";
import { samplePullRequestHosts } from "./mock-pull-requests";
import { timberNotReady } from "./mock-timber-ready";

/** The part of the engine about the reviews on the review remote. */
export type ReviewCapabilities = Pick<Engine, "listReviews" | "deleteReview">;

/** One review on the pretend review remote, as `timber review list --json` prints it. */
export interface MockRemoteReview {
	branch: string;
	rounds: number;
	pullRequest: { number: number; state: PullRequestState; author: string | null } | null;
	viewerIsAuthor: boolean;
}

/** How a deletion ends: as Timber's contract says, or refused for a reason it names. */
export type MockReviewDeleteEnding = "deleted" | "absent" | "failed" | "not-author" | "no-pull-request" | "offline";

export interface ReviewControls {
	/** Decide the reviews on one repository's review remote, by primary checkout, or null for the sample. */
	setRemoteReviews(repository: string, reviews: readonly MockRemoteReview[] | null): void;
	/** Make the pull request lookup of `review list` fail for a reason, or null to read them again. */
	setReviewAuthorship(repository: string, failure: ReviewAuthorshipFailure | null): void;
	/** Make `review list` fail as when the review remote cannot be read. */
	setReviewRemoteUnreadable(repository: string, unreadable: boolean): void;
	/** How the next deletion of `branch` ends instead of Timber's own answer, or null for that. */
	setReviewDeleteEnding(branch: string, ending: MockReviewDeleteEnding | null): void;
	/** The branches whose review was deleted, in order. */
	deletedReviews(): readonly string[];
}

const REMOTE = "origin";
const NEITHER_HOST = `The review remote ${JSON.stringify(REMOTE)} is on neither github.com nor bitbucket.org, so who opened the pull request cannot be read.`;

/** What Timber says of a pull request lookup that failed, by the host the review remote is on. On Bitbucket, `failed` is a token without the account scope, in Timber's exact words. */
const DIAGNOSTICS: Record<PullRequestHost, Record<ReviewAuthorshipFailure, string>> = {
	github: {
		offline: "GitHub could not be reached; check connectivity and try again.",
		"sign-in-needed": "GitHub needs a sign-in: run gh auth login, or set GH_TOKEN.",
		"not-github": NEITHER_HOST,
		failed: "GitHub answered with an error.",
	},
	bitbucket: {
		offline: "Bitbucket did not answer in time; check connectivity and try again.",
		"sign-in-needed": "No usable Bitbucket login. Run timber setup to save an Atlassian email and Bitbucket API token, or set BITBUCKET_EMAIL and BITBUCKET_API_TOKEN.",
		"not-github": NEITHER_HOST,
		failed: "Who opened the pull request cannot be checked: The Bitbucket API token cannot read your account; give it the read:user:bitbucket scope.",
	},
};

/** The host a sample repository's pull requests are on: Bitbucket for those the samples say, GitHub for any other. */
const hostOf = (repository: string): PullRequestHost => samplePullRequestHosts[repository] ?? "github";

/** A pull request's link on its host. */
const pullRequestLink = (host: PullRequestHost, number: number): string => host === "bitbucket"
	? `https://bitbucket.org/example/timber/pull-requests/${number}`
	: `https://github.com/example/timber/pull/${number}`;

const review = (branch: string, rounds: number, number: number | null, state: PullRequestState, mine: boolean): MockRemoteReview => ({
	branch, rounds, viewerIsAuthor: number !== null && mine,
	pullRequest: number === null ? null : { number, state, author: mine ? "you" : "alice" },
});

/** The reviews on every sample repository's review remote: yours merged and open, someone else's, and one with no pull request. */
const SAMPLE: readonly MockRemoteReview[] = [
	review("feat/github-issue-lookup", 2, 42, "open", true),
	review("fix/merged-login", 3, 38, "merged", true),
	review("feat/alice-search", 1, 40, "open", false),
	review("spike/no-pull-request", 1, null, "open", false),
];

const ref = (branch: string) => `refs/timber/reviews/${branch}`;

/** The endings Timber reports as refused, with the reason. */
const REFUSALS: ReadonlySet<MockReviewDeleteEnding> = new Set(["not-author", "no-pull-request", "offline"]);

/** What Timber says of a deletion that did not happen, or null for one that did, or found nothing. */
function deleteDiagnostic(ending: MockReviewDeleteEnding, branch: string, host: PullRequestHost): string | null {
	const words: Partial<Record<MockReviewDeleteEnding, string>> = {
		"not-author": "Only the pull request's author can delete its review.",
		"no-pull-request": `No pull request from ${branch} was found, so its author is unknown.`,
		offline: DIAGNOSTICS[host].offline,
		failed: `The remote refused to delete ${ref(branch)}.`,
	};
	return words[ending] ?? null;
}

/**
 * `timber review list` and `timber review delete` acted out: each prints the
 * record Timber would, read by the same parser as the main process. Only
 * the pull request's author may delete, as Timber decides.
 */
export function createMockReviews(listed: (path: string) => Repository | undefined, timber: () => TimberStatus): ReviewCapabilities & ReviewControls {
	const chosen = new Map<string, MockRemoteReview[]>();
	const authorship = new Map<string, ReviewAuthorshipFailure>();
	const unreadable = new Set<string>();
	const endings = new Map<string, MockReviewDeleteEnding>();
	const deleted: string[] = [];
	const reviewsOf = (repository: string): MockRemoteReview[] => {
		if (!chosen.has(repository)) chosen.set(repository, structuredClone([...SAMPLE]));
		return chosen.get(repository)!;
	};
	const refusal = (repository: string): string | null => {
		if (!listed(repository)) return `${repository} is not a repository in the app's list.`;
		const notReady = timberNotReady(timber());
		return notReady === null ? null : `${notReady}.`;
	};
	const pullRequestOf = (repository: string, entry: MockRemoteReview) => entry.pullRequest === null ? null : { ...entry.pullRequest, url: pullRequestLink(hostOf(repository), entry.pullRequest.number) };

	/** How Timber would end a deletion of this review: only its pull request's author may delete it. */
	const endingFor = (entry: MockRemoteReview | undefined): MockReviewDeleteEnding => {
		if (entry === undefined) return "absent";
		if (entry.pullRequest === null) return "no-pull-request";
		return entry.viewerIsAuthor ? "deleted" : "not-author";
	};

	/** Timber refuses a deletion, with the lookup's reason and words, when it cannot read who opened the pull request. */
	const lookupRefusal = (repository: string, branch: string): { text: string; exitCode: number } | null => {
		const failure = authorship.get(repository);
		// Timber reads who opened a pull request only once it found one: a branch without one is refused as having none.
		const entry = reviewsOf(repository).find(candidate => candidate.branch === branch);
		if (failure === undefined || endings.has(branch) || entry?.pullRequest == null) return null;
		const record = {
			schemaVersion: 1, branch, remote: REMOTE, ref: ref(branch), outcome: "refused", reason: failure,
			pullRequest: null, deletedRefs: [], retainedRefs: [], diagnostic: DIAGNOSTICS[hostOf(repository)][failure],
		};
		return { text: `${JSON.stringify(record)}\n`, exitCode: 1 };
	};

	const deleteRecord = (repository: string, branch: string): { text: string; exitCode: number } => {
		const reviews = reviewsOf(repository);
		const entry = reviews.find(candidate => candidate.branch === branch);
		const ending = endings.get(branch) ?? endingFor(entry);
		endings.delete(branch);
		const refused = REFUSALS.has(ending);
		const outcome = refused ? "refused" : ending;
		const diagnostic = deleteDiagnostic(ending, branch, hostOf(repository));
		if (outcome === "deleted") {
			chosen.set(repository, reviews.filter(candidate => candidate.branch !== branch));
			deleted.push(branch);
		}
		const record = {
			schemaVersion: 1, branch, remote: REMOTE, ref: ref(branch), outcome, reason: refused ? ending : null,
			pullRequest: entry ? pullRequestOf(repository, entry) : null,
			deletedRefs: outcome === "deleted" ? [{ ref: ref(branch), commit: "0".repeat(40) }] : [], retainedRefs: [], diagnostic,
		};
		return { text: `${JSON.stringify(record)}\n`, exitCode: refused || outcome === "failed" ? 1 : 0 };
	};

	return {
		async listReviews({ repository }) {
			const refused = refusal(repository);
			if (refused !== null) return { ok: false, message: refused };
			if (unreadable.has(repository)) return readReviewList("", `error: Could not read ${REMOTE}: the remote could not be reached.\n`, 1);
			const failure = authorship.get(repository) ?? null;
			const record = {
				schemaVersion: 1, remote: REMOTE,
				pullRequests: failure === null ? { outcome: "read", reason: null, diagnostic: null } : { outcome: "failed", reason: failure, diagnostic: DIAGNOSTICS[hostOf(repository)][failure] },
				reviews: [...reviewsOf(repository)].sort((one, other) => one.branch < other.branch ? -1 : 1).map(entry => ({
					branch: entry.branch, ref: ref(entry.branch), commit: "1".repeat(40), rounds: entry.rounds,
					pullRequest: failure === null ? pullRequestOf(repository, entry) : null,
					viewerIsAuthor: failure === null ? entry.viewerIsAuthor : null,
				})),
			};
			return readReviewList(`${JSON.stringify(record)}\n`, "", 0);
		},
		async deleteReview({ repository, branch }) {
			const refused = refusal(repository);
			if (refused !== null) return { ok: false, message: refused };
			const printed = lookupRefusal(repository, branch) ?? deleteRecord(repository, branch);
			return readReviewDelete(printed.text, "", printed.exitCode, branch);
		},
		setRemoteReviews(repository, reviews) {
			if (reviews === null) chosen.delete(repository);
			else chosen.set(repository, structuredClone([...reviews]));
		},
		setReviewAuthorship(repository, failure) {
			if (failure === null) authorship.delete(repository);
			else authorship.set(repository, failure);
		},
		setReviewRemoteUnreadable(repository, value) {
			if (value) unreadable.add(repository);
			else unreadable.delete(repository);
		},
		setReviewDeleteEnding(branch, ending) {
			if (ending === null) endings.delete(branch);
			else endings.set(branch, ending);
		},
		deletedReviews: () => [...deleted],
	};
}
