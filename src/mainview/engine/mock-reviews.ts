import type { Engine } from "../../shared/engine";
import type { Repository, TimberStatus } from "../../shared/model";
import type { PullRequestState } from "../../shared/pull-requests";
import { type ReviewAuthorshipFailure, readReviewDelete, readReviewList } from "../../shared/timber-reviews";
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
const DIAGNOSTICS: Record<ReviewAuthorshipFailure, string> = {
	offline: "GitHub could not be reached; check connectivity and try again.",
	"sign-in-needed": "GitHub needs a sign-in: run gh auth login, or set GH_TOKEN.",
	"not-github": "The review remote is not on github.com.",
	failed: "GitHub answered with an error.",
};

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
function deleteDiagnostic(ending: MockReviewDeleteEnding, branch: string): string | null {
	const words: Partial<Record<MockReviewDeleteEnding, string>> = {
		"not-author": "Only the pull request's author can delete its review.",
		"no-pull-request": `No pull request from ${branch} was found, so its author is unknown.`,
		offline: DIAGNOSTICS.offline,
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
	const pullRequestOf = (entry: MockRemoteReview) => entry.pullRequest === null ? null : { ...entry.pullRequest, url: `https://github.com/example/timber/pull/${entry.pullRequest.number}` };

	/** How Timber would end a deletion of this review: only its pull request's author may delete it. */
	const endingFor = (entry: MockRemoteReview | undefined): MockReviewDeleteEnding => {
		if (entry === undefined) return "absent";
		if (entry.pullRequest === null) return "no-pull-request";
		return entry.viewerIsAuthor ? "deleted" : "not-author";
	};

	const deleteRecord = (repository: string, branch: string): { text: string; exitCode: number } => {
		const reviews = reviewsOf(repository);
		const entry = reviews.find(candidate => candidate.branch === branch);
		const ending = endings.get(branch) ?? endingFor(entry);
		endings.delete(branch);
		const refused = REFUSALS.has(ending);
		const outcome = refused ? "refused" : ending;
		const diagnostic = deleteDiagnostic(ending, branch);
		if (outcome === "deleted") {
			chosen.set(repository, reviews.filter(candidate => candidate.branch !== branch));
			deleted.push(branch);
		}
		const record = {
			schemaVersion: 1, branch, remote: REMOTE, ref: ref(branch), outcome, reason: refused ? ending : null,
			pullRequest: entry ? pullRequestOf(entry) : null,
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
				pullRequests: failure === null ? { outcome: "read", reason: null, diagnostic: null } : { outcome: "failed", reason: failure, diagnostic: DIAGNOSTICS[failure] },
				reviews: [...reviewsOf(repository)].sort((one, other) => one.branch < other.branch ? -1 : 1).map(entry => ({
					branch: entry.branch, ref: ref(entry.branch), commit: "1".repeat(40), rounds: entry.rounds,
					pullRequest: failure === null ? pullRequestOf(entry) : null,
					viewerIsAuthor: failure === null ? entry.viewerIsAuthor : null,
				})),
			};
			return readReviewList(`${JSON.stringify(record)}\n`, "", 0);
		},
		async deleteReview({ repository, branch }) {
			const refused = refusal(repository);
			if (refused !== null) return { ok: false, message: refused };
			const printed = deleteRecord(repository, branch);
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
