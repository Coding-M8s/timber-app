import type { PullRequestState } from "./pull-requests";
import { type Fields, describeExit, displayText, failureText, isFields, openRecord } from "./timber-record";
import { describeTimberCommand } from "./timber-result";

/**
 * Listing the reviews on a repository's review remote, and deleting one of
 * them, with `timber review list --json` and `timber review delete --json`
 * from Timber 0.5.0 (docs/cli-contract.md in the Timber repository, "Delete
 * a merged author's review (#289)"). Pure: the main process runs Timber (see
 * src/bun/reviews.ts).
 *
 * Deleting a review removes every reviewer's decisions, for everyone. Timber
 * deletes only for the pull request's author and refuses anyone else; the
 * app offers it only for reviews whose `viewerIsAuthor` is true.
 */

export const REVIEW_LIST_ARGUMENTS = ["review", "list", "--json"] as const;
export const REVIEW_LIST_COMMAND = describeTimberCommand(REVIEW_LIST_ARGUMENTS);
const SCHEMA_VERSION = 1;

/** How much of a diagnostic is passed on. */
const DIAGNOSTIC_LIMIT = 300;
/** The most reviews read from one list. A longer list is not one Timber would print for a person. */
const REVIEW_LIMIT = 2000;

/** Everything after `timber` to delete one branch's review. `--yes` skips Timber's own question: the app asks first. */
export function reviewDeleteArguments(branch: string): string[] {
	return ["review", "delete", "--branch", branch, "--yes", "--json"];
}

/** The delete command as it is shown before it runs. */
export const describeReviewDelete = (branch: string) => describeTimberCommand(reviewDeleteArguments(branch));

/** Which repository's reviews to list, by the primary checkout the app lists it by. */
export interface ReviewListRequest {
	repository: string;
}

/** Which review to delete: the branch's, on the repository's review remote. */
export interface ReviewDeleteRequest {
	repository: string;
	/** The branch exactly as `review list` printed it (`RemoteReview.name`). */
	branch: string;
}

/** The pull request Timber read for a review's branch. */
export interface ReviewPullRequest {
	number: number;
	url: string;
	state: PullRequestState;
	/** The host login that opened it, made safe to show, or null when the account is gone. */
	author: string | null;
}

/** One review on the review remote. */
export interface RemoteReview {
	/** Made safe to show. Not used to run anything: `name` is. */
	branch: string;
	/** The branch exactly as Timber printed it, for `--branch`. */
	name: string;
	ref: string;
	rounds: number;
	pullRequest: ReviewPullRequest | null;
	/** Null when pull requests could not be read; false without a pull request. Only true lets the app offer to delete it. */
	viewerIsAuthor: boolean | null;
}

/** Why the pull requests could not be read, so no review's author is known. */
export type ReviewAuthorshipFailure = "offline" | "sign-in-needed" | "not-github" | "failed";

export type ReviewList =
	| {
		ok: true;
		/** The review remote. */
		remote: string;
		/** Null when the pull requests were read; otherwise why not, with Timber's words. */
		authorship: { reason: ReviewAuthorshipFailure; diagnostic: string } | null;
		reviews: RemoteReview[];
	}
	| { ok: false; message: string };

export type ReviewDeleteOutcome = "deleted" | "absent" | "cancelled" | "refused" | "failed";

export type ReviewDeleteResult =
	| {
		ok: true;
		outcome: ReviewDeleteOutcome;
		branch: string;
		remote: string;
		ref: string;
		/** Why Timber refused, as its contract names it; null unless refused. */
		reason: string | null;
		/** Timber's words when it refused or failed, or when a local review ref could not be deleted. Null otherwise. */
		diagnostic: string | null;
	}
	| { ok: false; message: string };

const STATES: readonly PullRequestState[] = ["open", "draft", "merged", "closed"];
const AUTHORSHIP_REASONS: readonly ReviewAuthorshipFailure[] = ["offline", "sign-in-needed", "not-github", "failed"];
const DELETE_OUTCOMES: readonly ReviewDeleteOutcome[] = ["deleted", "absent", "cancelled", "refused", "failed"];
const DELETE_REASONS = ["not-author", "no-pull-request", "offline", "sign-in-needed", "not-github", "failed", "confirmation-needed"] as const;

const oneOf = <Value extends string>(values: readonly Value[], value: unknown): value is Value => typeof value === "string" && (values as readonly string[]).includes(value);
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

function readLink(value: unknown): string | null {
	if (typeof value !== "string") return null;
	try {
		return new URL(value).protocol === "https:" ? value : null;
	} catch {
		return null;
	}
}

const isCount = (value: unknown, least: number): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= least;

/** Null when the value is not a pull request as the record gives it. */
function readReviewPullRequest(value: unknown): ReviewPullRequest | null {
	if (!isFields(value) || !isCount(value.number, 1) || !oneOf(STATES, value.state)) return null;
	const url = readLink(value.url);
	const { author } = value;
	if (url === null || (author !== null && typeof author !== "string")) return null;
	return { number: value.number, url, state: value.state, author: author === null ? null : displayText(author.trim()) };
}

/** A review's pull request: null for none, or undefined when it is not one. */
const reviewPullRequestOf = (value: unknown): ReviewPullRequest | null | undefined => value === null ? null : readReviewPullRequest(value) ?? undefined;

/** Whether a review's author agrees with the list: with the pull requests unread, nothing is known of any; read, each says yes or no. */
const authorAgrees = (viewerIsAuthor: unknown, pullRequest: ReviewPullRequest | null, authorshipRead: boolean): viewerIsAuthor is boolean | null =>
	authorshipRead ? typeof viewerIsAuthor === "boolean" : viewerIsAuthor === null && pullRequest === null;

/** Null when the value is not one review, or its fields do not agree with each other. */
function readReview(value: unknown, authorshipRead: boolean): RemoteReview | null {
	if (!isFields(value)) return null;
	const { branch, ref, rounds, viewerIsAuthor } = value;
	if (!isText(branch) || ref !== `refs/timber/reviews/${branch}` || !isCount(rounds, 0)) return null;
	const pullRequest = reviewPullRequestOf(value.pullRequest);
	if (pullRequest === undefined || !authorAgrees(viewerIsAuthor, pullRequest, authorshipRead)) return null;
	return { branch: displayText(branch), name: branch, ref, rounds, pullRequest, viewerIsAuthor };
}

/** The `pullRequests` part of a list: null when read, the failure otherwise, or undefined when it cannot be read. */
function readAuthorship(value: unknown): { reason: ReviewAuthorshipFailure; diagnostic: string } | null | undefined {
	if (!isFields(value)) return undefined;
	if (value.outcome === "read") return value.reason === null ? null : undefined;
	if (value.outcome !== "failed" || !oneOf(AUTHORSHIP_REASONS, value.reason)) return undefined;
	const diagnostic = typeof value.diagnostic === "string" ? failureText(value.diagnostic, DIAGNOSTIC_LIMIT) : "Timber did not say why.";
	return { reason: value.reason, diagnostic };
}

/**
 * Read what one run of `timber review list --json` printed. Timber prints
 * its record and exits with 0, also when pull requests could not be read. A
 * review remote it could not read exits with 1 and says why on standard
 * error. The list is used only as a whole.
 */
export function readReviewList(stdout: string, stderr: string, exitCode: number | null): ReviewList {
	const unreadable = (detail: string): ReviewList => ({ ok: false, message: `${REVIEW_LIST_COMMAND} did not answer with a list this app can read: ${detail}.` });
	const opened = openRecord(stdout, stderr, exitCode, REVIEW_LIST_COMMAND, SCHEMA_VERSION);
	if (!opened.ok) return "message" in opened ? { ok: false, message: opened.message } : unreadable(opened.detail);
	const { record } = opened;
	if (exitCode !== 0) return unreadable(`it ${describeExit(exitCode)} with a list`);
	if (!isText(record.remote)) return unreadable("it does not name the review remote");
	const authorship = readAuthorship(record.pullRequests);
	if (authorship === undefined) return unreadable("it does not say whether pull requests were read");
	if (!Array.isArray(record.reviews) || record.reviews.length > REVIEW_LIMIT) return unreadable("it has no list of reviews");
	const reviews: RemoteReview[] = [];
	for (const [index, value] of record.reviews.entries()) {
		const review = readReview(value, authorship === null);
		if (review === null) return unreadable(`review ${index + 1} of ${record.reviews.length} is not one this app can read`);
		reviews.push(review);
	}
	return { ok: true, remote: displayText(record.remote), authorship, reviews };
}

/** Whether a delete record's outcome agrees with how Timber exited and with its reason. */
function deleteAgrees(record: Fields, outcome: ReviewDeleteOutcome, exitCode: number | null): boolean {
	const refused = outcome === "refused";
	if (refused ? !oneOf(DELETE_REASONS, record.reason) : record.reason !== null) return false;
	// A local review ref that could not be deleted also exits with 1.
	const retained = Array.isArray(record.retainedRefs) && record.retainedRefs.length > 0;
	const expected = refused || outcome === "failed" || retained ? 1 : 0;
	return exitCode === expected;
}

/** The words for a delete record: Timber's diagnostic, or what it says of the local refs it could not delete. */
function deleteDiagnostic(record: Fields): string | null {
	if (typeof record.diagnostic === "string" && record.diagnostic.trim() !== "") return failureText(record.diagnostic, DIAGNOSTIC_LIMIT);
	const retained = Array.isArray(record.retainedRefs) ? record.retainedRefs.filter(isFields) : [];
	const first = retained[0];
	if (first === undefined || typeof first.ref !== "string") return null;
	const why = typeof first.diagnostic === "string" ? `: ${first.diagnostic}` : "";
	return displayText(`The review was deleted on the remote, but the local review ref ${first.ref} could not be deleted${why}`, DIAGNOSTIC_LIMIT);
}

/**
 * Read what one run of `timber review delete --json` printed for `branch`.
 * Timber exits with 0 for deleted, absent and cancelled, and with 1 for
 * refused, failed, or a local review ref it could not delete.
 */
export function readReviewDelete(stdout: string, stderr: string, exitCode: number | null, branch: string): ReviewDeleteResult {
	const command = describeReviewDelete(branch);
	const unreadable = (detail: string): ReviewDeleteResult => ({ ok: false, message: `${command} did not answer with a record this app can read: ${detail}.` });
	const opened = openRecord(stdout, stderr, exitCode, command, SCHEMA_VERSION);
	if (!opened.ok) return "message" in opened ? { ok: false, message: opened.message } : unreadable(opened.detail);
	const { record } = opened;
	if (record.branch !== branch) return unreadable("it is for another branch");
	if (typeof record.remote !== "string" || typeof record.ref !== "string" || !oneOf(DELETE_OUTCOMES, record.outcome)) return unreadable("it does not say what became of the review");
	if (!deleteAgrees(record, record.outcome, exitCode)) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	return {
		ok: true, outcome: record.outcome, branch: displayText(branch), remote: displayText(record.remote), ref: displayText(record.ref),
		reason: record.outcome === "refused" ? record.reason as string : null,
		diagnostic: deleteDiagnostic(record),
	};
}
