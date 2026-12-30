import { describeCommandLine } from "./command-line";
import { FORBIDDEN_IN_TEXT, cleanLine } from "./safe-text";
import { describeExit, displayText, failureText, type Fields, isFields, openWorktreeRecord } from "./timber-record";
import { readEach } from "./reviewers";

/**
 * A branch's review report, read from `timber __app-review`, version 1 of
 * Timber's review record (Timber's main branch, docs/ide-contract.md in the
 * Timber repository, "Reviews for app consumers"). Pure: the main process
 * runs Timber and hands the output here (see src/bun/review-artifacts.ts).
 *
 * The review lives on `refs/timber/reviews/<branch>`, never on a branch.
 * Timber reads, records decisions, fetches, merges, and pushes; the app never
 * writes the ref itself. Everything in a review and in a decision is
 * someone else's text: anyone who can push to the remote can write it, and
 * decisions files are not signed. It is shown as text only, never as markup,
 * and never passed to a shell.
 */
export const APP_REVIEW_COMMAND = "timber __app-review";
export const SUPPORTED_APP_REVIEW_SCHEMA_VERSION = 1;

/** What a Timber without `__app-review` prints on standard error. Only that exact shape counts. */
const UNKNOWN_TO_TIMBER = /^error: unknown command '__app-review'/m;

export const UNSUPPORTED_REVIEW_MESSAGE = "This Timber has no timber __app-review, so the Review tab does not show. Reviews need a Timber built from its main branch.";

export type ReviewAction = "read" | "decide" | "sync";
export type VerdictState = "ready" | "caveats" | "changes" | "blocked";
export type FindingSeverity = "blocking" | "issue" | "nit" | "thought";
export type RequirementState = "met" | "partial" | "unmet" | "unknown";
export type VerificationState = "passed" | "failed" | "skipped";

/** The picks every finding offers. An alternative's key is any other. */
export const RESERVED_PICKS = ["fix", "leave", "other"] as const;

export interface ReviewFinding {
	/** Stable across rounds; decisions are kept by it. */
	slug: string;
	label: string;
	severity: FindingSeverity;
	path: string;
	line: number | null;
	endLine: number | null;
	problem: string;
	fix: string | null;
	alternatives: { key: string; label: string }[];
	/** From 0 to 1. */
	confidence: number | null;
}

export interface ReviewQuestion {
	slug: string;
	path: string | null;
	line: number | null;
	text: string;
}

/** Points taken off the score, and why. */
export interface ReviewDeduction {
	points: number;
	reason: string;
	/** The slug of the finding it is for; null when it is for something else, or when the review was written before Timber had the field (after 0.5.5). */
	finding: string | null;
}

/** A review document, version 1, as the app shows it. Optional lists are empty when absent. */
export interface ReviewDocument {
	verdict: { state: VerdictState; text: string };
	score: { value: number; deductions: ReviewDeduction[] } | null;
	target: {
		branch: string;
		commit: string;
		base: string;
		mergeBase: string;
		diff: { files: number; additions: number; deletions: number };
		pullRequest: { number: number; url: string } | null;
	};
	reviewers: { agent: string; model: string | null }[];
	ranBy: string;
	findings: ReviewFinding[];
	questions: ReviewQuestion[];
	requirements: { text: string; state: RequirementState }[];
	verification: { step: string; command: string | null; result: string; state: VerificationState }[];
	dismissed: { check: string; reason: string }[];
	followUps: string[];
	evidence: { image: string; caption: string }[];
}

/** One person's decisions, from their own file on the ref. */
export interface ReviewerDecisions {
	/** A GitHub login or a Bitbucket account ID. */
	login: string;
	/** A Bitbucket display name; null on GitHub. */
	name: string | null;
	/** By finding slug: `fix`, `leave`, `other`, or an alternative's key. */
	picks: Record<string, string>;
	/** By finding slug: the note on the pick. */
	notes: Record<string, string>;
	/** By question slug. */
	answers: Record<string, string>;
	/** By slug: when it last changed, ISO 8601. */
	updated: Record<string, string>;
	updatedAt: string;
	/** Decided slugs the latest round no longer has. */
	orphaned: string[];
}

/** What one run of `__app-review` answered when it did not fail. */
export interface ReviewRecord {
	action: ReviewAction;
	/** `found` and `none` answer a read; `saved` a decision; `synced` a sync. */
	outcome: "found" | "none" | "saved" | "synced";
	/** The remote reviews are shared through. */
	remote: string | null;
	ref: string | null;
	/** The commit shown: local decisions merged over the remote copy. Older rounds and shots are read from it. */
	commit: string | null;
	/** The remote, as last fetched, holds every local decision. */
	shared: boolean;
	/** The latest round, or null when none is published. */
	round: number | null;
	rounds: number[];
	/** The latest round's document; null when none, or when it cannot be read (`problem` says why). */
	review: ReviewDocument | null;
	shots: string[];
	problem: string | null;
	decisions: ReviewerDecisions[];
	/**
	 * The signed-in account. Timber reads it only for a decision; on the other
	 * answers the app fills in the one the repository's last decision named.
	 */
	me: { login: string; name: string | null } | null;
	warnings: string[];
}

/** Why a run failed, in Timber's terms. */
export type ReviewFailure = "refused" | "offline" | "sign-in-needed" | "failed";

/** What Timber answered for one worktree, or why there is no answer. */
export type ReviewLookup =
	| { ok: true; record: ReviewRecord }
	/** Timber ran and refused, or could not reach the remote. Nothing was saved, unless the reason is `offline` after a decision Timber kept locally (it answers `saved` then). */
	| { ok: false; reason: ReviewFailure; message: string; unsupported?: undefined }
	/** Timber could not be run, has no `__app-review` (`unsupported`), or its answer could not be read. */
	| { ok: false; reason: null; message: string; unsupported: boolean };

/** One decision on the latest round. */
export type ReportDecision =
	| { kind: "finding"; slug: string; pick: string; note: string | null }
	| { kind: "question"; slug: string; answer: string };

/** Which worktree's review: a repository in the app's list, by its primary checkout, and the worktree's registered path. */
export interface ReviewRequest {
	repository: string;
	worktree: string;
}

export interface ReviewDecideRequest extends ReviewRequest {
	decision: ReportDecision;
}

/** An older round, read from the record's commit. */
export interface ReviewRoundRequest extends ReviewRequest {
	commit: string;
	round: number;
}

export type ReviewRoundLookup = { ok: true; review: ReviewDocument; shots: string[] } | { ok: false; message: string };

export interface ReviewShotRequest extends ReviewRoundRequest {
	name: string;
}

/** A shot's bytes as a data URL of an image type, chosen by the name's extension. */
export type ReviewShotLookup = { ok: true; url: string } | { ok: false; message: string };

/** Timber's limits, which the app keeps too. */
export const REVIEW_TEXT_LIMIT = 20_000;
export const NOTE_LIMIT = 20_000;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const KEY = /^[a-z0-9][a-z0-9-]{0,31}$/;
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
/** A shot's stored name, as Timber takes it. */
export const SHOT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(?:png|jpe?g|webp|gif)$/;
const ROUND_LIMIT = 999_999;
const FORBIDDEN_IN_TEXT_ALL = new RegExp(FORBIDDEN_IN_TEXT.source, "gu");
const LIST_LIMIT = 500;
const DECISIONS_LIMIT = 1000;
const DIAGNOSTIC_LIMIT = 600;
const SHORT_LIMIT = 200;
const PATH_LIMIT = 1000;

const VERDICTS: readonly VerdictState[] = ["ready", "caveats", "changes", "blocked"];
const SEVERITIES: readonly FindingSeverity[] = ["blocking", "issue", "nit", "thought"];
const REQUIREMENTS: readonly RequirementState[] = ["met", "partial", "unmet", "unknown"];
const VERIFICATIONS: readonly VerificationState[] = ["passed", "failed", "skipped"];
const FAILURES: readonly ReviewFailure[] = ["refused", "offline", "sign-in-needed", "failed"];
const OUTCOMES: Readonly<Record<ReviewAction, readonly ReviewRecord["outcome"][]>> = { read: ["found", "none"], decide: ["saved"], sync: ["synced"] };

const oneOf = <Value extends string>(values: readonly Value[], value: unknown): value is Value => typeof value === "string" && (values as readonly string[]).includes(value);

/**
 * Text of several lines, made safe to show and to paste: line breaks and
 * tabs stay; every other control or invisible character (`isSafeText`), and
 * every lone surrogate, becomes a replacement mark.
 */
export function blockText(value: string, limit = REVIEW_TEXT_LIMIT): string {
	const clean = value.toWellFormed().replace(/\r\n?|[\u2028\u2029]/g, "\n").replace(FORBIDDEN_IN_TEXT_ALL, "\uFFFD");
	const characters = Array.from(clean);
	return characters.length > limit ? `${characters.slice(0, limit - 1).join("")}\u2026` : clean;
}

/** One line of text made safe to show, or null when it is not text or is empty. */
const line = (value: unknown, limit = SHORT_LIMIT): string | null => typeof value === "string" && value.trim() !== "" ? displayText(cleanLine(value), limit) : null;
const block = (value: unknown): string | null => typeof value === "string" && value.trim() !== "" ? blockText(value) : null;
const count = (value: unknown, least = 0): number | null => typeof value === "number" && Number.isSafeInteger(value) && value >= least ? value : null;
/** Absent is null; present but wrong is `undefined`, which fails the whole document. */
const optional = <Value>(value: unknown, read: (value: unknown) => Value | null): Value | null | undefined => value === undefined || value === null ? null : read(value) ?? undefined;

/**
 * A map's own entry for a slug, never one it inherits: a slug may be any
 * word a review names, `constructor` among them.
 */
export const ownEntry = <Value>(map: Readonly<Record<string, Value>>, key: string): Value | undefined => Object.hasOwn(map, key) ? map[key] : undefined;

/** Every entry read, or null when one is not readable or there are more than `limit`. Absent is empty. */
const each = <Entry>(value: unknown, read: (entry: unknown) => Entry | null, limit = LIST_LIMIT): Entry[] | null => value === undefined ? [] : readEach(value, read, limit);

function readAlternative(value: unknown): { key: string; label: string } | null {
	if (!isFields(value) || typeof value.key !== "string" || !KEY.test(value.key) || oneOf(RESERVED_PICKS, value.key)) return null;
	const label = line(value.label);
	return label === null ? null : { key: value.key, label };
}

function readFinding(value: unknown): ReviewFinding | null {
	if (!isFields(value) || typeof value.slug !== "string" || !SLUG.test(value.slug) || !oneOf(SEVERITIES, value.severity)) return null;
	const label = line(value.label);
	const path = line(value.path, PATH_LIMIT);
	const problem = block(value.problem);
	const at = optional(value.line, entry => count(entry, 1));
	const endLine = optional(value.endLine, entry => count(entry, 1));
	const fix = optional(value.fix, block);
	const alternatives = each(value.alternatives, readAlternative, 10);
	const confidence = optional(value.confidence, entry => typeof entry === "number" && entry >= 0 && entry <= 1 ? entry : null);
	if (label === null || path === null || problem === null || at === undefined || endLine === undefined || fix === undefined || alternatives === null || confidence === undefined) return null;
	return { slug: value.slug, label, severity: value.severity, path, line: at, endLine, problem, fix, alternatives, confidence };
}

function readQuestion(value: unknown): ReviewQuestion | null {
	if (!isFields(value) || typeof value.slug !== "string" || !SLUG.test(value.slug)) return null;
	const text = block(value.text);
	const path = optional(value.path, entry => line(entry, PATH_LIMIT));
	const at = optional(value.line, entry => count(entry, 1));
	if (text === null || path === undefined || at === undefined) return null;
	return { slug: value.slug, path, line: at, text };
}

function readScore(value: unknown): ReviewDocument["score"] | undefined {
	if (value === undefined) return null;
	if (!isFields(value)) return undefined;
	const score = count(value.value);
	const deductions = each(value.deductions, entry => {
		if (!isFields(entry)) return null;
		const points = count(entry.points, 1);
		const reason = block(entry.reason);
		const finding = optional(entry.finding, slug => typeof slug === "string" && SLUG.test(slug) ? slug : null);
		return points === null || reason === null || finding === undefined ? null : { points, reason, finding };
	}, 100);
	return score === null || score > 100 || deductions === null ? undefined : { value: score, deductions };
}

function readTarget(value: unknown): ReviewDocument["target"] | null {
	if (!isFields(value) || !isFields(value.diff)) return null;
	const branch = line(value.branch, 255);
	const base = line(value.base, 255);
	const { commit, mergeBase } = value;
	const files = count(value.diff.files);
	const additions = count(value.diff.additions);
	const deletions = count(value.diff.deletions);
	const pullRequest = optional(value.pullRequest, entry => {
		if (!isFields(entry) || count(entry.number, 1) === null || typeof entry.url !== "string" || !/^https:\/\//.test(entry.url)) return null;
		return { number: entry.number as number, url: entry.url };
	});
	if (branch === null || base === null || typeof commit !== "string" || !COMMIT.test(commit) || typeof mergeBase !== "string" || !COMMIT.test(mergeBase)) return null;
	if (files === null || additions === null || deletions === null || pullRequest === undefined) return null;
	return { branch, commit, base, mergeBase, diff: { files, additions, deletions }, pullRequest };
}

/** The lists beside the findings, each empty when absent. Null when one cannot be read. */
function readLists(value: Fields): Pick<ReviewDocument, "questions" | "requirements" | "verification" | "dismissed" | "followUps" | "evidence"> | null {
	const questions = each(value.questions, readQuestion, 200);
	const requirements = each(value.requirements, entry => {
		if (!isFields(entry) || !oneOf(REQUIREMENTS, entry.state)) return null;
		const text = block(entry.text);
		return text === null ? null : { text, state: entry.state };
	}, 200);
	const verification = each(value.verification, entry => {
		if (!isFields(entry) || !oneOf(VERIFICATIONS, entry.state)) return null;
		const step = block(entry.step);
		const result = block(entry.result);
		const command = optional(entry.command, block);
		return step === null || result === null || command === undefined ? null : { step, command, result, state: entry.state };
	}, 200);
	const dismissed = each(value.dismissed, entry => {
		if (!isFields(entry)) return null;
		const check = block(entry.check);
		const reason = block(entry.reason);
		return check === null || reason === null ? null : { check, reason };
	}, 200);
	const followUps = each(value.followUps, block, 200);
	const evidence = each(value.evidence, entry => {
		if (!isFields(entry) || typeof entry.image !== "string" || !SHOT_NAME.test(entry.image)) return null;
		const caption = block(entry.caption);
		return caption === null ? null : { image: entry.image, caption };
	}, 50);
	if (questions === null || requirements === null || verification === null || dismissed === null || followUps === null || evidence === null) return null;
	return { questions, requirements, verification, dismissed, followUps, evidence };
}

/**
 * A review document, version 1, made safe to show; null when it is not one.
 * Timber validates a round strictly before it publishes it and before its
 * record carries it; this check is the app's own, for a round it reads from
 * the ref, and never takes a malformed document for a review.
 */
export function readReviewDocument(value: unknown): ReviewDocument | null {
	if (!isFields(value) || value.version !== 1 || !isFields(value.verdict) || !oneOf(VERDICTS, value.verdict.state)) return null;
	const verdictText = block(value.verdict.text);
	const score = readScore(value.score);
	const target = readTarget(value.target);
	const reviewers = each(value.reviewers, entry => {
		if (!isFields(entry)) return null;
		const agent = line(entry.agent);
		const model = optional(entry.model, line);
		return agent === null || model === undefined ? null : { agent, model };
	}, 20);
	const ranBy = line(value.ranBy);
	const findings = Array.isArray(value.findings) ? each(value.findings, readFinding) : null;
	const lists = readLists(value);
	if (verdictText === null || score === undefined || target === null || reviewers === null || reviewers.length === 0 || ranBy === null || findings === null || lists === null) return null;
	// As Timber checks: a slug names one finding or question, so a decision means one thing.
	const slugs = [...findings, ...lists.questions].map(entry => entry.slug);
	if (new Set(slugs).size !== slugs.length) return null;
	// As Timber checks too: a deduction names a finding of this document, never a question or an earlier round's finding.
	const named = new Set(findings.map(finding => finding.slug));
	if (score?.deductions.some(deduction => deduction.finding !== null && !named.has(deduction.finding))) return null;
	return { verdict: { state: value.verdict.state, text: verdictText }, score, target, reviewers, ranBy, findings, ...lists };
}

/** One text map of a decisions file, by slug. Null when one entry is not text. */
function textMap(value: unknown, slugs: boolean, limit: number): Record<string, string> | null {
	if (!isFields(value) || Object.keys(value).length > DECISIONS_LIMIT) return null;
	const map: Record<string, string> = {};
	for (const [key, entry] of Object.entries(value)) {
		if ((slugs && !SLUG.test(key)) || typeof entry !== "string" || entry.length > limit) return null;
		map[key] = entry;
	}
	return map;
}

function readDecisions(value: unknown): ReviewerDecisions | null {
	if (!isFields(value) || value.version !== 1) return null;
	const login = typeof value.login === "string" && /^[^\s\p{C}]{1,128}$/u.test(value.login) ? value.login : null;
	const name = optional(value.name, line);
	const picks = textMap(value.picks, true, 32);
	const notes = textMap(value.notes, true, NOTE_LIMIT);
	const answers = textMap(value.answers, true, NOTE_LIMIT);
	const updated = textMap(value.updated, true, 40);
	const orphaned = each(value.orphaned, entry => typeof entry === "string" && SLUG.test(entry) ? entry : null, DECISIONS_LIMIT);
	if (login === null || name === undefined || picks === null || notes === null || answers === null || updated === null || orphaned === null || typeof value.updatedAt !== "string") return null;
	const safe = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).map(([key, text]) => [key, blockText(text, NOTE_LIMIT)]));
	return { login, name, picks, notes: safe(notes), answers: safe(answers), updated, updatedAt: value.updatedAt, orphaned };
}

const failed = (message: string, unsupported = false): ReviewLookup => ({ ok: false, reason: null, message, unsupported });
const unreadable = (detail: string) => failed(`${APP_REVIEW_COMMAND} did not answer with a record this app can read: ${detail}.`);

const textOrNull = (value: unknown) => value === null || (typeof value === "string" && value !== "");

/** Where the review lives: the remote, the ref, its commit, and whether the remote has it. Null when one cannot be read. */
function readWhere({ remote, ref, commit, shared }: Fields): Pick<ReviewRecord, "remote" | "ref" | "commit" | "shared"> | null {
	if (!textOrNull(remote) || !textOrNull(ref) || typeof shared !== "boolean") return null;
	if (commit !== null && (typeof commit !== "string" || !COMMIT.test(commit))) return null;
	return { remote: remote as string | null, ref: ref as string | null, commit: commit as string | null, shared };
}

/** The rounds on the ref, oldest first, with the latest one named. */
function readRounds({ round, rounds }: Fields): Pick<ReviewRecord, "round" | "rounds"> | null {
	const numbers = each(rounds, entry => count(entry, 1) !== null && (entry as number) <= ROUND_LIMIT ? entry as number : null, ROUND_LIMIT);
	if (numbers === null) return null;
	if (round !== null && (typeof round !== "number" || numbers.at(-1) !== round)) return null;
	return { round: round as number | null, rounds: numbers };
}

/** The shots, everyone's decisions, and Timber's warnings. */
function readRecordLists(record: Fields): Pick<ReviewRecord, "shots" | "decisions" | "warnings"> | null {
	const shots = each(record.shots, entry => typeof entry === "string" && SHOT_NAME.test(entry) ? entry : null, 50);
	const decisions = each(record.decisions, readDecisions, DECISIONS_LIMIT);
	const warnings = each(record.warnings, entry => typeof entry === "string" ? displayText(entry, DIAGNOSTIC_LIMIT) : null, 1000);
	return shots === null || decisions === null || warnings === null ? null : { shots, decisions, warnings };
}

/** The account a decision was made as, null when the record names none, or undefined when it cannot be read. */
function readMe(me: unknown): ReviewRecord["me"] | undefined {
	if (me === null) return null;
	if (!isFields(me) || typeof me.login !== "string" || me.login === "") return undefined;
	return { login: me.login, name: typeof me.name === "string" ? displayText(me.name) : null };
}

/** The fields every record has once Timber found the worktree. Null when one cannot be read. */
function readState(record: Fields): Omit<ReviewRecord, "action" | "outcome"> | null {
	const where = readWhere(record);
	const rounds = readRounds(record);
	const lists = readRecordLists(record);
	const review = record.review === null ? null : readReviewDocument(record.review);
	const me = readMe(record.me);
	const { problem } = record;
	if (where === null || rounds === null || lists === null || me === undefined || (record.review !== null && review === null)) return null;
	if (problem !== null && typeof problem !== "string") return null;
	return { ...where, ...rounds, ...lists, review, me, problem: problem === null ? null : failureText(problem, DIAGNOSTIC_LIMIT) };
}

/** A failed outcome: Timber's reason and what it said, when the exit code and fields agree. */
function readFailure({ reason, diagnostic }: Fields, exitCode: number | null): ReviewLookup {
	if (exitCode !== 1) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	if (!oneOf(FAILURES, reason) || typeof diagnostic !== "string") return unreadable("its fields do not match its outcome");
	return { ok: false, reason, message: failureText(diagnostic, DIAGNOSTIC_LIMIT) };
}

/**
 * Read what one run of `timber __app-review <action> -- <worktree>` printed.
 * `exitCode` is the exit code of that process, or null when it did not exit
 * by itself. `worktree` is the path that was asked about.
 *
 * Timber exits with 0 unless the outcome is `failed`, which exits with 1,
 * printing its record either way. An answer is accepted only when it is one
 * version 1 record of the action asked for, about the worktree asked about,
 * whose outcome, fields, and exit code agree. Anything else is a failure
 * with a message for the person, never a guess.
 */
export function readReviewRecord(stdout: string, stderr: string, exitCode: number | null, worktree: string, action: ReviewAction): ReviewLookup {
	if (stdout.trim() === "" && exitCode === 1 && UNKNOWN_TO_TIMBER.test(stderr)) return failed(UNSUPPORTED_REVIEW_MESSAGE, true);
	const opened = openWorktreeRecord(stdout, stderr, exitCode, APP_REVIEW_COMMAND, SUPPORTED_APP_REVIEW_SCHEMA_VERSION, worktree);
	if (!opened.ok) return "message" in opened ? failed(opened.message) : unreadable(opened.detail);
	const { record } = opened;
	if (record.action !== action) return unreadable("it answers another action");
	if (record.outcome === "failed") return readFailure(record, exitCode);
	const { outcome } = record;
	if (!oneOf(OUTCOMES[action], outcome)) return unreadable("its outcome is not one this app knows");
	if (exitCode !== 0) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	if (record.worktree === null || record.reason !== null || record.diagnostic !== null) return unreadable("its fields do not match its outcome");
	const state = readState(record);
	if (state === null) return unreadable("its review or decisions are not ones this app can read");
	if (outcome === "none" && state.round !== null) return unreadable("its fields do not match its outcome");
	return { ok: true, record: { action, outcome, ...state } };
}

/** Whether a decision is one Timber takes: a slug, a pick of the finding's or an answer, and a note that is text. */
export function decisionProblem(decision: ReportDecision, review: ReviewDocument | null): string | null {
	if (review === null) return "There is no review to decide on.";
	if (decision.kind === "question") {
		if (!review.questions.some(question => question.slug === decision.slug)) return "The latest round has no such question.";
		const answer = decision.answer.trim();
		if (answer === "") return "Write an answer first.";
		return answer.length > NOTE_LIMIT ? "The answer is longer than 20,000 characters." : null;
	}
	const finding = review.findings.find(entry => entry.slug === decision.slug);
	if (!finding) return "The latest round has no such finding.";
	if (!oneOf(RESERVED_PICKS, decision.pick) && !finding.alternatives.some(alternative => alternative.key === decision.pick)) return "That is not one of the finding's choices.";
	const note = decision.note?.trim() ?? "";
	if (decision.pick === "other" && note === "") return "Say what to do instead.";
	return note.length > NOTE_LIMIT ? "The note is longer than 20,000 characters." : null;
}

/**
 * The arguments of `timber __app-review <action> -- <worktree>`. Values ride
 * in `--option=value`, so a note that starts with a dash is never read as an
 * option, and the path comes after `--`.
 */
export function reviewArguments(action: ReviewAction, worktree: string, decision?: ReportDecision): string[] {
	const options: string[] = [];
	if (action === "decide" && decision) {
		if (decision.kind === "finding") {
			options.push(`--finding=${decision.slug}`, `--pick=${decision.pick}`);
			const note = decision.note?.trim() ?? "";
			if (note !== "") options.push(`--note=${note}`);
		} else options.push(`--question=${decision.slug}`, `--answer=${decision.answer.trim()}`);
	}
	return ["__app-review", action, ...options, "--", worktree];
}

/**
 * The command as shown before it runs. `short` leaves out the `-- <worktree>`
 * at its end, as the phone shows it under a header that names the worktree.
 */
export function describeReviewCommand(action: ReviewAction, worktree: string, decision?: ReportDecision, short = false): string {
	const command = reviewArguments(action, worktree, decision);
	return describeCommandLine(["timber", ...(short ? command.slice(0, command.indexOf("--")) : command)]);
}
