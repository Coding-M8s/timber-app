import { describeExit, displayText, failureText, type Fields, isFields, openWorktreeRecord } from "./timber-record";

/**
 * Reading who can review a worktree's pull request from `timber
 * __app-reviewers`, version 1 of Timber's reviewers record (Timber 0.3.0,
 * docs/ide-contract.md in the Timber repository). Pure: the main process
 * runs Timber and hands the output here (see src/bun/reviewers.ts).
 *
 * Timber reads GitHub or Bitbucket with its own login, so the app never
 * holds a token and never signs in. It never writes a file, fetches, or
 * changes a ref, and never requests a reviewer: that is `timber pr
 * --reviewer`.
 */
export const APP_REVIEWERS_ARGUMENTS = ["__app-reviewers", "--"] as const;
export const APP_REVIEWERS_COMMAND = "timber __app-reviewers";
export const SUPPORTED_APP_REVIEWERS_SCHEMA_VERSION = 1;

/** Where the worktree's pull request opens, as Timber picks it: the remote of its saved base. */
export type ReviewersHost = "github" | "bitbucket";

/** One person or team who can be asked for a review. Text from the host is made safe to show and is never trusted markup. */
export interface ReviewerCandidate {
	/** Always `user` on Bitbucket. */
	kind: "user" | "team";
	/** Exactly what `timber pr --reviewer` takes: a GitHub login or `org/team-slug`, or a Bitbucket account ID. */
	id: string;
	/** The id on GitHub; on Bitbucket the display name, which is not unique and may hold spaces. */
	name: string;
	/** GitHub: owns a file the branch changes, so GitHub asks them anyway. Always false on Bitbucket. */
	codeOwner: boolean;
	/** Bitbucket: an effective default reviewer. Always false on GitHub. */
	defaultReviewer: boolean;
}

/** Which list Timber could not read whole. `account` means the signed-in user is unknown and may be listed. */
export type ReviewerListName = "collaborators" | "teams" | "code-owners" | "members" | "default-reviewers" | "account";

/** Why a list is incomplete. `forbidden` covers a login or token without the needed access; `no-base` is for code owners without a saved base. */
export type IncompleteReason = "offline" | "sign-in-needed" | "not-found" | "forbidden" | "no-base" | "failed";

/** A list Timber could not read, or not whole. What it read of it is still listed. */
export interface IncompleteReviewerList {
	list: ReviewerListName;
	reason: IncompleteReason;
	/** Timber's terminal-safe text, made safe to show. Not a stable code. */
	diagnostic: string;
}

/** Which worktree to read the reviewers of: a repository in the app's list, by its primary checkout, and the worktree's Git-registered path. */
export interface ReviewersRequest {
	repository: string;
	worktree: string;
}

/** What Timber answered for one worktree, or why there is no answer. */
export type ReviewersLookup =
	/** Marked ones first (code owners, default reviewers), then by name, as Timber orders them. */
	| { ok: true; outcome: "found"; host: ReviewersHost; reviewers: ReviewerCandidate[]; incomplete: IncompleteReviewerList[] }
	/** `not-supported`: the remote is on neither github.com nor bitbucket.org, or none is selected. Timber contacted nothing. */
	| { ok: true; outcome: "failed"; reason: "not-supported" | "failed"; diagnostic: string }
	/** Timber could not be run, or its answer could not be read. */
	| { ok: false; message: string };

const HOSTS: readonly ReviewersHost[] = ["github", "bitbucket"];
const KINDS: readonly ReviewerCandidate["kind"][] = ["user", "team"];
const LISTS: readonly ReviewerListName[] = ["collaborators", "teams", "code-owners", "members", "default-reviewers", "account"];
const INCOMPLETE_REASONS: readonly IncompleteReason[] = ["offline", "sign-in-needed", "not-found", "forbidden", "no-base", "failed"];
const FAILED_REASONS: readonly ("not-supported" | "failed")[] = ["not-supported", "failed"];

/** Timber lists at most 1,000 entries for each of a host's lists, and at most three lists on GitHub. */
const ENTRY_LIMIT = 3_000;
const DIAGNOSTIC_LIMIT = 300;
const NAME_LIMIT = 100;
/** The longest `org/team` Timber takes: 100 characters, a slash, and 100 more. A Bitbucket account ID is shorter. */
const ID_LIMIT = 201;

const oneOf = <Value extends string>(values: readonly Value[], value: unknown): value is Value => typeof value === "string" && (values as readonly string[]).includes(value);

const failed = (message: string): ReviewersLookup => ({ ok: false, message });
const unreadable = (detail: string) => failed(`${APP_REVIEWERS_COMMAND} did not answer with a record this app can read: ${detail}.`);

/** An id is passed to `timber pr --reviewer` as one argument, so it must be one word of printable text. */
function isId(value: unknown): value is string {
	return typeof value === "string" && value.length > 0 && value.length <= ID_LIMIT && /^[^\s\p{C}]+$/u.test(value);
}

/** Null when the value is not one candidate. Fields this app does not use are ignored. */
function readCandidate(value: unknown): ReviewerCandidate | null {
	if (!isFields(value)) return null;
	const { kind, id, name, codeOwner, defaultReviewer } = value;
	if (!oneOf(KINDS, kind) || !isId(id) || typeof name !== "string" || typeof codeOwner !== "boolean" || typeof defaultReviewer !== "boolean") return null;
	const shown = displayText(name.trim(), NAME_LIMIT);
	return { kind, id, name: shown === "" ? id : shown, codeOwner, defaultReviewer };
}

function readIncomplete(value: unknown): IncompleteReviewerList | null {
	if (!isFields(value)) return null;
	const { list, reason, diagnostic } = value;
	if (!oneOf(LISTS, list) || !oneOf(INCOMPLETE_REASONS, reason) || typeof diagnostic !== "string") return null;
	return { list, reason, diagnostic: failureText(diagnostic, DIAGNOSTIC_LIMIT) };
}

/** Every entry read, or null when one is not readable or there are more than `limit`. */
export function readEach<Entry>(value: unknown, read: (entry: unknown) => Entry | null, limit: number): Entry[] | null {
	if (!Array.isArray(value) || value.length > limit) return null;
	const entries: Entry[] = [];
	for (const entry of value) {
		const one = read(entry);
		if (one === null) return null;
		entries.push(one);
	}
	return entries;
}

/**
 * Read what one run of `timber __app-reviewers -- <worktree>` printed.
 * `exitCode` is the exit code of that process, or null when it did not exit
 * by itself. `worktree` is the path that was asked about.
 *
 * Timber exits with 0 for found, even when lists are incomplete, and with 1
 * for failed, printing its record either way. An answer is accepted only
 * when it is one version 1 record whose outcome, fields, and exit code
 * agree, and which is about the worktree that was asked about. Anything else
 * is a failure with a message for the person, never a guess.
 */
export function readReviewersRecord(stdout: string, stderr: string, exitCode: number | null, worktree: string): ReviewersLookup {
	// The worktree is null only when nothing matched, which is a failure. Otherwise it must be the one asked about.
	const opened = openWorktreeRecord(stdout, stderr, exitCode, APP_REVIEWERS_COMMAND, SUPPORTED_APP_REVIEWERS_SCHEMA_VERSION, worktree);
	// Timber 0.2.0 has no such command: it prints nothing and says so on standard error.
	if (!opened.ok) return "message" in opened ? failed(opened.message) : unreadable(opened.detail);
	const { record } = opened;

	const { outcome } = record;
	if (outcome === "found") return readFound(record, exitCode);
	if (outcome === "failed") return readFailed(record, exitCode);
	return unreadable("its outcome is not one this app knows");
}

function readFound(record: Fields, exitCode: number | null): ReviewersLookup {
	const { worktree, pullRequestRepository, reason, diagnostic } = record;
	if (exitCode !== 0) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	if (worktree === null || reason !== null || diagnostic !== null) return unreadable("its fields do not match its outcome");
	if (!isFields(pullRequestRepository) || !oneOf(HOSTS, pullRequestRepository.host)) return unreadable("it does not say which host the pull request opens on");
	const reviewers = readEach(record.reviewers, readCandidate, ENTRY_LIMIT);
	if (reviewers === null) return unreadable("its reviewers are not a list this app can read");
	const incomplete = readEach(record.incomplete, readIncomplete, LISTS.length);
	if (incomplete === null) return unreadable("its incomplete lists are not ones this app can read");
	return { ok: true, outcome: "found", host: pullRequestRepository.host, reviewers, incomplete };
}

function readFailed(record: Fields, exitCode: number | null): ReviewersLookup {
	const { reviewers, reason, diagnostic } = record;
	if (exitCode !== 1) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	if (!Array.isArray(reviewers) || reviewers.length > 0 || !oneOf(FAILED_REASONS, reason) || typeof diagnostic !== "string") return unreadable("its fields do not match its outcome");
	return { ok: true, outcome: "failed", reason, diagnostic: failureText(diagnostic, DIAGNOSTIC_LIMIT) };
}
