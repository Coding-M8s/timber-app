import { describe, expect, test } from "bun:test";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { worktreeMenuItems } from "../src/mainview/worktree-menu-format";
import { type MenuEntry, checkedSubmenuIndex, isChoosable, opensSubmenu } from "../src/mainview/components/WorktreeMenu";

type Id = "done" | "tag" | "tag:red" | "tag:blue";
const entry = (id: Id, change: Partial<MenuEntry<Id>> = {}): MenuEntry<Id> => ({ id, label: id, disabled: false, note: null, description: null, ...change });

const items: MenuEntry<Id>[] = [
	entry("done", { disabled: true, note: "Not now" }),
	entry("tag", { submenu: { label: "Tags", items: [entry("tag:red"), entry("tag:blue", { disabled: true, note: "Taken" })] } }),
];

describe("choosing an entry of a menu", () => {
	test("an enabled entry of the menu beside an entry can be chosen", () => {
		expect(isChoosable(items, "tag:red")).toBe(true);
	});

	test("a disabled entry, an entry that opens a menu, or an unknown one does nothing", () => {
		expect(isChoosable(items, "done")).toBe(false);
		expect(isChoosable(items, "tag:blue")).toBe(false);
		expect(isChoosable(items, "tag")).toBe(false);
		expect(isChoosable([], "done")).toBe(false);
	});
});

describe("opening the menu beside an entry", () => {
	test("only an enabled entry with a menu of its own opens one", () => {
		expect(opensSubmenu(items, 1)).toBe(true);
		expect(opensSubmenu(items, 0)).toBe(false);
		expect(opensSubmenu([{ ...items[1]!, disabled: true }], 0)).toBe(false);
		expect(opensSubmenu(items, 5)).toBe(false);
	});
});

describe("the entry of an inner menu that takes the keyboard", () => {
	test("the checked one", () => {
		const tags = [entry("tag", { submenu: { label: "Tags", items: [entry("tag:red"), entry("tag:blue", { checked: true })] } })];
		expect(checkedSubmenuIndex(tags, 0)).toBe(1);
	});

	test("the first when none is checked, the entry has no inner menu, or there is no such entry", () => {
		expect(checkedSubmenuIndex(items, 1)).toBe(0);
		expect(checkedSubmenuIndex(items, 0)).toBe(0);
		expect(checkedSubmenuIndex(items, 5)).toBe(0);
	});
});

describe("Snooze in a row's menu (issue 533)", () => {
	const menuWorktree = sampleRepositories[0]!.worktrees[1]!;
	const ids = (items: { id: string }[]) => items.map(item => item.id);
	test("sits just before Done, reads Wake while snoozed, and is off with its note", () => {
		const awake = worktreeMenuItems(menuWorktree, false, undefined, undefined, { snoozed: false, note: null });
		expect(ids(awake).slice(-2)).toEqual(["snooze", "done"]);
		expect(ids(worktreeMenuItems(menuWorktree, false, undefined, undefined, { snoozed: true, note: null })).slice(-2)).toEqual(["wake", "done"]);
		const off = worktreeMenuItems(menuWorktree, false, undefined, undefined, { snoozed: false, note: "It has no sessions to put to sleep." }).find(item => item.id === "snooze")!;
		expect(off).toMatchObject({ disabled: true, note: "It has no sessions to put to sleep." });
		expect(ids(worktreeMenuItems(menuWorktree))).not.toContain("snooze");
	});
});
