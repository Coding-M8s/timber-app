import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { sampleIssueList } from "../src/mainview/engine/mock-issue-lists";
import { createAppStore } from "../src/mainview/store/store";
import { UNSUPPORTED_LABEL_MESSAGE } from "../src/shared/issue-lists";
import { noQuickFilters } from "../src/shared/quick-filters";
import { parseSettings, serializeSettings } from "../src/shared/settings";

const TIMBER = "/work/timber";

const settle = async () => {
	for (let round = 0; round < 8; round++) await Bun.sleep(0);
};

async function openIssues(engine = createMockEngine()) {
	const store = createAppStore(engine);
	store.start();
	await settle();
	store.openBoard(TIMBER);
	store.pickBoardView(TIMBER, "list");
	await settle();
	await store.pickBoardList(TIMBER, "open");
	await settle();
	return { store, engine };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
const rowKeys = (markup: string) => [...markup.matchAll(/<td class="issue-row-key"><span class="issue-card-key">#?([A-Z0-9-]+)<\/span>/g)].map(match => match[1]);
const sampleOpen = () => {
	const answer = sampleIssueList("open", "github");
	if (!answer.ok || answer.outcome !== "found") throw new Error("no sample");
	return answer;
};
const labelReads = (engine: ReturnType<typeof createMockEngine>) => engine.issueListReads().filter(read => read.label !== undefined);

describe("the quick filters on the board", () => {
	test("show after the toggles, each a native control, with the choices of the list read", async () => {
		const { store } = await openIssues();
		const markup = render(store);
		const bar = markup.slice(markup.indexOf('class="quick-filters"'));
		expect(markup.indexOf('class="quick-filters"')).toBeGreaterThan(markup.indexOf('class="board-toggles"'));
		expect(bar).toContain('<input type="search"');
		expect(bar).toContain(">All labels</option>");
		expect(bar).toMatch(/<button type="button" class="board-toggle" aria-pressed="false"[^>]*>.*Blocked<\/button>/);
		expect(bar).toContain('role="group" aria-label="Filter by assignee"');
		expect(bar).toContain('aria-label="Show issues assigned to octo-sam"');
		expect(bar).toContain(">Unassigned</button>");
		expect(bar).not.toContain("Clear filters");
	});

	test("narrow the list read, are remembered for the repository, and Clear filters resets only them", async () => {
		const { store, engine } = await openIssues();
		const all = rowKeys(render(store));
		expect(all.length).toBeGreaterThan(2);
		await store.setQuickFilters(TIMBER, { ...noQuickFilters(), people: [null] });
		await settle();
		let markup = render(store);
		const unassigned = sampleOpen().issues.filter(issue => issue.assignee === null).map(issue => issue.key);
		expect(rowKeys(markup)).toEqual(unassigned);
		expect(markup).toContain(`Showing ${unassigned.length} of ${all.length}`);
		expect(markup).toContain("Clear filters");
		expect(store.getState().layout.quickFilters[TIMBER]).toEqual({ ...noQuickFilters(), people: [null] });
		// Remembered in the settings file with the rest of the layout.
		expect(parseSettings(serializeSettings({ repositories: [], layout: store.getState().layout }))?.layout?.quickFilters).toEqual({ [TIMBER]: { ...noQuickFilters(), people: [null] } });

		await store.setQuickFilters(TIMBER, { ...noQuickFilters(), text: "nothing is called this" });
		markup = render(store);
		expect(markup).toContain("No issues match these filters");
		// The list is not cut off, so nothing was asked of Timber.
		expect(labelReads(engine)).toEqual([]);

		await store.setQuickFilters(TIMBER, noQuickFilters());
		expect(store.getState().layout.quickFilters).toEqual({});
		expect(store.getState().layout.issueLists[TIMBER]).toBe("open");
		expect(rowKeys(render(store))).toEqual(all);
	});

	test("a label on Open issues that were cut off asks Timber for the label's open issues, and Refresh asks again", async () => {
		const engine = createMockEngine();
		engine.setIssueList({ ...sampleOpen(), truncated: true }, "open");
		const { store } = await openIssues(engine);
		const label = sampleOpen().issues.flatMap(issue => issue.labels ?? [])[0]!;
		await store.setQuickFilters(TIMBER, { ...noQuickFilters(), label });
		await settle();
		expect(labelReads(engine)).toEqual([{ repository: TIMBER, list: "open", tracker: "github", label }]);
		const markup = render(store);
		const labelled = sampleOpen().issues.filter(issue => issue.labels?.includes(label)).map(issue => issue.key);
		expect(rowKeys(markup)).toEqual(labelled);
		// The label's own answer is whole, so the foot about a cut-off list is gone.
		expect(markup).not.toContain("board-foot");

		await store.refreshBoard(TIMBER);
		await settle();
		expect(labelReads(engine)).toHaveLength(2);
		// Search does not ask again.
		await store.setQuickFilters(TIMBER, { ...noQuickFilters(), label, text: "x" });
		await settle();
		expect(labelReads(engine)).toHaveLength(2);
	});

	test("a label chosen first is asked about once the board moves to Open issues that are cut off", async () => {
		const engine = createMockEngine();
		engine.setIssueList({ ...sampleOpen(), truncated: true }, "open");
		const store = createAppStore(engine);
		store.start();
		await settle();
		store.openBoard(TIMBER);
		await settle();
		const label = sampleOpen().issues.flatMap(issue => issue.labels ?? [])[0]!;
		await store.setQuickFilters(TIMBER, { ...noQuickFilters(), label });
		await settle();
		// The sprint is read whole, so nothing is asked yet.
		expect(labelReads(engine)).toEqual([]);
		await store.pickBoardList(TIMBER, "open");
		await settle();
		expect(labelReads(engine)).toEqual([{ repository: TIMBER, list: "open", tracker: "github", label }]);
	});

	test("a Timber without --label says what it needs, and the label is matched among the issues read", async () => {
		const engine = createMockEngine();
		engine.setIssueList({ ...sampleOpen(), truncated: true }, "open");
		engine.setLabelOption(false);
		const { store } = await openIssues(engine);
		const label = sampleOpen().issues.flatMap(issue => issue.labels ?? [])[0]!;
		await store.setQuickFilters(TIMBER, { ...noQuickFilters(), label });
		await settle();
		const markup = render(store);
		expect(markup.replaceAll("&#x27;", "'")).toContain(`${UNSUPPORTED_LABEL_MESSAGE} Until then, the label is matched among the ${sampleOpen().issues.length} issues read.`);
		expect(rowKeys(markup)).toEqual(sampleOpen().issues.filter(issue => issue.labels?.includes(label)).map(issue => issue.key));
		// The board itself is still shown, not the board's own "needs a Timber" page.
		expect(markup).not.toContain("The issues board needs a Timber");
	});

	test("Label and Blocked are disabled, and say why, when this Timber lists no labels or blocks", async () => {
		const engine = createMockEngine();
		engine.setAssignedOption(false);
		const { store } = await openIssues(engine);
		const markup = render(store);
		expect(markup).toContain("This Timber does not list the issues&#x27; labels");
		expect(markup).toMatch(/<button type="button" class="board-toggle" aria-pressed="false" disabled="" title="This Timber does not say which issues are blocked.">/);
	});
});
