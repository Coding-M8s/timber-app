import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type IssueListResult, issueListArguments, readIssueListRecord } from "../src/shared/issue-lists";
import { type SavedFiltersResult, isFilterId, readSavedFiltersRecord, savedFiltersArguments } from "../src/shared/saved-filters";

/**
 * Saved Jira filters (issue 538): `__app-issues filters`, and one filter's
 * issues with `filter <id>`. Recorded on Linux with standard input closed,
 * exactly as printed, except that local folders are written `/work/...`:
 *
 * - `filters-unknown-query-0.3.0.json`: `filters --tracker jira` from the released Timber 0.3.0, which has no such query (exit code 1).
 * - `filters-not-configured-github.json`: `filters --tracker github` from Timber's main branch (3a5f3fb) (exit code 1).
 * - `filter-jira-sign-in-needed.json`: `filter 77 --tracker jira --assigned --sprint` from 3a5f3fb with no Jira set up (exit code 1).
 *
 * The found records are written here in the shape Timber's own tests
 * expect of 3a5f3fb (tests/app-issues.integration.test.ts there), since no
 * real Jira site was at hand.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-lists", name), "utf8");

/** `filters --tracker jira` as Timber's tests at 3a5f3fb expect it, with starred filters first and each once. */
const foundFilters = (change: (record: Record<string, any>) => void = () => {}) => {
	const record: Record<string, any> = {
		schemaVersion: 1, repository: null, query: "filters", tracker: "jira", outcome: "found", sprint: null, filter: null,
		filters: [
			{ id: "20", name: "Team bugs", owner: "Owner 20", starred: true, ownedByMe: false },
			{ id: "10", name: "Release 3.2 blockers", owner: "Owner 10", starred: true, ownedByMe: true },
			{ id: "40", name: "alpha", owner: null, starred: false, ownedByMe: true },
		],
		issues: [], truncated: false, unblockedPartial: false, reason: null, diagnostic: null,
	};
	change(record);
	return JSON.stringify(record);
};

const jiraIssue = (key: string, category: "open" | "in-progress" | "closed", assignedToMe: boolean) => ({
	tracker: "jira", key, url: `https://example.atlassian.net/browse/${key}`, title: `Issue ${key}`, assignee: assignedToMe ? "Alex Doe" : null,
	status: { name: category === "closed" ? "Done" : category === "open" ? "To Do" : "In Progress", category },
	worktree: null, pullRequests: [], assignedToMe, blockedBy: [], blocked: false,
});

/** `filter 77` as Timber prints it, found, with a done issue among its issues. */
const foundFilter = (change: (record: Record<string, any>) => void = () => {}) => {
	const record: Record<string, any> = {
		schemaVersion: 1, repository: null, query: "filter", tracker: "jira", outcome: "found", sprint: null, filter: { id: "77", name: "Release blockers" }, filters: [],
		issues: [jiraIssue("TIM-1", "open", true), jiraIssue("TIM-2", "closed", false)],
		truncated: false, unblockedPartial: false, reason: null, diagnostic: null,
	};
	change(record);
	return JSON.stringify(record);
};

const message = (result: IssueListResult | SavedFiltersResult): string => {
	if (result.ok) throw new Error(`Expected a failure, got ${result.outcome}`);
	return result.message;
};

describe("the arguments", () => {
	test("filters names its tracker; filter names the ID, the tracker, each toggle, and the cap", () => {
		expect(savedFiltersArguments("jira")).toEqual(["__app-issues", "filters", "--tracker", "jira"]);
		expect(issueListArguments("open", "jira", "77")).toEqual(["__app-issues", "filter", "77", "--tracker", "jira", "--limit", "50"]);
		expect(issueListArguments("assigned", "jira", "77")).toEqual(["__app-issues", "filter", "77", "--tracker", "jira", "--assigned", "--limit", "50"]);
		expect(issueListArguments("sprint", "jira", "77")).toEqual(["__app-issues", "filter", "77", "--tracker", "jira", "--sprint", "--limit", "50"]);
		expect(issueListArguments("my-sprint", "jira", "77")).toEqual(["__app-issues", "filter", "77", "--tracker", "jira", "--assigned", "--sprint", "--limit", "50"]);
	});

	test("a filter's ID is Timber's: a whole number of 1 to 18 digits, not starting with 0", () => {
		for (const id of ["1", "77", "123456789012345678"]) expect(isFilterId(id)).toBe(true);
		for (const id of ["0", "077", "1234567890123456789", "-1", "7 OR 1=1", "", 77, null]) expect(isFilterId(id)).toBe(false);
	});
});

describe("readSavedFiltersRecord", () => {
	test("reads the account's filters in Timber's order", () => {
		expect(readSavedFiltersRecord(foundFilters(), "", 0, "jira")).toEqual({
			ok: true, outcome: "found", filters: [
				{ id: "20", name: "Team bugs", owner: "Owner 20", starred: true, ownedByMe: false },
				{ id: "10", name: "Release 3.2 blockers", owner: "Owner 10", starred: true, ownedByMe: true },
				{ id: "40", name: "alpha", owner: null, starred: false, ownedByMe: true },
			],
		});
	});

	test("no filters at all is found and empty; a filter listed twice is kept once, where it first shows", () => {
		expect(readSavedFiltersRecord(foundFilters(record => { record.filters = []; }), "", 0, "jira")).toEqual({ ok: true, outcome: "found", filters: [] });
		const twice = readSavedFiltersRecord(foundFilters(record => { record.filters.push({ ...record.filters[0], starred: false }); }), "", 0, "jira");
		expect(twice.ok && twice.outcome === "found" && twice.filters.map(filter => filter.id)).toEqual(["20", "10", "40"]);
	});

	test("a Timber without the query, such as 0.3.0, or without __app-issues, cannot list saved filters", () => {
		expect(readSavedFiltersRecord(fixture("filters-unknown-query-0.3.0.json"), "", 1, "jira")).toMatchObject({ ok: false, unsupported: true });
		expect(readSavedFiltersRecord("", fixture("unknown-command-0.1.3.stderr"), 1, "jira")).toMatchObject({ ok: false, unsupported: true });
	});

	test("GitHub and Linear answer not-configured with Timber's words", () => {
		expect(readSavedFiltersRecord(fixture("filters-not-configured-github.json"), "", 1, "github")).toEqual({
			ok: true, outcome: "failed", reason: "not-configured", diagnostic: "Saved filters are a Jira feature for now; Timber reads none from GitHub.",
		});
	});

	test("refuses a record about another list or tracker, a filter it cannot read, and fields that do not match", () => {
		expect(message(readSavedFiltersRecord(foundFilters(record => { record.query = "open"; }), "", 0, "jira"))).toContain("another list");
		expect(message(readSavedFiltersRecord(foundFilters(), "", 0, "github"))).toContain("another tracker");
		expect(message(readSavedFiltersRecord(foundFilters(record => { record.filters[0].id = "07"; }), "", 0, "jira"))).toContain("a filter in it cannot be read");
		expect(message(readSavedFiltersRecord(foundFilters(record => { record.filters[0].starred = "yes"; }), "", 0, "jira"))).toContain("a filter in it cannot be read");
		expect(message(readSavedFiltersRecord(foundFilters(), "", 1, "jira"))).toContain("does not match its outcome");
		expect(message(readSavedFiltersRecord(foundFilters(record => { record.filters = null; }), "", 0, "jira"))).toContain("do not match its outcome");
		expect(message(readSavedFiltersRecord(foundFilters(record => { record.outcome = "none"; }), "", 0, "jira"))).toContain("not one this app knows");
		// A failed record whose query is null exits with 1; with 0 it is not a Timber without the query.
		expect(readSavedFiltersRecord(fixture("filters-unknown-query-0.3.0.json"), "", 0, "jira")).toMatchObject({ ok: false, unsupported: false });
	});

	test("an unnamed filter gets its ID as a name; control characters are not shown", () => {
		const result = readSavedFiltersRecord(foundFilters(record => { record.filters = [{ id: "5", name: "  ", owner: "", starred: true, ownedByMe: false }, { id: "6", name: "Bad\u001b[31m", owner: null, starred: true, ownedByMe: false }]; }), "", 0, "jira");
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		expect(result.filters[0]).toEqual({ id: "5", name: "Filter 5", owner: null, starred: true, ownedByMe: false });
		expect(result.filters[1]!.name).not.toContain("\u001b");
	});
});

describe("readIssueListRecord for a saved filter's issues", () => {
	test("reads the filter's issues, done ones included, and names the filter", () => {
		const result = readIssueListRecord(foundFilter(), "", 0, "open", "jira", "77");
		expect(result).toMatchObject({ ok: true, outcome: "found", sprint: null, truncated: false, filter: { id: "77", name: "Release blockers" } });
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		expect(result.issues.map(issue => issue.key)).toEqual(["TIM-1", "TIM-2"]);
	});

	test("with Current sprint on, the sprint is named, and none means no sprint is current", () => {
		const sprint = { name: "TIM Sprint 14", source: "jira-board" };
		expect(readIssueListRecord(foundFilter(record => { record.sprint = sprint; }), "", 0, "sprint", "jira", "77")).toMatchObject({ outcome: "found", sprint, filter: { id: "77" } });
		expect(message(readIssueListRecord(foundFilter(), "", 0, "sprint", "jira", "77"))).toContain("its sprint cannot be read");
		expect(message(readIssueListRecord(foundFilter(record => { record.sprint = sprint; }), "", 0, "open", "jira", "77"))).toContain("do not match its outcome");
		const none = foundFilter(record => Object.assign(record, { outcome: "none", issues: [], filter: null }));
		expect(readIssueListRecord(none, "", 0, "my-sprint", "jira", "77")).toEqual({ ok: true, outcome: "none" });
		expect(message(readIssueListRecord(none, "", 0, "assigned", "jira", "77"))).toContain("do not match its outcome");
	});

	test("with Assigned to me on, every issue must be marked as mine", () => {
		const mine = foundFilter(record => { record.issues = [record.issues[0]]; });
		expect(readIssueListRecord(mine, "", 0, "assigned", "jira", "77")).toMatchObject({ ok: true, outcome: "found" });
		expect(message(readIssueListRecord(foundFilter(), "", 0, "assigned", "jira", "77"))).toContain("not assigned to you");
	});

	test("refuses a record of another list or filter, and a plain list's record for a filter", () => {
		expect(message(readIssueListRecord(foundFilter(record => { record.filter.id = "78"; }), "", 0, "open", "jira", "77"))).toContain("another filter");
		expect(message(readIssueListRecord(foundFilter(record => { record.filter = null; }), "", 0, "open", "jira", "77"))).toContain("another filter");
		expect(message(readIssueListRecord(foundFilter(record => { record.query = "open"; }), "", 0, "open", "jira", "77"))).toContain("another list");
		// And a filter's record is not taken for a plain list.
		expect(message(readIssueListRecord(foundFilter(), "", 0, "open", "jira"))).toContain("another list");
	});

	test("a failure is read as for any list, recorded from Timber's main branch", () => {
		expect(readIssueListRecord(fixture("filter-jira-sign-in-needed.json"), "", 1, "my-sprint", "jira", "77")).toMatchObject({ ok: true, outcome: "failed", reason: "sign-in-needed" });
		const gone = foundFilter(record => Object.assign(record, { outcome: "failed", issues: [], filter: null, reason: "not-found", diagnostic: "Jira has no saved filter 77, or it is not shared with you." }));
		expect(readIssueListRecord(gone, "", 1, "open", "jira", "77")).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
	});
});
