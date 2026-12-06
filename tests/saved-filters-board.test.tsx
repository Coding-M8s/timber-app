import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { groupNote, shownInGroup } from "../src/mainview/components/CustomFiltersMenu";
import { createMockEngine } from "../src/mainview/engine/mock";
import { sampleFilteredList, sampleSavedFilterList, sampleSavedFilters } from "../src/mainview/engine/mock-issue-lists";
import {
	EMPTY_FILTERED, EMPTY_SAVED_FILTERED, FILTER_LIMIT_NOTE, NO_BOARD_FILTERS, NO_FILTERS_AT_ALL, NO_SAVED_FILTERS, READING_FILTERS, READING_SAVED_FILTERS, SAVED_FILTERS_CUT, SAVED_FILTER_LIMIT_NOTE,
	describeFilterMenuNote, describeGoneSavedFilters, describeListCommand, describeListSummary, describeNoFilterMatch, describeSavedFiltersNotRead,
	describeSavedMarks, emptyFiltered, type FilterGroupNote,
} from "../src/mainview/issue-board-format";
import { boardKey, boardView, emptyBoard, filterMenu, goneSavedFilters, hiddenLists, listsToRead, savedFilterMarks, shownSavedFilters, toggledSavedFilters, withFilters, withRead, withSavedFilters } from "../src/mainview/store/issue-board";
import { createAppStore } from "../src/mainview/store/store";
import type { BoardFiltersResult, FilterRef } from "../src/shared/board-filters";
import type { SavedFiltersResult } from "../src/shared/saved-filters";
import { chooseSavedIssueFilters, defaultLayout, forgetRepository, readLayout, sameLayout } from "../src/shared/layout";
import { parseSettings, serializeSettings } from "../src/shared/settings";

/**
 * Saved Jira filters in the issues board's Custom filters menu (issue 664):
 * the layout that remembers the ticks, the words, the board's model, the
 * mock's samples, and the board on the mock engine. The menu's keys and
 * focus are in tests/saved-filters-browser.test.ts; reading Timber's records
 * is in tests/saved-filters-parse.test.ts.
 */

const TIMBER = "/work/timber";
const ATTENTION: FilterRef = { id: "10174", name: "Needs My attention" };
const BLOCKERS: FilterRef = { id: "10300", name: "Release blockers" };
const TRIAGE: FilterRef = { id: "10301", name: "Team triage" };
const TO_DO: FilterRef = { id: "101", name: "To Do" };

const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};

async function jiraBoard(engine = createMockEngine()) {
	const store = createAppStore(engine);
	store.start();
	await settle();
	store.openBoard(TIMBER);
	await settle();
	await store.pickBoardTracker(TIMBER, "jira");
	await settle();
	return { store, engine };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const unescape = (text: string) => text.replaceAll("&quot;", "\"").replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
const buttonIn = (markup: string) => /<button[^>]*class="board-toggle board-filters-button[^"]*"[^>]*aria-label="([^"]*)"[^>]*>/.exec(markup)?.[1] ?? null;
const summaryIn = (markup: string) => unescape(/<p class="board-summary">([^<]*)<\/p>/.exec(markup)?.[1] ?? "") || null;
const keysIn = (markup: string) => [...markup.matchAll(/<span class="issue-card-key">([^<]*)<\/span>/g)].map(match => match[1]);

const jira = () => ({ ...emptyBoard(), trackers: { ok: true as const, available: ["jira" as const], defaultTracker: "jira" as const, githubRepository: null, githubProject: null } });
const savedFound = (filters = sampleSavedFilters, truncated = false): SavedFiltersResult => ({ ok: true, outcome: "found", filters: [...filters], truncated });
const SAVED_UNSUPPORTED: SavedFiltersResult = { ok: false, unsupported: true, message: "This Timber cannot list saved Jira filters." };
const BOARD_UNSUPPORTED: BoardFiltersResult = { ok: false, unsupported: true, message: "This Timber cannot list a Jira board's custom filters." };
const NO_BOARD: BoardFiltersResult = { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No Jira board is configured." };
const BOARD_NONE: BoardFiltersResult = { ok: true, outcome: "found", filters: [] };

describe("the ticked saved filters in the layout", () => {
	test("are read per repository with their names, each once, at most 20, apart from the board's", () => {
		const read = readLayout({ savedIssueFilters: {
			"/a": [ATTENTION, { id: "0", name: "x" }, { id: "10174", name: "Again" }, "10300"],
			"/b": [],
			"/c": Array.from({ length: 25 }, (_, index) => ({ id: String(index + 1), name: `F${index}` })),
		} });
		expect(read.savedIssueFilters["/a"]).toEqual([ATTENTION]);
		expect(read.savedIssueFilters["/b"]).toBeUndefined();
		expect(read.savedIssueFilters["/c"]).toHaveLength(20);
		expect(read.issueFilters).toEqual({});
	});

	test("are chosen, compared in order, forgotten with the repository, and written only when any is ticked", () => {
		const layout = chooseSavedIssueFilters(defaultLayout(), TIMBER, [BLOCKERS, ATTENTION]);
		expect(layout.savedIssueFilters[TIMBER]).toEqual([BLOCKERS, ATTENTION]);
		expect(chooseSavedIssueFilters(layout, TIMBER, [BLOCKERS, ATTENTION])).toBe(layout);
		expect(sameLayout(layout, chooseSavedIssueFilters(layout, TIMBER, [ATTENTION, BLOCKERS]))).toBe(false);
		expect(chooseSavedIssueFilters(layout, TIMBER, []).savedIssueFilters).toEqual({});
		expect(forgetRepository(layout, TIMBER).savedIssueFilters).toEqual({});
		expect(JSON.parse(serializeSettings({ repositories: [], layout: defaultLayout() })).layout.savedIssueFilters).toBeUndefined();
		const settings = { repositories: [], layout };
		expect(parseSettings(serializeSettings(settings))).toEqual(settings);
	});
});

describe("the words", () => {
	test("the summary says where a list was read: the board with a board filter, Jira with saved filters alone, and names both", () => {
		expect(describeListSummary("open", "jira", null, 3, true, false, [], ["Needs My attention"])).toBe("Open issues in Jira, matching “Needs My attention”, 3+ issues");
		expect(describeListSummary("open", "jira", null, 2, false, false, ["To Do"], ["Needs My attention"])).toBe("Open issues on the Jira board, matching “To Do” and “Needs My attention”, 2 issues");
		expect(describeListSummary("open", "jira", null, 4, false, false, ["To Do"])).toBe("Open issues on the Jira board, matching “To Do”, 4 issues");
		expect(describeListSummary("sprint", "jira", { name: "TIM Sprint 14", source: "jira-board" }, 1, false, false, [], ["Team triage"])).toBe("TIM Sprint 14, Jira board, matching “Team triage”, 1 issue");
	});

	test("a saved filter is marked starred, and shared with its owner when it is not the login's own", () => {
		expect(describeSavedMarks({ owner: "Alex Doe", mine: true, starred: true })).toBe("Starred");
		expect(describeSavedMarks({ owner: "Sam Okafor", mine: false, starred: true })).toBe("Starred, Shared by Sam Okafor");
		expect(describeSavedMarks({ owner: "Priya Raman", mine: false, starred: false })).toBe("Shared by Priya Raman");
		expect(describeSavedMarks({ owner: null, mine: false, starred: false })).toBe("Shared");
		expect(describeSavedMarks({ owner: "Alex Doe", mine: true, starred: false })).toBeNull();
		expect(describeSavedMarks(null)).toBeNull();
	});

	test("an empty narrowed list says a saved filter may cover other projects only when one is ticked", () => {
		expect(emptyFiltered(true)).toBe(EMPTY_SAVED_FILTERED);
		expect(EMPTY_SAVED_FILTERED.text).toContain("may cover other projects");
		expect(emptyFiltered(false)).toBe(EMPTY_FILTERED);
	});

	test("the command names a --board-filter and a --filter per ticked filter", () => {
		expect(describeListCommand("open", "jira", [], ["10174"])).toBe("timber __app-issues open --tracker jira --limit 50 --filter 10174");
		expect(describeListCommand("my-sprint", "jira", ["101"], ["10174", "10300"])).toBe("timber __app-issues sprint --tracker jira --assigned --board-filter 101 --filter 10174 --filter 10300");
		expect(describeListCommand("sprint", "github", [], [])).toBe("timber __app-issues sprint --tracker github");
	});

	test("the menu's one line, for every combination of the two groups", () => {
		const hidden: FilterGroupNote = { kind: "hidden" };
		const group = (state: "found" | "reading" | "failed", total: number, shown = total, ticked = 0, reason = ""): FilterGroupNote => ({ kind: "choices", state, reason, total, shown, ticked });
		const rows: Array<[FilterGroupNote, FilterGroupNote, string, string]> = [
			// Both empty: the board-type reason and the saved one together.
			[group("found", 0), group("found", 0), "", NO_FILTERS_AT_ALL],
			// No board set up, or an older Timber: only the group shown speaks.
			[hidden, group("found", 0), "", NO_SAVED_FILTERS],
			[group("found", 0), hidden, "", NO_BOARD_FILTERS],
			// One group empty beside one with filters says nothing: its heading is not drawn.
			[group("found", 0), group("found", 4), "", ""],
			[group("found", 5), group("found", 0), "", ""],
			[hidden, group("found", 4), "", ""],
			// Reading and failures, each group's own words, both when both.
			[group("reading", 0), group("found", 4), "", READING_FILTERS],
			[group("found", 0), group("reading", 0), "", READING_SAVED_FILTERS],
			[group("reading", 0), group("reading", 0), "", `${READING_FILTERS} ${READING_SAVED_FILTERS}`],
			[group("found", 5), group("failed", 0, 0, 0, "No Jira login."), "", describeSavedFiltersNotRead("No Jira login.")],
			[hidden, group("failed", 1, 1, 1, "Offline."), "", describeSavedFiltersNotRead("Offline.")],
			// The search covers both groups.
			[group("found", 5, 0), group("found", 4, 0), "zz", describeNoFilterMatch("zz")],
			[group("found", 5, 0), group("found", 4, 1), "tri", ""],
			[hidden, group("found", 4, 0), "zz", describeNoFilterMatch("zz")],
			// The cap is per group, each with its own words.
			[group("found", 5, 5, 0), group("found", 30, 30, 20), "", SAVED_FILTER_LIMIT_NOTE],
			[group("found", 25, 25, 20), group("found", 4, 4, 1), "", FILTER_LIMIT_NOTE],
			[group("found", 25, 25, 20), group("found", 30, 30, 20), "", `${FILTER_LIMIT_NOTE} ${SAVED_FILTER_LIMIT_NOTE}`],
			[group("found", 5, 5, 19), group("found", 4, 4, 19), "", ""],
			// Saved filters Timber cut off at 200 say so last.
			[group("found", 5), { kind: "choices", state: "found", reason: "", total: 200, shown: 200, ticked: 0, truncated: true }, "", SAVED_FILTERS_CUT],
			[group("found", 5, 0), { kind: "choices", state: "found", reason: "", total: 200, shown: 0, ticked: 0, truncated: true }, "zz", `${describeNoFilterMatch("zz")} ${SAVED_FILTERS_CUT}`],
		];
		for (const [board, saved, text, note] of rows) expect([board, saved, text, describeFilterMenuNote(board, saved, text)]).toEqual([board, saved, text, note]);
	});

	test("gone saved filters are named", () => {
		expect(describeGoneSavedFilters(["Team triage"])).toBe("“Team triage” is no longer a saved filter you can see in Jira, so it is no longer ticked.");
		expect(describeGoneSavedFilters(["A", "B"])).toBe("“A” and “B” are no longer saved filters you can see in Jira, so they are no longer ticked.");
	});
});

describe("the board's model with saved filters", () => {
	test("a list's key holds both kinds apart, sorted, so the same IDs of the other kind never share answers", () => {
		expect(boardKey("jira", "open", { board: [], saved: ["10300", "10174"], milestone: null })).toBe("jira open saved:10174,10300");
		expect(boardKey("jira", "open", { board: ["101"], saved: ["10174"], milestone: null })).toBe("jira open filters:101 saved:10174");
		expect(boardKey("jira", "open", { board: ["10174"], saved: [], milestone: null })).not.toBe(boardKey("jira", "open", { board: [], saved: ["10174"], milestone: null }));
	});

	test("the ticked saved filters apply on Jira only, once read, and not when unsupported; named as the latest read names them", () => {
		const board = withSavedFilters(jira(), savedFound([{ ...sampleSavedFilters[0]!, name: "Renamed" }, ...sampleSavedFilters.slice(1)]));
		expect(shownSavedFilters(board, "jira", [ATTENTION, BLOCKERS])).toEqual([{ id: "10174", name: "Renamed" }, BLOCKERS]);
		expect(shownSavedFilters(board, "github", [ATTENTION])).toEqual([]);
		expect(shownSavedFilters(jira(), "jira", [ATTENTION])).toEqual([]);
		expect(shownSavedFilters(withSavedFilters(jira(), SAVED_UNSUPPORTED), "jira", [ATTENTION])).toEqual([]);
		expect(shownSavedFilters(withSavedFilters(jira(), { ok: true, outcome: "failed", reason: "offline", diagnostic: "x" }), "jira", [ATTENTION])).toEqual([ATTENTION]);
		expect(boardView(board, "open", [], [ATTENTION]).savedFilters).toEqual([{ id: "10174", name: "Renamed" }]);
		expect(listsToRead(board, "open", [], [BLOCKERS, ATTENTION])).toEqual([{ list: "open", filters: { board: [], saved: ["10300", "10174"], milestone: null } }]);
	});

	test("under saved filters, Open issues not set up plain does not move the board: Timber needs no project with --filter", () => {
		let board = withSavedFilters(jira(), savedFound());
		board = withRead(board, boardKey("jira", "open"), { result: { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "Set [jira].project." }, at: 1 });
		expect(hiddenLists(board, "jira")).toEqual(["open"]);
		expect(boardView(board, "open", [], [ATTENTION])).toMatchObject({ list: "open", savedFilters: [ATTENTION] });
	});

	test("ticking keeps the order ticked and stops at Timber's 20; unticking takes one out", () => {
		expect(toggledSavedFilters([BLOCKERS], ATTENTION)).toEqual([BLOCKERS, ATTENTION]);
		expect(toggledSavedFilters([BLOCKERS, ATTENTION], BLOCKERS)).toEqual([ATTENTION]);
		const twenty = Array.from({ length: 20 }, (_, index) => ({ id: String(index + 500), name: `F${index}` }));
		expect(toggledSavedFilters(twenty, ATTENTION)).toBeNull();
		expect(toggledSavedFilters(twenty, twenty[0]!)).toHaveLength(19);
	});

	test("the menu shows on Jira when either kind is offered, each group apart", () => {
		const reading = filterMenu(jira(), "jira", [], []);
		expect(reading).toEqual({ kind: "choices", board: { kind: "choices", filters: [], state: "reading", reason: "" }, saved: { kind: "choices", filters: [], state: "reading", reason: "" } });
		// No [jira].board: the saved filters alone.
		const noBoard = filterMenu(withSavedFilters(withFilters(jira(), NO_BOARD), savedFound()), "jira", [], []);
		expect(noBoard.kind === "choices" && noBoard.board).toEqual({ kind: "hidden" });
		expect(noBoard.kind === "choices" && noBoard.saved.kind === "choices" && noBoard.saved.filters.map(filter => filter.name)).toEqual(["Needs My attention", "Release blockers", "My bugs", "Team triage"]);
		// An older Timber with board filters only: the saved group is hidden, with no error.
		const older = filterMenu(withSavedFilters(withFilters(jira(), BOARD_NONE), SAVED_UNSUPPORTED), "jira", [], []);
		expect(older.kind === "choices" && older.saved).toEqual({ kind: "hidden" });
		// 0.4.0: neither.
		expect(filterMenu(withSavedFilters(withFilters(jira(), BOARD_UNSUPPORTED), SAVED_UNSUPPORTED), "jira", [], [ATTENTION])).toEqual({ kind: "hidden" });
		expect(filterMenu(withSavedFilters(jira(), savedFound()), "github", [], [])).toEqual({ kind: "hidden" });
		// A ticked filter the latest read does not list is still offered, with no mark.
		const extra = filterMenu(withSavedFilters(jira(), savedFound([], true)), "jira", [], [{ id: "77", name: "Past the cap" }]);
		expect(extra.kind === "choices" && extra.saved.kind === "choices" && extra.saved.filters).toEqual([{ id: "77", name: "Past the cap" }]);
		expect(savedFilterMarks(withSavedFilters(jira(), savedFound([], true)), "77")).toBeNull();
	});

	test("the search narrows each group, and the note sees how many show", () => {
		const menu = filterMenu(withSavedFilters(withFilters(jira(), BOARD_NONE), savedFound()), "jira", [], [ATTENTION]);
		if (menu.kind !== "choices") throw new Error("Expected the menu");
		expect(shownInGroup(menu.saved, "tri").map(filter => filter.name)).toEqual(["Team triage"]);
		expect(shownInGroup(menu.board, "tri")).toEqual([]);
		expect(groupNote(menu.saved, 1, 1)).toEqual({ kind: "choices", state: "found", reason: "", total: 4, shown: 1, ticked: 1 });
		expect(groupNote({ kind: "hidden" }, 0, 3)).toEqual({ kind: "hidden" });
	});

	test("only a whole found read says which ticked saved filters are gone: one past Timber's 200 may still be there", () => {
		const without = sampleSavedFilters.filter(filter => filter.id !== "10301");
		expect(goneSavedFilters(withSavedFilters(jira(), savedFound(without)), [ATTENTION, TRIAGE])).toEqual([TRIAGE]);
		expect(goneSavedFilters(withSavedFilters(jira(), savedFound(without, true)), [TRIAGE])).toEqual([]);
		expect(goneSavedFilters(withSavedFilters(jira(), { ok: true, outcome: "failed", reason: "offline", diagnostic: "x" }), [TRIAGE])).toEqual([]);
		expect(goneSavedFilters(jira(), [TRIAGE])).toEqual([]);
	});
});

describe("the mock engine's saved filters", () => {
	const keys = (result: ReturnType<typeof sampleFilteredList>) => result.ok && result.outcome === "found" ? result.issues.map(issue => issue.key) : [];

	test("lists starred, owned, and shared filters on Jira only", () => {
		const listed = sampleSavedFilterList("jira");
		expect(listed.ok && listed.outcome === "found" && listed.filters.map(filter => [filter.name, filter.mine, filter.starred, filter.owner])).toEqual([
			["Needs My attention", true, true, "Alex Doe"],
			["Release blockers", false, true, "Sam Okafor"],
			["My bugs", true, false, "Alex Doe"],
			["Team triage", false, false, "Priya Raman"],
		]);
		expect(sampleSavedFilterList("github")).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
	});

	test("narrows a list by saved filters in the order given, with board filters too, and an unknown ID is not found", () => {
		expect(keys(sampleFilteredList("open", "jira", { board: [], saved: ["10300"] }))).toEqual(["TIM-96", "TIM-91"]);
		expect(sampleFilteredList("open", "jira", { board: [], saved: ["10301", "10174"] })).toMatchObject({ savedFilters: [TRIAGE, ATTENTION] });
		expect(sampleFilteredList("open", "jira", { board: [], saved: ["10174"] })).not.toHaveProperty("boardFilters");
		expect(sampleFilteredList("open", "jira", { board: ["101"], saved: ["10300"] })).toMatchObject({ boardFilters: [TO_DO], savedFilters: [BLOCKERS] });
		expect(sampleFilteredList("open", "jira", { board: [], saved: ["999"] })).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
		expect(sampleFilteredList("open", "github", { board: [], saved: ["10174"] })).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
	});
});

describe("the board on the mock engine", () => {
	test("ticking a saved filter narrows the list through Jira, says so, and the menu's command names --filter", async () => {
		const { store, engine } = await jiraBoard();
		expect(engine.savedFilterReads()).toEqual(["jira"]);
		await store.pickBoardList(TIMBER, "open");
		await store.toggleSavedFilter(TIMBER, BLOCKERS);
		await settle();
		const markup = render(store);
		expect(buttonIn(markup)).toBe("Custom filters, 1 ticked");
		expect(summaryIn(markup)).toBe("Open issues in Jira, matching “Release blockers”, 2 issues");
		expect(keysIn(markup)).toEqual(["TIM-96", "TIM-91"]);
		expect(engine.issueListReads().at(-1)).toEqual({ repository: TIMBER, list: "open", tracker: "jira", savedFilters: ["10300"] });
		expect(store.getState().layout.savedIssueFilters[TIMBER]).toEqual([BLOCKERS]);

		// With a board filter too, the list is read through the board.
		await store.toggleBoardFilter(TIMBER, TO_DO);
		await settle();
		expect(summaryIn(render(store))).toBe("Open issues on the Jira board, matching “To Do” and “Release blockers”, 2 issues");
		expect(engine.issueListReads().at(-1)).toEqual({ repository: TIMBER, list: "open", tracker: "jira", boardFilters: ["101"], savedFilters: ["10300"] });

		await store.toggleSavedFilter(TIMBER, BLOCKERS);
		await store.toggleBoardFilter(TIMBER, TO_DO);
		await settle();
		expect(buttonIn(render(store))).toBe("Custom filters");
		expect(engine.issueListReads().at(-1)).toEqual({ repository: TIMBER, list: "open", tracker: "jira" });
	});

	test("a narrowed list with nothing in it says a saved filter may cover other projects", async () => {
		const { store } = await jiraBoard();
		await store.pickBoardList(TIMBER, "my-sprint");
		await store.toggleSavedFilter(TIMBER, BLOCKERS);
		await settle();
		expect(unescape(render(store))).toContain(EMPTY_SAVED_FILTERED.text);
	});

	test("ticks are remembered per repository, and on opening the board both filter reads come first, so the list is read once, with --filter", async () => {
		const engine = createMockEngine();
		const first = await jiraBoard(engine);
		await first.store.pickBoardList(TIMBER, "open");
		await first.store.toggleSavedFilter(TIMBER, ATTENTION);
		await settle();
		const reads = engine.issueListReads().length;
		const { store } = await jiraBoard(engine);
		await settle();
		const opened = engine.issueListReads().slice(reads).filter(read => read.list === "open" && read.tracker === "jira");
		expect(opened).toEqual([{ repository: TIMBER, list: "open", tracker: "jira", savedFilters: ["10174"] }]);
		expect(summaryIn(render(store))).toStartWith("Open issues in Jira, matching “Needs My attention”");
	});

	test("with both kinds ticked, opening the board reads the list once, after both filter reads, with every option", async () => {
		const engine = createMockEngine();
		const first = await jiraBoard(engine);
		await first.store.pickBoardList(TIMBER, "open");
		await first.store.toggleBoardFilter(TIMBER, TO_DO);
		await first.store.toggleSavedFilter(TIMBER, ATTENTION);
		await settle();
		const reads = engine.issueListReads().length;
		await jiraBoard(engine);
		await settle();
		const opened = engine.issueListReads().slice(reads).filter(read => read.list === "open" && read.tracker === "jira");
		expect(opened).toEqual([{ repository: TIMBER, list: "open", tracker: "jira", boardFilters: ["101"], savedFilters: ["10174"] }]);
	});

	test("a Timber updated from 0.4.0 shows its saved filters on the first Refresh", async () => {
		const engine = createMockEngine();
		engine.setSavedFilters(SAVED_UNSUPPORTED);
		engine.setBoardFilters(BOARD_UNSUPPORTED);
		const { store } = await jiraBoard(engine);
		engine.setSavedFilters(null);
		engine.setBoardFilters(null);
		await store.refreshBoard(TIMBER);
		await settle();
		expect(store.getState().issueBoards[TIMBER]!.savedFilters).toMatchObject({ ok: true, outcome: "found" });
		expect(engine.savedFilterReads()).toEqual(["jira", "jira"]);
	});

	test("an older Timber, without filters in this shape, hides the Saved group with no error, never sends --filter, and is not asked again", async () => {
		const engine = createMockEngine();
		engine.setSavedFilters(SAVED_UNSUPPORTED);
		engine.setBoardFilters(BOARD_UNSUPPORTED);
		const { store } = await jiraBoard(engine);
		await store.toggleSavedFilter(TIMBER, ATTENTION);
		await store.refreshBoard(TIMBER);
		await settle();
		const markup = render(store);
		expect(buttonIn(markup)).toBeNull();
		expect(markup).not.toContain("could not read the saved filters");
		expect(engine.issueListReads().every(read => read.savedFilters === undefined)).toBe(true);
		// 0.4.0's filters asks Jira for an older list: one read this run.
		expect(engine.savedFilterReads()).toEqual(["jira"]);
	});

	test("a Timber with board filters but no saved filters keeps the board group and offers no saved one", async () => {
		const engine = createMockEngine();
		engine.setSavedFilters(SAVED_UNSUPPORTED);
		const { store } = await jiraBoard(engine);
		expect(buttonIn(render(store))).toBe("Custom filters");
		const menu = filterMenu(store.getState().issueBoards[TIMBER]!, "jira", [], []);
		expect(menu.kind === "choices" && menu.saved).toEqual({ kind: "hidden" });
		await store.refreshBoard(TIMBER);
		await settle();
		// Its unknown query contacts nothing, so it is asked again on Refresh, in case Timber was updated.
		expect(engine.savedFilterReads()).toEqual(["jira", "jira"]);
	});

	test("a Jira board without [jira].board shows the menu with saved filters alone", async () => {
		const engine = createMockEngine();
		engine.setBoardFilters(NO_BOARD);
		const { store } = await jiraBoard(engine);
		expect(buttonIn(render(store))).toBe("Custom filters");
		const menu = filterMenu(store.getState().issueBoards[TIMBER]!, "jira", [], []);
		expect(menu.kind === "choices" && menu.board.kind).toBe("hidden");
		expect(menu.kind === "choices" && menu.saved.kind).toBe("choices");
	});

	test("a ticked saved filter gone from a whole list is unticked with a hint until the next tick; a list's not-found keeps it", async () => {
		const engine = createMockEngine();
		const { store } = await jiraBoard(engine);
		await store.pickBoardList(TIMBER, "open");
		await store.toggleSavedFilter(TIMBER, TRIAGE);
		await settle();
		engine.setIssueList({ ok: true, outcome: "failed", reason: "not-found", diagnostic: "Jira has no saved filter with ID 10301." }, "open");
		await store.refreshBoard(TIMBER);
		await settle();
		expect(store.getState().layout.savedIssueFilters[TIMBER]).toEqual([TRIAGE]);
		engine.setIssueList(null, "open");
		engine.setSavedFilters(savedFound(sampleSavedFilters.filter(filter => filter.id !== "10301")));
		await store.refreshBoard(TIMBER);
		await settle();
		expect(store.getState().layout.savedIssueFilters[TIMBER]).toBeUndefined();
		expect(unescape(render(store))).toContain(describeGoneSavedFilters(["Team triage"]));
		await store.toggleSavedFilter(TIMBER, ATTENTION);
		await settle();
		expect(unescape(render(store))).not.toContain(describeGoneSavedFilters(["Team triage"]));
	});

	test("saved filters that could not be read say so in a hint, and the ticked ones still apply", async () => {
		const engine = createMockEngine();
		const { store } = await jiraBoard(engine);
		await store.pickBoardList(TIMBER, "open");
		await store.toggleSavedFilter(TIMBER, BLOCKERS);
		engine.setSavedFilters({ ok: true, outcome: "failed", reason: "sign-in-needed", diagnostic: "No Jira login." });
		const other = await jiraBoard(engine);
		const markup = unescape(render(other.store));
		expect(markup).toContain(describeSavedFiltersNotRead("No Jira login."));
		expect(buttonIn(markup)).toBe("Custom filters, 1 ticked");
		expect(engine.issueListReads().at(-1)).toMatchObject({ savedFilters: ["10300"] });
	});

	test("a renamed saved filter is remembered by its new name", async () => {
		const engine = createMockEngine();
		const { store } = await jiraBoard(engine);
		await store.toggleSavedFilter(TIMBER, ATTENTION);
		engine.setSavedFilters(savedFound([{ ...sampleSavedFilters[0]!, name: "Mine to look at" }, ...sampleSavedFilters.slice(1)]));
		await store.refreshBoard(TIMBER);
		await settle();
		expect(store.getState().layout.savedIssueFilters[TIMBER]).toEqual([{ id: "10174", name: "Mine to look at" }]);
	});
});
