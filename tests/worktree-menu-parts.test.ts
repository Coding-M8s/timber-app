import { describe, expect, test } from "bun:test";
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
