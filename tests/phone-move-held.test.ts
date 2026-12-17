import { describe, expect, test } from "bun:test";
import { boxesOf, dragAttributes, moveKey, NO_DRAG, shownAs } from "../src/phone/move-held";
import type { Movable } from "../src/phone/moves";

/*
 * What a drag reads from the list (issue 913), on a stand-in for the page: elements with their attributes and boxes,
 * found by the same selectors. The same in a real page is in ./phone-move-browser.test.ts.
 */

const element = (attributes: Record<string, string>, top: number, height: number, inside: unknown[] = []) => ({
	getAttribute: (name: string) => attributes[name] ?? null,
	getBoundingClientRect: () => ({ top, height }),
	querySelectorAll: (selector: string) => (selector === "[data-worktree-path]" ? inside : []),
});

const row = element({ "data-worktree-path": "/r/api/fix" }, 90, 60);
const repositoryHead = element({ "data-press": "repository", "data-press-repository": "/r/api" }, 50, 40);
const groupHead = element({ "data-press": "group", "data-press-group": "work" }, 0, 50);
const section = element({ "data-repository": "/r/api" }, 50, 100, [row]);
const drawn: Record<string, unknown[]> = {
	"[data-worktree-path]": [row],
	'[data-press="repository"]': [repositoryHead],
	'[data-press="group"]': [groupHead],
	"section[data-repository]": [section],
};
const page = { querySelectorAll: (selector: string) => drawn[selector] ?? [] } as unknown as ParentNode;

const WORKTREE: Movable = { kind: "worktree", repository: "/r/api", path: "/r/api/fix" };
const REPOSITORY: Movable = { kind: "repository", path: "/r/api" };
const GROUP: Movable = { kind: "group", id: "work" };

describe("what a drag reads from the list", () => {
	test("a worktree is shown by its row, and a repository and a group by their header", () => {
		expect(shownAs(page, WORKTREE)).toBe(row as unknown as Element);
		expect(shownAs(page, REPOSITORY)).toBe(repositoryHead as unknown as Element);
		expect(shownAs(page, GROUP)).toBe(groupHead as unknown as Element);
	});

	test("a thing that is not drawn is shown by nothing", () => {
		for (const gone of [{ ...WORKTREE, path: "/r/api/gone" }, { ...REPOSITORY, path: "/r/gone" }, { ...GROUP, id: "gone" }] as Movable[]) expect(shownAs(page, gone)).toBeNull();
	});

	test("the boxes are the whole section of a repository, the header of a group, and the rows of a repository", () => {
		const boxes = boxesOf(page);
		expect(boxes.named("/r/api")).toEqual({ top: 50, height: 100 });
		expect(boxes.named("group:work")).toEqual({ top: 0, height: 50 });
		expect(boxes.named("/r/gone")).toBeUndefined();
		expect(boxes.worktrees("/r/api")).toEqual([{ path: "/r/api/fix", top: 90, height: 60 }]);
		expect(boxes.worktrees("/r/gone")).toEqual([]);
	});

	test("only the thing lifted and the one with the mark carry the drag's attributes", () => {
		expect(dragAttributes(NO_DRAG, { kind: "repository", id: "/r/api" })).toEqual({});
		const look = { lifted: GROUP, mark: { on: "repository" as const, id: "/r/api", drop: "before" as const } };
		expect(dragAttributes(look, { kind: "group", id: "work" })).toEqual({ "data-lifted": true });
		expect(dragAttributes(look, { kind: "repository", id: "/r/api" })).toEqual({ "data-drop": "before" });
		expect(dragAttributes(look, { kind: "repository", id: "work" })).toEqual({});
		expect(dragAttributes({ lifted: WORKTREE, mark: null }, { kind: "worktree", id: "/r/api/fix" })).toEqual({ "data-lifted": true });
	});

	test("a More button is named by its thing's kind and its path or id", () => {
		expect([WORKTREE, REPOSITORY, GROUP].map(moveKey)).toEqual(["worktree:/r/api/fix", "repository:/r/api", "group:work"]);
	});
});
