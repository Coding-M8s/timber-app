import { describe, expect, test } from "bun:test";
import { NO_PAGES, pagesAfter, pagesReading, wantsMore } from "../src/mainview/commit-graph-pages";
import { HISTORY_LIMIT, type CommitSummary } from "../src/shared/commit-history";

/** The commit graph's pages as each answer leaves them (issue 836). */

const commit = (hash: string, parents: string[]): CommitSummary => ({ hash, parents, author: "Ada", at: 0, subject: hash, refs: [] });
const MAIN = () => null;

describe("the commit graph's pages", () => {
	test("a read page is laid out after the pages before it, and the next one follows its tips", () => {
		const first = pagesAfter(pagesReading(NO_PAGES), { outcome: "read", commits: [commit("c", ["b"]), commit("b", ["a"])], more: true, tips: ["c"] }, MAIN);
		expect(first).toMatchObject({ reading: false, more: true, tips: ["c"], problem: null, empty: false });
		expect(first.rows).toHaveLength(2);
		expect(wantsMore(first)).toBe(true);
		const second = pagesAfter(pagesReading(first), { outcome: "read", commits: [commit("a", [])], more: false, tips: ["c"] }, MAIN);
		expect(second.commits.map(one => one.hash)).toEqual(["c", "b", "a"]);
		expect(second.rows).toHaveLength(3);
		expect(wantsMore(second)).toBe(false);
	});

	test("no more is read while a page is read, or past the limit", () => {
		const page = pagesAfter(NO_PAGES, { outcome: "read", commits: [commit("a", [])], more: true, tips: ["a"] }, MAIN);
		expect(wantsMore(pagesReading(page))).toBe(false);
		expect(wantsMore({ ...page, commits: Array.from({ length: HISTORY_LIMIT }, (_, index) => commit(String(index), [])) })).toBe(false);
	});

	test("a stopped read keeps the pages, a failure keeps them with its reason, and an empty answer clears them", () => {
		const page = pagesAfter(NO_PAGES, { outcome: "read", commits: [commit("a", [])], more: true, tips: ["a"] }, MAIN);
		const reading = pagesReading({ ...page, problem: "old" });
		expect(reading).toMatchObject({ reading: true, problem: null });
		expect(pagesAfter(reading, { outcome: "stopped" }, MAIN)).toMatchObject({ reading: false, problem: null, commits: page.commits });
		expect(pagesAfter(reading, { outcome: "failed", message: "Git stopped" }, MAIN)).toMatchObject({ reading: false, problem: "Git stopped", commits: page.commits });
		expect(pagesAfter(reading, { outcome: "empty" }, MAIN)).toMatchObject({ reading: false, empty: true, commits: [] });
	});
});
