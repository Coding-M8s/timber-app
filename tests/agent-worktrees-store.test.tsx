import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine, sampleAgentWorktreeParents, sampleAgentsRepository, sampleParentsAmong, sampleRepositories } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import type { Engine } from "../src/shared/engine";

/** Agent worktrees under the worktree of the session that made them, in the store and the sidebar, over the mock engine (issue 503). */

const settle = async () => {
	for (let round = 0; round < 8; round += 1) await Bun.sleep(0);
};
const DOCS = sampleAgentsRepository.path;
const MAIN = "/work/docs-site";
const SEARCH = "/work/docs-site-worktrees/feat-search-page";
const LINKS = "/work/docs-site-worktrees/fix-broken-links";
const agent = (id: string) => `/work/docs-site/.claude/worktrees/agent-${id}`;
const B7 = agent("b7e09f1233aa4c21");
const C4 = agent("c40d5a8812ef9b30");
const D9 = agent("d91f3e0745bc6a12");
const idOf = (path: string) => sampleAgentsRepository.worktrees.find(worktree => worktree.path === path)!.id;

async function startedStore(engine: Engine = createMockEngine([sampleAgentsRepository])) {
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return store;
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
/** The paths of the worktree rows drawn, top to bottom. */
const drawnRows = (markup: string) => [...markup.matchAll(/data-worktree-path="([^"]+)"/g)].map(match => match[1]!);

describe("agent worktrees in the store", () => {
	test("the parents are read after the repository is listed, as the mock's transcripts say", async () => {
		const store = await startedStore();
		expect(store.getState().agentParents[DOCS]).toEqual(sampleAgentWorktreeParents);
	});

	test("the mock names a parent only when both worktrees are listed", () => {
		expect(sampleParentsAmong([B7, MAIN])).toEqual({});
		expect(sampleParentsAmong([B7, SEARCH])).toEqual({ [B7]: SEARCH });
	});

	test("a read that fails keeps the parents read before it", async () => {
		const engine = createMockEngine([sampleAgentsRepository]);
		const store = await startedStore(engine);
		engine.agentWorktreeParents = async () => {
			throw new Error("the main process did not answer");
		};
		await store.refresh();
		await settle();
		expect(store.getState().agentParents[DOCS]).toEqual(sampleAgentWorktreeParents);
	});

	test("a repository with no agent worktrees nests nothing and draws as before", async () => {
		const store = await startedStore(createMockEngine(sampleRepositories));
		expect(store.getState().agentParents["/work/timber"]).toEqual({});
		expect(render(store)).not.toContain("agent-list");
	});
});

describe("moving a row around agent worktrees", () => {
	test("changes only the moved rows' places in the saved order, and agent worktrees keep theirs (issue 1635)", async () => {
		const engine = createMockEngine([sampleAgentsRepository]);
		const orders: string[][] = [];
		engine.reorderWorktrees = async (_, order) => {
			orders.push([...order]);
			return { outcome: "saved" };
		};
		const store = await startedStore(engine);
		const saved = store.getState().repositories[0]!.worktrees.map(worktree => worktree.path);
		await store.moveWorktree(DOCS, LINKS, MAIN);
		const next = [LINKS, MAIN, SEARCH];
		expect(orders).toEqual([saved.map(path => ([MAIN, SEARCH, LINKS].includes(path) ? next.shift()! : path))]);
	});
});

describe("agent worktrees in the sidebar", () => {
	test("each parent's agent worktrees show as one collapsed toggle line under its row, not as rows of their own", async () => {
		const store = await startedStore();
		const markup = render(store);
		expect(drawnRows(markup)).toEqual([MAIN, SEARCH, LINKS]);
		expect(markup).toContain(">3 agent worktrees</span>");
		expect(markup).toContain(">1 agent worktree</span>");
		expect(markup.match(/class="agent-list-toggle" aria-expanded="false"/g)?.length).toBe(2);
		// The list follows its parent's row in an item of its own, which is no place to drop on.
		const search = markup.indexOf(`data-row-path="${SEARCH}"`);
		const follower = markup.indexOf('class="row-follower"', search);
		expect(follower).toBeGreaterThan(search);
		expect(markup.indexOf(`data-row-path="${LINKS}"`)).toBeGreaterThan(follower);
	});

	test("opening a list draws its rows under the parent, indented, and the choice is remembered across a restart", async () => {
		const engine = createMockEngine([sampleAgentsRepository]);
		const store = await startedStore(engine);
		store.toggleAgentList(SEARCH);
		await settle();
		expect(store.getState().layout.openAgentLists).toEqual([SEARCH]);
		const markup = render(store);
		expect(drawnRows(markup)).toEqual([MAIN, SEARCH, B7, C4, D9, LINKS]);
		expect(markup).toContain('<ul class="rows agent-rows">');
		// The agent rows never move: they say nothing about dragging.
		const rowOf = (path: string) => markup.slice(markup.indexOf(`data-worktree-path="${path}"`), markup.indexOf("</li>", markup.indexOf(`data-worktree-path="${path}"`)));
		expect(rowOf(C4)).not.toContain("Drag to reorder");
		expect(rowOf(SEARCH)).toContain("Drag to reorder");

		const restarted = await startedStore(engine);
		expect(restarted.getState().layout.openAgentLists).toEqual([SEARCH]);
		expect(drawnRows(render(restarted))).toEqual([MAIN, SEARCH, B7, C4, D9, LINKS]);

		restarted.toggleAgentList(SEARCH);
		await settle();
		expect(drawnRows(render(restarted))).toEqual([MAIN, SEARCH, LINKS]);
		expect((await startedStore(engine)).getState().layout.openAgentLists).toEqual([]);
	});

	test("selecting an agent worktree by other means opens its list, and the list can still be collapsed with it selected", async () => {
		const store = await startedStore();
		store.select(idOf(C4));
		expect(store.getState().layout.openAgentLists).toEqual([SEARCH]);
		expect(drawnRows(render(store))).toContain(C4);
		store.toggleAgentList(SEARCH);
		expect(store.getState().layout.openAgentLists).toEqual([]);
		expect(drawnRows(render(store))).not.toContain(C4);
		// Selecting a top-level row opens nothing.
		store.select(idOf(LINKS));
		expect(store.getState().layout.openAgentLists).toEqual([]);
	});

	test("a selection that turns out to be an agent worktree once the parents arrive opens its list", async () => {
		const engine = createMockEngine([{ ...sampleAgentsRepository, worktrees: [sampleAgentsRepository.worktrees.find(worktree => worktree.path === C4)!, ...sampleAgentsRepository.worktrees.filter(worktree => worktree.path !== C4)] }]);
		const store = await startedStore(engine);
		// The first row was selected before the parents were known.
		expect(store.getState().selection?.worktree).toBe(idOf(C4));
		expect(store.getState().layout.openAgentLists).toEqual([SEARCH]);
	});
});

describe("moving rows with agent worktrees", () => {
	test("the agent worktrees move with their parent and keep their order; an agent worktree does not move on its own", async () => {
		const store = await startedStore();
		const order = () => store.getState().repositories.find(repository => repository.path === DOCS)!.worktrees.map(worktree => worktree.path);
		const agents = () => order().filter(path => path.includes("/.claude/worktrees/"));
		const before = agents();
		await store.moveWorktree(DOCS, SEARCH, null);
		await settle();
		expect(agents()).toEqual(before);
		store.toggleAgentList(SEARCH);
		expect(drawnRows(render(store))).toEqual([MAIN, LINKS, SEARCH, B7, C4, D9]);

		const moved = order();
		await store.moveWorktree(DOCS, C4, MAIN);
		await store.stepWorktree(DOCS, D9, -1);
		await settle();
		expect(order()).toEqual(moved);
	});

	test("Alt+Up and Alt+Down step among the top-level rows only", async () => {
		const store = await startedStore();
		await store.stepWorktree(DOCS, LINKS, -1);
		await settle();
		store.toggleAgentList(SEARCH);
		store.toggleAgentList(MAIN);
		const drawn = drawnRows(render(store));
		expect(drawn.filter(path => [MAIN, SEARCH, LINKS].includes(path))).toEqual([MAIN, LINKS, SEARCH]);
	});
});
