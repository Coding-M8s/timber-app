import { ISSUE_TRACKERS } from "../shared/issue-trackers";
import { APP_ISSUES_COMMAND } from "../shared/issue-search";
import { ISSUE_LISTS, type IssueList, type IssueListRequest, type IssueListResult, intersectMySprint, isAssignedOptionUnknown, issueListArguments, readIssueListRecord } from "../shared/issue-lists";
import type { IssueTracker, TimberStatus } from "../shared/model";
import { type SavedFiltersRequest, type SavedFiltersResult, isFilterId, readSavedFiltersRecord, savedFiltersArguments } from "../shared/saved-filters";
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
	filters(request: SavedFiltersRequest): Promise<SavedFiltersResult>;
}

/**
 * Run `timber __app-issues <list> --tracker <tracker>` in a repository's
 * primary checkout and read its record. Timber is run as an executable plus
 * an argument array, never through a shell. Standard input is closed, so
 * Timber can never ask for a login. It changes no file, ref, or issue, and
 * does not take the repository's turn, so it never waits behind a command
 * that changes the repository.
 *
 * With `filter`, a saved filter's ID, the filter's issues are listed with
 * `filter <id>`, narrowed by the list's toggles.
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
	filter?: string,
): Promise<IssueListResult> {
	const output = await runTimberRecord({
		executable, arguments: issueListArguments(list, tracker, filter), folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
		command: APP_ISSUES_COMMAND, where: `in ${folder}`, tooLong: "a list of issues holds. Nothing was listed.",
	});
	if (!output.ok) return { ok: false, unsupported: false, message: output.message };
	// A Timber with saved filters has `--assigned`, so a filter's list never falls back.
	if (filter === undefined && list === "my-sprint" && isAssignedOptionUnknown(output.record, output.diagnostic, output.exitCode)) {
		const sprint = await listIssues(executable, folder, "sprint", tracker, environment, timeoutMs);
		// The assigned list is read only when the sprint's issues do not say whose they are.
		const needed = sprint.ok && sprint.outcome === "found" && sprint.issues.some(issue => issue.assignedToMe === null);
		const assigned = needed ? await listIssues(executable, folder, "assigned", tracker, environment, timeoutMs) : null;
		return intersectMySprint(sprint, assigned);
	}
	return readIssueListRecord(output.record, output.diagnostic, output.exitCode, list, tracker, filter);
}

/**
 * Run `timber __app-issues filters --tracker <tracker>` in a repository's
 * primary checkout and read the account's saved filters, the same way as a
 * list: no shell, standard input closed, nothing changed, nothing logged.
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

/** Listing only for a repository in the app's list, only a list and a tracker the app knows, and only while Timber is ready. */
export function createIssueLister(options: IssueListerOptions): IssueLister {
	const { timber, isListed, environment, timeoutMs } = options;
	const fail = (message: string): IssueListResult => ({ ok: false, unsupported: false, message });
	const failFilters = (message: string): SavedFiltersResult => ({ ok: false, unsupported: false, message });
	const knownTracker = (tracker: unknown): tracker is IssueTracker => typeof tracker === "string" && (ISSUE_TRACKERS as readonly string[]).includes(tracker);
	return {
		async list(request) {
			// The request comes over the bridge, so its shape is checked and not assumed.
			const { repository, list, tracker, filter } = (typeof request === "object" && request !== null ? request : {}) as Partial<IssueListRequest>;
			if (typeof repository !== "string" || repository === "") return fail("The issue list names no repository.");
			if (typeof list !== "string" || !(ISSUE_LISTS as readonly string[]).includes(list)) return fail("The issue list names no list this app knows.");
			if (!knownTracker(tracker)) return fail("The issue list names no tracker this app knows.");
			if (filter !== undefined && !isFilterId(filter)) return fail("The issue list names a saved filter whose ID is not a whole number.");
			return withReadyTimber({
				timber, isListed, repository, couldNot: `list the issues of ${repository}`, fail,
				run: executable => listIssues(executable, repository, list as IssueList, tracker, environment ?? process.env, timeoutMs, filter),
			});
		},
		async filters(request) {
			const { repository, tracker } = (typeof request === "object" && request !== null ? request : {}) as Partial<SavedFiltersRequest>;
			if (typeof repository !== "string" || repository === "") return failFilters("The saved filters name no repository.");
			if (!knownTracker(tracker)) return failFilters("The saved filters name no tracker this app knows.");
			return withReadyTimber({
				timber, isListed, repository, couldNot: `list the saved filters of ${repository}`, fail: failFilters,
				run: executable => listSavedFilters(executable, repository, tracker, environment ?? process.env, timeoutMs),
			});
		},
	};
}
