import { describeExit, displayText, failureText, type Fields, isFields, openRecord } from "./timber-record";

/**
 * Reading each worktree's pull request from `timber __app-pr`, version 1 of
 * Timber's pull request record (docs/ide-contract.md in the Timber
 * repository). Pure: the main process runs Timber and hands the output here
 * (see src/bun/pull-requests.ts).
 *
 * Timber reads GitHub or Bitbucket Cloud, whichever holds the repository's
 * remote, with its own login, so the app never holds a token. Reviewers come
 * from Timber 0.1.3, the first release with the command, and the host from
 * Timber 0.1.4, the first that reads Bitbucket.
 */
export const APP_PR_ARGUMENTS = ["__app-pr"] as const;
export const APP_PR_COMMAND = `timber ${APP_PR_ARGUMENTS.join(" ")}`;
export const SUPPORTED_APP_PR_SCHEMA_VERSION = 1;

export type PullRequestState = "open" | "draft" | "merged" | "closed";
/**
 * Where the pull requests are read from, after the repository's remote: a
 * github.com or a bitbucket.org repository. Not the issue tracker.
 */
export type PullRequestHost = "github" | "bitbucket";
/**
 * The combined state of the checks on the head commit: GitHub's, or worked
 * out by Timber from Bitbucket's build statuses. `none` means none were
 * reported, and is always so for a merged or closed Bitbucket pull request.
 */
export type ChecksSummary = "passing" | "failing" | "pending" | "none";
/** How one check run, commit status, or Bitbucket build status ended, or that it has not yet. */
export type CheckRunStatus = "passing" | "failing" | "pending" | "skipped";
/**
 * GitHub's review decision, where `none` means the repository asks for no
 * review decision on it. On Bitbucket, which has none, Timber works it out
 * from the reviewers: `review-required` means someone was asked and no one
 * approved or asked for changes, and `none` means there are no reviewers.
 */
export type ReviewDecision = "approved" | "changes-requested" | "review-required" | "none";
/**
 * Whether an open or draft pull request merges into its base branch without
 * conflicts, as the host says: `unknown` while it cannot say yet, as GitHub
 * does for a while after a push to either branch.
 */
export type PullRequestMergeable = "mergeable" | "conflicting" | "unknown";
/** A person, a team (which can only be requested), or a bot such as Copilot. */
export type ReviewerKind = "user" | "team" | "bot";
/**
 * Where one reviewer stands. `requested`: asked, and no review since. Otherwise
 * their latest review, except that a later comment never hides an approval or
 * a request for changes.
 */
export type ReviewerState = "requested" | "approved" | "changes-requested" | "commented" | "dismissed";
/**
 * Why Timber could not look pull requests up. One lookup answers for the
 * whole repository, so a failure applies to every branch in it.
 * - `offline`: the host could not be reached, or did not answer in time.
 * - `sign-in-needed`: no usable login for the host, or the host refused it.
 * - `not-github`: the repository's remote is on neither github.com nor
 *   bitbucket.org, or there is none.
 * - `failed`: anything else, such as denied access or a rate limit.
 */
export type PullRequestFailureReason = "offline" | "sign-in-needed" | "not-github" | "failed";

/** One check run or commit status on the pull request's head commit. */
export interface CheckRun {
	/** Text from the host, made safe to show. */
	name: string;
	status: CheckRunStatus;
	/** An `https` link to the run, or null when there is none to follow. */
	url: string | null;
}

/** One reviewer of a pull request. */
export interface Reviewer {
	kind: ReviewerKind;
	/** A GitHub login, `org/team-slug` for a team, or a Bitbucket display name, which is not unique. Text from the host, made safe to show. */
	name: string;
	state: ReviewerState;
	/** An `https` link to the profile or team, or null when there is none to follow. */
	url: string | null;
}

/** One pull request, as much of it as the interface shows. */
export interface PullRequest {
	number: number;
	/** An `https` link to the pull request on the host. */
	url: string;
	/** Text from the host, made safe to show. Never trusted markup. */
	title: string;
	state: PullRequestState;
	/** The branch it merges into, by its name on the host. Made safe to show. */
	baseBranch: string;
	checks: {
		summary: ChecksSummary;
		/** How many check runs and commit statuses Timber listed, by status. Timber lists at most 100. */
		passing: number;
		failing: number;
		pending: number;
		/** Each one, in Timber's order. */
		runs: CheckRun[];
	};
	review: ReviewDecision;
	/** Requested reviewers first, then people who reviewed, each once, in Timber's order. */
	reviewers: Reviewer[];
	/** False when some reviewers could not be read: GitHub did not let Timber's login see them, or Bitbucket left some out; the ones it could read are listed. */
	reviewersComplete: boolean;
	/** The body as written, made safe to show as plain text: line breaks and tabs kept, other control characters replaced. Never trusted markup. May be empty. */
	description: string;
	/**
	 * Whether the signed-in login opened it: on GitHub, GitHub's
	 * `viewerDidAuthor`; on Bitbucket, Timber compares the signed-in account
	 * with the author's (Coding-M8s/timber#321), which gives false when the
	 * author's account is gone. Null when it is not known: when Timber cannot
	 * read the Bitbucket account (a token without the read:user:bitbucket
	 * scope, or no answer). Only `true` lets the app offer
	 * to delete the branch's review (issue 688).
	 */
	viewerIsAuthor: boolean | null;
	/**
	 * Whether it merges into `baseBranch` without conflicts
	 * (Coding-M8s/timber#336). Absent when it is not said: for a merged or
	 * closed pull request, and for any
	 * value this app does not know, so an absent one is never read as either.
	 */
	mergeable?: PullRequestMergeable;
	/**
	 * The head commit the host holds, on Bitbucket often its first 12
	 * characters (issue 1246). Absent when Timber did not say one.
	 */
	headCommit?: string;
}

/** What Timber found for one worktree, named by its Git-registered path, as in `timber ls --json`. */
export type PullRequestEntry =
	| { path: string; branch: string | null; outcome: "found"; pullRequest: PullRequest }
	/** No pull request was found. Always the answer for a detached HEAD. */
	| { path: string; branch: string | null; outcome: "none" }
	| { path: string; branch: string; outcome: "failed"; reason: PullRequestFailureReason; diagnostic: string };

/** Every worktree's pull request in Timber's order, or the reason there is no answer. Never part of one. */
export type PullRequestList =
	/**
	 * `host` is where they were read from. Absent when Timber did not say,
	 * as when the remote is on neither host, and then the words are
	 * GitHub's, as before Bitbucket.
	 */
	| { ok: true; host?: PullRequestHost; worktrees: PullRequestEntry[] }
	| { ok: false; message: string };

const STATES: readonly PullRequestState[] = ["open", "draft", "merged", "closed"];
const SUMMARIES: readonly ChecksSummary[] = ["passing", "failing", "pending", "none"];
const RUN_STATUSES: readonly CheckRunStatus[] = ["passing", "failing", "pending", "skipped"];
const REVIEWS: readonly ReviewDecision[] = ["approved", "changes-requested", "review-required", "none"];
const REVIEWER_KINDS: readonly ReviewerKind[] = ["user", "team", "bot"];
const REVIEWER_STATES: readonly ReviewerState[] = ["requested", "approved", "changes-requested", "commented", "dismissed"];
const REASONS: readonly PullRequestFailureReason[] = ["offline", "sign-in-needed", "not-github", "failed"];
const HOSTS: readonly PullRequestHost[] = ["github", "bitbucket"];
const MERGEABLES: readonly PullRequestMergeable[] = ["mergeable", "conflicting", "unknown"];

/** How much of a diagnostic is passed on. */
const DIAGNOSTIC_LIMIT = 300;
/** How much of a description is passed on, in characters. GitHub allows 65536. */
const DESCRIPTION_LIMIT = 20000;

const oneOf = <Value extends string>(values: readonly Value[], value: unknown): value is Value => typeof value === "string" && (values as readonly string[]).includes(value);

const failed = (message: string): PullRequestList => ({ ok: false, message });
const unreadable = (detail: string) => failed(`${APP_PR_COMMAND} did not answer with a record this app can read: ${detail}.`);

function readLink(value: unknown): string | null {
	if (typeof value !== "string") return null;
	try {
		const url = new URL(value);
		return url.protocol === "https:" ? value : null;
	} catch {
		return null;
	}
}

/**
 * A description as plain text that keeps its lines: Windows line endings
 * become one break, and every control character other than a line break or
 * a tab is replaced, as in any other text from the host. Pure.
 */
export function descriptionText(value: string, limit = DESCRIPTION_LIMIT): string {
	const clean = value
		.replace(/\r\n?/g, "\n")
		.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/g, "\uFFFD")
		.trim();
	const characters = Array.from(clean);
	return characters.length > limit ? `${characters.slice(0, limit - 1).join("")}\u2026` : clean;
}

function readChecks(value: unknown): PullRequest["checks"] | null {
	if (!isFields(value) || !oneOf(SUMMARIES, value.summary) || !Array.isArray(value.runs)) return null;
	const counts = { passing: 0, failing: 0, pending: 0, skipped: 0 };
	const runs: CheckRun[] = [];
	for (const run of value.runs) {
		if (!isFields(run) || typeof run.name !== "string" || !oneOf(RUN_STATUSES, run.status)) return null;
		if (run.url !== null && typeof run.url !== "string") return null;
		counts[run.status] += 1;
		// A link that is not https, which a commit status may set to anything, is not offered.
		runs.push({ name: displayText(run.name.trim()), status: run.status, url: readLink(run.url) });
	}
	return { summary: value.summary, passing: counts.passing, failing: counts.failing, pending: counts.pending, runs };
}

/** Null when the value is not a list of reviewers. */
function readReviewers(value: unknown): Reviewer[] | null {
	if (!Array.isArray(value)) return null;
	const reviewers: Reviewer[] = [];
	for (const reviewer of value) {
		if (!isFields(reviewer) || typeof reviewer.name !== "string" || !oneOf(REVIEWER_KINDS, reviewer.kind) || !oneOf(REVIEWER_STATES, reviewer.state)) return null;
		if (reviewer.url !== null && typeof reviewer.url !== "string") return null;
		reviewers.push({ kind: reviewer.kind, name: displayText(reviewer.name.trim()), state: reviewer.state, url: readLink(reviewer.url) });
	}
	return reviewers;
}

/** Whether the signed-in login opened it. Absent from a Timber before 0.5.0. Anything but a boolean is not known, never a yes. */
const readViewerIsAuthor = (value: unknown): boolean | null => typeof value === "boolean" ? value : null;

/** Whether it conflicts with its base, as a field to spread: none when Timber did not say, or said null or something unknown, which never makes the entry unreadable. */
const readMergeable = (value: unknown): Pick<PullRequest, "mergeable"> => oneOf(MERGEABLES, value) ? { mergeable: value } : {};

/** The head commit as a field to spread: only one that reads as a commit, and never a reason to refuse the entry. */
const readHeadCommit = (value: unknown): Pick<PullRequest, "headCommit"> => typeof value === "string" && /^[0-9a-f]{7,64}$/i.test(value) ? { headCommit: value.toLowerCase() } : {};

/** Null when the value is not one pull request. Fields this app does not use are ignored. */
function readPullRequest(value: unknown): PullRequest | null {
	if (!isFields(value)) return null;
	const { number, title, state, baseBranch, review, reviewersComplete, description } = value;
	if (typeof number !== "number" || !Number.isSafeInteger(number) || number < 1) return null;
	const url = readLink(value.url);
	if (url === null || typeof title !== "string" || typeof baseBranch !== "string" || typeof description !== "string") return null;
	if (!oneOf(STATES, state) || !oneOf(REVIEWS, review) || typeof reviewersComplete !== "boolean") return null;
	const checks = readChecks(value.checks);
	const reviewers = readReviewers(value.reviewers);
	if (checks === null || reviewers === null) return null;
	return { number, url, title: displayText(title.trim()), state, baseBranch: displayText(baseBranch), checks, review, reviewers, reviewersComplete, description: descriptionText(description), viewerIsAuthor: readViewerIsAuthor(value.viewerIsAuthor), ...readMergeable(value.mergeable), ...readHeadCommit(value.headCommit) };
}

/** Null when the value is not one entry, or its fields do not agree with its outcome. */
function readEntry(value: unknown): PullRequestEntry | null {
	if (!isFields(value)) return null;
	const { path, branch, outcome } = value;
	if (typeof path !== "string" || path === "" || (branch !== null && typeof branch !== "string")) return null;
	if (outcome === "found") return readFoundEntry(value, path, branch);
	if (outcome === "none") return readNoneEntry(value, path, branch);
	if (outcome === "failed") return readFailedEntry(value, path, branch);
	return null;
}

/** A found entry's pull request, or null when its fields do not agree with the outcome. */
function readFoundEntry(value: Fields, path: string, branch: string | null): PullRequestEntry | null {
	if (value.reason !== null || value.diagnostic !== null) return null;
	const pullRequest = readPullRequest(value.pullRequest);
	return pullRequest === null ? null : { path, branch, outcome: "found", pullRequest };
}

/** An entry with no pull request, or null when its fields do not agree with the outcome. */
function readNoneEntry(value: Fields, path: string, branch: string | null): PullRequestEntry | null {
	return value.pullRequest === null && value.reason === null && value.diagnostic === null ? { path, branch, outcome: "none" } : null;
}

/** A failed entry's reason and diagnostic, or null when its fields do not agree with the outcome. */
function readFailedEntry(value: Fields, path: string, branch: string | null): PullRequestEntry | null {
	// A detached HEAD has no branch to look up, so it is never a failure.
	if (branch === null || value.pullRequest !== null || !oneOf(REASONS, value.reason) || typeof value.diagnostic !== "string") return null;
	return { path, branch, outcome: "failed", reason: value.reason, diagnostic: failureText(value.diagnostic, DIAGNOSTIC_LIMIT) };
}

/**
 * Read what one run of `timber __app-pr` printed. `exitCode` is the exit code
 * of that process, or null when it did not exit by itself.
 *
 * Timber prints its record whether it exits with 0 or with 1, and 1 means
 * that the repository could not be read or a lookup failed. An answer is
 * accepted only as a whole: one version 1 record, with every entry readable.
 * A repository Timber could not read, an exit code other than 0 or 1, or a
 * record that cannot be read is a failure with a message for the person,
 * never a shorter or empty answer.
 */
export function readPullRequestList(stdout: string, stderr: string, exitCode: number | null): PullRequestList {
	// An older Timber without the command prints nothing and says so on standard error.
	const opened = openRecord(stdout, stderr, exitCode, APP_PR_COMMAND, SUPPORTED_APP_PR_SCHEMA_VERSION);
	if (!opened.ok) return "message" in opened ? failed(opened.message) : unreadable(opened.detail);
	const { record } = opened;
	if (typeof record.diagnostic === "string" && record.diagnostic.trim() !== "") {
		return failed(`${APP_PR_COMMAND} could not read the repository: ${displayText(record.diagnostic.trim(), DIAGNOSTIC_LIMIT)}`);
	}
	if (record.diagnostic !== null) return unreadable("its diagnostic is not text");
	if (!Array.isArray(record.worktrees)) return unreadable("it has no list of worktrees");

	// Missing from a Timber before 0.1.4, and null when the remote is on neither host.
	const repository = readRepositoryHost(record.pullRequestRepository);
	if ("failure" in repository) return repository.failure;
	const { host } = repository;

	const entries = readEntries(record.worktrees);
	if ("failure" in entries) return entries.failure;
	const { worktrees } = entries;
	// Timber exits with 1 exactly when a lookup failed, so an answer that says otherwise is not trusted.
	const anyFailed = worktrees.some(entry => entry.outcome === "failed");
	if (anyFailed !== (exitCode === 1)) return unreadable(`it ${describeExit(exitCode)}, which does not match its entries`);
	return host === undefined ? { ok: true, worktrees } : { ok: true, host, worktrees };
}

/** The host of the record's pull request repository, undefined when it names none, or why the answer is not trusted. */
function readRepositoryHost(repository: unknown): { host: PullRequestHost | undefined } | { failure: PullRequestList } {
	if (repository === undefined || repository === null) return { host: undefined };
	if (!isFields(repository)) return { failure: unreadable("its pull request repository is not one") };
	// A host this app does not know would be named as GitHub, so the answer is not trusted.
	if (!oneOf(HOSTS, repository.host)) return { failure: unreadable("its pull request repository is on a host this app does not know") };
	return { host: repository.host };
}

/** Every worktree's entry, or why the list is not used: it is used only as a whole. */
function readEntries(values: unknown[]): { worktrees: PullRequestEntry[] } | { failure: PullRequestList } {
	const worktrees: PullRequestEntry[] = [];
	for (const [index, value] of values.entries()) {
		const entry = readEntry(value);
		if (entry === null) return { failure: unreadable(`worktree ${index + 1} of ${values.length} is not an entry this app can read`) };
		worktrees.push(entry);
	}
	return { worktrees };
}

/** The entry for one worktree, by its Git-registered path, or null when the answer has none for it. */
export function pullRequestOf(list: PullRequestList | undefined, path: string): PullRequestEntry | null {
	if (!list?.ok) return null;
	return list.worktrees.find(entry => entry.path === path) ?? null;
}

/**
 * Whether the pull request list already says the worktree has no open pull
 * request, so there is nothing to read. Not known, or failed, is not a no:
 * Timber is asked then, and says itself.
 */
export function knownWithoutPullRequest(list: PullRequestList | undefined, worktree: { path: string }): boolean {
	const entry = pullRequestOf(list, worktree.path);
	if (entry === null) return false;
	if (entry.outcome === "none") return true;
	return entry.outcome === "found" && entry.pullRequest.state !== "open" && entry.pullRequest.state !== "draft";
}

/** The failed answer that says `message`, for a read the app did not hear back about too. */
export { failed as pullRequestListFailed };

/** The pull request of each worktree that has one, by the worktree's path. */
export const foundPullRequests = (list: Extract<PullRequestList, { ok: true }>) =>
	new Map(list.worktrees.flatMap(entry => entry.outcome === "found" ? [[entry.path, entry.pullRequest] as const] : []));
