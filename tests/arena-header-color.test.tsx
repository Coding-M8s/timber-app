import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { headerName } from "../src/mainview/components/header-target";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { onScreen } from "../src/mainview/on-screen";
import { arenaMenuItems, describeArenaMenu, repositoryMenuItems } from "../src/mainview/repository-menu-format";
import { createAppStore } from "../src/mainview/store/store";
import type { ArenaList } from "../src/shared/arenas";
import type { Repository } from "../src/shared/model";
import { type HeaderTarget, headerColor } from "../src/shared/worktree-tags";
import { manualClock } from "./support/clock";

/**
 * An arena header's color (issue 891), as the mock engine acts it out and
 * the sidebar draws it. The main process's side, on a real settings file,
 * is in sidebar-tags.test.ts; the menu reached by pointer and keyboard is in
 * arena-header-color-browser.test.ts.
 */

const settle = async () => {
	for (let round = 0; round < 12; round++) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const API_SERVER = sampleRepositories[1]!.path;
const demo = (repository = TIMBER): HeaderTarget => ({ kind: "arena", repository, name: "demo" });

async function arenaStore(engine = createMockEngine()) {
	const store = createAppStore(engine, manualClock().schedule);
	store.start();
	await settle();
	for (const repository of [TIMBER, API_SERVER]) {
		await store.newArena({ repository, name: "demo", task: "make login faster", base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] });
	}
	await settle();
	return { store, engine };
}

const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);
/** The header row of the arena in this repository's section. */
const arenaHeadOf = (markup: string, repository: string) => {
	const section = markup.indexOf(`data-repository="${repository}"`);
	expect(section).toBeGreaterThan(-1);
	const start = markup.indexOf('<div class="arena-head-row', section);
	return markup.slice(start, markup.indexOf("</div>", start));
};

describe("an arena header's color", () => {
	test("has none until one is picked, and its header has More beside it", async () => {
		const { store } = await arenaStore();
		const head = arenaHeadOf(render(store), TIMBER);
		expect(head).toStartWith('<div class="arena-head-row">');
		expect(head).toContain('<button type="button" class="arena-head" aria-current="false" aria-keyshortcuts="Shift+F10 ContextMenu"');
		expect(head).toContain('aria-label="More for Arena demo"');
		expect(head).toContain('aria-haspopup="menu"');
	});

	test("a tag color tints only that header, in the theme's own tag color; No color takes it away", async () => {
		const { store } = await arenaStore();
		expect((await store.setHeaderColor(demo(), 3)).outcome).toBe("saved");
		await settle();
		const markup = render(store);
		expect(arenaHeadOf(markup, TIMBER)).toStartWith('<div class="arena-head-row colored" style="--tag:var(--tag-3)">');
		// The arena of the same name in another repository keeps its own.
		expect(arenaHeadOf(markup, API_SERVER)).toStartWith('<div class="arena-head-row">');
		expect(markup).not.toContain('class="group-head colored"');
		await store.setHeaderColor(demo(API_SERVER), 5);
		expect(headerColor(store.getState().sidebarTags, demo())).toBe(3);
		expect(headerColor(store.getState().sidebarTags, demo(API_SERVER))).toBe(5);
		await store.setHeaderColor(demo(), null);
		await settle();
		expect(arenaHeadOf(render(store), TIMBER)).toStartWith('<div class="arena-head-row">');
	});

	test("a custom color draws in itself with its own tint, and survives a new store over the same engine, as after a restart", async () => {
		const { store, engine } = await arenaStore();
		await store.setHeaderColor(demo(), "#00ee55");
		await settle();
		expect(arenaHeadOf(render(store), TIMBER)).toMatch(/^<div class="arena-head-row colored" style="--tag:#00ee55;--tag-tint:\d+%">/);
		const again = createAppStore(engine, manualClock().schedule);
		again.start();
		await settle();
		expect(headerColor(again.getState().sidebarTags, demo())).toBe("#00ee55");
	});

	test("a click on a colored header still shows the dashboard, and the header still shows selected", async () => {
		const { store } = await arenaStore();
		await store.setHeaderColor(demo(), 2);
		store.showArena(TIMBER, "demo");
		await settle();
		expect(onScreen(store.getState())).toEqual({ kind: "arena", repository: TIMBER, arena: "demo" });
		const head = arenaHeadOf(render(store), TIMBER);
		expect(head).toContain('class="arena-head-row colored"');
		expect(head).toContain('class="arena-head selected" aria-current="true"');
	});

	test("an arena no listing showed, or a repository not in the list, is refused and said in a toast", async () => {
		const { store } = await arenaStore();
		expect(await store.setHeaderColor({ kind: "arena", repository: TIMBER, name: "never" }, 1)).toEqual({ outcome: "unknown" });
		expect(store.getState().toasts.at(-1)).toMatchObject({ text: "Could not set the color: the repository, group, arena, or tag is no longer there.", problem: true });
		expect(await store.setHeaderColor({ kind: "arena", repository: "/work/elsewhere", name: "demo" }, 1)).toEqual({ outcome: "unknown" });
		expect(store.getState().sidebarTags.arenas).toEqual({});
	});

	test("an arena that is gone loses its color, and a new one of the same name starts with none", async () => {
		const { store, engine } = await arenaStore();
		await store.setHeaderColor(demo(), 4);
		await store.setHeaderColor(demo(API_SERVER), 4);
		// Its attempts removed outside the app: the next listing has none that Git has.
		const listed = await engine.listArenas(TIMBER) as Extract<ArenaList, { state: "listed" }>;
		engine.setArenas(TIMBER, { state: "listed", arenas: listed.arenas.map(arena => (arena.outcome === "read" ? { ...arena, attempts: arena.attempts.map(attempt => ({ ...attempt, git: "missing" as const })) } : arena)) });
		await engine.listArenas(TIMBER);
		await settle();
		expect(headerColor(store.getState().sidebarTags, demo())).toBeNull();
		expect(headerColor(store.getState().sidebarTags, demo(API_SERVER))).toBe(4);
		expect((await engine.listSidebarTags()).arenas).toEqual({ [API_SERVER]: { demo: 4 } });
		// One made again under the name, before any listing saw the old one go, starts with no color.
		engine.setArenas(API_SERVER, { state: "listed", arenas: [] });
		expect((await engine.newArena({ repository: API_SERVER, name: "demo", task: "again", base: null, groups: [{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 }] })).outcome).toBe("created");
		await settle();
		expect(headerColor(store.getState().sidebarTags, demo(API_SERVER))).toBeNull();
	});
});

describe("an arena header's menu", () => {
	test("holds only Color, with the same entries as a repository header's Color", () => {
		const items = arenaMenuItems("Arena demo", 2);
		expect(items.map(item => item.label)).toEqual(["Color"]);
		const repository = repositoryMenuItems({ groups: [], membership: {} }, TIMBER, undefined, { name: "Arena demo", current: 2 }).find(item => item.id === "color")!;
		expect(items[0]).toEqual(repository as never);
		expect(items[0]!.submenu.items.map(item => item.label)).toEqual(["Color 1", "Color 2", "Color 3", "Color 4", "Color 5", "Custom...", "No color"]);
		expect(items[0]!.submenu.items.find(item => item.checked)?.label).toBe("Color 2");
		expect(arenaMenuItems("Arena demo", null)[0]!.submenu.items.find(item => item.checked)?.label).toBe("No color");
		expect(arenaMenuItems("Arena demo", "#00ee55")[0]!.submenu.items.find(item => item.checked)).toMatchObject({ label: "Custom...", swatch: "#00ee55" });
		expect(describeArenaMenu("Arena demo")).toBe("Actions for Arena demo");
	});

	test("Custom... names the arena in the color dialog, which closes once the arena is gone", () => {
		const repositories = [{ path: TIMBER, name: "timber" }] as Repository[];
		const shown: ArenaList = { state: "listed", arenas: [{ name: "demo", outcome: "read", base: { ref: "main", commit: "1".repeat(40) }, createdAt: null, ticket: null, active: false, winner: null, attempts: [{ label: "codex-1", tool: "codex", preset: "codex", model: null, effort: null, branch: "demo-codex-1", path: "/work/demo-codex-1", state: "launched", stage: "launched", git: "ok", archive: null }] }] };
		const state = { repositories, repositoryGroups: { groups: [], membership: {} }, arenas: { [TIMBER]: shown } };
		expect(headerName(state, demo())).toBe("Arena demo");
		expect(headerName({ ...state, arenas: {} }, demo())).toBeNull();
		expect(headerName({ ...state, arenas: { [TIMBER]: { state: "listed", arenas: [] } } }, demo())).toBeNull();
		expect(headerName({ ...state, repositories: [] }, demo())).toBeNull();
		expect(headerName(state, { kind: "arena", repository: TIMBER, name: "__proto__" })).toBeNull();
	});
});
