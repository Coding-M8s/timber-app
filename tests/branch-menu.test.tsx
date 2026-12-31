import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { branchMenuEntries, chooseFromBranchMenu, describeBranchMenu } from "../src/mainview/branch-menu-format";
import { factsBody, readFacts } from "../src/mainview/components/FactsSection";
import { WorktreeMenuView } from "../src/mainview/components/WorktreeMenu";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { StoreProvider } from "../src/mainview/store/react";
import { createAppStore } from "../src/mainview/store/store";
import { sectionFolded } from "../src/shared/layout";

/**
 * The menu of a branch in the Changes view (issue 1613), without a window: its
 * entries, what each does, and what a row says about it. The mouse, the
 * keyboard, and where the menu goes are in ./branch-menu-browser.test.ts.
 */

const REPOSITORY = sampleRepositories[0]!;
const FEATURE = REPOSITORY.worktrees[1]!;
const PLACE = { repository: REPOSITORY.path, worktree: FEATURE.id };
const BRANCH = "feat/a-long/branch-name";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

async function started() {
	const engine = createMockEngine();
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	store.select(FEATURE.id);
	return { engine, store };
}

describe("a branch's menu", () => {
	test("offers Open in worktree, Copy name, Show in graph, and Delete branch, in that order", () => {
		const markup = renderToStaticMarkup(<WorktreeMenuView label={describeBranchMenu(BRANCH)} items={branchMenuEntries(null)} at={{ left: 0, top: 0 }} idBase="b" />);
		expect(markup).toContain(`aria-label="Actions for ${BRANCH}"`);
		expect([...markup.matchAll(/session-menu-label">([^<]+)</g)].map(match => match[1])).toEqual(["Open in worktree", "Copy name", "Show in graph", "Delete branch…"]);
		expect(markup).not.toContain('aria-disabled="true"');
	});

	test("Open in worktree opens New worktree on Existing branch with the branch filled in, and creates nothing", async () => {
		const { engine, store } = await started();
		const before = await engine.listRepositories();
		await chooseFromBranchMenu(store, PLACE, BRANCH, "open");
		await settle();
		expect(store.getState().dialog).toEqual({ kind: "new-worktree", repository: REPOSITORY.path, mode: "existing", selector: BRANCH });
		expect(await engine.listRepositories()).toEqual(before);
	});

	test("Copy name puts the full name on the clipboard and says so", async () => {
		const { engine, store } = await started();
		await chooseFromBranchMenu(store, PLACE, BRANCH, "copy");
		expect(await engine.readClipboard()).toBe(BRANCH);
		expect(store.getState().toasts.at(-1)?.text).toBe(`Copied ${BRANCH}`);
		expect(store.getState().toasts.at(-1)?.problem ?? false).toBe(false);
	});

	test("Copy name says when the name could not be copied", async () => {
		const { engine, store } = await started();
		engine.writeClipboard = async () => {
			throw new Error("No clipboard");
		};
		await chooseFromBranchMenu(store, PLACE, BRANCH, "copy");
		expect(store.getState().toasts.at(-1)).toMatchObject({ text: `Could not copy ${BRANCH}`, problem: true });
	});

	test("Show in graph reads the branch into the graph and unfolds it", async () => {
		const { store } = await started();
		store.setSectionFolded("graph", true);
		await chooseFromBranchMenu(store, PLACE, BRANCH, "graph");
		expect(store.getState().graphChoices[FEATURE.id]).toEqual({ scope: "ref", ref: BRANCH });
		expect(sectionFolded(store.getState().layout, "graph")).toBe(false);
		expect(store.getState().dialog).toBeNull();
	});

	test("every row of Branches says it opens a menu, and none is open to start with", async () => {
		const { store } = await started();
		const markup = renderToStaticMarkup(<StoreProvider store={store}>{factsBody(await readFacts(store, "branches", FEATURE.id), { repository: REPOSITORY, worktree: FEATURE })}</StoreProvider>);
		const rows = markup.match(/<button[^>]*class="facts-row"[^>]*>/g)!;
		expect(rows.length).toBeGreaterThan(0);
		for (const row of rows) {
			expect(row).toContain('aria-haspopup="menu"');
			expect(row).toContain('aria-expanded="false"');
			expect(row).toContain('aria-keyshortcuts="Shift+F10 ContextMenu"');
			expect(row).not.toContain("in the graph");
		}
		expect(markup).not.toContain('role="menu"');
	});
});
