import { describePlainCommand } from "./command-line";
import type { PullRequestFailureReason, PullRequestHost } from "./pull-requests";
import { FORBIDDEN_IN_TEXT, cleanLine } from "./safe-text";
import { describeExit, failureText, type Fields, isFields, openRecord } from "./timber-record";

/**
 * Reading the review comments on a branch's open pull request from
 * `timber __app-pr comments --branch <branch> --json`, version 1 of
 * Timber's pull request comments record (docs/ide-contract.md in the Timber
 * repository, from Timber 0.5.2). Pure: the main process runs Timber and
 * hands the output here (see src/bun/pull-request-comments.ts).
 *
 * Timber reads GitHub or Bitbucket Cloud with its own login, so the app never
 * holds a token. Every name, path, and body is other people's text: it is
 * made safe here (`isSafeText` holds for every body) and is only ever shown
 * as plain text or quoted, never run or rendered as markup.
 */
export const SUPPORTED_APP_PR_COMMENTS_SCHEMA_VERSION = 1;

/** The arguments for a branch. The branch is one argument of its own, never parsed by a shell. */
export const appPrCommentsArguments = (branch: string): string[] => ["__app-pr", "comments", "--branch", branch, "--json"];

/** The command as the person reads it, for a branch: `timber __app-pr comments --branch feat/login --json`. */
export const appPrCommentsCommand = (branch: string) => describePlainCommand(["timber", ...appPrCommentsArguments(branch)]);

/** Which worktree's comments to read: the primary checkout of a repository in the list, and the full path of one of its worktrees. */
export interface PullRequestCommentsRequest {
	repository: string;
	worktree: string;
}

/** One comment on the pull request, as much of it as the app shows. */
export interface PullRequestComment {
	/** Opaque, unique within the pull request. */
	id: string;
	/** The comment this answers, which may itself be a reply; null for a thread's first comment. */
	replyTo: string | null;
	/** A GitHub login or a Bitbucket display name, made safe to show. Null when the account is gone. */
	author: string | null;
	/** ISO 8601, as the host gave it. */
	createdAt: string;
	updatedAt: string;
	/** The text as the host stores it, made safe to show as plain text (`isSafeText` holds). Empty when deleted. */
	body: string;
	deleted: boolean;
	/** The file it is on, made safe to show. Null for a general comment on the pull request. */
	path: string | null;
	/** The line in the pull request's current diff: the new side (added and context lines). At most one of `newLine` and `oldLine` is set. */
	newLine: number | null;
	/** The line in the pull request's current diff: the old side (removed lines). */
	oldLine: number | null;
	/** Where it was written, for one not placed in the current diff. */
	originalNewLine: number | null;
	originalOldLine: number | null;
	/** The host marks it outdated: the code it was written on has changed. */
	outdated: boolean;
	/** Its thread is resolved; null where the host has no resolution for it. */
	resolved: boolean | null;
}

/** The branch's open pull request, as the comments record names it. */
export interface CommentedPullRequest {
	number: number;
	/** An `https` link to the pull request on the host. */
	url: string;
	state: "open" | "draft";
	/** The pull request's head commit. On Bitbucket often 12 hex characters. Null when the host did not say. */
	headCommit: string | null;
}

/** What Timber answered for one branch, or why there is no answer. */
export type PullRequestComments =
	/** `complete` is false when the host had more comments than Timber reads in one call, so some may be missing. Comments are oldest first. */
	| { ok: true; outcome: "found"; branch: string; host: PullRequestHost; pullRequest: CommentedPullRequest; complete: boolean; comments: PullRequestComment[] }
	/** The branch has no open or draft pull request. A detached HEAD always has none, and Timber is not run for it. */
	| { ok: true; outcome: "none"; branch: string | null }
	| { ok: true; outcome: "failed"; branch: string; reason: PullRequestFailureReason; diagnostic: string }
	/** Timber could not be run, or its answer could not be read. */
	| { ok: false; message: string };

const REASONS: readonly PullRequestFailureReason[] = ["offline", "sign-in-needed", "not-github", "failed"];
const HOSTS: readonly PullRequestHost[] = ["github", "bitbucket"];
const STATES = ["open", "draft"] as const;

/** How much of a diagnostic is passed on. */
const DIAGNOSTIC_LIMIT = 300;
/** How much of a body is passed on, in characters. GitHub allows 65536. */
export const COMMENT_BODY_LIMIT = 20_000;
/** How much of a name or path is passed on. */
const NAME_LIMIT = 200;
const PATH_LIMIT = 1000;

const oneOf = <Value extends string>(values: readonly Value[], value: unknown): value is Value => typeof value === "string" && (values as readonly string[]).includes(value);

const FORBIDDEN_IN_TEXT_ALL = new RegExp(FORBIDDEN_IN_TEXT.source, "gu");

/**
 * Other people's text as it is shown and quoted: Windows line endings become
 * one break, every character `isSafeText` refuses becomes U+FFFD so it is
 * seen to be there and can never act, and it is cut at `limit` characters.
 * Pure. The answer always passes `isSafeText`.
 */
export function commentText(value: string, limit = COMMENT_BODY_LIMIT): string {
	const clean = value.toWellFormed().replace(/\r\n?/g, "\n").replace(FORBIDDEN_IN_TEXT_ALL, "�").trim();
	const characters = Array.from(clean);
	return characters.length > limit ? `${characters.slice(0, limit - 1).join("")}…` : clean;
}

const failed = (message: string): PullRequestComments => ({ ok: false, message });
const unreadable = (branch: string, detail: string) => failed(`${appPrCommentsCommand(branch)} did not answer with a record this app can read: ${detail}.`);

function readLink(value: unknown): string | null {
	if (typeof value !== "string") return null;
	try {
		return new URL(value).protocol === "https:" ? value : null;
	} catch {
		return null;
	}
}

/** A line number of the record: a whole number from 1, or null. Undefined when it is neither, so the record is not trusted. */
function readLine(value: unknown): number | null | undefined {
	if (value === null) return null;
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : undefined;
}

const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === "string";

/** Who wrote a comment, what it answers, and where, made safe to show; null when one of them is not text or null. */
function readCommentPlace(value: Fields): Pick<PullRequestComment, "replyTo" | "author" | "path"> | null {
	const { replyTo, author, path } = value;
	if (!isTextOrNull(replyTo) || !isTextOrNull(author) || !isTextOrNull(path)) return null;
	return {
		replyTo,
		author: author === null || author.trim() === "" ? null : cleanLine(author.trim()).slice(0, NAME_LIMIT),
		path: path === null || path === "" ? null : cleanLine(path).slice(0, PATH_LIMIT),
	};
}

/** A comment's flags, or null when one is not a flag. */
function readCommentFlags(value: Fields): Pick<PullRequestComment, "deleted" | "outdated" | "resolved"> | null {
	const { deleted, outdated, resolved } = value;
	if (typeof deleted !== "boolean" || typeof outdated !== "boolean" || (resolved !== null && typeof resolved !== "boolean")) return null;
	return { deleted, outdated, resolved };
}

/** A comment's line numbers, or null when one is not a whole number from 1 or null, or both of the current pair are set, which would place it twice. */
function readCommentLines(value: Fields): Pick<PullRequestComment, "newLine" | "oldLine" | "originalNewLine" | "originalOldLine"> | null {
	const lines = [value.newLine, value.oldLine, value.originalNewLine, value.originalOldLine].map(readLine);
	if (lines.some(line => line === undefined)) return null;
	const [newLine, oldLine, originalNewLine, originalOldLine] = lines as (number | null)[];
	if (newLine !== null && oldLine !== null) return null;
	return { newLine: newLine!, oldLine: oldLine!, originalNewLine: originalNewLine!, originalOldLine: originalOldLine! };
}

/** One comment, or null when its fields are not ones this app can read. Fields this app does not use are ignored. */
function readComment(value: unknown): PullRequestComment | null {
	if (!isFields(value)) return null;
	const { id, createdAt, updatedAt, body } = value;
	if (typeof id !== "string" || id === "" || typeof createdAt !== "string" || typeof updatedAt !== "string" || typeof body !== "string") return null;
	const place = readCommentPlace(value);
	const flags = readCommentFlags(value);
	const lines = readCommentLines(value);
	if (place === null || flags === null || lines === null) return null;
	return { id, ...place, createdAt: cleanLine(createdAt).slice(0, 40), updatedAt: cleanLine(updatedAt).slice(0, 40), body: commentText(body), ...flags, ...lines };
}

/** The pull request a found record names, or null when it is not one. */
function readCommentedPullRequest(value: unknown): CommentedPullRequest | null {
	if (!isFields(value)) return null;
	const { number, state, headCommit } = value;
	const url = readLink(value.url);
	if (typeof number !== "number" || !Number.isSafeInteger(number) || number < 1 || url === null || !oneOf(STATES, state)) return null;
	if (headCommit !== null && (typeof headCommit !== "string" || !/^[0-9a-f]{7,64}$/i.test(headCommit))) return null;
	return { number, url, state, headCommit };
}

/** Every comment, or why the list is not used: it is used only as a whole. */
function readComments(branch: string, values: unknown): { comments: PullRequestComment[] } | { failure: PullRequestComments } {
	if (!Array.isArray(values)) return { failure: unreadable(branch, "it has no list of comments") };
	const comments: PullRequestComment[] = [];
	for (const [index, value] of values.entries()) {
		const comment = readComment(value);
		if (comment === null) return { failure: unreadable(branch, `comment ${index + 1} of ${values.length} is not one this app can read`) };
		comments.push(comment);
	}
	return { comments };
}

/** A found record's answer, or why it is not trusted. */
function readFound(record: Fields, branch: string): PullRequestComments {
	if (record.reason !== null || record.diagnostic !== null) return unreadable(branch, "it found a pull request and also failed");
	const repository = record.pullRequestRepository;
	if (!isFields(repository) || !oneOf(HOSTS, repository.host)) return unreadable(branch, "its pull request repository is not on a host this app knows");
	const pullRequest = readCommentedPullRequest(record.pullRequest);
	if (pullRequest === null) return unreadable(branch, "its pull request is not one");
	if (typeof record.complete !== "boolean") return unreadable(branch, "it does not say whether it is complete");
	const read = readComments(branch, record.comments);
	if ("failure" in read) return read.failure;
	return { ok: true, outcome: "found", branch, host: repository.host, pullRequest, complete: record.complete, comments: read.comments };
}

/** A record of no pull request, or why it is not trusted. */
function readNone(record: Fields, branch: string): PullRequestComments {
	if (record.reason !== null || record.diagnostic !== null || record.pullRequest !== null) return unreadable(branch, "its fields do not agree with no pull request");
	if (!Array.isArray(record.comments) || record.comments.length > 0) return unreadable(branch, "it has comments without a pull request");
	return { ok: true, outcome: "none", branch };
}

/** A failed record's reason and diagnostic, or why it is not trusted. */
function readFailed(record: Fields, branch: string): PullRequestComments {
	if (record.pullRequest !== null || !oneOf(REASONS, record.reason) || typeof record.diagnostic !== "string") return unreadable(branch, "its fields do not agree with a failure");
	return { ok: true, outcome: "failed", branch, reason: record.reason, diagnostic: failureText(record.diagnostic, DIAGNOSTIC_LIMIT) };
}

/**
 * Read what one run of `timber __app-pr comments` printed for `branch`.
 * `exitCode` is the exit code of that process, or null when it did not exit
 * by itself.
 *
 * Timber prints its record whether it exits with 0 or with 1, and 1 means
 * the outcome is `failed`. An answer is accepted only as a whole: one
 * version 1 record about `branch`, with every comment readable. A Timber
 * without the command, an exit code other than 0 or 1, or a record that
 * cannot be read is a failure with a message for the person, never a
 * shorter or empty answer.
 */
export function readPullRequestCommentsRecord(stdout: string, stderr: string, exitCode: number | null, branch: string): PullRequestComments {
	const command = appPrCommentsCommand(branch);
	const opened = openRecord(stdout, stderr, exitCode, command, SUPPORTED_APP_PR_COMMENTS_SCHEMA_VERSION);
	if (!opened.ok) return "message" in opened ? failed(opened.message) : unreadable(branch, opened.detail);
	const { record } = opened;
	if (record.branch !== branch) return unreadable(branch, "it is about another branch");
	const outcome = record.outcome;
	if (outcome !== "found" && outcome !== "none" && outcome !== "failed") return unreadable(branch, "its outcome is not one this app knows");
	// Timber exits with 1 exactly when the outcome is failed, so an answer that says otherwise is not trusted.
	if ((outcome === "failed") !== (exitCode === 1)) return unreadable(branch, `it ${describeExit(exitCode)}, which does not match its outcome`);
	if (outcome === "found") return readFound(record, branch);
	if (outcome === "none") return readNone(record, branch);
	return readFailed(record, branch);
}
