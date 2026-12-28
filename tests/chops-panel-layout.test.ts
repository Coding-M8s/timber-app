import { describe, expect, test } from "bun:test";
import { type ChopDropAreas, type ChopSlot, chopDropMark, chopDropPlace, dragHome, homeNames } from "../src/mainview/chops-panel-drag";
import type { ChopsPanelRow } from "../src/mainview/chops-panel-format";
import { chopsPanelLayout, groupKeyOpens, groupWith, listMove } from "../src/mainview/chops-panel-layout";

/** Rows by name, a star before a favorite's. */
const rows = (...names: string[]) => names.map(name => ({ chop: { name: name.replace("*", "") }, favorite: name.startsWith("*") }) as ChopsPanelRow);
const NAMES = ["*Test unit", "*Dev server", "Test browser", "Test smoke", "Lint", "Test watch"];
const model = (total: number, change: Partial<Parameters<typeof chopsPanelLayout>[0]> = {}) => ({ rows: rows(...NAMES), total, searching: false, recent: ["Lint", "Test smoke"], ...change });

describe("what the chops panel draws", () => {
	test("a few chops: the tiles, then the others", () => {
		const layout = chopsPanelLayout(model(12), {});
		expect(layout.keys).toEqual(["Test unit", "Dev server", "Test browser", "Test smoke", "Lint", "Test watch"]);
		expect(layout.favorites.map(({ part }) => part)).toEqual(["favorites", "favorites"]);
		expect(layout.otherHeading).toBe("Other chops");
		expect(chopsPanelLayout(model(12, { rows: rows("Lint") }), {}).otherHeading).toBeNull();
	});

	test("from 13: recent ones with a key of their own, the open groups' rows, and the rest", () => {
		const layout = chopsPanelLayout(model(13), {});
		expect(layout.keys).toEqual(["Test unit", "Dev server", "recent\nLint", "recent\nTest smoke", "group\ntest", "Test browser", "Test smoke", "Test watch", "Lint"]);
		expect(layout.drawn.map(({ key, shared }) => [key, shared])).toContainEqual(["Test smoke", 4]);
		expect(layout.drawn.map(({ key, shared }) => [key, shared])).toContainEqual(["recent\nTest smoke", 0]);
		expect(layout.otherHeading).toBe("Other");
	});

	test("from 21: a closed group draws only its heading, and still has its chops", () => {
		const layout = chopsPanelLayout(model(21), {});
		expect(layout.keys).toEqual(["Test unit", "Dev server", "recent\nLint", "recent\nTest smoke", "group\ntest", "Lint"]);
		expect(groupWith(layout, "test watch")?.chops).toHaveLength(3);
		expect(groupWith(layout, "Lint")).toBeNull();
		expect(chopsPanelLayout(model(21), { test: true }).keys).toContain("Test watch");
	});

	test("while searching it is one list with no headings, the favorites among the others", () => {
		const layout = chopsPanelLayout(model(21, { searching: true }), {});
		expect(layout.keys).toEqual(NAMES.map(name => name.replace("*", "")));
		expect([layout.favorites, layout.recent, layout.groups, layout.otherHeading]).toEqual([[], [], [], null]);
	});
});

describe("the arrow keys", () => {
	// Five tiles in two columns, then three rows.
	const from = (key: string, at: number, columns = 2) => listMove(key, at, { count: 8, tiles: 5, columns });

	test("go by line and column through the tiles", () => {
		expect([from("ArrowRight", 0), from("ArrowLeft", 1), from("ArrowDown", 0), from("ArrowUp", 3)]).toEqual([1, 0, 2, 1]);
		// The last line has one tile, which Down goes to and not past.
		expect(from("ArrowDown", 3)).toBe(4);
		expect(from("ArrowDown", 4)).toBe(5);
		expect(from("ArrowDown", 1, 1)).toBe(2);
	});

	test("go to the search box from the first line, and from the first row with no tiles", () => {
		expect([from("ArrowUp", 0), from("ArrowUp", 1)]).toEqual(["search", "search"]);
		expect(listMove("ArrowUp", 0, { count: 3, tiles: 0, columns: 1 })).toBe("search");
	});

	test("go on through the rows, and stop at the ends", () => {
		expect([from("ArrowDown", 5), from("ArrowUp", 5), from("Home", 6), from("End", 0)]).toEqual([6, 4, 0, 7]);
		expect([from("ArrowDown", 7), from("ArrowLeft", 0), from("End", 7), from("ArrowRight", 6), from("a", 0)]).toEqual([null, null, null, null, null]);
	});

	test("Right opens a group and Left closes it", () => {
		expect([groupKeyOpens("ArrowRight", false), groupKeyOpens("ArrowLeft", true)]).toEqual([true, false]);
		expect([groupKeyOpens("ArrowRight", true), groupKeyOpens("ArrowLeft", false), groupKeyOpens("ArrowDown", false)]).toEqual([null, null, null]);
	});
});

const slot = (name: string, left: number, top: number, width = 100): ChopSlot => ({ name, left, right: left + width, top, bottom: top + 30 });

describe("dropping a dragged chop", () => {
	// A and B side by side, C under A, then two rows.
	const areas: ChopDropAreas = { line: 80, columns: 2, tiles: [slot("A", 0, 10), slot("B", 110, 10), slot("C", 0, 50)], home: [slot("D", 0, 120, 210), slot("E", 0, 150, 210)] };

	test("on Favorites it goes before the tile the pointer is before, by line, or last", () => {
		const before = (x: number, y: number) => chopDropPlace(areas, x, y);
		expect(before(20, 20)).toEqual({ favorite: true, before: "A" });
		expect(before(80, 20)).toEqual({ favorite: true, before: "B" });
		expect(before(200, 20)).toEqual({ favorite: true, before: "C" });
		expect(before(200, 60)).toEqual({ favorite: true, before: null });
		expect(before(20, -40)).toEqual({ favorite: true, before: "A" });
	});

	test("with the tiles one under the other, the upper half of one is before it", () => {
		const one = { ...areas, columns: 1, tiles: [slot("A", 0, 10, 200), slot("B", 0, 50, 200)] };
		expect(chopDropPlace(one, 190, 15)).toEqual({ favorite: true, before: "A" });
		expect(chopDropPlace(one, 10, 35)).toEqual({ favorite: true, before: "B" });
		expect(chopDropPlace(one, 10, 75)).toEqual({ favorite: true, before: null });
	});

	test("below them it goes among its section's rows, wherever the pointer is", () => {
		expect(chopDropPlace(areas, 0, 90)).toEqual({ favorite: false, before: "D" });
		expect(chopDropPlace(areas, 0, 140)).toEqual({ favorite: false, before: "E" });
		expect(chopDropPlace(areas, 0, 900)).toEqual({ favorite: false, before: null });
		expect(chopDropPlace({ ...areas, line: null }, 0, 0)).toEqual({ favorite: false, before: "D" });
	});

	test("a recent chop's row can only go to Favorites", () => {
		expect(chopDropPlace({ ...areas, home: null }, 0, 200)).toBeNull();
		expect(chopDropPlace({ ...areas, home: null }, 0, 20)).toEqual({ favorite: true, before: "A" });
	});

	test("a chop's own section is its group, the one it would join out of Favorites, or the rest", () => {
		expect(homeNames(model(13), "Test smoke")).toEqual(["Test browser", "Test smoke", "Test watch"]);
		expect(homeNames(model(13), "Test unit")).toEqual(["Test unit", "Test browser", "Test smoke", "Test watch"]);
		expect(homeNames(model(13), "Lint")).toEqual(["Lint"]);
		expect(homeNames(model(13), "Gone")).toEqual([]);
	});

	test("it lands among that section's rows, and by its recent row among none", () => {
		const home = (key: string, name: string) => dragHome(chopsPanelLayout(model(13), {}), model(13), { key, name })?.map(chop => chop.key) ?? null;
		expect(home("Test smoke", "Test smoke")).toEqual(["Test browser", "Test smoke", "Test watch"]);
		expect(home("Test unit", "Test unit")).toEqual(["Test browser", "Test smoke", "Test watch"]);
		expect(home("recent\nTest smoke", "Test smoke")).toBeNull();
	});
});

describe("the line that shows where a drag lands", () => {
	const mark = (name: string, place: { favorite: boolean; before: string | null } | null, total = 13) =>
		chopDropMark(chopsPanelLayout(model(total), {}), { key: name, name, place }, homeNames(model(total), name));

	test("is before a chop, or after the last of the section", () => {
		expect(mark("Lint", { favorite: true, before: "Dev server" })).toEqual({ key: "Dev server", side: "before" });
		expect(mark("Lint", { favorite: true, before: null })).toEqual({ key: "Dev server", side: "after" });
		expect(mark("Test browser", { favorite: false, before: null })).toEqual({ key: "Test watch", side: "after" });
	});

	test("is after a closed group's heading, or the heading of an empty rest", () => {
		expect(mark("Test unit", { favorite: false, before: null }, 21)).toEqual({ key: "group\ntest", side: "after" });
		expect(chopDropMark(chopsPanelLayout(model(12, { rows: rows("*A") }), {}), { key: "A", name: "A", place: { favorite: false, before: null } }, ["A"])).toEqual({ heading: true });
	});

	test("is nowhere without a place, and in the drop zone while there is no favorite", () => {
		expect(mark("Lint", null)).toBeNull();
		expect(chopDropMark(chopsPanelLayout(model(13), {}), null, [])).toBeNull();
		expect(chopDropMark(chopsPanelLayout(model(12, { rows: rows("A") }), {}), { key: "A", name: "A", place: { favorite: true, before: null } }, ["A"])).toBeNull();
	});
});
