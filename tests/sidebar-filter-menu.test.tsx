import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { browserSampleRepositories, createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { noSidebarFilters } from "../src/shared/sidebar-filters";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
const PORTABILITY = "/work/timber-worktrees/fix-macos-portability";
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
/** Whether a worktree row's button says it can be dragged. Headers say so too, so only rows are read. */
const rowsMove = (markup: string) => /class="row( selected)?"[^>]*Drag to reorder/.test(markup);
const drawnRows = (markup: string) => [...markup.matchAll(/data-row-path="([^"]*)"/g)].map(found => found[1]);

async function startedStore() {
	const store = createAppStore(createMockEngine(), () => () => {});
	store.start();
	await settle();
	return store;
}

describe("the sidebar's filter menu and pins (issue 848)", () => {
	test("the Filters button sits by the filter box, and says how many filters are on", async () => {
		const store = await startedStore();
		expect(render(store)).toContain('aria-label="Filters"');
		store.setSidebarFilters({ hideSnoozed: true, hidePrimary: true, onlyFromTimber: false, onlyDetached: false, tags: [] });
		const markup = render(store);
		expect(markup).toContain('aria-label="Filters, 2 on"');
		expect(markup).toContain("sidebar-filters on");
	});

	test("a filter hides its rows and keeps the Issues row, and rows cannot be moved while one is on", async () => {
		const store = await startedStore();
		const shown = render(store);
		expect(drawnRows(shown)).toContain(TIMBER);
		expect(rowsMove(shown)).toBe(true);
		store.setSidebarFilters({ hideSnoozed: false, hidePrimary: true, onlyFromTimber: false, onlyDetached: false, tags: [] });
		const markup = render(store);
		expect(drawnRows(markup)).not.toContain(TIMBER);
		expect(drawnRows(markup)).toContain(FEATURE);
		expect(markup).toContain("Issues");
		expect(rowsMove(markup)).toBe(false);
	});

	test("with every row hidden, the sidebar says the filters did it", async () => {
		const store = await startedStore();
		store.setSidebarFilters({ hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: true, tags: [] });
		const markup = render(store);
		expect(drawnRows(markup)).toEqual([]);
		expect(markup).toContain("No worktree passes the filters that are on.");
	});

	test("a pinned row is drawn first in its repository with its mark, and says it is pinned", async () => {
		const store = await startedStore();
		store.setPinned(TIMBER, PORTABILITY, true);
		const markup = render(store);
		const timberRows = drawnRows(markup).filter(path => path!.startsWith("/work/timber"));
		expect(timberRows[0]).toBe(PORTABILITY);
		expect(markup).toContain("row-pin");
		expect(markup).toContain("Pinned.");
	});
});

describe("the sidebar's tag filters (issue 1636)", () => {
	const DOCS = "/work/docs-site";
	const PARENT = "/work/docs-site-worktrees/feat-search-page";
	const AGENT = "/work/docs-site/.claude/worktrees/agent-b7e09f1233aa4c21";
	const mine = { id: "tag-9", name: "Mine", color: 5 as const };
	const tickMine = { ...noSidebarFilters(), tags: [mine.id] };

	async function storeWithTag(engine = createMockEngine()) {
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		await store.savePreferences({ tags: [...store.getState().preferences.tags, mine] });
		await settle();
		return store;
	}

	test("a ticked tag shows its rows alone, and changing a row's tag shows or hides it at once", async () => {
		const store = await storeWithTag();
		store.setSidebarFilters(tickMine);
		expect(drawnRows(render(store))).toEqual([]);
		expect(render(store)).toContain("No worktree passes the filters that are on.");
		await store.setWorktreeTag(TIMBER, FEATURE, mine.id);
		const markup = render(store);
		expect(markup).toContain('aria-label="Filters, 1 on"');
		expect(drawnRows(markup)).toEqual([FEATURE]);
		await store.setWorktreeTag(TIMBER, FEATURE, "work");
		expect(drawnRows(render(store))).toEqual([]);
	});

	test("a parent still shows when one of its agent worktrees has a ticked tag", async () => {
		// The browser sample lists a repository whose sessions made agent worktrees.
		const store = await storeWithTag(createMockEngine(browserSampleRepositories));
		await store.setWorktreeTag(DOCS, AGENT, mine.id);
		store.setSidebarFilters(tickMine);
		// Agent rows carry only the worktree's path; the siblings without the tag stay hidden.
		const drawn = [...render(store).matchAll(/data-worktree-path="([^"]*)"/g)].map(found => found[1]);
		expect(drawn).toEqual([PARENT, AGENT]);
	});

	test("the ticked tags are still ticked after a restart", async () => {
		const engine = createMockEngine();
		(await storeWithTag(engine)).setSidebarFilters(tickMine);
		await settle();
		const restarted = createAppStore(engine, () => () => {});
		restarted.start();
		await settle();
		expect(restarted.getState().layout.sidebarFilters.tags).toEqual([mine.id]);
	});

	test("removing a ticked tag in Settings unticks it, so the list comes back and a new tag with its id starts unticked", async () => {
		const engine = createMockEngine();
		const store = await storeWithTag(engine);
		const all = drawnRows(render(store));
		store.setSidebarFilters(tickMine);
		await store.savePreferences({ tags: store.getState().preferences.tags.filter(tag => tag.id !== mine.id) });
		await settle();
		expect(store.getState().layout.sidebarFilters.tags).toEqual([]);
		expect((await engine.loadLayout()).sidebarFilters.tags).toEqual([]);
		expect(drawnRows(render(store))).toEqual(all);
		expect(render(store)).toContain('aria-label="Filters"');
	});

	test("a ticked id that no saved tag has neither hides rows nor counts", async () => {
		const store = await startedStore();
		const all = drawnRows(render(store));
		store.setSidebarFilters({ ...noSidebarFilters(), tags: ["tag-gone"] });
		const markup = render(store);
		expect(drawnRows(markup)).toEqual(all);
		expect(markup).toContain('aria-label="Filters"');
	});
});
