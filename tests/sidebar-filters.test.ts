import { describe, expect, test } from "bun:test";
import { knownTagFilters, noSidebarFilters, passesSidebarFilters, readSidebarFilters, sameSidebarFilters, sidebarFiltersOn } from "../src/shared/sidebar-filters";
import { DEFAULT_TAGS, MAX_TAGS } from "../src/shared/worktree-tags";
import { CLEAR_SIDEBAR_FILTERS, chooseSidebarFilter, describeFiltersButton, describeNothingMatches, sidebarFilterItems } from "../src/mainview/sidebar-filter-format";
import { workingAgents } from "../src/mainview/store/state";
import { sampleRepositories } from "../src/mainview/engine/mock";

const linked = { primary: false, base: { kind: "branch", ref: "main" }, detached: false } as unknown as Parameters<typeof passesSidebarFilters>[0];
const primary = { ...linked, primary: true, base: { kind: "unassigned" } } as typeof linked;
const outside = { ...linked, base: { kind: "unassigned" } } as typeof linked;
const unknownBase = { ...linked, base: null } as typeof linked;
const detached = { ...linked, detached: true };

describe("the sidebar's filters", () => {
	test("are all off by default, and every row passes", () => {
		const off = noSidebarFilters();
		expect(sidebarFiltersOn(off)).toBe(0);
		for (const row of [linked, primary, outside, detached]) expect(passesSidebarFilters(row, off, "work", true)).toBe(true);
	});

	test("Hide snoozed hides only snoozed worktrees", () => {
		const filters = { ...noSidebarFilters(), hideSnoozed: true };
		expect(passesSidebarFilters(linked, filters, "work", true)).toBe(false);
		expect(passesSidebarFilters(linked, filters, "work", false)).toBe(true);
	});

	test("Hide snoozed keeps a snoozed worktree with a review not seen yet, and the selected one, which the other filters still hide (issue 1488)", () => {
		const filters = { ...noSidebarFilters(), hideSnoozed: true };
		const reviewed = { ...linked, newReview: { round: 3, by: "alice" } };
		expect(passesSidebarFilters(reviewed, filters, "work", true)).toBe(true);
		expect(passesSidebarFilters(linked, filters, "work", true, true)).toBe(true);
		expect(passesSidebarFilters(reviewed, { ...filters, onlyDetached: true }, "work", true, true)).toBe(false);
	});

	test("Hide the primary checkout hides only it", () => {
		const filters = { ...noSidebarFilters(), hidePrimary: true };
		expect(passesSidebarFilters(primary, filters, "work", false)).toBe(false);
		expect(passesSidebarFilters(linked, filters, "work", false)).toBe(true);
	});

	test("Only created with Timber hides the worktrees marked as not (issue 324), never the primary checkout or one whose record does not say", () => {
		const filters = { ...noSidebarFilters(), onlyFromTimber: true };
		expect(passesSidebarFilters(outside, filters, "work", false)).toBe(false);
		expect(passesSidebarFilters(linked, filters, "work", false)).toBe(true);
		expect(passesSidebarFilters(primary, filters, "work", false)).toBe(true);
		expect(passesSidebarFilters(unknownBase, filters, "work", false)).toBe(true);
	});

	test("Only detached HEAD shows only detached worktrees, and filters combine", () => {
		expect(passesSidebarFilters(linked, { ...noSidebarFilters(), onlyDetached: true }, "work", false)).toBe(false);
		expect(passesSidebarFilters(detached, { ...noSidebarFilters(), onlyDetached: true }, "work", false)).toBe(true);
		// A worktree being rebased keeps its branch's name, so it is not one of them (issue 1544).
		expect(passesSidebarFilters({ ...detached, rebasing: "feat/x" }, { ...noSidebarFilters(), onlyDetached: true }, "work", false)).toBe(false);
		expect(passesSidebarFilters(detached, { ...noSidebarFilters(), onlyDetached: true, hideSnoozed: true }, "work", true)).toBe(false);
	});

	test("are read from a settings file one by one, anything but true is off", () => {
		expect(readSidebarFilters({ hideSnoozed: true, hidePrimary: "yes", onlyDetached: 1, unknown: true })).toEqual({ ...noSidebarFilters(), hideSnoozed: true });
		expect(readSidebarFilters(null)).toEqual(noSidebarFilters());
		expect(readSidebarFilters([true])).toEqual(noSidebarFilters());
	});
});

describe("the filter menu", () => {
	test("lists each filter as a check box entry, then Clear, off while none is on", () => {
		const items = sidebarFilterItems(noSidebarFilters(), []);
		expect(items.map(item => [item.label, item.checked ?? null, item.disabled ?? false])).toEqual([
			["Hide snoozed worktrees", false, false],
			["Hide the primary checkout", false, false],
			["Only worktrees created with Timber", false, false],
			["Only detached HEAD", false, false],
			[CLEAR_SIDEBAR_FILTERS, null, true],
		]);
		expect(items.slice(0, 4).every(item => item.checkbox === true)).toBe(true);
		expect(items[3]!.separatorAfter).toBe(true);
	});

	test("a choice turns one filter on or off, and Clear turns them all off", () => {
		const on = chooseSidebarFilter(chooseSidebarFilter(noSidebarFilters(), "hidePrimary"), "onlyDetached");
		expect(on).toEqual({ ...noSidebarFilters(), hidePrimary: true, onlyDetached: true });
		expect(sidebarFilterItems(on, []).at(-1)!.disabled).toBe(false);
		expect(chooseSidebarFilter(on, "hidePrimary")).toEqual({ ...noSidebarFilters(), onlyDetached: true });
		expect(chooseSidebarFilter(on, "clear")).toEqual(noSidebarFilters());
	});

	test("the button says how many are on, and the empty list says which filter hid the rows", () => {
		expect(describeFiltersButton(noSidebarFilters())).toBe("Filters");
		expect(describeFiltersButton({ ...noSidebarFilters(), hideSnoozed: true, onlyDetached: true })).toBe("Filters, 2 on");
		expect(describeNothingMatches(true, noSidebarFilters())).toBe("No worktree matches that filter.");
		expect(describeNothingMatches(false, { ...noSidebarFilters(), onlyDetached: true })).toContain("Clear them in Filters");
		expect(describeNothingMatches(true, { ...noSidebarFilters(), onlyDetached: true })).toContain("that filter and the filters that are on");
	});
});

describe("the sidebar's tag filters (issue 1636)", () => {
	const review = { ...noSidebarFilters(), tags: ["review"] };

	test("no ticked tag shows every tag, and ticked tags show only those, the selected worktree too", () => {
		expect(passesSidebarFilters(linked, noSidebarFilters(), "tag-1", false)).toBe(true);
		expect(passesSidebarFilters(linked, review, "review", false)).toBe(true);
		expect(passesSidebarFilters(linked, review, "work", false, true)).toBe(false);
		expect(passesSidebarFilters(linked, { ...review, tags: ["review", "work"] }, "work", false)).toBe(true);
	});

	test("combine with the other filters", () => {
		expect(passesSidebarFilters(primary, { ...review, hidePrimary: true }, "review", false)).toBe(false);
		expect(passesSidebarFilters(detached, { ...review, onlyDetached: true }, "work", false)).toBe(false);
	});

	test("each ticked tag counts, and tells filters apart", () => {
		const two = { ...noSidebarFilters(), hidePrimary: true, tags: ["review", "work"] };
		expect(sidebarFiltersOn(two)).toBe(3);
		expect(describeFiltersButton(two)).toBe("Filters, 3 on");
		expect(sameSidebarFilters(two, { ...two, tags: ["review", "work"] })).toBe(true);
		expect(sameSidebarFilters(two, { ...two, tags: ["review"] })).toBe(false);
		expect(sameSidebarFilters(two, { ...two, tags: ["review", "tag-1"] })).toBe(false);
	});

	test("are read from a settings file as tag ids, each once, and no more than there can be tags", () => {
		expect(readSidebarFilters({ tags: ["review", "review", 7, "Not an id", "", "tag-1"] }).tags).toEqual(["review", "tag-1"]);
		expect(readSidebarFilters({ hidePrimary: true }).tags).toEqual([]);
		expect(readSidebarFilters({ tags: "review" }).tags).toEqual([]);
		expect(readSidebarFilters({ tags: Array.from({ length: MAX_TAGS + 5 }, (_, at) => `tag-${at}`) }).tags).toHaveLength(MAX_TAGS);
	});

	test("a tag that is no longer saved is dropped, and the same filters come back when none is", () => {
		const ticked = { ...noSidebarFilters(), tags: ["review", "tag-1"] };
		expect(knownTagFilters(ticked, DEFAULT_TAGS).tags).toEqual(["review"]);
		expect(knownTagFilters(review, DEFAULT_TAGS)).toBe(review);
	});

	test("the menu lists each tag with its color between the filters and Clear, and a choice ticks or unticks it", () => {
		const items = sidebarFilterItems(review, DEFAULT_TAGS);
		expect(items.slice(4).map(item => [item.label, item.swatch ?? null, item.checked ?? null, item.checkbox ?? false])).toEqual([
			["Work", 1, false, true],
			["Review", 2, true, true],
			[CLEAR_SIDEBAR_FILTERS, null, null, false],
		]);
		expect(items.filter(item => item.separatorAfter).map(item => item.label)).toEqual(["Only detached HEAD", "Review"]);
		expect(items[5]!.description).toBe("Show only worktrees tagged Review, or with another ticked tag.");
		expect(items.at(-1)!.disabled).toBe(false);
		const both = chooseSidebarFilter(review, "tag:work");
		expect(both.tags).toEqual(["review", "work"]);
		expect(chooseSidebarFilter(both, "tag:review").tags).toEqual(["work"]);
		expect(chooseSidebarFilter(both, "clear")).toEqual(noSidebarFilters());
	});
});

describe("a worktree the filters hide", () => {
	test("still counts among the title bar's working agents (issue 561), which read the sessions, not the rows", () => {
		const repository = sampleRepositories[0]!;
		const main = repository.worktrees.find(worktree => worktree.primary)!;
		const session = { id: "s1", kind: "agent", name: "claude", repository: repository.path, worktree: main.id, state: { kind: "running" }, status: { state: "working" }, workingSince: 1 };
		const state = { repositories: [repository], terminals: [session] } as unknown as Parameters<typeof workingAgents>[0];
		// The primary checkout is hidden from the sidebar by Hide the primary checkout, and its agent is still listed.
		expect(passesSidebarFilters(main, { ...noSidebarFilters(), hidePrimary: true }, "work", false)).toBe(false);
		expect(workingAgents(state).map(agent => agent.session.id)).toEqual(["s1"]);
	});
});
