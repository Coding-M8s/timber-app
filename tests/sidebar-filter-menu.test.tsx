import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";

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
		store.setSidebarFilters({ hideSnoozed: true, hidePrimary: true, onlyFromTimber: false, onlyDetached: false });
		const markup = render(store);
		expect(markup).toContain('aria-label="Filters, 2 on"');
		expect(markup).toContain("sidebar-filters on");
	});

	test("a filter hides its rows and keeps the Issues row, and rows cannot be moved while one is on", async () => {
		const store = await startedStore();
		const shown = render(store);
		expect(drawnRows(shown)).toContain(TIMBER);
		expect(rowsMove(shown)).toBe(true);
		store.setSidebarFilters({ hideSnoozed: false, hidePrimary: true, onlyFromTimber: false, onlyDetached: false });
		const markup = render(store);
		expect(drawnRows(markup)).not.toContain(TIMBER);
		expect(drawnRows(markup)).toContain(FEATURE);
		expect(markup).toContain("Issues");
		expect(rowsMove(markup)).toBe(false);
	});

	test("with every row hidden, the sidebar says the filters did it", async () => {
		const store = await startedStore();
		store.setSidebarFilters({ hideSnoozed: false, hidePrimary: false, onlyFromTimber: false, onlyDetached: true });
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
