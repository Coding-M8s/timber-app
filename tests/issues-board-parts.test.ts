import { describe, expect, test } from "bun:test";
import { boardSummary, boardWord } from "../src/mainview/components/issues-board-parts";
import { LIST_NOT_READ, describeListFailure, describeListSummary } from "../src/mainview/issue-board-format";
import type { BoardRead, GoodRead } from "../src/mainview/store/issue-board";

const good: GoodRead = { result: { ok: true, outcome: "found", issues: [], truncated: false, sprint: null }, at: 1 };
const none: GoodRead = { result: { ok: true, outcome: "none" }, at: 1 };
const failed: BoardRead = { result: { ok: true, outcome: "failed", reason: "offline", diagnostic: "no network" }, at: 2 };
const unread: BoardRead = { result: { ok: false, unsupported: false, message: "Timber did not answer" }, at: 2 };

describe("the word beside the board's title", () => {
	test("says the latest read failed while the last good list stays", () => {
		expect(boardWord({ good, latest: failed, tracker: "jira" })).toEqual({ text: describeListFailure("offline", "jira").word, title: "no network" });
		expect(boardWord({ good, latest: unread, tracker: "jira" })).toEqual({ text: LIST_NOT_READ, title: "Timber did not answer" });
	});

	test("says nothing when the latest read is the good one, or nothing is known", () => {
		expect(boardWord({ good, latest: good, tracker: "jira" })).toBeNull();
		expect(boardWord({ good: null, latest: failed, tracker: "jira" })).toBeNull();
		expect(boardWord({ good, latest: null, tracker: "jira" })).toBeNull();
		expect(boardWord({ good, latest: failed, tracker: null })).toBeNull();
		expect(boardWord({ good, latest: { result: { ok: true, outcome: "none" }, at: 3 }, tracker: "jira" })).toBeNull();
	});
});

describe("the line under the board's title", () => {
	test("sums up the good list", () => {
		expect(boardSummary({ good, tracker: "jira", list: "assigned", filters: [], savedFilters: [] })).toBe(describeListSummary("assigned", "jira", null, 0, false, false));
		const partial: GoodRead = { result: { ok: true, outcome: "found", issues: [], truncated: true, sprint: null, partial: true }, at: 1 };
		expect(boardSummary({ good: partial, tracker: "jira", list: "my-sprint", filters: [], savedFilters: [] })).toBe(describeListSummary("my-sprint", "jira", null, 0, true, true));
	});

	test("a sprint list with no current sprint says so, and another empty list sums up as empty", () => {
		expect(boardSummary({ good: none, tracker: "jira", list: "sprint", filters: [], savedFilters: [] })).toBe("No current sprint in Jira");
		expect(boardSummary({ good: none, tracker: "github", list: "assigned", filters: [], savedFilters: [] })).toBe(describeListSummary("assigned", "github", null, 0, false));
	});

	test("is not there without a good list, a tracker, and a list", () => {
		expect(boardSummary({ good: null, tracker: "jira", list: "sprint", filters: [], savedFilters: [] })).toBeNull();
		expect(boardSummary({ good, tracker: null, list: "sprint", filters: [], savedFilters: [] })).toBeNull();
		expect(boardSummary({ good, tracker: "jira", list: null, filters: [], savedFilters: [] })).toBeNull();
	});
});
