import { describe, expect, test } from "bun:test";
import type { WorktreeTextSearchResult } from "../src/shared/worktree-text-search";
import { askText, idleText, textInterrupted, withTextAnswer } from "../src/phone/text-search-state";

const found: WorktreeTextSearchResult = { outcome: "found", matches: [{ path: "a.ts", line: 3, column: 1, text: "x", cutBefore: false, cutAfter: false }], cut: null };
const stopped: WorktreeTextSearchResult = { outcome: "stopped" };

describe("asking for a text search", () => {
	test("an answer of the newest search is taken", async () => {
		expect(await askText(async () => found, () => true)).toEqual(found);
	});

	test("a stopped answer is asked once more, and the second answer is taken", async () => {
		const answers = [stopped, found];
		let asked = 0;
		expect(await askText(async () => answers[asked++]!, () => true)).toEqual(found);
		expect(asked).toBe(2);
	});

	test("stopped twice is interrupted, and never asked a third time", async () => {
		let asked = 0;
		expect(await askText(async () => (asked++, stopped), () => true)).toBe("interrupted");
		expect(asked).toBe(2);
	});

	test("an answer of a search that is no longer the newest is dropped, even when stopped", async () => {
		let asked = 0;
		expect(await askText(async () => (asked++, found), () => false)).toBeNull();
		expect(await askText(async () => (asked++, stopped), () => false)).toBeNull();
		expect(asked).toBe(2);
	});

	test("the newest search ends while it is asked again: the second answer is dropped", async () => {
		let newest = true;
		let asked = 0;
		const outcome = await askText(async () => {
			asked++;
			if (asked === 2) newest = false;
			return stopped;
		}, () => newest);
		expect(outcome).toBeNull();
	});
});

describe("the state an answer leaves", () => {
	test("rows are kept for the query that was asked, and a failure keeps the old rows and says why", () => {
		const first = withTextAnswer({ ...idleText(), searching: true }, "Alpha", true, found as Extract<WorktreeTextSearchResult, { outcome: "found" }>);
		expect(first).toMatchObject({ searching: false, problem: null, interrupted: false, found: { query: "Alpha", wholeWord: true, cut: null } });
		const failed = withTextAnswer({ ...first, searching: true }, "Alphab", false, { outcome: "failed", message: "Git went away." });
		expect(failed.found).toBe(first.found);
		expect(failed).toMatchObject({ searching: false, problem: "Git went away." });
		expect(withTextAnswer(first, "q", false, { outcome: "not-listed", message: "Not listed." }).problem).toBe("Not listed.");
	});

	test("interrupted keeps the rows and clears the problem", () => {
		const first = withTextAnswer(idleText(), "a", false, found as Extract<WorktreeTextSearchResult, { outcome: "found" }>);
		expect(textInterrupted({ ...first, searching: true })).toMatchObject({ searching: false, problem: null, interrupted: true, found: first.found });
	});
});
