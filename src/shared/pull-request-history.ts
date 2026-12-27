import { describePlainCommand } from "./command-line";
import type { PullRequestState } from "./pull-requests";
import { describeFailedRun, failureText, type Fields, isFields, openRecord } from "./timber-record";

/**
 * Reading when a branch's pull request was opened and merged, and how its
 * first checks ended, from `timber __app-pr history --branch <branch>
 * --json`, version 1 of Timber's pull request history record
 * (docs/ide-contract.md in the Timber repository, from Timber 0.5.8). Pure:
 * the main process runs Timber and hands the output here (see
 * src/bun/pull-request-history.ts). GitHub and Bitbucket Cloud answer the
 * same record.
 */
export const SUPPORTED_APP_PR_HISTORY_SCHEMA_VERSION = 1;

/** The first Timber with the command. */
export const HISTORY_TIMBER_VERSION = "0.5.8";

/** The arguments for a branch. The branch is one argument of its own, never parsed by a shell. */
export const appPrHistoryArguments = (branch: string): string[] => ["__app-pr", "history", "--branch", branch, "--json"];

/** The command as the person reads it, for a branch. */
export const appPrHistoryCommand = (branch: string) => describePlainCommand(["timber", ...appPrHistoryArguments(branch)], ["<branch>"]);

/** How the checks of the earliest head that has any ended. `none` means no head has checks. */
export type FirstChecks = "passing" | "failing" | "pending" | "none";

export interface PullRequestHistory {
	number: number;
	state: PullRequestState;
	/** ISO 8601, as the host gave it. */
	createdAt: string;
	/** Null unless merged. */
	mergedAt: string | null;
	/** Null when the host does not say. */
	firstChecks: FirstChecks | null;
}

/** What Timber answered for one branch, or why there is no answer. */
export type PullRequestHistoryAnswer =
	| { ok: true; pullRequest: PullRequestHistory | null }
	| { ok: false; message: string };

const STATES: readonly PullRequestState[] = ["open", "draft", "merged", "closed"];
const CHECKS: readonly FirstChecks[] = ["passing", "failing", "pending", "none"];

const failed = (message: string): PullRequestHistoryAnswer => ({ ok: false, message });
const unreadable = (branch: string, detail: string) => failed(`${appPrHistoryCommand(branch)} did not answer with a record this app can read: ${detail}.`);

const oneOf = <Value extends string>(values: readonly Value[], value: unknown): value is Value => typeof value === "string" && (values as readonly string[]).includes(value);

const isDate = (value: unknown): value is string => typeof value === "string" && value.length <= 40 && !Number.isNaN(Date.parse(value));

/** The pull request of a found record, or null when it is not one. */
function readPullRequest(value: unknown): PullRequestHistory | null {
	if (!isFields(value)) return null;
	const { number, state, createdAt, mergedAt, firstChecks } = value;
	if (!Number.isSafeInteger(number) || (number as number) < 1 || !oneOf(STATES, state) || !isDate(createdAt)) return null;
	if ((mergedAt !== null && !isDate(mergedAt)) || (firstChecks !== null && !oneOf(CHECKS, firstChecks))) return null;
	return { number: number as number, state, createdAt, mergedAt, firstChecks };
}

function readOutcome(record: Fields, branch: string): PullRequestHistoryAnswer {
	if (record.outcome === "none") return { ok: true, pullRequest: null };
	if (record.outcome === "failed") {
		const diagnostic = typeof record.diagnostic === "string" ? record.diagnostic : "";
		return failed(`${appPrHistoryCommand(branch)} failed: ${failureText(diagnostic, 300)}`);
	}
	if (record.outcome !== "found") return unreadable(branch, "it has no outcome");
	const pullRequest = readPullRequest(record.pullRequest);
	return pullRequest === null ? unreadable(branch, "its pull request is not one") : { ok: true, pullRequest };
}

/**
 * The answer to what `timber __app-pr history` printed. No record at all is
 * what a Timber older than the command gives, so the message says which one
 * has it. Pure.
 */
export function readPullRequestHistoryRecord(stdout: string, stderr: string, exitCode: number | null, branch: string): PullRequestHistoryAnswer {
	const command = appPrHistoryCommand(branch);
	if (stdout.trim() === "") return failed(`${describeFailedRun(command, stderr, exitCode)} Dates and first checks need Timber ${HISTORY_TIMBER_VERSION} or newer.`);
	const opened = openRecord(stdout, stderr, exitCode, command, SUPPORTED_APP_PR_HISTORY_SCHEMA_VERSION);
	if (!opened.ok) return "message" in opened ? failed(opened.message) : unreadable(branch, opened.detail);
	const { record } = opened;
	if (record.branch !== branch) return unreadable(branch, "it answers for another branch");
	return readOutcome(record, branch);
}
