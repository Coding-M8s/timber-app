import { describe, expect, test } from "bun:test";
import { createSidebarChanges } from "../src/bun/sidebar-changes";
import { type Settings, emptySettings } from "../src/shared/settings";
import type { SidebarState } from "../src/shared/sidebar-state";

const one: Settings = { ...emptySettings(), repositories: [{ path: "/r/one", commonDir: "/r/one/.git" }] };

function setup(overridden = false) {
	const window: SidebarState[] = [];
	const phones: SidebarState[] = [];
	const changed = createSidebarChanges({ overridden: () => overridden, tellWindow: state => void window.push(state), tellPhones: state => void phones.push(state) });
	return { changed, window, phones };
}

describe("sidebar changes", () => {
	test("a list that changed is told to the window and the phones", () => {
		const { changed, window, phones } = setup();
		changed(emptySettings(), one);
		expect(window).toHaveLength(1);
		expect(window[0]!.repositories).toEqual(["/r/one"]);
		expect(phones).toEqual(window);
	});

	test("a tag set, a color, an order, and a group each count", () => {
		const { changed, window } = setup();
		changed(one, { ...one, repositories: [{ ...one.repositories[0]!, worktreeTags: { "/w": "review" } }] });
		changed(one, { ...one, repositories: [{ ...one.repositories[0]!, color: 2 }] });
		changed(one, { ...one, repositories: [{ ...one.repositories[0]!, worktreeOrder: ["/a", "/b"] }] });
		changed(one, { ...one, groups: [{ id: "g", name: "G" }] });
		expect(window).toHaveLength(4);
	});

	test("a save that changes nothing the sidebar shows tells nobody", () => {
		const { changed, window, phones } = setup();
		changed(one, { ...one, forcePushes: {} });
		changed(one, { ...one, repositories: [{ ...one.repositories[0]!, agent: "Claude Code" }] });
		expect(window).toEqual([]);
		expect(phones).toEqual([]);
	});

	test("nothing while the environment overrides the list", () => {
		const { changed, window, phones } = setup(true);
		changed(emptySettings(), one);
		expect(window).toEqual([]);
		expect(phones).toEqual([]);
	});

	test("a failure of one side never keeps the other from hearing", () => {
		const phones: SidebarState[] = [];
		const changed = createSidebarChanges({ overridden: () => false, tellWindow: () => { throw new Error("no window"); }, tellPhones: state => void phones.push(state) });
		expect(() => changed(emptySettings(), one)).not.toThrow();
		expect(phones).toHaveLength(1);
	});
});
