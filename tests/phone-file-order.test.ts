import { describe, expect, test } from "bun:test";
import type { TreeRow } from "../src/mainview/file-tree";
import { fileSteps, nameOrder, textOrder, treeOrder } from "../src/phone/file-order";
import { groupMatches } from "../src/phone/text-results";

const entry = (path: string, kind: "file" | "folder" | "link", level = 1): TreeRow => ({ kind: "entry", id: path, entry: { name: path.split("/").at(-1)!, path, kind, ignored: false }, level, expanded: kind === "folder" ? true : null, position: 1, count: 1 });

describe("the files a list was opened from", () => {
	test("the tree's files in the order drawn: folders left out, a link kept, a note ignored", () => {
		const rows: TreeRow[] = [entry("src", "folder"), entry("src/a.ts", "file", 2), { kind: "note", id: "empty:src/x", level: 2, text: "Empty", failure: false }, entry("away", "link"), entry("z.md", "file")];
		expect(treeOrder(rows)).toEqual([{ path: "src/a.ts", line: null }, { path: "away", line: null }, { path: "z.md", line: null }]);
	});

	test("the names and the text results' files, each at its first matching line", () => {
		expect(nameOrder([{ path: "b" }, { path: "a" }])).toEqual([{ path: "b", line: null }, { path: "a", line: null }]);
		const match = (path: string, line: number) => ({ path, line, column: 1, text: "needle", cutBefore: false, cutAfter: false });
		expect(textOrder(groupMatches([match("b.ts", 9), match("a.ts", 2), match("b.ts", 20)], "needle", false))).toEqual([{ path: "b.ts", line: 9 }, { path: "a.ts", line: 2 }]);
	});
});

describe("stepping through them", () => {
	const order = [{ path: "a", line: null }, { path: "b", line: 4 }, { path: "c", line: null }];

	test("the neighbors and the place, with no going round", () => {
		expect(fileSteps(order, "b")).toEqual({ previous: order[0]!, next: order[2]!, position: 2, total: 3 });
		expect(fileSteps(order, "a")).toMatchObject({ previous: null, position: 1 });
		expect(fileSteps(order, "c")).toMatchObject({ next: null, position: 3 });
	});

	test("one file, or a file that is not in the list, has nothing to step to", () => {
		expect(fileSteps([order[0]!], "a")).toBeNull();
		expect(fileSteps(order, "zzz")).toBeNull();
		expect(fileSteps([], "a")).toBeNull();
	});
});
