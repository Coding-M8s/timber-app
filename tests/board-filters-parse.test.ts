import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type BoardFiltersResult, boardFiltersArguments, isFilterId, readBoardFiltersRecord } from "../src/shared/board-filters";
import { type IssueListResult, issueListArguments, readIssueListRecord, requestedBoardFilters } from "../src/shared/issue-lists";

/**
 * A Jira board's custom filters (issue 628): `__app-issues board-filters`,
 * and a list narrowed by `--board-filter`. Recorded on Linux with standard
 * input closed, exactly as printed, except that local folders are written
 * `/work/...`:
 *
 * - `board-filters-unknown-query-0.4.0.json`: `board-filters --tracker jira` from the released Timber 0.4.0, which has no such query (exit code 1).
 * - `board-filters-not-configured-github.json`: `board-filters --tracker github` from Timber's main branch (a200a62) (exit code 1).
 * - `board-filters-no-board.json`: `board-filters --tracker jira` from a200a62 with no `[jira].board` (exit code 1).
 * - `open-board-filter-no-board.json`: `open --tracker jira --board-filter 77 --board-filter 78` from a200a62 with no `[jira].board` (exit code 1).
 * - `unknown-board-filter-option-0.4.0.stderr`: `open --tracker jira --board-filter 77` from 0.4.0, which has no such option (exit code 1, nothing on standard output).
 *
 * The found records are written here in the shape Timber's own tests at
 * a200a62 expect (tests/app-issues.integration.test.ts there), since no
 * real Jira site was at hand.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-lists", name), "utf8");

/** `board-filters --tracker jira` as Timber's tests at a200a62 expect it, in board order. */
const foundFilters = (change: (record: Record<string, any>) => void = () => {}) => {
	const record: Record<string, any> = {
		schemaVersion: 1, repository: null, query: "board-filters", tracker: "jira", outcome: "found", sprint: null,
		boardFilters: [
			{ id: "20", name: "To Do", description: null },
			{ id: "10", name: "Needs my attention", description: "Mine, or nobody's" },
			{ id: "40", name: "Bugs", description: "" },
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

/** `open --board-filter 10 --board-filter 20` as Timber prints it, found, naming the filters applied in board order. */
const foundList = (change: (record: Record<string, any>) => void = () => {}) => {
	const record: Record<string, any> = {
		schemaVersion: 1, repository: null, query: "open", tracker: "jira", outcome: "found", sprint: null,
		boardFilters: [{ id: "20", name: "To Do", description: null }, { id: "10", name: "Needs my attention", description: null }],
		issues: [jiraIssue("TIM-1", "open", true), jiraIssue("TIM-2", "open", false)],
		truncated: false, unblockedPartial: false, reason: null, diagnostic: null,
	};
	change(record);
	return JSON.stringify(record);
};

const message = (result: IssueListResult | BoardFiltersResult): string => {
	if (result.ok) throw new Error(`Expected a failure, got ${result.outcome}`);
	return result.message;
};

describe("the arguments", () => {
	test("board-filters names its tracker; each ticked filter adds a --board-filter to the list's own arguments", () => {
		expect(boardFiltersArguments("jira")).toEqual(["__app-issues", "board-filters", "--tracker", "jira"]);
		expect(issueListArguments("open", "jira", ["10", "20"])).toEqual(["__app-issues", "open", "--tracker", "jira", "--limit", "50", "--board-filter", "10", "--board-filter", "20"]);
		expect(issueListArguments("assigned", "jira", ["10"])).toEqual(["__app-issues", "assigned", "--tracker", "jira", "--limit", "50", "--board-filter", "10"]);
		expect(issueListArguments("sprint", "jira", ["10"])).toEqual(["__app-issues", "sprint", "--tracker", "jira", "--board-filter", "10"]);
		expect(issueListArguments("my-sprint", "jira", ["10"])).toEqual(["__app-issues", "sprint", "--tracker", "jira", "--assigned", "--board-filter", "10"]);
		expect(issueListArguments("open", "jira", [])).toEqual(issueListArguments("open", "jira"));
	});

	test("a filter's ID is Timber's: a whole number of 1 to 18 digits, not starting with 0", () => {
		for (const id of ["1", "77", "123456789012345678"]) expect(isFilterId(id)).toBe(true);
		for (const id of ["0", "077", "1234567890123456789", "-1", "7 OR 1=1", "", 77, null]) expect(isFilterId(id)).toBe(false);
	});

	test("a request names at most 20 filters, each a valid ID, kept once", () => {
		expect(requestedBoardFilters(undefined)).toEqual([]);
		expect(requestedBoardFilters(["1", "2", "1"])).toEqual(["1", "2"]);
		expect(requestedBoardFilters(Array.from({ length: 20 }, (_, index) => String(index + 1)))).toHaveLength(20);
		expect(requestedBoardFilters(Array.from({ length: 21 }, (_, index) => String(index + 1)))).toBeNull();
		for (const bad of ["1", ["0"], ["7 OR 1=1"], ["--sprint"], [77], null]) expect(requestedBoardFilters(bad)).toBeNull();
	});
});

describe("readBoardFiltersRecord", () => {
	test("reads the board's filters in board order, a blank description as none", () => {
		expect(readBoardFiltersRecord(foundFilters(), "", 0, "jira")).toEqual({
			ok: true, outcome: "found", filters: [
				{ id: "20", name: "To Do", description: null },
				{ id: "10", name: "Needs my attention", description: "Mine, or nobody's" },
				{ id: "40", name: "Bugs", description: null },
			],
		});
	});

	test("a board without filters is found and empty; a filter listed twice is kept once, where it first shows", () => {
		expect(readBoardFiltersRecord(foundFilters(record => { record.boardFilters = []; }), "", 0, "jira")).toEqual({ ok: true, outcome: "found", filters: [] });
		const twice = readBoardFiltersRecord(foundFilters(record => { record.boardFilters.push({ ...record.boardFilters[0], name: "Again" }); }), "", 0, "jira");
		expect(twice.ok && twice.outcome === "found" && twice.filters.map(filter => filter.id)).toEqual(["20", "10", "40"]);
	});

	test("a Timber without the query, such as 0.4.0, or without __app-issues, cannot list custom filters", () => {
		expect(readBoardFiltersRecord(fixture("board-filters-unknown-query-0.4.0.json"), "", 1, "jira")).toMatchObject({ ok: false, unsupported: true });
		expect(readBoardFiltersRecord("", fixture("unknown-command-0.1.3.stderr"), 1, "jira")).toMatchObject({ ok: false, unsupported: true });
	});

	test("GitHub, and Jira without a board, answer not-configured with Timber's words", () => {
		expect(readBoardFiltersRecord(fixture("board-filters-not-configured-github.json"), "", 1, "github")).toEqual({
			ok: true, outcome: "failed", reason: "not-configured", diagnostic: "Board custom filters are a Jira feature; Timber reads none from GitHub.",
		});
		expect(readBoardFiltersRecord(fixture("board-filters-no-board.json"), "", 1, "jira")).toEqual({
			ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No Jira board is configured. Set [jira].board to a board to use its custom filters.",
		});
	});

	test("refuses a record about another list or tracker, a filter it cannot read, and fields that do not match", () => {
		expect(message(readBoardFiltersRecord(foundFilters(record => { record.query = "open"; }), "", 0, "jira"))).toContain("another list");
		expect(message(readBoardFiltersRecord(foundFilters(), "", 0, "github"))).toContain("another tracker");
		expect(message(readBoardFiltersRecord(foundFilters(record => { record.boardFilters[0].id = "07"; }), "", 0, "jira"))).toContain("a filter in it cannot be read");
		expect(message(readBoardFiltersRecord(foundFilters(record => { record.boardFilters[0].description = 3; }), "", 0, "jira"))).toContain("a filter in it cannot be read");
		expect(message(readBoardFiltersRecord(foundFilters(record => { record.boardFilters = null; }), "", 0, "jira"))).toContain("a filter in it cannot be read");
		expect(message(readBoardFiltersRecord(foundFilters(), "", 1, "jira"))).toContain("does not match its outcome");
		expect(message(readBoardFiltersRecord(foundFilters(record => { record.reason = "failed"; }), "", 0, "jira"))).toContain("do not match its outcome");
		expect(message(readBoardFiltersRecord(foundFilters(record => { record.truncated = true; }), "", 0, "jira"))).toContain("do not match its outcome");
		expect(message(readBoardFiltersRecord(foundFilters(record => { record.issues = [{}]; }), "", 0, "jira"))).toContain("do not match its outcome");
		expect(message(readBoardFiltersRecord(foundFilters(record => { record.outcome = "none"; }), "", 0, "jira"))).toContain("not one this app knows");
		// A failed record whose query is null exits with 1; with 0 it is not a Timber without the query.
		expect(readBoardFiltersRecord(fixture("board-filters-unknown-query-0.4.0.json"), "", 0, "jira")).toMatchObject({ ok: false, unsupported: false });
	});

	test("an unnamed filter gets its ID as a name; control characters are not shown; a long description is cut short", () => {
		const result = readBoardFiltersRecord(foundFilters(record => {
			record.boardFilters = [{ id: "5", name: "  ", description: null }, { id: "6", name: "Bad\u001b[31m", description: "x".repeat(1000) }];
		}), "", 0, "jira");
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		expect(result.filters[0]).toEqual({ id: "5", name: "Filter 5", description: null });
		expect(result.filters[1]!.name).not.toContain("\u001b");
		expect(Array.from(result.filters[1]!.description!).length).toBe(300);
	});
});

describe("readIssueListRecord for a list narrowed by custom filters", () => {
	test("reads the board's issues and names the filters applied, in board order", () => {
		const result = readIssueListRecord(foundList(), "", 0, "open", "jira", ["10", "20"]);
		expect(result).toMatchObject({ ok: true, outcome: "found", sprint: null, truncated: false, boardFilters: [{ id: "20", name: "To Do" }, { id: "10", name: "Needs my attention" }] });
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		expect(result.issues.map(issue => issue.key)).toEqual(["TIM-1", "TIM-2"]);
	});

	test("an empty match is found with no issues; none only for a sprint list with no sprint current", () => {
		expect(readIssueListRecord(foundList(record => { record.issues = []; }), "", 0, "open", "jira", ["10", "20"])).toMatchObject({ ok: true, outcome: "found", issues: [] });
		const none = foundList(record => Object.assign(record, { query: "sprint", outcome: "none", issues: [], boardFilters: [] }));
		expect(readIssueListRecord(none, "", 0, "sprint", "jira", ["10", "20"])).toEqual({ ok: true, outcome: "none" });
	});

	test("refuses a found record that applied other filters, or names none", () => {
		expect(message(readIssueListRecord(foundList(), "", 0, "open", "jira", ["10"]))).toContain("other custom filters");
		expect(message(readIssueListRecord(foundList(), "", 0, "open", "jira", ["10", "30"]))).toContain("other custom filters");
		expect(message(readIssueListRecord(foundList(record => { record.boardFilters = []; }), "", 0, "open", "jira", ["10", "20"]))).toContain("other custom filters");
		expect(message(readIssueListRecord(foundList(record => { delete record.boardFilters; }), "", 0, "open", "jira", ["10", "20"]))).toContain("other custom filters");
	});

	test("without filters asked for, the field is not read, as an older Timber has none", () => {
		expect(readIssueListRecord(foundList(), "", 0, "open", "jira")).not.toHaveProperty("boardFilters");
		expect(readIssueListRecord(foundList(record => { delete record.boardFilters; }), "", 0, "open", "jira")).toMatchObject({ ok: true, outcome: "found" });
	});

	test("with both toggles, every issue must still be mine", () => {
		const sprint = { name: "TIM Sprint 14", source: "jira-board" };
		const mine = foundList(record => Object.assign(record, { query: "sprint", sprint, issues: [record.issues[0]] }));
		expect(readIssueListRecord(mine, "", 0, "my-sprint", "jira", ["10", "20"])).toMatchObject({ ok: true, outcome: "found", sprint });
		const both = foundList(record => Object.assign(record, { query: "sprint", sprint }));
		expect(message(readIssueListRecord(both, "", 0, "my-sprint", "jira", ["10", "20"]))).toContain("not assigned to you");
	});

	test("a failure is read as for any list, recorded from Timber's main branch", () => {
		expect(readIssueListRecord(fixture("open-board-filter-no-board.json"), "", 1, "open", "jira", ["77", "78"])).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
		const gone = foundList(record => Object.assign(record, { outcome: "failed", issues: [], boardFilters: [], reason: "not-found", diagnostic: "The Jira board has no custom filter 77." }));
		expect(readIssueListRecord(gone, "", 1, "open", "jira", ["77"])).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
	});
});
