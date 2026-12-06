import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { sampleBoardFilterList, sampleBoardFilters, sampleFilteredList } from "../src/mainview/engine/mock-issue-lists";
import {
	EMPTY_FILTERED, FILTER_LIMIT_NOTE, NO_BOARD_FILTERS, OPEN_TRACKING_SETTINGS, READING_FILTERS, boardColumns, describeFiltersButton, describeFiltersNotRead,
	describeFilterMenuNote, describeGoneFilters, describeListSummary, describeNoFilterMatch, matchingFilters, quotedNames,
} from "../src/mainview/issue-board-format";
import { boardKey, boardView, emptyBoard, filterMenu, goneFilters, hiddenLists, listsToRead, shownFilters, toggledFilters, withFilters, withRead, withSavedFilters } from "../src/mainview/store/issue-board";
import { createAppStore } from "../src/mainview/store/store";
import type { BoardFiltersResult, FilterRef } from "../src/shared/board-filters";
import type { IssueListResult } from "../src/shared/issue-lists";
import { chooseIssueFilters, defaultLayout, forgetRepository, readLayout, sameLayout } from "../src/shared/layout";
import { parseSettings, serializeSettings } from "../src/shared/settings";

/**
 * The issues board's Custom filters menu (issue 628): the layout that
 * remembers the ticked filters, the words, the board's model, and the board
 * on the mock engine. The menu's keys and focus are in
 * tests/custom-filters-browser.test.ts.
 */

const TIMBER = "/work/timber";
const API = "/work/api-server";
const TO_DO: FilterRef = { id: "101", name: "To Do" };
const ATTENTION: FilterRef = { id: "104", name: "Needs my attention" };
const BUGS: FilterRef = { id: "105", name: "Bugs" };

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

/** Tick filters one by one, as the menu does. */
async function tick(store: ReturnType<typeof createAppStore>, ...filters: FilterRef[]) {
	for (const filter of filters) await store.toggleBoardFilter(TIMBER, filter);
	await settle();
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const unescape = (text: string) => text.replaceAll("&quot;", "\"").replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
const buttonIn = (markup: string) => /<button[^>]*class="board-toggle board-filters-button[^"]*"[^>]*aria-label="([^"]*)"[^>]*>/.exec(markup)?.[1] ?? null;
const summaryIn = (markup: string) => unescape(/<p class="board-summary">([^<]*)<\/p>/.exec(markup)?.[1] ?? "") || null;
const columnsIn = (markup: string) => [...markup.matchAll(/<span class="board-column-name">([^<]*)<\/span>/g)].map(match => match[1]);
const keysIn = (markup: string) => [...markup.matchAll(/<span class="issue-card-key">([^<]*)<\/span>/g)].map(match => match[1]);

const found: IssueListResult = { ok: true, outcome: "found", issues: [], truncated: false, sprint: null };
const filtersFound = (filters = sampleBoardFilters): BoardFiltersResult => ({ ok: true, outcome: "found", filters: [...filters] });
const UNSUPPORTED: BoardFiltersResult = { ok: false, unsupported: true, message: "This Timber cannot list a Jira board's custom filters." };
const NO_BOARD: BoardFiltersResult = { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No Jira board is configured." };

describe("the ticked filters in the layout", () => {
	test("are read as a list per repository with their names, each once; the old single saved filter is read as none", () => {
		const read = readLayout({ savedIssueFilters: {}, issueMilestones: {}, issueFilters: {
			"/a": [{ id: "101", name: " To Do " }, { id: "0", name: "x" }, { id: "7" }, { id: "101", name: "Again" }, "104"],
			"/b": { id: "10010", name: "Release 3.2 blockers" },
			"/c": [],
			"": [TO_DO],
		} });
		expect(read.issueFilters).toEqual({ "/a": [TO_DO] });
		const many = Array.from({ length: 25 }, (_, index) => ({ id: String(index + 1), name: `F${index}` }));
		expect(readLayout({ savedIssueFilters: {}, issueMilestones: {}, issueFilters: { "/a": many } }).issueFilters["/a"]).toHaveLength(20);
	});

	test("are chosen, compared in order, and forgotten when none are left or with the repository", () => {
		const chosen = chooseIssueFilters(defaultLayout(), "/a", [TO_DO, ATTENTION]);
		expect(chosen.issueFilters).toEqual({ "/a": [TO_DO, ATTENTION] });
		expect(chooseIssueFilters(chosen, "/a", [{ ...TO_DO }, { ...ATTENTION }])).toBe(chosen);
		expect(sameLayout(chosen, defaultLayout())).toBe(false);
		expect(sameLayout(chosen, chooseIssueFilters(chosen, "/a", [ATTENTION, TO_DO]))).toBe(false);
		expect(sameLayout(chosen, chooseIssueFilters(chosen, "/a", [TO_DO, { ...ATTENTION, name: "Renamed" }]))).toBe(false);
		expect(chooseIssueFilters(chosen, "/a", []).issueFilters).toEqual({});
		expect(chooseIssueFilters(defaultLayout(), "/a", [])).toEqual(defaultLayout());
		expect(forgetRepository(chosen, "/a").issueFilters).toEqual({});
	});

	test("survive the settings file, and a file without any is written without them", () => {
		const layout = chooseIssueFilters(defaultLayout(), TIMBER, [TO_DO, ATTENTION]);
		expect(parseSettings(serializeSettings({ repositories: [], layout }))?.layout?.issueFilters).toEqual({ [TIMBER]: [TO_DO, ATTENTION] });
		expect(JSON.parse(serializeSettings({ repositories: [], layout: defaultLayout() })).layout).not.toHaveProperty("issueFilters");
	});
});

describe("the board's words for custom filters", () => {
	test("the summary names the ticked filters before the count; a list without the sprint is the board's", () => {
		const sprint = { name: "TIM Sprint 14", source: "jira-board" as const };
		expect(describeListSummary("my-sprint", "jira", sprint, 3, false, false, ["To Do"])).toBe("TIM Sprint 14, Jira board, assigned to you, matching “To Do”, 3 issues");
		expect(describeListSummary("open", "jira", null, 4, false, false, ["To Do", "Bugs"])).toBe("Open issues on the Jira board, matching “To Do” and “Bugs”, 4 issues");
		expect(describeListSummary("assigned", "jira", null, 1, false, false, ["A", "B", "C"])).toBe("Assigned to me on the Jira board, matching “A”, “B”, and “C”, 1 issue");
		expect(describeListSummary("open", "jira", null, 2, false, false, ["A", "B", "C", "D", "E"])).toBe("Open issues on the Jira board, matching “A”, “B”, “C”, and 2 more, 2 issues");
		expect(describeListSummary("open", "jira", null, 2, false)).toBe("Open issues in Jira, 2 issues");
	});

	test("the button, the search, the gone hint, and the failed read", () => {
		expect(describeFiltersButton(0)).toBe("Custom filters");
		expect(describeFiltersButton(2)).toBe("Custom filters, 2 ticked");
		expect(matchingFilters(sampleBoardFilters, " to ").map(filter => filter.name)).toEqual(["To Do"]);
		expect(matchingFilters(sampleBoardFilters, "")).toHaveLength(sampleBoardFilters.length);
		expect(describeNoFilterMatch(" zzz ")).toBe("No custom filters match “zzz”.");
		expect(quotedNames(["A"])).toBe("“A”");
		expect(describeGoneFilters(["Bugs"])).toBe("“Bugs” is no longer a custom filter of the Jira board, so it is no longer ticked.");
		expect(describeGoneFilters(["Bugs", "To Do"])).toBe("“Bugs” and “To Do” are no longer custom filters of the Jira board, so they are no longer ticked.");
		expect(describeFiltersNotRead("No Jira login.")).toBe("Timber could not read the board's custom filters. No Jira login.");
	});

	test("ticked filters add no Done column to Open issues or Assigned to me", () => {
		expect(boardColumns([], "open", "jira").map(column => column.label)).toEqual(["Open", "In progress"]);
		expect(boardColumns([], "sprint", "jira").map(column => column.label)).toEqual(["Open", "In progress", "Done"]);
	});
});

describe("the board's model with custom filters", () => {
	const jira = () => ({ ...emptyBoard(), trackers: { ok: true as const, available: ["jira" as const], defaultTracker: "jira" as const, githubRepository: null, githubProject: null } });

	test("a list's key holds the ticked IDs in one order, so the same filters ticked another way read the same", () => {
		expect(boardKey("jira", "open")).toBe("jira open");
		expect(boardKey("jira", "open", { board: ["104", "101"], saved: [], milestone: null })).toBe(boardKey("jira", "open", { board: ["101", "104"], saved: [], milestone: null }));
		expect(boardKey("jira", "open", { board: ["101"], saved: [], milestone: null })).not.toBe(boardKey("jira", "open"));
	});

	test("the ticked filters apply on Jira only, once the board's filters were read, and not when unsupported or not set up", () => {
		const board = withFilters(jira(), filtersFound([{ ...sampleBoardFilters[0]!, name: "Renamed" }, ...sampleBoardFilters.slice(1)]));
		expect(shownFilters(board, "jira", [TO_DO, BUGS])).toEqual([{ id: "101", name: "Renamed" }, BUGS]);
		expect(shownFilters(board, "github", [TO_DO])).toEqual([]);
		expect(shownFilters(jira(), "jira", [TO_DO])).toEqual([]);
		expect(shownFilters(withFilters(jira(), UNSUPPORTED), "jira", [TO_DO])).toEqual([]);
		expect(shownFilters(withFilters(jira(), NO_BOARD), "jira", [TO_DO])).toEqual([]);
		// A read that failed for another reason still applies them as ticked.
		expect(shownFilters(withFilters(jira(), { ok: true, outcome: "failed", reason: "offline", diagnostic: "x" }), "jira", [TO_DO])).toEqual([TO_DO]);
		expect(boardView(board, "open", [TO_DO]).filters).toEqual([{ id: "101", name: "Renamed" }]);
		expect(listsToRead(board, "open", [BUGS, TO_DO])).toEqual([{ list: "open", filters: { board: ["105", "101"], saved: [], milestone: null } }]);
	});

	test("under custom filters only the sprint can be missing: plain Open issues not set up does not move the board", () => {
		let board = withFilters(jira(), filtersFound());
		board = withRead(board, boardKey("jira", "open"), { result: { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "Set [jira].project." }, at: 1 });
		expect(hiddenLists(board, "jira")).toEqual(["open"]);
		expect(hiddenLists(board, "jira", true)).toEqual([]);
		expect(boardView(board, "open", [TO_DO])).toMatchObject({ list: "open", filters: [TO_DO] });
		board = withRead(board, boardKey("jira", "sprint"), { result: found, at: 2 });
		expect(boardView(board, "open").list).toBe("sprint");
	});

	test("ticking keeps board order and stops at Timber's 20; unticking takes one out", () => {
		const board = withFilters(jira(), filtersFound());
		expect(toggledFilters(board, [BUGS], TO_DO)).toEqual([TO_DO, BUGS]);
		expect(toggledFilters(board, [TO_DO, BUGS], TO_DO)).toEqual([BUGS]);
		const twenty = Array.from({ length: 20 }, (_, index) => ({ id: String(index + 200), name: `F${index}` }));
		expect(toggledFilters(board, twenty, TO_DO)).toBeNull();
		expect(toggledFilters(board, twenty, twenty[0]!)).toHaveLength(19);
	});

	test("the menu: hidden off Jira, or with neither kind offered; reading, found, and failed keep ticked ones offered", () => {
		// The saved filters answered unsupported, so the board group alone decides.
		const board = withSavedFilters(jira(), { ok: false, unsupported: true, message: "old" });
		const boardGroup = (menu: ReturnType<typeof filterMenu>) => menu.kind === "choices" ? menu.board : menu;
		expect(filterMenu(board, "github", [])).toEqual({ kind: "hidden" });
		expect(filterMenu(withFilters(board, UNSUPPORTED), "jira", [])).toEqual({ kind: "hidden" });
		expect(filterMenu(withFilters(board, NO_BOARD), "jira", [TO_DO])).toEqual({ kind: "hidden" });
		expect(boardGroup(filterMenu(board, "jira", [TO_DO]))).toEqual({ kind: "choices", filters: [TO_DO], state: "reading", reason: "" });
		const all = boardGroup(filterMenu(withFilters(board, filtersFound()), "jira", [TO_DO]));
		expect(all.kind === "choices" && all.filters.map(filter => filter.name)).toEqual(sampleBoardFilters.map(filter => filter.name));
		const offline: BoardFiltersResult = { ok: true, outcome: "failed", reason: "offline", diagnostic: "Could not reach Jira." };
		expect(boardGroup(filterMenu(withFilters(board, offline), "jira", [TO_DO]))).toEqual({ kind: "choices", filters: [TO_DO], state: "failed", reason: "Could not reach Jira." });
		// A later failure keeps the filters found before.
		expect(boardGroup(filterMenu(withFilters(withFilters(board, filtersFound()), offline), "jira", []))).toMatchObject({ state: "found" });
	});

	test("the menu's line for board filters alone: reading, not read, none on the board, no match, and the cap", () => {
		const choices = (total: number, shown: number, ticked: number, state: "found" | "reading" | "failed", reason = "") => ({ kind: "choices" as const, total, shown, ticked, state, reason });
		const hidden = { kind: "hidden" as const };
		expect(describeFilterMenuNote(choices(0, 0, 0, "reading"), hidden, "")).toBe(READING_FILTERS);
		expect(describeFilterMenuNote(choices(1, 1, 1, "reading"), hidden, "")).toBe(READING_FILTERS);
		expect(describeFilterMenuNote(choices(1, 1, 1, "failed", "No login."), hidden, "")).toBe(describeFiltersNotRead("No login."));
		expect(describeFilterMenuNote(choices(0, 0, 0, "failed", "No login."), hidden, "")).toBe(describeFiltersNotRead("No login."));
		expect(describeFilterMenuNote(choices(0, 0, 0, "found"), hidden, "")).toBe(NO_BOARD_FILTERS);
		expect(describeFilterMenuNote(choices(1, 0, 0, "found"), hidden, "zz")).toBe(describeNoFilterMatch("zz"));
		expect(describeFilterMenuNote(choices(1, 1, 20, "found"), hidden, "")).toBe(FILTER_LIMIT_NOTE);
		expect(describeFilterMenuNote(choices(1, 1, 1, "found"), hidden, "")).toBe("");
	});

	test("only a found read says which ticked filters are gone", () => {
		expect(goneFilters(withFilters(jira(), filtersFound(sampleBoardFilters.filter(filter => filter.id !== "105"))), [TO_DO, BUGS])).toEqual([BUGS]);
		expect(goneFilters(withFilters(jira(), { ok: true, outcome: "failed", reason: "offline", diagnostic: "x" }), [BUGS])).toEqual([]);
		expect(goneFilters(jira(), [BUGS])).toEqual([]);
	});
});

describe("the mock engine's custom filters", () => {
	const keys = (result: IssueListResult) => result.ok && result.outcome === "found" ? result.issues.map(issue => issue.key) : [];

	test("Jira's board has them in board order; GitHub, Linear, and Jira without a board have none set up", () => {
		expect(sampleBoardFilterList("jira")).toMatchObject({ ok: true, outcome: "found", filters: sampleBoardFilters });
		expect(sampleBoardFilterList("github")).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
		expect(sampleBoardFilterList("jira", { jira: { site_url: "https://example.atlassian.net" } })).toMatchObject({ reason: "not-configured" });
	});

	test("a list keeps the board's issues matching every filter, names them in board order, and an unknown one is not found", () => {
		expect(keys(sampleFilteredList("open", "jira", { board: ["101"], saved: [] }))).toEqual(["TIM-96", "TIM-91", "TIM-90", "TIM-8"]);
		expect(keys(sampleFilteredList("open", "jira", { board: ["104", "101"], saved: [] }))).toEqual(["TIM-96", "TIM-91", "TIM-8"]);
		expect(sampleFilteredList("open", "jira", { board: ["104", "101"], saved: [] })).toMatchObject({ boardFilters: [TO_DO, ATTENTION] });
		expect(keys(sampleFilteredList("sprint", "jira", { board: ["101", "104"], saved: [] }))).toEqual(["TIM-91", "TIM-8"]);
		expect(sampleFilteredList("open", "jira", { board: ["999"], saved: [] })).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
	});
});

describe("the board on the mock engine", () => {
	test("a Jira board shows the Custom filters button after the toggles; GitHub and Linear show none", async () => {
		const { store, engine } = await jiraBoard();
		const markup = render(store);
		expect(buttonIn(markup)).toBe("Custom filters");
		expect(markup.indexOf("board-filters-button")).toBeGreaterThan(markup.indexOf("board-toggles"));
		expect(engine.boardFilterReads()).toEqual(["jira"]);
		await store.pickBoardTracker(TIMBER, "github");
		await settle();
		expect(buttonIn(render(store))).toBeNull();
		expect(engine.boardFilterReads()).toEqual(["jira"]);
	});

	test("ticking several narrows the list to the board's issues matching all, with the toggles; the button counts them", async () => {
		const { store, engine } = await jiraBoard();
		await store.pickBoardList(TIMBER, "open");
		await tick(store, ATTENTION, TO_DO);
		let markup = render(store);
		expect(buttonIn(markup)).toBe("Custom filters, 2 ticked");
		expect(summaryIn(markup)).toBe("Open issues on the Jira board, matching “To Do” and “Needs my attention”, 3 issues");
		expect(keysIn(markup)).toEqual(["TIM-96", "TIM-91", "TIM-8"]);
		// Every status of the board is a column, Done ones too, so a card can be dropped on one.
		expect(columnsIn(markup)).toEqual(["To Do", "Selected for Dev", "In Progress", "In Review", "Done", "Won&#x27;t Do"]);
		expect(engine.issueListReads().at(-1)).toEqual({ repository: TIMBER, list: "open", tracker: "jira", boardFilters: ["101", "104"] });

		await store.pickBoardList(TIMBER, "sprint");
		await settle();
		markup = render(store);
		expect(summaryIn(markup)).toBe("TIM Sprint 14, Jira board, matching “To Do” and “Needs my attention”, 2 issues");
		expect(columnsIn(markup)).toEqual(["To Do", "Selected for Dev", "In Progress", "In Review", "Done", "Won&#x27;t Do"]);
		await store.pickBoardList(TIMBER, "my-sprint");
		await settle();
		expect(keysIn(render(store))).toEqual(["TIM-8"]);

		await tick(store, ATTENTION, TO_DO);
		markup = render(store);
		expect(buttonIn(markup)).toBe("Custom filters");
		expect(summaryIn(markup)).toBe("TIM Sprint 14, Jira board, assigned to you, 3 issues");
		expect(engine.issueListReads().at(-1)).toEqual({ repository: TIMBER, list: "my-sprint", tracker: "jira" });
	});

	test("a match of nothing says so", async () => {
		const { store } = await jiraBoard();
		await store.pickBoardList(TIMBER, "assigned");
		await tick(store, TO_DO, { id: "103", name: "I am a Stakeholder" });
		expect(unescape(render(store))).toContain(EMPTY_FILTERED.title);
	});

	test("the ticked filters are remembered per repository, in board order, and applied after the filters are read when the board opens", async () => {
		const { store, engine } = await jiraBoard();
		await tick(store, BUGS, TO_DO);
		expect(store.getState().layout.issueFilters).toEqual({ [TIMBER]: [TO_DO, BUGS] });
		const again = createAppStore(engine);
		again.start();
		await settle();
		const reads = engine.issueListReads().length;
		again.openBoard(TIMBER);
		await settle();
		await again.pickBoardTracker(TIMBER, "jira");
		await settle();
		const after = engine.issueListReads().slice(reads);
		// Once: the filters read reads the narrowed list, and the board's own read does not read it again.
		expect(after.filter(read => read.boardFilters !== undefined).map(read => read.boardFilters?.join())).toEqual(["101,105"]);
		store.openBoard(API);
		await settle();
		expect(store.getState().layout.issueFilters[API]).toBeUndefined();
	});

	test("Start work and check out the pull request work from a narrowed list as from the others", async () => {
		const { store } = await jiraBoard();
		await store.pickBoardList(TIMBER, "sprint");
		await tick(store, { id: "102", name: "In Progress" });
		const markup = render(store);
		// By column: In Progress, then In Review.
		expect(keysIn(markup)).toEqual(["TIM-80", "TIM-88"]);
		expect(markup).toContain("issue-card-check-out");
	});

	test("a ticked filter that is gone drops out with a hint naming it, until the ticks change", async () => {
		const { store, engine } = await jiraBoard();
		await tick(store, TO_DO, BUGS);
		engine.setBoardFilters(filtersFound(sampleBoardFilters.filter(filter => filter.id !== "105")));
		await store.refreshBoard(TIMBER);
		await settle();
		let markup = unescape(render(store));
		expect(store.getState().layout.issueFilters[TIMBER]).toEqual([TO_DO]);
		expect(markup).toContain(`<p class="board-hint">${describeGoneFilters(["Bugs"])}</p>`);
		expect(summaryIn(markup)).toBe("TIM Sprint 14, Jira board, matching “To Do”, 3 issues");
		// The hint is about filters, which Issue tracking settings cannot add.
		expect(markup).not.toContain(OPEN_TRACKING_SETTINGS);
		await tick(store, ATTENTION);
		markup = unescape(render(store));
		expect(markup).not.toContain(describeGoneFilters(["Bugs"]));
	});

	test("only the board's filters say a filter is gone: a list's not-found keeps it, and says so quietly", async () => {
		const { store, engine } = await jiraBoard();
		await store.pickBoardList(TIMBER, "open");
		engine.setIssueList({ ok: true, outcome: "failed", reason: "not-found", diagnostic: "The Jira board has no custom filter 101." }, "open");
		await tick(store, TO_DO);
		expect(store.getState().layout.issueFilters[TIMBER]).toEqual([TO_DO]);
		expect(render(store)).toContain("The Jira board has no custom filter 101.");
	});

	test("an answer of filters no longer ticked never shows", async () => {
		const { store, engine } = await jiraBoard();
		await store.pickBoardList(TIMBER, "open");
		await settle();
		engine.setIssueListDelay(40);
		const first = store.toggleBoardFilter(TIMBER, TO_DO);
		await Bun.sleep(20);
		const second = store.toggleBoardFilter(TIMBER, ATTENTION);
		await first;
		// To Do alone answered, but To Do and Needs my attention are shown: their answer is not in yet.
		expect(summaryIn(render(store)) ?? "").not.toContain("4 issues");
		await second;
		await settle();
		expect(summaryIn(render(store))).toBe("Open issues on the Jira board, matching “To Do” and “Needs my attention”, 3 issues");
	});

	test("a renamed filter is remembered by its new name, from the filters read and from its list", async () => {
		const { store, engine } = await jiraBoard();
		await store.pickBoardList(TIMBER, "open");
		await tick(store, TO_DO);
		engine.setBoardFilters(filtersFound(sampleBoardFilters.map(filter => filter.id === "101" ? { ...filter, name: "Not started" } : filter)));
		await store.refreshBoard(TIMBER);
		await settle();
		expect(store.getState().layout.issueFilters[TIMBER]).toEqual([{ id: "101", name: "Not started" }]);
		expect(summaryIn(render(store))).toBe("Open issues on the Jira board, matching “Not started”, 4 issues");
		engine.setIssueList({ ...found, boardFilters: [{ id: "101", name: "Backlog" }] }, "open");
		await store.pickBoardList(TIMBER, "open");
		await settle();
		expect(store.getState().layout.issueFilters[TIMBER]).toEqual([{ id: "101", name: "Backlog" }]);
	});

	test("a Timber without board-filters, and so without saved filters, hides the button and never sends a filter: the board works as before", async () => {
		const engine = createMockEngine();
		engine.setBoardFilters(UNSUPPORTED);
		engine.setSavedFilters({ ok: false, unsupported: true, message: "old" });
		const { store } = await jiraBoard(engine);
		await store.toggleBoardFilter(TIMBER, TO_DO);
		await store.refreshBoard(TIMBER);
		await settle();
		const markup = render(store);
		expect(buttonIn(markup)).toBeNull();
		expect(summaryIn(markup)).toBe("TIM Sprint 14, Jira board, 7 issues");
		expect(engine.issueListReads().every(read => read.boardFilters === undefined && read.savedFilters === undefined)).toBe(true);
	});

	test("filters that could not be read say so in a hint, and the ticked ones still apply", async () => {
		const engine = createMockEngine();
		const { store } = await jiraBoard(engine);
		await tick(store, TO_DO);
		engine.setBoardFilters({ ok: true, outcome: "failed", reason: "sign-in-needed", diagnostic: "No Jira login." });
		const other = await jiraBoard(engine);
		const markup = render(other.store);
		expect(unescape(markup)).toContain(`<p class="board-hint">${describeFiltersNotRead("No Jira login.")}</p>`);
		expect(buttonIn(markup)).toBe("Custom filters, 1 ticked");
	});
});
