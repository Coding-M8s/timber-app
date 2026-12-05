import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type SavedFiltersResult, readSavedFilter, readSavedFiltersRecord, savedFiltersArguments } from "../src/shared/saved-filters";
import { type IssueListResult, issueListArguments, isAssignedOptionUnknown, readIssueListRecord, requestedSavedFilters } from "../src/shared/issue-lists";

/**
 * Saved Jira filters (issue 664): `__app-issues filters`, and a list
 * narrowed by `--filter`. Recorded on Linux with standard input closed,
 * exactly as printed, except that local folders are written `/work/...`:
 *
 * From Timber's main branch (b914ea3, the merge of Coding-M8s/timber#278,
 * run from source), against a real Jira Cloud site with a team-managed
 * board, with names, keys, titles, and the site replaced and the list of
 * filters cut to four:
 * - `saved-filters-found.json`: `filters --tracker jira` (exit code 0).
 * - `board-filters-none-team-managed.json`: `board-filters --tracker jira` on the team-managed board (exit code 0).
 * - `open-filter-found.json`: `open --tracker jira --limit 3 --filter 10174` (exit code 0).
 * - `open-filter-not-found.json`: `open --tracker jira --filter 999999999` (exit code 1).
 *
 * From b914ea3 with an empty home and no tracker settings:
 * - `saved-filters-not-configured-github.json`: `filters --tracker github` (exit code 1).
 * - `saved-filters-sign-in-needed.json`: `filters --tracker jira` (exit code 1).
 * - `saved-filters-limit-refused.json`: `filters --tracker jira --limit 5` (exit code 1).
 * - `open-filter-not-configured-github.json`: `open --tracker github --filter 10174` (exit code 1).
 * - `open-filter-sign-in-needed.json`: `open --tracker jira --filter 10174` (exit code 1).
 *
 * From older Timbers:
 * - `saved-filters-found-0.4.0.json`: `filters --tracker jira` from the released 0.4.0 against the same site, its older shape (exit code 0).
 * - `saved-filters-sign-in-needed-0.4.0.json`, `saved-filters-not-configured-github-0.4.0.json`: the same from 0.4.0 with no settings (exit code 1).
 * - `saved-filters-unknown-query-a200a62.json`: `filters --tracker jira` from a200a62, between board custom filters and this list (exit code 1).
 * - `unknown-filter-option-0.4.0.stderr`: `open --tracker jira --filter 10174` from 0.4.0 (exit code 1, nothing on standard output).
 *
 * No filter shared by someone else was on the site, so the shared entries
 * are written here in the shape Timber's contract at b914ea3 gives.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-issue-lists", name), "utf8");

const foundFilters = (change: (record: Record<string, any>) => void = () => {}) => {
	const record: Record<string, any> = JSON.parse(fixture("saved-filters-found.json"));
	record.filters.push({ id: "10300", name: "Team triage", owner: "Priya Raman", mine: false, starred: false });
	change(record);
	return JSON.stringify(record);
};

const message = (result: IssueListResult | SavedFiltersResult): string => {
	if (result.ok) throw new Error(`Expected a failure, got ${result.outcome}`);
	return result.message;
};

describe("saved filters arguments and IDs", () => {
	test("the query names the tracker", () => {
		expect(savedFiltersArguments("jira")).toEqual(["__app-issues", "filters", "--tracker", "jira"]);
	});

	test("a list adds a --filter per ID, after any --board-filter", () => {
		expect(issueListArguments("open", "jira", [], null, ["10174"])).toEqual(["__app-issues", "open", "--tracker", "jira", "--limit", "50", "--filter", "10174"]);
		expect(issueListArguments("my-sprint", "jira", ["7"], null, ["10174", "10009"])).toEqual(["__app-issues", "sprint", "--tracker", "jira", "--assigned", "--board-filter", "7", "--filter", "10174", "--filter", "10009"]);
	});

	test("a request names at most 20 whole-number IDs, each once", () => {
		expect(requestedSavedFilters(undefined)).toEqual([]);
		expect(requestedSavedFilters(["10174", "10174", "1"])).toEqual(["10174", "1"]);
		expect(requestedSavedFilters(Array.from({ length: 21 }, (_, index) => String(index + 1)))).toBeNull();
		for (const bad of ["1", ["0"], ["filter = 1"], [10174], null]) expect(requestedSavedFilters(bad)).toBeNull();
	});

	test("a 0.4.0 without --filter is not mistaken for one without --assigned", () => {
		expect(isAssignedOptionUnknown("", fixture("unknown-filter-option-0.4.0.stderr"), 1)).toBe(false);
	});
});

describe("readSavedFiltersRecord", () => {
	test("reads the filters in Timber's order with owner, mine, and starred", () => {
		const result = readSavedFiltersRecord(foundFilters(), "", 0, "jira");
		expect(result).toEqual({
			ok: true, outcome: "found", truncated: false,
			filters: [
				{ id: "10009", name: "Assigned tickets", owner: "Sample Owner", mine: true, starred: true },
				{ id: "10012", name: "Blocked Tickets", owner: "Sample Owner", mine: true, starred: true },
				{ id: "10174", name: "Needs My attention", owner: "Sample Owner", mine: true, starred: true },
				{ id: "10010", name: "Unassigned tickets", owner: "Sample Owner", mine: true, starred: true },
				{ id: "10300", name: "Team triage", owner: "Priya Raman", mine: false, starred: false },
			],
		});
	});

	test("reads the recorded answer as it is", () => {
		const result = readSavedFiltersRecord(fixture("saved-filters-found.json"), "", 0, "jira");
		expect(result.ok && result.outcome === "found" && result.filters.map(filter => filter.id)).toEqual(["10009", "10012", "10174", "10010"]);
	});

	test("keeps truncated, a blank or missing owner as null, and a filter listed twice once", () => {
		const result = readSavedFiltersRecord(foundFilters(record => {
			record.truncated = true;
			record.filters = [{ id: "5", name: " ", owner: "  ", mine: false, starred: false }, { id: "6", name: "Six", owner: null, mine: false, starred: true }, { id: "5", name: "Again", owner: "X", mine: true, starred: true }];
		}), "", 0, "jira");
		expect(result).toEqual({ ok: true, outcome: "found", truncated: true, filters: [{ id: "5", name: "Filter 5", owner: null, mine: false, starred: false }, { id: "6", name: "Six", owner: null, mine: false, starred: true }] });
	});

	test("none at all is found with no filters", () => {
		expect(readSavedFiltersRecord(foundFilters(record => { record.filters = []; }), "", 0, "jira")).toEqual({ ok: true, outcome: "found", filters: [], truncated: false });
	});

	test("reads Timber's failures with its reason", () => {
		expect(readSavedFiltersRecord(fixture("saved-filters-not-configured-github.json"), "", 1, "github")).toEqual({ ok: true, outcome: "failed", reason: "not-configured", diagnostic: "Saved filters are a Jira feature; Timber reads none from GitHub." });
		const signIn = readSavedFiltersRecord(fixture("saved-filters-sign-in-needed.json"), "", 1, "jira");
		expect(signIn.ok && signIn.outcome === "failed" && signIn.reason).toBe("sign-in-needed");
	});

	test("0.4.0's older filters, found or failed, and a200a62's unknown query are unsupported", () => {
		for (const [name, exit, tracker] of [["saved-filters-found-0.4.0.json", 0, "jira"], ["saved-filters-sign-in-needed-0.4.0.json", 1, "jira"], ["saved-filters-not-configured-github-0.4.0.json", 1, "github"], ["saved-filters-unknown-query-a200a62.json", 1, "jira"]] as const) {
			const result = readSavedFiltersRecord(fixture(name), "", exit, tracker);
			expect(!result.ok && result.unsupported).toBe(true);
		}
	});

	test("refuses a record that does not hold together", () => {
		expect(message(readSavedFiltersRecord(foundFilters(), "", 1, "jira"))).toContain("does not match its outcome");
		expect(message(readSavedFiltersRecord(foundFilters(), "", 0, "github"))).toContain("another tracker");
		expect(message(readSavedFiltersRecord(foundFilters(record => { record.query = "board-filters"; }), "", 0, "jira"))).toContain("another list");
		expect(message(readSavedFiltersRecord(foundFilters(record => { record.issues = [{}]; }), "", 0, "jira"))).toContain("fields do not match");
		expect(message(readSavedFiltersRecord(foundFilters(record => { record.filters[0].mine = "yes"; }), "", 0, "jira"))).toContain("cannot be read");
		expect(message(readSavedFiltersRecord(foundFilters(record => { record.filters[0].id = "01"; }), "", 0, "jira"))).toContain("cannot be read");
		expect(message(readSavedFiltersRecord(fixture("saved-filters-limit-refused.json"), "", 1, "jira"))).toContain("another tracker");
	});

	test("a single filter must carry owner, mine, and starred", () => {
		expect(readSavedFilter({ id: "1", name: "A", owner: null, mine: true, starred: false })).toEqual({ id: "1", name: "A", owner: null, mine: true, starred: false });
		expect(readSavedFilter({ id: "1", name: "A", owner: "B", starred: true, ownedByMe: true })).toBeNull();
	});
});

describe("a list narrowed by saved filters", () => {
	test("reads the recorded answer with the filters applied", () => {
		const result = readIssueListRecord(fixture("open-filter-found.json"), "", 0, "open", "jira", [], ["10174"]);
		expect(result.ok && result.outcome === "found" && result.savedFilters).toEqual([{ id: "10174", name: "Needs My attention" }]);
		expect(result.ok && result.outcome === "found" && result.issues.map(issue => issue.key)).toEqual(["ABU-101", "ABU-102", "ABU-103"]);
		expect(result.ok && result.outcome === "found" && result.truncated).toBe(true);
	});

	test("a plain list does not read the field", () => {
		const result = readIssueListRecord(fixture("open-filter-found.json"), "", 0, "open", "jira");
		expect(result.ok && result.outcome === "found" && result.savedFilters).toBeUndefined();
	});

	test("refuses a record naming other filters", () => {
		expect(message(readIssueListRecord(fixture("open-filter-found.json"), "", 0, "open", "jira", [], ["10009"]))).toContain("other saved filters");
		expect(message(readIssueListRecord(fixture("open-filter-found.json"), "", 0, "open", "jira", [], ["10174", "10009"]))).toContain("other saved filters");
	});

	test("reads both kinds together", () => {
		const record = JSON.parse(fixture("open-filter-found.json"));
		record.boardFilters = [{ id: "7", name: "To Do", description: null }];
		const result = readIssueListRecord(JSON.stringify(record), "", 0, "open", "jira", ["7"], ["10174"]);
		expect(result.ok && result.outcome === "found" && [result.boardFilters, result.savedFilters]).toEqual([[{ id: "7", name: "To Do" }], [{ id: "10174", name: "Needs My attention" }]]);
	});

	test("an empty narrowed list is found with no issues", () => {
		const record = JSON.parse(fixture("open-filter-found.json"));
		record.issues = [];
		record.truncated = false;
		expect(readIssueListRecord(JSON.stringify(record), "", 0, "open", "jira", [], ["10174"])).toEqual({ ok: true, outcome: "found", issues: [], truncated: false, sprint: null, savedFilters: [{ id: "10174", name: "Needs My attention" }] });
	});

	test("reads Timber's failures for --filter", () => {
		const notFound = readIssueListRecord(fixture("open-filter-not-found.json"), "", 1, "open", "jira", [], ["999999999"]);
		expect(notFound.ok && notFound.outcome === "failed" && notFound.reason).toBe("not-found");
		const github = readIssueListRecord(fixture("open-filter-not-configured-github.json"), "", 1, "open", "github", [], ["10174"]);
		expect(github.ok && github.outcome === "failed" && github.reason).toBe("not-configured");
		const signIn = readIssueListRecord(fixture("open-filter-sign-in-needed.json"), "", 1, "open", "jira", [], ["10174"]);
		expect(signIn.ok && signIn.outcome === "failed" && signIn.reason).toBe("sign-in-needed");
	});

	test("the team-managed board's custom filters are none", async () => {
		const { readBoardFiltersRecord } = await import("../src/shared/board-filters");
		expect(readBoardFiltersRecord(fixture("board-filters-none-team-managed.json"), "", 0, "jira")).toEqual({ ok: true, outcome: "found", filters: [] });
	});
});
