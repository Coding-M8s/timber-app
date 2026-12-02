import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { sampleFilterList, sampleSavedFilterList, sampleSavedFilters } from "../src/mainview/engine/mock-issue-lists";
import { NO_FILTERS_HINT, OPEN_TRACKING_SETTINGS, boardColumns, describeEmptyFilter, describeFiltersNotRead, describeFilterSummary, describeGoneFilter, describeTruncated, filterOption } from "../src/mainview/issue-board-format";
import { boardKey, boardView, emptyBoard, filterPicker, hiddenDiagnostic, hiddenLists, shownFilter, withFilters, withRead } from "../src/mainview/store/issue-board";
import { createAppStore } from "../src/mainview/store/store";
import type { IssueListResult } from "../src/shared/issue-lists";
import { chooseIssueFilter, defaultLayout, forgetRepository, readLayout, sameLayout } from "../src/shared/layout";
import type { SavedFiltersResult } from "../src/shared/saved-filters";
import { parseSettings, serializeSettings } from "../src/shared/settings";

/**
 * A saved Jira filter on the issues board (issue 538): the layout that
 * remembers it, the board's model, and the board on the mock engine.
 */

const TIMBER = "/work/timber";
const API = "/work/api-server";
const BLOCKERS = { id: "10010", name: "Release 3.2 blockers" };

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

/** The Saved filter select as drawn: whether it is disabled, its title, the option chosen, and its options and groups in order. Null when it is not drawn. */
function selectIn(markup: string) {
	const label = /<label class="board-filter"[^>]*>(?:(?!<\/label>).)*<\/label>/.exec(markup)?.[0];
	if (label === undefined) return null;
	return {
		disabled: /<select[^>]* disabled=""/.test(label),
		chosen: /<option value="([^"]*)" selected="">/.exec(label)?.[1] ?? null,
		items: [...label.matchAll(/<optgroup label="([^"]*)">|<option[^>]*>([^<]*)<\/option>/g)].map(match => match[1] !== undefined ? `[${match[1]}]` : match[2]!),
	};
}

const summaryIn = (markup: string) => /<p class="board-summary">([^<]*)<\/p>/.exec(markup)?.[1] ?? null;
const columnsIn = (markup: string) => [...markup.matchAll(/<span class="board-column-name">([^<]*)<\/span>/g)].map(match => match[1]);
const keysIn = (markup: string) => [...markup.matchAll(/<span class="issue-card-key">([^<]*)<\/span>/g)].map(match => match[1]);
const unescape = (text: string) => text.replaceAll("&quot;", "\"").replaceAll("&#x27;", "'").replaceAll("&amp;", "&");

const notSetUp = (diagnostic: string): IssueListResult => ({ ok: true, outcome: "failed", reason: "not-configured", diagnostic });
const found: IssueListResult = { ok: true, outcome: "found", issues: [], truncated: false, sprint: null };
const filtersFound = (filters = sampleSavedFilters): SavedFiltersResult => ({ ok: true, outcome: "found", filters: [...filters] });
const UNSUPPORTED: SavedFiltersResult = { ok: false, unsupported: true, message: "This Timber cannot list saved Jira filters." };

describe("the remembered filter in the layout", () => {
	test("is read, kept per repository with its name, compared, and forgotten with the repository", () => {
		const read = readLayout({ issueFilters: { "/a": { id: "10010", name: " Release " }, "/b": { id: "0", name: "x" }, "/c": { id: "7" }, "": BLOCKERS, "/d": "10010", "/e": { id: "7", name: "  " } } });
		expect(read.issueFilters).toEqual({ "/a": { id: "10010", name: "Release" } });
		const chosen = chooseIssueFilter(defaultLayout(), "/a", BLOCKERS);
		expect(chosen.issueFilters).toEqual({ "/a": BLOCKERS });
		expect(chooseIssueFilter(chosen, "/a", { ...BLOCKERS })).toBe(chosen);
		expect(sameLayout(chosen, defaultLayout())).toBe(false);
		expect(sameLayout(chosen, chooseIssueFilter(chosen, "/a", { ...BLOCKERS, name: "Renamed" }))).toBe(false);
		expect(chooseIssueFilter(chosen, "/a", null).issueFilters).toEqual({});
		expect(chooseIssueFilter(defaultLayout(), "/a", null)).toEqual(defaultLayout());
		expect(forgetRepository(chosen, "/a").issueFilters).toEqual({});
	});

	test("survives the settings file, and a file without one is written without it", () => {
		const layout = chooseIssueFilter(defaultLayout(), TIMBER, BLOCKERS);
		expect(parseSettings(serializeSettings({ repositories: [], layout }))?.layout?.issueFilters).toEqual({ [TIMBER]: BLOCKERS });
		expect(JSON.parse(serializeSettings({ repositories: [], layout: defaultLayout() })).layout).not.toHaveProperty("issueFilters");
	});
});

describe("the board's words for a filter", () => {
	test("the summary names the filter, then what the toggles narrow it to, then the count", () => {
		const sprint = { name: "TIM Sprint 14", source: "jira-board" as const };
		expect(describeFilterSummary("Release 3.2 blockers", "my-sprint", sprint, 3, false)).toBe("Release 3.2 blockers, TIM Sprint 14, assigned to you, 3 issues");
		expect(describeFilterSummary("Release 3.2 blockers", "sprint", { name: null, source: "jira-jql" }, 1, false)).toBe("Release 3.2 blockers, the current sprint, 1 issue");
		expect(describeFilterSummary("Release 3.2 blockers", "assigned", null, 2, false)).toBe("Release 3.2 blockers, assigned to you, 2 issues");
		expect(describeFilterSummary("Release 3.2 blockers", "open", null, 50, true)).toBe("Release 3.2 blockers, 50+ issues");
		expect(describeFilterSummary("Release 3.2 blockers", "sprint", null, 0, false)).toBe("Release 3.2 blockers, no current sprint");
	});

	test("a filter's list always has Done, and its cap is said as for the capped lists", () => {
		expect(boardColumns([], "open", "jira", true).map(column => column.label)).toEqual(["Open", "In progress", "Done"]);
		expect(boardColumns([], "assigned", "jira", true).map(column => column.label)).toEqual(["Open", "In progress", "Done"]);
		expect(describeTruncated("sprint", "jira", true)).toBe("The first 50 are shown. Jira has more.");
	});

	test("empty, gone, and the options", () => {
		expect(describeEmptyFilter("Flaky tests", "open").title).toBe("Nothing in Flaky tests");
		expect(describeEmptyFilter("Flaky tests", "my-sprint").title).toBe("Nothing in Flaky tests assigned to you in the current sprint");
		expect(describeGoneFilter("Release 3.2 blockers")).toBe("“Release 3.2 blockers” is no longer in your starred or saved filters: it was deleted, unshared, or unstarred. The board shows the toggles alone.");
		expect(filterOption({ name: "My team's bugs", starred: true, ownedByMe: true })).toBe("My team's bugs (yours)");
		expect(filterOption({ name: "Flaky tests", starred: false, ownedByMe: true })).toBe("Flaky tests");
	});
});

describe("the board's model with a filter", () => {
	const jira = () => ({ ...emptyBoard(), trackers: { ok: true as const, available: ["jira" as const], defaultTracker: "jira" as const, githubRepository: null } });

	test("under a filter only the sprint can be missing: plain Open issues not set up does not move the board", () => {
		const board = withRead(jira(), boardKey("jira", "open"), { result: notSetUp("Set [jira].project."), at: 1 });
		expect(hiddenLists(board, "jira")).toEqual(["open"]);
		expect(hiddenLists(board, "jira", true)).toEqual([]);
		expect(boardView(board, "open", BLOCKERS)).toMatchObject({ list: "open", filter: BLOCKERS });
		expect(boardView(board, "open").list).toBe("sprint");
	});

	test("a filter's sprint answer counts for the whole sprint family, which needs the same setting", () => {
		let board = withRead(jira(), boardKey("jira", "sprint"), { result: found, at: 1 });
		board = withRead(board, boardKey("jira", "my-sprint", "10010"), { result: notSetUp("No Jira sprint."), at: 2 });
		expect(hiddenLists(board, "jira", true)).toEqual(["sprint", "my-sprint"]);
		expect(hiddenLists(board, "jira")).toEqual(["sprint", "my-sprint"]);
		expect(hiddenDiagnostic(board, "jira", "my-sprint")).toBe("No Jira sprint.");
		expect(boardView(board, "my-sprint", BLOCKERS).list).toBe("assigned");
		board = withRead(board, boardKey("jira", "sprint"), { result: found, at: 3 });
		expect(hiddenLists(board, "jira", true)).toEqual([]);
	});

	test("the filter applies on Jira only, and not with a Timber that cannot list filters; its name follows Jira's", () => {
		const board = withFilters(jira(), filtersFound([{ ...sampleSavedFilters[0]!, name: "Renamed" }]));
		expect(shownFilter(board, "jira", BLOCKERS)).toEqual({ id: "10010", name: "Renamed" });
		expect(shownFilter(board, "github", BLOCKERS)).toBeNull();
		expect(shownFilter(withFilters(jira(), UNSUPPORTED), "jira", BLOCKERS)).toBeNull();
		expect(boardView(withFilters(jira(), UNSUPPORTED), "open", BLOCKERS).filter).toBeNull();
	});

	test("the select: hidden off Jira and when unsupported, reading at first, empty, the filters, and a failure kept quiet", () => {
		const board = jira();
		expect(filterPicker(board, "github", null)).toEqual({ kind: "hidden" });
		expect(filterPicker(board, "jira", null)).toEqual({ kind: "reading" });
		expect(filterPicker(withFilters(board, UNSUPPORTED), "jira", null)).toEqual({ kind: "hidden" });
		expect(filterPicker(withFilters(board, filtersFound([])), "jira", null)).toEqual({ kind: "empty" });
		expect(filterPicker(withFilters(board, filtersFound()), "jira", null)).toEqual({ kind: "choices", filters: sampleSavedFilters });
		const offline: SavedFiltersResult = { ok: true, outcome: "failed", reason: "offline", diagnostic: "Could not reach Jira." };
		expect(filterPicker(withFilters(board, offline), "jira", null)).toEqual({ kind: "failed", reason: "Could not reach Jira." });
		// A remembered filter can still be left for None when the filters were not read.
		expect(filterPicker(withFilters(board, offline), "jira", BLOCKERS)).toMatchObject({ kind: "choices", filters: [BLOCKERS] });
		// A later failure keeps the filters found before.
		expect(filterPicker(withFilters(withFilters(board, filtersFound()), offline), "jira", null)).toEqual({ kind: "choices", filters: sampleSavedFilters });
	});
});

describe("the mock engine's saved filters", () => {
	test("starred first, then owned, each once, and Jira only", () => {
		const result = sampleSavedFilterList("jira");
		if (!result.ok || result.outcome !== "found") throw new Error("not found");
		const ids = result.filters.map(filter => filter.id);
		expect(new Set(ids).size).toBe(ids.length);
		const firstOwned = result.filters.findIndex(filter => !filter.starred);
		expect(result.filters.slice(firstOwned).every(filter => !filter.starred && filter.ownedByMe)).toBe(true);
		expect(result.filters.some(filter => filter.starred && filter.ownedByMe)).toBe(true);
		expect(sampleSavedFilterList("github")).toMatchObject({ ok: true, outcome: "failed", reason: "not-configured" });
	});

	test("a filter's issues are narrowed by the toggles; an unknown filter is not found", () => {
		const keys = (result: IssueListResult) => result.ok && result.outcome === "found" ? result.issues.map(issue => issue.key) : [];
		expect(keys(sampleFilterList("open", "jira", "10010"))).toEqual(["TIM-91", "TIM-95", "TIM-8", "TIM-88", "TIM-80", "TIM-70", "TIM-71"]);
		expect(keys(sampleFilterList("sprint", "jira", "10010"))).not.toContain("TIM-95");
		expect(keys(sampleFilterList("my-sprint", "jira", "10010"))).toEqual(["TIM-8", "TIM-88", "TIM-80"]);
		expect(sampleFilterList("my-sprint", "jira", "10010")).toMatchObject({ sprint: { name: "TIM Sprint 14" }, filter: BLOCKERS });
		expect(sampleFilterList("open", "jira", "999")).toMatchObject({ ok: true, outcome: "failed", reason: "not-found" });
		expect(sampleFilterList("sprint", "jira", "10010", { jira: { site_url: "https://example.atlassian.net" } })).toMatchObject({ reason: "not-configured" });
	});
});

describe("the board on the mock engine", () => {
	test("a Jira board offers None, the starred filters, then the owned ones, each once; GitHub and Linear show no select", async () => {
		const { store, engine } = await jiraBoard();
		expect(selectIn(render(store))).toEqual({
			disabled: false, chosen: "",
			items: ["None", "[Starred]", "Release 3.2 blockers", "My team&#x27;s bugs (yours)", "Needs triage", "[Yours]", "Flaky tests", "Proxy and login work"],
		});
		expect(engine.savedFilterReads()).toEqual(["jira"]);
		await store.pickBoardTracker(TIMBER, "github");
		await settle();
		expect(selectIn(render(store))).toBeNull();
		expect(engine.savedFilterReads()).toEqual(["jira"]);
	});

	test("choosing a filter lists its issues in Open, In progress, and Done; the toggles narrow it, alone and together; None restores them", async () => {
		const { store, engine } = await jiraBoard();
		await store.pickBoardList(TIMBER, "open");
		await store.pickBoardFilter(TIMBER, BLOCKERS);
		await settle();
		let markup = render(store);
		expect(selectIn(markup)?.chosen).toBe("10010");
		expect(summaryIn(markup)).toBe("Release 3.2 blockers, 7 issues");
		expect(columnsIn(markup)).toEqual(["Open", "In progress", "Done"]);
		expect(keysIn(markup)).toContain("TIM-70");

		await store.pickBoardList(TIMBER, "assigned");
		await settle();
		expect(summaryIn(render(store))).toBe("Release 3.2 blockers, assigned to you, 3 issues");
		await store.pickBoardList(TIMBER, "sprint");
		await settle();
		expect(summaryIn(render(store))).toBe("Release 3.2 blockers, TIM Sprint 14, 6 issues");
		await store.pickBoardList(TIMBER, "my-sprint");
		await settle();
		markup = render(store);
		expect(summaryIn(markup)).toBe("Release 3.2 blockers, TIM Sprint 14, assigned to you, 3 issues");
		expect(keysIn(markup)).toEqual(["TIM-8", "TIM-88", "TIM-80"]);
		const filtered = engine.issueListReads().filter(read => read.filter !== undefined);
		expect(filtered.map(read => read.list)).toEqual(["open", "assigned", "sprint", "my-sprint"]);
		expect(filtered.every(read => read.filter === "10010" && read.tracker === "jira")).toBe(true);

		await store.pickBoardFilter(TIMBER, null);
		await settle();
		markup = render(store);
		expect(selectIn(markup)?.chosen).toBe("");
		expect(summaryIn(markup)).toBe("TIM Sprint 14, Jira board, assigned to you, 3 issues");
		expect(engine.issueListReads().at(-1)).toEqual({ repository: TIMBER, list: "my-sprint", tracker: "jira" });
	});

	test("the filter is remembered per repository, and read again when the board opens", async () => {
		const { store, engine } = await jiraBoard();
		await store.pickBoardFilter(TIMBER, BLOCKERS);
		await settle();
		expect(store.getState().layout.issueFilters).toEqual({ [TIMBER]: BLOCKERS });
		const reads = engine.issueListReads().length;
		await store.refreshBoard(TIMBER);
		await settle();
		expect(engine.issueListReads().slice(reads).some(read => read.filter === "10010")).toBe(true);
		store.openBoard(API);
		await settle();
		expect(store.getState().layout.issueFilters[API]).toBeUndefined();
	});

	test("Start work and check out the pull request work from a filter's list as from the other lists", async () => {
		const { store } = await jiraBoard();
		await store.pickBoardList(TIMBER, "open");
		await store.pickBoardFilter(TIMBER, BLOCKERS);
		await settle();
		const markup = render(store);
		const cardOf = (key: string) => [...markup.matchAll(/<li class="issue-card">(?:(?!<\/li>).)*<\/li>/g)].map(match => match[0]).find(one => one.includes(`>${key}</span>`))!;
		expect(cardOf("TIM-91")).toMatch(/<button type="button" class="issue-card-start issue-card-start-work" title="[^"]*">\+ Start work<\/button>/);
		expect(cardOf("TIM-80")).toContain("issue-card-check-out");
	});

	test("a remembered filter that is gone falls back to None with a hint naming it, until another is picked", async () => {
		const { store, engine } = await jiraBoard();
		await store.pickBoardFilter(TIMBER, BLOCKERS);
		await settle();
		engine.setSavedFilters(filtersFound(sampleSavedFilters.filter(filter => filter.id !== "10010")));
		await store.refreshBoard(TIMBER);
		await settle();
		let markup = render(store);
		expect(store.getState().layout.issueFilters[TIMBER]).toBeUndefined();
		expect(unescape(markup)).toContain(`<p class="board-hint">${describeGoneFilter("Release 3.2 blockers")}</p>`);
		expect(selectIn(markup)?.chosen).toBe("");
		expect(summaryIn(markup)).toBe("TIM Sprint 14, Jira board, 7 issues");
		// The hint is about filters, which Issue tracking settings cannot add.
		expect(markup).not.toContain(OPEN_TRACKING_SETTINGS);

		await store.pickBoardFilter(TIMBER, { id: "10020", name: "Flaky tests" });
		await settle();
		markup = render(store);
		expect(unescape(markup)).not.toContain(describeGoneFilter("Release 3.2 blockers"));
		expect(summaryIn(markup)).toBe("Flaky tests, TIM Sprint 14, 2 issues");
	});

	test("only the account's filters say a filter is gone: a list's not-found keeps it, and says so quietly", async () => {
		const notFound: IssueListResult = { ok: true, outcome: "failed", reason: "not-found", diagnostic: "Jira has no saved filter 10010." };
		const { store, engine } = await jiraBoard();
		await store.pickBoardList(TIMBER, "open");
		engine.setIssueList(notFound, "open");
		await store.pickBoardFilter(TIMBER, BLOCKERS);
		await settle();
		// It can be the site's or the board's not-found: the filter stays, and the board says Timber's reason.
		expect(store.getState().layout.issueFilters[TIMBER]).toEqual(BLOCKERS);
		const markup = render(store);
		expect(markup).toContain("Jira has no saved filter 10010.");
		expect(unescape(markup)).not.toContain(describeGoneFilter("Release 3.2 blockers"));
	});

	test("an answer of a filter that is no longer picked never shows", async () => {
		const { store, engine } = await jiraBoard();
		await store.pickBoardList(TIMBER, "open");
		await settle();
		engine.setIssueListDelay(40);
		const first = store.pickBoardFilter(TIMBER, BLOCKERS);
		await Bun.sleep(20);
		const second = store.pickBoardFilter(TIMBER, { id: "10020", name: "Flaky tests" });
		await first;
		// The first filter answered, but the second is shown: its answer is not in yet.
		expect(summaryIn(render(store)) ?? "").not.toContain("Release 3.2 blockers");
		await second;
		await settle();
		expect(summaryIn(render(store))).toBe("Flaky tests, 2 issues");
		expect(store.getState().layout.issueFilters[TIMBER]).toEqual({ id: "10020", name: "Flaky tests" });
	});

	test("a renamed filter is remembered by its new name, from the filters read and from its list", async () => {
		const { store, engine } = await jiraBoard();
		await store.pickBoardList(TIMBER, "open");
		await store.pickBoardFilter(TIMBER, BLOCKERS);
		await settle();
		engine.setSavedFilters(filtersFound(sampleSavedFilters.map(filter => filter.id === "10010" ? { ...filter, name: "Release 3.3 blockers" } : filter)));
		await store.refreshBoard(TIMBER);
		await settle();
		expect(store.getState().layout.issueFilters[TIMBER]).toEqual({ id: "10010", name: "Release 3.3 blockers" });
		expect(summaryIn(render(store))).toBe("Release 3.3 blockers, 7 issues");

		engine.setIssueList({ ok: true, outcome: "found", issues: [], truncated: false, sprint: null, filter: { id: "10010", name: "Release 4 blockers" } }, "open");
		await store.pickBoardList(TIMBER, "open");
		await settle();
		expect(store.getState().layout.issueFilters[TIMBER]).toEqual({ id: "10010", name: "Release 4 blockers" });
	});

	test("a Timber without filters hides the select, and a remembered filter is left aside: the board works as before", async () => {
		const engine = createMockEngine();
		engine.setSavedFilters(UNSUPPORTED);
		const { store } = await jiraBoard(engine);
		await store.pickBoardFilter(TIMBER, BLOCKERS);
		await settle();
		const markup = render(store);
		expect(selectIn(markup)).toBeNull();
		expect(summaryIn(markup)).toBe("TIM Sprint 14, Jira board, 7 issues");
		expect(engine.issueListReads().every(read => read.filter === undefined)).toBe(true);
	});

	test("an account with no filters gets a disabled select and a hint; filters that could not be read say so quietly", async () => {
		const engine = createMockEngine();
		engine.setSavedFilters(filtersFound([]));
		const { store } = await jiraBoard(engine);
		let markup = render(store);
		expect(selectIn(markup)).toMatchObject({ disabled: true, items: ["No saved filters"] });
		expect(markup).toContain(`<p class="board-hint">${NO_FILTERS_HINT}</p>`);
		expect(markup).not.toContain(OPEN_TRACKING_SETTINGS);

		engine.setSavedFilters({ ok: true, outcome: "failed", reason: "sign-in-needed", diagnostic: "No Jira login." });
		const other = await jiraBoard(engine);
		markup = render(other.store);
		expect(selectIn(markup)).toMatchObject({ disabled: true, items: ["Filters not read"] });
		expect(markup).toContain(`<p class="board-hint">${describeFiltersNotRead("No Jira login.")}</p>`);
	});

	test("while the filters are read for the first time the select waits, and the toggles work as today", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		engine.setIssueListDelay(50);
		store.openBoard(TIMBER);
		await Bun.sleep(80);
		void store.pickBoardTracker(TIMBER, "jira");
		await Bun.sleep(10);
		expect(selectIn(render(store))).toMatchObject({ disabled: true, items: ["Reading filters..."] });
		await Bun.sleep(150);
		expect(selectIn(render(store))?.disabled).toBe(false);
	});
});
