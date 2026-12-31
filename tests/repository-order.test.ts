import { describe, expect, test } from "bun:test";
import { DRAG_THRESHOLD, type DropSlot, type GroupDropSlot, canMoveWorktrees, draggingPress, dropPlace, groupDropPlace, moveStep, pressBy, sameGroupDropPlace, worktreeDropPlace, worktreeStaysPut } from "../src/mainview/repository-drag";
import { applyOrder, moveBefore, moveInOrder, orderWithShown, sameOrder, stepBefore } from "../src/shared/repository-order";

const items = (...paths: string[]) => paths.map(path => ({ path }));

describe("moveInOrder", () => {
	test("moves a path to an index counted without it", () => {
		expect(moveInOrder(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
		expect(moveInOrder(["a", "b", "c"], "a", 2)).toEqual(["b", "c", "a"]);
		expect(moveInOrder(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
		expect(moveInOrder(["a", "b", "c"], "b", 1)).toEqual(["a", "b", "c"]);
	});

	test("clamps an index past either end, and leaves the order alone for an unknown path", () => {
		expect(moveInOrder(["a", "b", "c"], "b", -4)).toEqual(["b", "a", "c"]);
		expect(moveInOrder(["a", "b", "c"], "b", 40)).toEqual(["a", "c", "b"]);
		expect(moveInOrder(["a", "b"], "z", 0)).toEqual(["a", "b"]);
	});

	test("does not change the order it was given", () => {
		const order = ["a", "b"];
		moveInOrder(order, "b", 0);
		expect(order).toEqual(["a", "b"]);
	});
});

describe("applyOrder", () => {
	test("sorts the items as the order names them", () => {
		expect(applyOrder(items("a", "b", "c"), ["c", "a", "b"])).toEqual(items("c", "a", "b"));
	});

	test("keeps items the order leaves out after the named ones, in their own order", () => {
		expect(applyOrder(items("a", "b", "c", "d"), ["d", "b"])).toEqual(items("d", "b", "a", "c"));
		expect(applyOrder(items("a", "b"), [])).toEqual(items("a", "b"));
	});

	test("skips paths that name no item, and a path named twice counts where it first appears", () => {
		expect(applyOrder(items("a", "b"), ["x", "b", "y", "a", "b"])).toEqual(items("b", "a"));
	});

	test("keeps the items themselves", () => {
		const one = { path: "a", name: "one" };
		const two = { path: "b", name: "two" };
		const sorted = applyOrder([one, two], ["b", "a"]);
		expect(sorted[0]).toBe(two);
		expect(sorted[1]).toBe(one);
	});
});

test("sameOrder compares paths in order", () => {
	expect(sameOrder(items("a", "b"), items("a", "b"))).toBe(true);
	expect(sameOrder(items("a", "b"), items("b", "a"))).toBe(false);
	expect(sameOrder(items("a"), items("a", "b"))).toBe(false);
});

describe("groupDropPlace", () => {
	// Work at 0-40 with something under it, Client at 100-140 folded, Personal at 200-240 empty.
	const slots: GroupDropSlot[] = [
		{ id: "work", top: 0, bottom: 40, expanded: true },
		{ id: "client", top: 100, bottom: 140, expanded: false },
		{ id: "personal", top: 200, bottom: 240, expanded: false },
	];

	test("the top quarter of a header, or the gap above it, lands before that group", () => {
		expect(groupDropPlace(slots, -5)).toEqual({ kind: "before", id: "work" });
		expect(groupDropPlace(slots, 9)).toEqual({ kind: "before", id: "work" });
		expect(groupDropPlace(slots, 60)).toEqual({ kind: "before", id: "client" });
		expect(groupDropPlace(slots, 109)).toEqual({ kind: "before", id: "client" });
	});

	test("the middle of a header goes inside that group", () => {
		expect(groupDropPlace(slots, 10)).toEqual({ kind: "into", id: "work" });
		expect(groupDropPlace(slots, 20)).toEqual({ kind: "into", id: "work" });
		expect(groupDropPlace(slots, 130)).toEqual({ kind: "into", id: "client" });
	});

	test("the bottom quarter lands after a group with nothing under it, and inside one with something", () => {
		expect(groupDropPlace(slots, 135)).toEqual({ kind: "after", id: "client" });
		expect(groupDropPlace(slots, 240)).toEqual({ kind: "after", id: "personal" });
		expect(groupDropPlace(slots, 35)).toEqual({ kind: "into", id: "work" });
	});

	test("below every header is the end of the top level", () => {
		expect(groupDropPlace(slots, 500)).toEqual({ kind: "end" });
		expect(groupDropPlace([], 20)).toEqual({ kind: "end" });
	});

	test("a drag needs a few pixels of movement", () => {
		expect(DRAG_THRESHOLD).toBeGreaterThan(0);
	});
});

describe("moveStep", () => {
	const key = (name: string, extra: Partial<{ altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) =>
		({ key: name, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, ...extra });

	test("Alt+Up moves up and Alt+Down moves down", () => {
		expect(moveStep(key("ArrowUp"))).toBe(-1);
		expect(moveStep(key("ArrowDown"))).toBe(1);
	});

	test("any other key or modifier moves nothing", () => {
		expect(moveStep(key("ArrowUp", { altKey: false }))).toBe(0);
		expect(moveStep(key("ArrowDown", { shiftKey: true }))).toBe(0);
		expect(moveStep(key("ArrowDown", { ctrlKey: true }))).toBe(0);
		expect(moveStep(key("ArrowUp", { metaKey: true }))).toBe(0);
		expect(moveStep(key("ArrowLeft"))).toBe(0);
		expect(moveStep(key("Enter"))).toBe(0);
	});
});

describe("dropPlace", () => {
	// Shown top to bottom: Work (open) with c and d, then Home (folded), then Spare (open, empty), then loose a and b (issue 759).
	const slots: DropSlot[] = [
		{ kind: "group", id: "work", top: 0, bottom: 20, open: true },
		{ kind: "repository", path: "/c", group: "work", middle: 30 },
		{ kind: "repository", path: "/d", group: "work", middle: 50 },
		{ kind: "group", id: "home", top: 70, bottom: 90, open: false },
		{ kind: "group", id: "spare", top: 100, bottom: 120, open: true },
		{ kind: "loose", top: 130 },
		{ kind: "repository", path: "/a", group: null, middle: 140 },
		{ kind: "repository", path: "/b", group: null, middle: 160 },
	];

	test("above the middle of a repository lands before it, in its group or among the loose ones", () => {
		expect(dropPlace(slots, 25)).toEqual({ group: "work", before: "/c" });
		expect(dropPlace(slots, 45)).toEqual({ group: "work", before: "/d" });
		expect(dropPlace(slots, 135)).toEqual({ group: null, before: "/a" });
		expect(dropPlace(slots, 155)).toEqual({ group: null, before: "/b" });
	});

	test("over a group's header lands at the end of that group", () => {
		expect(dropPlace(slots, 0)).toEqual({ group: "work", before: null });
		expect(dropPlace(slots, 15)).toEqual({ group: "work", before: null });
	});

	test("below the last member of an open group, above the next group, lands at the end of that group", () => {
		expect(dropPlace(slots, 60)).toEqual({ group: "work", before: null });
	});

	test("over a folded group, or an empty one, lands at the end of it, down to the bottom of the groups", () => {
		expect(dropPlace(slots, 80)).toEqual({ group: "home", before: null });
		expect(dropPlace(slots, 110)).toEqual({ group: "spare", before: null });
		expect(dropPlace(slots, 125)).toEqual({ group: "spare", before: null });
	});

	test("below the bottom of the groups is loose: before the first loose one, then at the end of them", () => {
		expect(dropPlace(slots, 130)).toEqual({ group: null, before: "/a" });
		expect(dropPlace(slots, 165)).toEqual({ group: null, before: null });
	});

	test("above everything lands in the first group, and below everything at the end of the loose ones", () => {
		expect(dropPlace(slots, -100)).toEqual({ group: "work", before: null });
		expect(dropPlace(slots, 999)).toEqual({ group: null, before: null });
	});

	test("with a single group and no loose repositories, over it is in it, and below it is loose", () => {
		const single: DropSlot[] = [{ kind: "group", id: "work", top: 0, bottom: 20, open: true }, { kind: "loose", top: 20 }];
		expect(dropPlace(single, 10)).toEqual({ group: "work", before: null });
		expect(dropPlace(single, 200)).toEqual({ group: null, before: null });
	});

	test("with no group shown, it is among the loose ones", () => {
		const loose: DropSlot[] = [{ kind: "repository", path: "/a", group: null, middle: 10 }];
		expect(dropPlace(loose, 5)).toEqual({ group: null, before: "/a" });
		expect(dropPlace(loose, 50)).toEqual({ group: null, before: null });
	});

	test("with nothing else shown, lands loose", () => {
		expect(dropPlace([], 50)).toEqual({ group: null, before: null });
	});
});

describe("moveBefore", () => {
	test("puts a path just before another, or at the end for null", () => {
		expect(moveBefore(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
		expect(moveBefore(["a", "b", "c"], "a", "c")).toEqual(["b", "a", "c"]);
		expect(moveBefore(["a", "b", "c"], "a", null)).toEqual(["b", "c", "a"]);
		expect(moveBefore(["a", "b", "c"], "b", "c")).toEqual(["a", "b", "c"]);
	});

	test("treats a before that is not listed as the end, and leaves an unknown path alone", () => {
		expect(moveBefore(["a", "b"], "a", "z")).toEqual(["b", "a"]);
		expect(moveBefore(["a", "b"], "z", "a")).toEqual(["a", "b"]);
	});
});

describe("stepBefore", () => {
	test("names the sibling to go before for one place up or down", () => {
		expect(stepBefore(["a", "b", "c"], "b", -1)).toBe("a");
		expect(stepBefore(["a", "b", "c"], "a", 1)).toBe("c");
		expect(stepBefore(["a", "b", "c"], "b", 1)).toBeNull();
	});

	test("is undefined at either end and for an unknown path", () => {
		expect(stepBefore(["a", "b", "c"], "a", -1)).toBeUndefined();
		expect(stepBefore(["a", "b", "c"], "c", 1)).toBeUndefined();
		expect(stepBefore(["a", "b", "c"], "z", 1)).toBeUndefined();
	});
});

describe("orderWithShown", () => {
	test("puts the moved rows first and every other path after them in the order it had", () => {
		expect(orderWithShown(["a", "x", "b", "y"], ["b", "a"])).toEqual(["b", "a", "x", "y"]);
		expect(orderWithShown(["a", "b"], ["b", "a"])).toEqual(["b", "a"]);
	});
});

describe("worktreeDropPlace", () => {
	// Three other rows, each 20 high, from the top: their middles are 10, 30, 50.
	const slots = [{ path: "a", middle: 10 }, { path: "b", middle: 30 }, { path: "c", middle: 50 }];

	test("lands before the first row whose middle is below the pointer", () => {
		expect(worktreeDropPlace(slots, 5)).toBe("a");
		expect(worktreeDropPlace(slots, 10)).toBe("b");
		expect(worktreeDropPlace(slots, 29)).toBe("b");
		expect(worktreeDropPlace(slots, 31)).toBe("c");
	});

	test("clamps to the ends of its own list: far above is first, far below is the end", () => {
		expect(worktreeDropPlace(slots, -500)).toBe("a");
		expect(worktreeDropPlace(slots, 50)).toBeNull();
		expect(worktreeDropPlace(slots, 5000)).toBeNull();
		// Over a neighboring repository, a group, or the top level there are no slots to land in: the same two ends.
		expect(worktreeDropPlace([], 5)).toBeNull();
	});
});

describe("worktreeStaysPut", () => {
	test("is true where the drop would leave the rows as they are", () => {
		expect(worktreeStaysPut(["a", "b", "c"], "b", "c")).toBe(true);
		expect(worktreeStaysPut(["a", "b", "c"], "c", null)).toBe(true);
		expect(worktreeStaysPut(["a", "b", "c"], "b", "b")).toBe(true);
	});

	test("is false where it moves", () => {
		expect(worktreeStaysPut(["a", "b", "c"], "b", "a")).toBe(false);
		expect(worktreeStaysPut(["a", "b", "c"], "a", null)).toBe(false);
	});
});

describe("canMoveWorktrees", () => {
	test("needs My order, two rows, and no filter, typed or from the menu", () => {
		expect(canMoveWorktrees(2, false, "my-order")).toBe(true);
		expect(canMoveWorktrees(1, false, "my-order")).toBe(false);
		expect(canMoveWorktrees(3, true, "my-order")).toBe(false);
		expect(canMoveWorktrees(3, false, "issue")).toBe(false);
		expect(canMoveWorktrees(3, false, "name")).toBe(false);
	});
});

describe("the press a pointer move or release belongs to", () => {
	const press = () => ({ pointerId: 3, startY: 100, dragging: false });
	const move = (pointerId: number, clientY: number) => {
		const captured: number[] = [];
		return { captured, event: { pointerId, clientY, currentTarget: { setPointerCapture: (id: number) => void captured.push(id) } } };
	};

	test("is the press going on only for the pointer that started it", () => {
		const current = press();
		expect(pressBy(current, 3)).toBe(current);
		expect(pressBy(current, 4)).toBeNull();
		expect(pressBy(null, 3)).toBeNull();
	});

	test("drags once the pointer went far enough, and then its element keeps the pointer", () => {
		const current = press();
		const near = move(3, 100 + DRAG_THRESHOLD - 1);
		expect(draggingPress(current, near.event)).toBeNull();
		expect(near.captured).toEqual([]);
		const far = move(3, 100 + DRAG_THRESHOLD);
		expect(draggingPress(current, far.event)).toBe(current);
		expect(current.dragging).toBe(true);
		expect(far.captured).toEqual([3]);
	});

	test("another pointer, or no press, never drags", () => {
		const current = press();
		const other = move(4, 500);
		expect(draggingPress(current, other.event)).toBeNull();
		expect(current.dragging).toBe(false);
		expect(other.captured).toEqual([]);
		expect(draggingPress(null, move(3, 500).event)).toBeNull();
	});
});

describe("sameGroupDropPlace", () => {
	test("the end is the same only as the end", () => {
		expect(sameGroupDropPlace({ kind: "end" }, { kind: "end" })).toBe(true);
		expect(sameGroupDropPlace({ kind: "end" }, { kind: "before", id: "g" })).toBe(false);
		expect(sameGroupDropPlace({ kind: "into", id: "g" }, { kind: "end" })).toBe(false);
	});

	test("another place is the same when its kind and its group are", () => {
		expect(sameGroupDropPlace({ kind: "before", id: "g" }, { kind: "before", id: "g" })).toBe(true);
		expect(sameGroupDropPlace({ kind: "before", id: "g" }, { kind: "after", id: "g" })).toBe(false);
		expect(sameGroupDropPlace({ kind: "into", id: "g" }, { kind: "into", id: "h" })).toBe(false);
	});
});
