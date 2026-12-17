import { describe, expect, test } from "bun:test";
import { PRESS_MS, PRESS_SLOP, type PressElement, dragsWhole, movableOf, movableOfPart, movedTooFar, pressTarget, pressedPart, startsPress } from "../src/phone/press";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { RepositoryGroups } from "../src/shared/repository-groups";

/** An element whose nearest pressable part has these attributes, or none. */
const within = (attributes: Record<string, string> | null): PressElement => ({
	closest: selector => selector === "[data-press]" && attributes !== null ? { getAttribute: name => attributes[name] ?? null } : null,
});

describe("what a press and hold is on (issue 912)", () => {
	test("waits half a second and forgives a finger that moves up to 10 pixels", () => {
		expect(PRESS_MS).toBe(500);
		expect(PRESS_SLOP).toBe(10);
		expect(movedTooFar({ x: 0, y: 0 }, { x: 6, y: 8 })).toBe(false);
		expect(movedTooFar({ x: 0, y: 0 }, { x: 0, y: 11 })).toBe(true);
		expect(movedTooFar({ x: 5, y: 5 }, { x: -6, y: 5 })).toBe(true);
	});

	test("starts with the first finger, a pen, or a mouse's main button, and never a second finger or another button", () => {
		expect(startsPress({ isPrimary: true, pointerType: "touch", button: 0 })).toBe(true);
		expect(startsPress({ isPrimary: true, pointerType: "pen", button: 0 })).toBe(true);
		expect(startsPress({ isPrimary: true, pointerType: "mouse", button: 0 })).toBe(true);
		expect(startsPress({ isPrimary: false, pointerType: "touch", button: 0 })).toBe(false);
		expect(startsPress({ isPrimary: true, pointerType: "mouse", button: 2 })).toBe(false);
	});

	test("reads a worktree, a repository, and a group from the attributes of the part the list draws", () => {
		expect(pressTarget(within({ "data-press": "worktree", "data-press-repository": "/r", "data-press-worktree": "/r-feat" }))).toEqual({ kind: "worktree", repository: "/r", worktree: "/r-feat" });
		expect(pressTarget(within({ "data-press": "repository", "data-press-repository": "/r" }))).toEqual({ kind: "repository", repository: "/r" });
		expect(pressTarget(within({ "data-press": "group", "data-press-group": "g-1" }))).toEqual({ kind: "group", group: "g-1" });
	});

	test("is nothing for an element with no pressable part, a part of another kind, or one missing what names it", () => {
		expect(pressTarget(null)).toBeNull();
		expect(pressTarget(within(null))).toBeNull();
		expect(pressTarget(within({ "data-press": "folder", "data-press-repository": "/r" }))).toBeNull();
		expect(pressTarget(within({ "data-press": "worktree", "data-press-repository": "/r" }))).toBeNull();
		expect(pressTarget(within({ "data-press": "worktree", "data-press-worktree": "/r-feat" }))).toBeNull();
		expect(pressTarget(within({ "data-press": "repository" }))).toBeNull();
		expect(pressTarget(within({ "data-press": "group" }))).toBeNull();
	});

	test("finds what it is on in the list as it is now, and nothing once it left the list", () => {
		const [timber] = sampleRepositories;
		const linked = timber!.worktrees.find(worktree => !worktree.primary)!;
		const groups: RepositoryGroups = { groups: [{ id: "g-1", name: "Clients" }], membership: {} };
		expect(pressedPart({ kind: "worktree", repository: timber!.path, worktree: linked.path }, sampleRepositories, groups)).toEqual({ kind: "worktree", repository: timber!, worktree: linked });
		expect(pressedPart({ kind: "repository", repository: timber!.path }, sampleRepositories, groups)).toEqual({ kind: "repository", repository: timber! });
		expect(pressedPart({ kind: "group", group: "g-1" }, sampleRepositories, groups)).toEqual({ kind: "group", group: groups.groups[0]! });
		expect(pressedPart({ kind: "group", group: "g-2" }, sampleRepositories, groups)).toBeNull();
		expect(pressedPart({ kind: "repository", repository: "/gone" }, sampleRepositories, groups)).toBeNull();
		expect(pressedPart({ kind: "worktree", repository: timber!.path, worktree: "/work/timber-worktrees/gone" }, sampleRepositories, groups)).toBeNull();
		expect(pressedPart({ kind: "worktree", repository: "/gone", worktree: linked.path }, sampleRepositories, groups)).toBeNull();
		expect(pressedPart({ kind: "repository", repository: timber!.path }, null, groups)).toBeNull();
	});

	test("may drag the row or header from its own buttons and from beside every button, and not from another button or a link", () => {
		/** An element whose nearest button or link has these classes, or none. */
		const inside = (classes: string | null) => ({ closest: () => (classes === null ? null : { matches: (selector: string) => selector.split(", ").some(each => classes.split(" ").includes(each.slice(1))) }) });
		expect(dragsWhole(inside(null))).toBe(true);
		for (const own of ["repository-fold", "group-fold", "repository-group-name", "row worktree-row"]) expect(dragsWhole(inside(own))).toBe(true);
		for (const other of ["icon-button group-fetch", "icon-button group-new", "row-agent-button", "row-sub row-issue-link", "more-button"]) expect(dragsWhole(inside(other))).toBe(false);
	});

	test("is the same thing to move, from what was pressed and from what the sheet is for", () => {
		const [timber] = sampleRepositories;
		const worktree = timber!.worktrees[0]!;
		const groups: RepositoryGroups = { groups: [{ id: "g-1", name: "Clients" }], membership: {} };
		for (const [target, movable] of [
			[{ kind: "worktree", repository: timber!.path, worktree: worktree.path }, { kind: "worktree", repository: timber!.path, path: worktree.path }],
			[{ kind: "repository", repository: timber!.path }, { kind: "repository", path: timber!.path }],
			[{ kind: "group", group: "g-1" }, { kind: "group", id: "g-1" }],
		] as const) {
			expect(movableOf(target)).toEqual(movable);
			expect(movableOfPart(pressedPart(target, sampleRepositories, groups)!)).toEqual(movable);
		}
	});
});
