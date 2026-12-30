import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { sidePanelTooltipKey } from "../src/mainview/side-panel-format";
import { searchOf } from "../src/mainview/search-view-format";
import { createAppStore } from "../src/mainview/store/store";

/**
 * The side panel's Search view (issue 1661) over the mock engine, drawn
 * without a window: its rows, the store's opening and replacing, and the
 * question before everything is replaced. The same in a real browser, with
 * the keys and clicks, is in find-replace-browser.test.ts.
 */

const settle = async () => {
	for (let round = 0; round < 8; round += 1) await Bun.sleep(0);
};
const FEATURE = sampleRepositories[0]!.worktrees[1]!;

async function shown() {
	const engine = createMockEngine();
	engine.setWorktreeFile(FEATURE.path, "src/one.ts", "needle needle\n");
	engine.setWorktreeFile(FEATURE.path, "src/two.ts", "needle\n");
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	await store.savePreferences({ findAndReplace: true });
	store.select(FEATURE.id);
	store.toggleSearchFiles({ query: "needle" });
	return { engine, store };
}

/** What the view's own search answers, given to the store as the view does while it shows. */
async function search(store: ReturnType<typeof createAppStore>) {
	const { query } = searchOf(store.getState(), FEATURE.id);
	const result = await store.searchWorktreeText(FEATURE.id, query, false, { matchCase: false, each: true });
	store.changeSearch(FEATURE.id, { answer: { query, wholeWord: false, matchCase: false, result } });
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

describe("the Search view, drawn", () => {
	test("lists matches by file, offering each replace only with the replace row", async () => {
		const { store } = await shown();
		await search(store);
		let markup = render(store);
		expect(markup).toContain("3 results in 2 files");
		expect(markup).toContain('title="src/one.ts"');
		expect(markup).not.toContain("search-view-replace");

		store.changeSearch(FEATURE.id, { replaceShown: true, replacement: "pin" });
		markup = render(store);
		expect(markup).toContain('aria-label="Replace all in src/one.ts"');
		expect(markup).toContain('aria-label="Replace the match at line 1 of src/two.ts"');
		expect(markup).toContain('<span class="search-view-new">pin</span>');
	});

	test("asks before replacing everything, saying how much", async () => {
		const { store } = await shown();
		await search(store);
		store.changeSearch(FEATURE.id, { replaceShown: true, replacement: "pin" });
		store.openDialog({ kind: "replace-all", worktree: FEATURE.id });
		expect(render(store)).toContain("Replace 3 matches in 2 files?");
	});

	test("replaces what is asked, says so, and asks to be searched again", async () => {
		const { engine, store } = await shown();
		await search(store);
		store.changeSearch(FEATURE.id, { replacement: "pin" });
		await store.replaceMatches(FEATURE.id, { path: "src/two.ts" });
		expect(engine.readWorktreeFileNow(FEATURE.path, "src/two.ts")).toBe("pin\n");
		const after = searchOf(store.getState(), FEATURE.id);
		expect(after.report).toBe("Replaced 1 match in 1 file.");
		expect(after.answer!.stale).toBe(true);
		// Other words drop what was said of these.
		store.changeSearch(FEATURE.id, { query: "other" });
		expect(searchOf(store.getState(), FEATURE.id).report).toBeNull();
	});

	test("shows lines found already unsearched, and searches words asked for by a key afresh", async () => {
		const { store } = await shown();
		await search(store);
		const matches = [{ path: "src/two.ts", line: 1, column: 1, text: "needle", cutBefore: false, cutAfter: false }];
		store.toggleSearchFiles({ query: "needle", wholeWord: true, preset: { matches, about: "1 place." } });
		expect(searchOf(store.getState(), FEATURE.id)).toMatchObject({ wholeWord: true, matchCase: true, answer: { about: "1 place." } });
		expect(searchOf(store.getState(), FEATURE.id).answer!.stale).toBeUndefined();
		store.toggleSearchFiles({ query: "needle" });
		expect(searchOf(store.getState(), FEATURE.id).answer!.stale).toBe(true);
	});

	test("its tooltip drops the key while it shows, as the key then only focuses it", () => {
		expect(sidePanelTooltipKey("search", true, "Ctrl+Shift+F")).toBeNull();
		expect(sidePanelTooltipKey("search", false, "Ctrl+Shift+F")).toBe("Ctrl+Shift+F");
		expect(sidePanelTooltipKey("files", true, "Ctrl+Shift+E")).toBe("Ctrl+Shift+E");
	});
});
