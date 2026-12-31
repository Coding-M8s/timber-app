import { describe, expect, test } from "bun:test";
import { browserSampleRepositories, createMockEngine } from "../src/mainview/engine/mock";
import { paletteEntries } from "../src/mainview/palette";
import { runPaletteEntry } from "../src/mainview/palette-run";
import { type RevealRoot, revealWishedRow, wantSidebarReveal } from "../src/mainview/sidebar-reveal";
import { onScreen, sessionShown } from "../src/mainview/on-screen";
import { createAppStore } from "../src/mainview/store/store";
import { WAITING_LABEL } from "../src/mainview/waiting";

/**
 * Bringing a session to the person scrolls its worktree's row into sight in
 * the sidebar (issue 524): its repository expands, the groups around it
 * unfold, its agent list opens, and the row is asked to scroll once drawn.
 * A plain click on a row asks for none of it. The scroll itself, in a real
 * browser, is in ./sidebar-reveal-browser.test.ts.
 */

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};

const DOCS = "/work/docs-site";
const PARENT = "/work/docs-site-worktrees/feat-search-page";
const AGENT = "/work/docs-site/.claude/worktrees/agent-b7e09f1233aa4c21";
const TIMBER = "/work/timber";
const idOf = (path: string) => browserSampleRepositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === path)!.id;

/** A row that records how it was asked to scroll. */
function rowRoot(drawn: boolean) {
	const scrolls: ScrollIntoViewOptions[] = [];
	const asked: string[] = [];
	const root: RevealRoot = {
		querySelector(selectors) {
			asked.push(selectors);
			return drawn ? { scrollIntoView: options => void scrolls.push(options) } : null;
		},
	};
	return { root, scrolls, asked };
}

describe("the wish to scroll a row into sight", () => {
	test("takes the chat on screen while the sidebar shows Agents", () => {
		const { root, asked } = rowRoot(true);
		wantSidebarReveal("w1");
		expect(revealWishedRow("w1", false, root)).toBe(true);
		expect(asked[0]).toContain(".agent-chat[aria-current]");
	});

	test("scrolls the selected row once, only as far as needed", () => {
		const { root, scrolls, asked } = rowRoot(true);
		wantSidebarReveal("w1");
		expect(revealWishedRow("w1", false, root)).toBe(true);
		expect(scrolls).toEqual([{ block: "nearest" }]);
		expect(asked).toEqual([".sidebar .row-item.selected[data-worktree-path], .sidebar .agent-chat[aria-current]"]);
		// Used up: the next draw scrolls nothing.
		expect(revealWishedRow("w1", false, root)).toBe(false);
		expect(scrolls).toHaveLength(1);
	});

	test("waits for a row not drawn yet, as an agent list that opens once the transcripts are read", () => {
		const later = rowRoot(false);
		wantSidebarReveal("w1");
		expect(revealWishedRow("w1", false, later.root)).toBe(false);
		const drawn = rowRoot(true);
		expect(revealWishedRow("w1", false, drawn.root)).toBe(true);
		expect(drawn.scrolls).toEqual([{ block: "nearest" }]);
	});

	test("is dropped once another worktree is selected", () => {
		const { root, scrolls } = rowRoot(true);
		wantSidebarReveal("w1");
		expect(revealWishedRow("w2", false, root)).toBe(false);
		expect(revealWishedRow("w1", false, root)).toBe(false);
		expect(scrolls).toEqual([]);
	});

	test("is dropped while a typed filter hides the row, so clearing the filter later does not scroll", () => {
		wantSidebarReveal("w1");
		expect(revealWishedRow("w1", true, rowRoot(false).root)).toBe(false);
		const { root, scrolls } = rowRoot(true);
		expect(revealWishedRow("w1", false, root)).toBe(false);
		expect(scrolls).toEqual([]);
	});

	test("a filter that shows the row still scrolls it", () => {
		const { root, scrolls } = rowRoot(true);
		wantSidebarReveal("w1");
		expect(revealWishedRow("w1", true, root)).toBe(true);
		expect(scrolls).toEqual([{ block: "nearest" }]);
	});
});

/**
 * A started store over the sample with docs-site in a group inside another,
 * both folded, docs-site collapsed, and the agent list under feat/search-page
 * closed, with Codex running in one of its agent worktrees and the timber
 * primary checkout selected.
 */
async function hiddenAgent() {
	const engine = createMockEngine(browserSampleRepositories);
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	await store.createGroup("Outer");
	const outer = store.getState().repositoryGroups.groups.find(group => group.name === "Outer")!.id;
	await store.createGroup("Inner", DOCS, outer);
	const inner = store.getState().repositoryGroups.groups.find(group => group.name === "Inner")!.id;
	await store.openTerminal({ repository: DOCS, worktree: AGENT, cols: 80, rows: 24, agent: "Codex" });
	await settle();
	store.select(idOf(TIMBER));
	await settle();
	if (store.getState().layout.openAgentLists.includes(PARENT)) store.toggleAgentList(PARENT);
	store.toggleGroup(DOCS);
	store.toggleRepositoryGroup(inner);
	store.toggleRepositoryGroup(outer);
	const layout = store.getState().layout;
	expect(layout.collapsed).toContain(DOCS);
	expect(layout.collapsedGroups).toEqual(expect.arrayContaining([inner, outer]));
	expect(layout.openAgentLists).not.toContain(PARENT);
	const session = store.getState().terminals.find(terminal => terminal.worktree === idOf(AGENT))!;
	engine.agentStatus(session.id, "state=blocked:kind=permission");
	await settle();
	// Starting the session asked for its row; a draw with another worktree selected dropped that.
	expect(revealWishedRow(idOf(TIMBER), false, rowRoot(true).root)).toBe(false);
	return { engine, store, session, groups: [inner, outer] };
}

/** The agent worktree's row is no longer hidden, its session shows, and its row is asked to scroll. */
function expectRevealed(store: ReturnType<typeof createAppStore>, session: { id: string }, groups: string[]) {
	const state = store.getState();
	expect(state.selection?.worktree).toBe(idOf(AGENT));
	expect(sessionShown(onScreen(state))?.id).toBe(session.id);
	expect(state.layout.collapsed).not.toContain(DOCS);
	for (const group of groups) expect(state.layout.collapsedGroups).not.toContain(group);
	expect(state.layout.openAgentLists).toContain(PARENT);
	const { root, scrolls } = rowRoot(true);
	expect(revealWishedRow(idOf(AGENT), false, root)).toBe(true);
	expect(scrolls).toEqual([{ block: "nearest" }]);
}

describe("bringing a session to the person brings its row into sight", () => {
	test("the next session that needs you: the repository expands, its groups unfold, its agent list opens", async () => {
		const { store, session, groups } = await hiddenAgent();
		expect(store.jumpToWaiting()).toBe(true);
		expectRevealed(store, session, groups);
	});

	test("the palette's entry does the same", async () => {
		const { store, session, groups } = await hiddenAgent();
		store.openPalette();
		const entry = paletteEntries(store.getState()).find(candidate => candidate.label === WAITING_LABEL)!;
		runPaletteEntry(store, entry, () => ({ cols: 80, rows: 24 }));
		expectRevealed(store, session, groups);
	});

	test("a click on its desktop notification does the same", async () => {
		const { engine, store, session, groups } = await hiddenAgent();
		engine.clickNotice(session.id);
		expectRevealed(store, session, groups);
	});

	test("what was opened is saved in the layout", async () => {
		const { engine, store, groups } = await hiddenAgent();
		expect(store.jumpToWaiting()).toBe(true);
		await settle();
		const saved = await engine.loadLayout();
		expect(saved.collapsed).not.toContain(DOCS);
		for (const group of groups) expect(saved.collapsedGroups).not.toContain(group);
		expect(saved.openAgentLists).toContain(PARENT);
	});

	test("a plain click on a row expands nothing and asks for no scroll", async () => {
		const { store } = await hiddenAgent();
		const before = store.getState().layout;
		store.select(idOf(PARENT));
		await settle();
		expect(store.getState().selection?.worktree).toBe(idOf(PARENT));
		expect(store.getState().layout.collapsed).toEqual(before.collapsed);
		expect(store.getState().layout.collapsedGroups).toEqual(before.collapsedGroups);
		const { root, scrolls } = rowRoot(true);
		expect(revealWishedRow(idOf(PARENT), false, root)).toBe(false);
		expect(scrolls).toEqual([]);
	});
});
