import { describe, expect, test } from "bun:test";
import { groupSectionClass, namingOpenerOf, repositoryMarks } from "../src/mainview/components/sidebar-parts";
import { type Press, dragsNow } from "../src/mainview/repository-drag";

const drag = (path: string) => ({ path, place: { group: null, before: null } });

describe("the marks on a repository's section", () => {
	test("has none while nothing is dragged", () => {
		expect(repositoryMarks("/a", null, null)).toEqual([]);
	});

	test("says it is the one dragged", () => {
		expect(repositoryMarks("/a", drag("/a"), null)).toEqual(["dragging"]);
		expect(repositoryMarks("/b", drag("/a"), null)).toEqual([]);
	});

	test("draws the line on the side a dragged repository lands, only on its own section", () => {
		expect(repositoryMarks("/b", drag("/a"), { kind: "repository", path: "/b", side: "after" })).toEqual(["drop-after"]);
		expect(repositoryMarks("/c", drag("/a"), { kind: "repository", path: "/b", side: "after" })).toEqual([]);
		expect(repositoryMarks("/b", drag("/a"), { kind: "into", group: "work" })).toEqual([]);
	});
});

describe("the class of a group's section", () => {
	test("is the plain group while nothing is dragged", () => {
		expect(groupSectionClass("work", null, null, null)).toBe("repository-group");
	});

	test("says it is the group dragged", () => {
		expect(groupSectionClass("work", { id: "work" }, null, null)).toBe("repository-group dragging");
		expect(groupSectionClass("home", { id: "work" }, null, null)).toBe("repository-group");
	});

	test("shows where a dragged group lands beside, inside, or cannot go", () => {
		expect(groupSectionClass("home", { id: "work" }, { kind: "line", id: "home", side: "before" }, null)).toBe("repository-group drop-before");
		expect(groupSectionClass("home", { id: "work" }, { kind: "into", id: "home" }, null)).toBe("repository-group drop-into");
		expect(groupSectionClass("home", { id: "work" }, { kind: "refused", id: "home" }, null)).toBe("repository-group drop-refused");
		expect(groupSectionClass("other", { id: "work" }, { kind: "into", id: "home" }, null)).toBe("repository-group");
	});

	test("keeps the dragged mark beside a mark on itself", () => {
		expect(groupSectionClass("work", { id: "work" }, { kind: "refused", id: "work" }, null)).toBe("repository-group dragging drop-refused");
	});

	test("shows a dragged repository landing at its end or below it", () => {
		expect(groupSectionClass("work", null, null, { kind: "into", group: "work" })).toBe("repository-group drop-into");
		expect(groupSectionClass("work", null, null, { kind: "below-group", group: "work" })).toBe("repository-group drop-after");
		expect(groupSectionClass("home", null, null, { kind: "into", group: "work" })).toBe("repository-group");
		expect(groupSectionClass("work", null, null, { kind: "repository", path: "/a", side: "before" })).toBe("repository-group");
	});
});

describe("where the keyboard goes back to once naming ends", () => {
	test("the header of the group renamed", () => {
		expect(namingOpenerOf({ kind: "rename", id: "work" })).toEqual({ kind: "group", key: "work" });
	});

	test("the repository a new group was named for, before a parent group", () => {
		expect(namingOpenerOf({ kind: "new", repository: "/a", parent: "work" })).toEqual({ kind: "repository", key: "/a" });
	});

	test("the parent group a new group was named inside", () => {
		expect(namingOpenerOf({ kind: "new", parent: "work" })).toEqual({ kind: "around", key: "work" });
	});

	test("New group otherwise, or when nothing was being named", () => {
		expect(namingOpenerOf({ kind: "new" })).toEqual({ kind: "new-group", key: "" });
		expect(namingOpenerOf(null)).toEqual({ kind: "new-group", key: "" });
	});
});

describe("when a press becomes a drag", () => {
	const move = (clientY: number) => {
		const captured: number[] = [];
		return { captured, event: { pointerId: 7, clientY, currentTarget: { setPointerCapture: (id: number) => captured.push(id) } } };
	};

	test("not while the pointer stays near where it was pressed", () => {
		const press: Press = { pointerId: 7, startY: 100, dragging: false };
		const { captured, event } = move(103);
		expect(dragsNow(press, event)).toBe(false);
		expect(press.dragging).toBe(false);
		expect(captured).toEqual([]);
	});

	test("once it went far enough, up or down, and the element keeps the pointer", () => {
		for (const y of [104, 96]) {
			const press: Press = { pointerId: 7, startY: 100, dragging: false };
			const { captured, event } = move(y);
			expect(dragsNow(press, event)).toBe(true);
			expect(press.dragging).toBe(true);
			expect(captured).toEqual([7]);
		}
	});

	test("sideways only for what says where it was pressed across, as a tile in the chops panel", () => {
		const { event } = move(100);
		const across = { ...event, clientX: 60 };
		expect(dragsNow({ pointerId: 7, startY: 100, dragging: false }, across)).toBe(false);
		expect(dragsNow({ pointerId: 7, startX: 58, startY: 100, dragging: false }, across)).toBe(false);
		expect(dragsNow({ pointerId: 7, startX: 50, startY: 100, dragging: false }, across)).toBe(true);
	});

	test("a drag goes on wherever the pointer is, without taking the pointer again", () => {
		const press: Press = { pointerId: 7, startY: 100, dragging: true };
		const { captured, event } = move(100);
		expect(dragsNow(press, event)).toBe(true);
		expect(captured).toEqual([]);
	});
});
