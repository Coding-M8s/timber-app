import { describe, expect, test } from "bun:test";
import { defaultPreferences } from "../src/shared/preferences";
import { type Settings, emptySettings } from "../src/shared/settings";
import { readSidebarState, sameSidebarState, sidebarStateOf } from "../src/shared/sidebar-state";
import { DEFAULT_TAGS } from "../src/shared/worktree-tags";

const settings = () => ({
	...emptySettings(),
	repositories: [
		{ path: "/r/one", commonDir: "/r/one/.git", group: "g-1", worktreeOrder: ["/r/one-wt/b", "/r/one-wt/a"], worktreeTags: { "/r/one-wt/a": "review", "/r/one-wt/gone": "ghost" }, color: 3 as const, arenaColors: { login: 4 as const } },
		{ path: "/r/two", commonDir: "/r/two/.git" },
	],
	groups: [{ id: "g-1", name: "Clients", color: 2 as const }],
});

describe("sidebarStateOf", () => {
	test("gathers the saved order, the orders of worktrees, the groups, the tags, and the saved tags", () => {
		const state = sidebarStateOf(settings());
		expect(state.repositories).toEqual(["/r/one", "/r/two"]);
		expect(state.worktreeOrders).toEqual({ "/r/one": ["/r/one-wt/b", "/r/one-wt/a"] });
		expect(state.groups).toEqual({ groups: [{ id: "g-1", name: "Clients", color: 2 }], membership: { "/r/one": "g-1" } });
		// A tag that is not saved shows as Work, so it is not here.
		expect(state.sidebarTags).toEqual({ worktrees: { "/r/one": { "/r/one-wt/a": "review" } }, repositories: { "/r/one": 3 }, groups: { "g-1": 2 }, arenas: { "/r/one": { login: 4 } } });
		expect(state.tags).toEqual([...DEFAULT_TAGS]);
		expect(state.mergedName).toBe("purple");
	});

	test("empty settings give an empty state", () => {
		const state = sidebarStateOf(emptySettings());
		expect(state.repositories).toEqual([]);
		expect(state.worktreeOrders).toEqual({});
		expect(state.groups).toEqual({ groups: [], membership: {} });
	});

	test("the same settings are the same state, and a change of any part is not", () => {
		const base = sidebarStateOf(settings());
		expect(sameSidebarState(base, sidebarStateOf(settings()))).toBe(true);
		const moved = settings();
		moved.repositories = [...moved.repositories].reverse();
		expect(sameSidebarState(base, sidebarStateOf(moved))).toBe(false);
		const colored: Settings = settings();
		colored.groups = [{ id: "g-1", name: "Clients", color: 4 as const }];
		expect(sameSidebarState(base, sidebarStateOf(colored))).toBe(false);
		const first = settings().repositories[0]!;
		expect(sameSidebarState(base, sidebarStateOf({ ...settings(), repositories: [{ ...first, worktreeTags: { "/r/one-wt/a": "done" } }, settings().repositories[1]!] }))).toBe(false);
		expect(sameSidebarState(base, sidebarStateOf({ ...settings(), repositories: [{ ...first, color: 2 as const }, settings().repositories[1]!] }))).toBe(false);
		expect(sameSidebarState(base, sidebarStateOf({ ...settings(), repositories: [{ ...first, worktreeOrder: ["/r/one-wt/a", "/r/one-wt/b"] }, settings().repositories[1]!] }))).toBe(false);
		expect(sameSidebarState(base, sidebarStateOf({ ...settings(), groups: [...settings().groups, { id: "g-2", name: "More" }] }))).toBe(false);
	});

	test("a change to what the sidebar does not show is the same state", () => {
		const other = { ...settings(), forcePushes: {}, repositories: settings().repositories.map(entry => ({ ...entry, agent: "Claude Code" })) };
		expect(sameSidebarState(sidebarStateOf(settings()), sidebarStateOf(other))).toBe(true);
	});
});

describe("readSidebarState", () => {
	test("reads what sidebarStateOf made, after JSON", () => {
		const state = sidebarStateOf(settings());
		expect(readSidebarState(JSON.parse(JSON.stringify(state)))).toEqual(state);
	});

	test("the color of a merged name is part of what the sidebar draws, and a desktop that sends none means the default (issue 1190)", () => {
		const chosen: Settings = { ...settings(), preferences: { ...defaultPreferences(), mergedName: "blue" } };
		expect(sidebarStateOf(chosen).mergedName).toBe("blue");
		expect(sameSidebarState(sidebarStateOf(settings()), sidebarStateOf(chosen))).toBe(false);
		const sent = JSON.parse(JSON.stringify(sidebarStateOf(chosen)));
		expect(readSidebarState(sent)?.mergedName).toBe("blue");
		delete sent.mergedName;
		expect(readSidebarState(sent)?.mergedName).toBe("purple");
		expect(readSidebarState({ ...sent, mergedName: "teal" })).toBeNull();
	});

	test("a desktop older than arena colors sends none, which reads as none (issue 891)", () => {
		const state = JSON.parse(JSON.stringify(sidebarStateOf(settings())));
		delete state.sidebarTags.arenas;
		expect(readSidebarState(state)?.sidebarTags.arenas).toEqual({});
	});

	test("malformed is null", () => {
		const good = JSON.parse(JSON.stringify(sidebarStateOf(settings()))) as Record<string, unknown>;
		expect(readSidebarState(null)).toBeNull();
		expect(readSidebarState("x")).toBeNull();
		expect(readSidebarState([])).toBeNull();
		expect(readSidebarState({})).toBeNull();
		// Without a merged color or a row arrangement the state is an older desktop's, not a broken one.
		expect(readSidebarState({ ...good, rowArrangement: undefined })?.rowArrangement).toEqual({ groupByTag: true, sort: "my-order" });
		expect(readSidebarState({ ...good, rowArrangement: { groupByTag: true, sort: "recent" } })).toBeNull();
		for (const key of Object.keys(good).filter(each => each !== "mergedName" && each !== "rowArrangement")) {
			const { [key]: _, ...without } = good;
			expect(readSidebarState(without)).toBeNull();
		}
		expect(readSidebarState({ ...good, repositories: [1] })).toBeNull();
		expect(readSidebarState({ ...good, worktreeOrders: { "/r/one": "x" } })).toBeNull();
		expect(readSidebarState({ ...good, groups: { groups: [{ id: 1, name: "x" }], membership: {} } })).toBeNull();
		expect(readSidebarState({ ...good, groups: { groups: [], membership: { "/r/one": 4 } } })).toBeNull();
		expect(readSidebarState({ ...good, sidebarTags: { worktrees: {}, repositories: { "/r/one": 99 }, groups: {} } })).toBeNull();
		expect(readSidebarState({ ...good, sidebarTags: { worktrees: {}, repositories: {}, groups: {}, arenas: "red" } })).toBeNull();
		expect(readSidebarState({ ...good, sidebarTags: { worktrees: {}, repositories: {}, groups: {}, arenas: { "/r/one": { login: 99 } } } })).toBeNull();
		expect(readSidebarState({ ...good, sidebarTags: { worktrees: { "/r/one": { a: 1 } }, repositories: {}, groups: {}, arenas: {} } })).toBeNull();
		expect(readSidebarState({ ...good, tags: [{ id: "x", name: "X", color: 1 }] })).toBeNull();
	});
});
