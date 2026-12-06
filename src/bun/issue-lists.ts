import { ISSUE_TRACKERS } from "../shared/issue-trackers";
import { type MilestonesRequest, type MilestonesResult, isMilestoneFilter, milestonesArguments, readMilestonesRecord } from "../shared/issue-milestones";
import { APP_ISSUES_COMMAND } from "../shared/issue-search";
import { type BoardFiltersRequest, type BoardFiltersResult, boardFiltersArguments, readBoardFiltersRecord } from "../shared/board-filters";
import { type SavedFiltersRequest, type SavedFiltersResult, readSavedFiltersRecord, savedFiltersArguments } from "../shared/saved-filters";
import { type IssuePeopleRequest, type IssuePeopleResult, issuePeopleArguments, readIssuePeopleRecord } from "../shared/issue-people";
import { ISSUE_LISTS, type IssueList, type IssueListRequest, type IssueListResult, UNSUPPORTED_LABEL_MESSAGE, intersectMySprint, isAssignedOptionUnknown, isLabelName, isLabelOptionUnknown, issueListArguments, readIssueListRecord, requestedBoardFilters, requestedSavedFilters } from "../shared/issue-lists";
import type { IssueTracker, TimberStatus } from "../shared/model";
import { runTimberRecord, withReadyTimber } from "./timber-record";

/** Timber stops its own network part after 15 seconds, so anything this slow is stuck. */
export const LIST_ISSUES_TIMEOUT_MS = 30_000;

/**
 * A whole sprint is at most 500 issues. With long titles, a worktree, and a
 * few linked pull requests each, that is well under 2 MB. Anything past 8 MB
 * is not a record Timber would print, and is not read.
 */
const RECORD_LIMIT_BYTES = 8 * 1024 * 1024;

export interface IssueListerOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	environment?: Record<string, string | undefined>;
	/** How long Timber may take. Thirty seconds by default. */
	timeoutMs?: number;
}

export interface IssueLister {
	list(request: IssueListRequest): Promise<IssueListResult>;
	boardFilters(request: BoardFiltersRequest): Promise<BoardFiltersResult>;
	savedFilters(request: SavedFiltersRequest): Promise<SavedFiltersResult>;
	people(request: IssuePeopleRequest): Promise<IssuePeopleResult>;
	milestones(request: MilestonesRequest): Promise<MilestonesResult>;
}

/**
 * Run `timber __app-issues <list> --tracker <tracker>` in a repository's
 * primary checkout and read its record. Timber is run as an executable plus
 * an argument array, never through a shell. Standard input is closed, so
 * Timber can never ask for a login. It changes no file, ref, or issue, and
 * does not take the repository's turn, so it never waits behind a command
 * that changes the repository.
 *
 * With `boardFilters`, the IDs of a Jira board's ticked custom filters,
 * each adds a `--board-filter`, and only the board's issues matching all of
 * them are listed. With `savedFilters`, the IDs of ticked saved Jira
 * filters, each adds a `--filter`, and only the issues matching all of them
 * are listed.
 *
 * With `label`, only on `open`, only the open issues carrying it are
 * listed. A Timber older than `--label` says so and prints nothing, and
 * the answer is then unsupported with `UNSUPPORTED_LABEL_MESSAGE`, so the
 * board matches the label among the issues it read.
 *
 * With `milestone`, an ID or `none`, only the issues in that milestone, or
 * in none, are listed (`--milestone`).
 *
 * `my-sprint` runs `sprint --assigned`. A Timber older than that option
 * says so and prints nothing, and then `sprint` and `assigned` are read
 * instead and joined in the app (see `intersectMySprint`).
 *
 * Nothing Timber printed is logged here: titles are other people's text.
 */
export async function listIssues(
	executable: string,
	folder: string,
	list: IssueList,
	tracker: IssueTracker,
	environment: Record<string, string | undefined> = process.env,
	timeoutMs: number = LIST_ISSUES_TIMEOUT_MS,
	boardFilters: readonly string[] = [],
	label: string | null = null,
	savedFilters: readonly string[] = [],
	milestone: string | null = null,
): Promise<IssueListResult> {
	const output = await runTimberRecord({
		executable, arguments: issueListArguments(list, tracker, boardFilters, label, savedFilters, milestone), folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
		command: APP_ISSUES_COMMAND, where: `in ${folder}`, tooLong: "a list of issues holds. Nothing was listed.",
	});
	if (!output.ok) return { ok: false, unsupported: false, message: output.message };
	if (label !== null && isLabelOptionUnknown(output.record, output.diagnostic, output.exitCode)) return { ok: false, unsupported: true, message: UNSUPPORTED_LABEL_MESSAGE };
	// A Timber with custom or saved filters, or milestones, has `--assigned`, so a narrowed list never falls back.
	if (boardFilters.length === 0 && savedFilters.length === 0 && milestone === null && list === "my-sprint" && isAssignedOptionUnknown(output.record, output.diagnostic, output.exitCode)) {
		const sprint = await listIssues(executable, folder, "sprint", tracker, environment, timeoutMs);
		// The assigned list is read only when the sprint's issues do not say whose they are.
		const needed = sprint.ok && sprint.outcome === "found" && sprint.issues.some(issue => issue.assignedToMe === null);
		const assigned = needed ? await listIssues(executable, folder, "assigned", tracker, environment, timeoutMs) : null;
		return intersectMySprint(sprint, assigned);
	}
	return readIssueListRecord(output.record, output.diagnostic, output.exitCode, list, tracker, boardFilters, savedFilters);
}

/**
 * Run `timber __app-issues board-filters --tracker <tracker>` in a
 * repository's primary checkout and read `[jira].board`'s custom filters,
 * the same way as a list: no shell, standard input closed, nothing changed,
 * nothing logged.
 */
export async function listBoardFilters(
	executable: string,
	folder: string,
	tracker: IssueTracker,
	environment: Record<string, string | undefined> = process.env,
	timeoutMs: number = LIST_ISSUES_TIMEOUT_MS,
): Promise<BoardFiltersResult> {
	const output = await runTimberRecord({
		executable, arguments: boardFiltersArguments(tracker), folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
		command: APP_ISSUES_COMMAND, where: `in ${folder}`, tooLong: "a list of custom filters holds. Nothing was listed.",
	});
	if (!output.ok) return { ok: false, unsupported: false, message: output.message };
	return readBoardFiltersRecord(output.record, output.diagnostic, output.exitCode, tracker);
}

/**
 * Run `timber __app-issues filters --tracker <tracker>` in a repository's
 * primary checkout and read the saved Jira filters the login can see, the
 * same way as a list: no shell, standard input closed, nothing changed,
 * nothing logged.
 */
export async function listSavedFilters(
	executable: string,
	folder: string,
	tracker: IssueTracker,
	environment: Record<string, string | undefined> = process.env,
	timeoutMs: number = LIST_ISSUES_TIMEOUT_MS,
): Promise<SavedFiltersResult> {
	const output = await runTimberRecord({
		executable, arguments: savedFiltersArguments(tracker), folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
		command: APP_ISSUES_COMMAND, where: `in ${folder}`, tooLong: "a list of saved filters holds. Nothing was listed.",
	});
	if (!output.ok) return { ok: false, unsupported: false, message: output.message };
	return readSavedFiltersRecord(output.record, output.diagnostic, output.exitCode, tracker);
}

/**
 * Run `timber __app-issues people --tracker <tracker>` in a repository's
 * primary checkout and read who an issue can be assigned to, the same way
 * as a list: no shell, standard input closed, nothing changed, nothing
 * logged.
 */
export async function listIssuePeople(
	executable: string,
	folder: string,
	tracker: IssueTracker,
	environment: Record<string, string | undefined> = process.env,
	timeoutMs: number = LIST_ISSUES_TIMEOUT_MS,
): Promise<IssuePeopleResult> {
	const output = await runTimberRecord({
		executable, arguments: issuePeopleArguments(tracker), folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
		command: APP_ISSUES_COMMAND, where: `in ${folder}`, tooLong: "a list of people holds. Nothing was listed.",
	});
	if (!output.ok) return { ok: false, unsupported: false, message: output.message };
	return readIssuePeopleRecord(output.record, output.diagnostic, output.exitCode, tracker);
}

/**
 * Run `timber __app-issues milestones --tracker <tracker>` in a
 * repository's primary checkout and read the open milestones, the same way
 * as a list: no shell, standard input closed, nothing changed, nothing
 * logged.
 */
export async function listMilestones(
	executable: string,
	folder: string,
	tracker: IssueTracker,
	environment: Record<string, string | undefined> = process.env,
	timeoutMs: number = LIST_ISSUES_TIMEOUT_MS,
): Promise<MilestonesResult> {
	const output = await runTimberRecord({
		executable, arguments: milestonesArguments(tracker), folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
		command: APP_ISSUES_COMMAND, where: `in ${folder}`, tooLong: "a list of milestones holds. Nothing was listed.",
	});
	if (!output.ok) return { ok: false, unsupported: false, message: output.message };
	return readMilestonesRecord(output.record, output.diagnostic, output.exitCode, tracker);
}

/** A request naming a repository and a tracker, as it came over the bridge, or null when it does not. */
function repositoryAndTracker(request: unknown): { repository: string; tracker: IssueTracker } | null {
	const { repository, tracker } = (typeof request === "object" && request !== null ? request : {}) as Partial<BoardFiltersRequest>;
	return typeof repository === "string" && repository !== "" && knownTracker(tracker) ? { repository, tracker } : null;
}

const knownTracker = (tracker: unknown): tracker is IssueTracker => typeof tracker === "string" && (ISSUE_TRACKERS as readonly string[]).includes(tracker);

/** A list request as it came over the bridge, its shape checked and not assumed, or what is wrong with it. */
function checkedListRequest(request: unknown):
	| { ok: true; repository: string; list: IssueList; tracker: IssueTracker; filters: string[]; saved: string[]; label: string | null; milestone: string | null }
	| { ok: false; message: string } {
	const { repository, list, tracker, boardFilters, savedFilters, label, milestone } = (typeof request === "object" && request !== null ? request : {}) as Partial<IssueListRequest>;
	const problem = (message: string) => ({ ok: false as const, message });
	if (typeof repository !== "string" || repository === "") return problem("The issue list names no repository.");
	if (typeof list !== "string" || !(ISSUE_LISTS as readonly string[]).includes(list)) return problem("The issue list names no list this app knows.");
	if (!knownTracker(tracker)) return problem("The issue list names no tracker this app knows.");
	const filters = checkedFilters(boardFilters, savedFilters);
	if (typeof filters === "string") return problem(filters);
	const narrowing = checkedNarrowing(list, tracker, label, milestone);
	if (typeof narrowing === "string") return problem(narrowing);
	return { ok: true, repository, list, tracker, ...filters, ...narrowing };
}

/** The label and the milestone a list request names, or what is wrong with them. */
function checkedNarrowing(list: IssueList, tracker: IssueTracker, label: unknown, milestone: unknown): { label: string | null; milestone: string | null } | string {
	if (label !== undefined && (list !== "open" || !isLabelName(label))) return "The issue list names a label Timber cannot take: only Open issues take one, of 1 to 100 characters, not only spaces, with no control characters or line breaks.";
	if (milestone !== undefined && !isMilestoneFilter(tracker, milestone)) return "The issue list names a milestone Timber cannot take: none, or an ID from the tracker's milestones.";
	return { label: (label as string | undefined) ?? null, milestone: (milestone as string | undefined) ?? null };
}

/** The custom and saved filter IDs a list request names, or what is wrong with them. */
function checkedFilters(boardFilters: unknown, savedFilters: unknown): { filters: string[]; saved: string[] } | string {
	const filters = requestedBoardFilters(boardFilters);
	if (filters === null) return "The issue list names custom filters Timber cannot take: each ID is a whole number, and at most 20 apply.";
	const saved = requestedSavedFilters(savedFilters);
	if (saved === null) return "The issue list names saved filters Timber cannot take: each ID is a whole number, and at most 20 apply.";
	return { filters, saved };
}

/** Listing only for a repository in the app's list, only a list and a tracker the app knows, and only while Timber is ready. */
export function createIssueLister(options: IssueListerOptions): IssueLister {
	const { timber, isListed, environment, timeoutMs } = options;
	const fail = (message: string): IssueListResult => ({ ok: false, unsupported: false, message });
	const failFilters = (message: string): BoardFiltersResult => ({ ok: false, unsupported: false, message });
	const failSaved = (message: string): SavedFiltersResult => ({ ok: false, unsupported: false, message });
	const failPeople = (message: string): IssuePeopleResult => ({ ok: false, unsupported: false, message });
	const failMilestones = (message: string): MilestonesResult => ({ ok: false, unsupported: false, message });
	return {
		async list(request) {
			const checked = checkedListRequest(request);
			if (!checked.ok) return fail(checked.message);
			const { repository, list, tracker, filters, saved, label, milestone } = checked;
			return withReadyTimber({
				timber, isListed, repository, couldNot: `list the issues of ${repository}`, fail,
				run: executable => listIssues(executable, repository, list, tracker, environment ?? process.env, timeoutMs, filters, label, saved, milestone),
			});
		},
		async boardFilters(request) {
			const { repository, tracker } = (typeof request === "object" && request !== null ? request : {}) as Partial<BoardFiltersRequest>;
			if (typeof repository !== "string" || repository === "") return failFilters("The custom filters name no repository.");
			if (!knownTracker(tracker)) return failFilters("The custom filters name no tracker this app knows.");
			return withReadyTimber({
				timber, isListed, repository, couldNot: `list the custom filters of ${repository}`, fail: failFilters,
				run: executable => listBoardFilters(executable, repository, tracker, environment ?? process.env, timeoutMs),
			});
		},
		async savedFilters(request) {
			const checked = repositoryAndTracker(request);
			if (checked === null) return failSaved("The saved filters name no repository, or no tracker this app knows.");
			const { repository, tracker } = checked;
			return withReadyTimber({
				timber, isListed, repository, couldNot: `list the saved filters of ${repository}`, fail: failSaved,
				run: executable => listSavedFilters(executable, repository, tracker, environment ?? process.env, timeoutMs),
			});
		},
		async people(request) {
			const checked = repositoryAndTracker(request);
			if (checked === null) return failPeople("The people to assign name no repository, or no tracker this app knows.");
			const { repository, tracker } = checked;
			return withReadyTimber({
				timber, isListed, repository, couldNot: `list the people who can be assigned in ${repository}`, fail: failPeople,
				run: executable => listIssuePeople(executable, repository, tracker, environment ?? process.env, timeoutMs),
			});
		},
		async milestones(request) {
			const checked = repositoryAndTracker(request);
			if (checked === null) return failMilestones("The milestones name no repository, or no tracker this app knows.");
			const { repository, tracker } = checked;
			return withReadyTimber({
				timber, isListed, repository, couldNot: `list the milestones of ${repository}`, fail: failMilestones,
				run: executable => listMilestones(executable, repository, tracker, environment ?? process.env, timeoutMs),
			});
		},
	};
}
