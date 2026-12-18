import { describe, expect, test } from "bun:test";
import { BEING_REMOVED_REASON, DONE_PRIMARY_NOTE } from "../src/mainview/done-format";
import {
	type PickedRow, PICK_SHORTCUTS, describeNestedChoice, describePickedDoneHeading, describePickedEnded, describePicks, describeSleepEffect,
	deleteKeyTarget, pickModeOf, pickedAfter, rowKeyHandler, rowPickKey, runDeleteKey, pickedInOrder, pickedMenuAction, pickedMenuItems, rangePick, togglePick,
} from "../src/mainview/sidebar-picks";
import { sampleMergedRepository } from "../src/mainview/engine/mock";
import type { Worktree } from "../src/shared/model";

const SHOP = "/work/shop";
const OTHER = "/work/other";
const ORDER = ["/a", "/b", "/c", "/d", "/e"];

const plain = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };

describe("how a click or a key picks (issue 849)", () => {
	test("Ctrl toggles off macOS and Cmd on it, Shift ranges, and a plain or Alt click only selects", () => {
		expect(pickModeOf({ ...plain, ctrlKey: true }, false)).toBe("toggle");
		expect(pickModeOf({ ...plain, metaKey: true }, false)).toBeNull();
		expect(pickModeOf({ ...plain, metaKey: true }, true)).toBe("toggle");
		// On macOS Ctrl-click is a right-click, so it never picks.
		expect(pickModeOf({ ...plain, ctrlKey: true }, true)).toBeNull();
		expect(pickModeOf({ ...plain, shiftKey: true }, false)).toBe("range");
		expect(pickModeOf(plain, false)).toBeNull();
		expect(pickModeOf({ ...plain, ctrlKey: true, altKey: true }, false)).toBeNull();
	});

	test("the row says its keys: the pick keys with Cmd on macOS, and Delete", () => {
		expect(PICK_SHORTCUTS(false)).toBe("Control+Enter Shift+Enter Delete");
		expect(PICK_SHORTCUTS(true)).toBe("Meta+Enter Shift+Enter Delete");
	});
});

describe("the keys on a row", () => {
	const key = (name: string, extra: Partial<typeof plain> = {}) => ({ ...plain, key: name, ...extra });

	test("Delete alone asks to remove; with a modifier it is not taken", () => {
		expect(rowPickKey(key("Delete"), false)).toEqual({ kind: "delete" });
		expect(rowPickKey(key("Delete", { shiftKey: true }), false)).toBeNull();
		expect(rowPickKey(key("Delete", { ctrlKey: true }), false)).toBeNull();
	});

	test("Ctrl+Enter (Cmd+Enter on macOS) toggles, Shift+Enter ranges, and a plain Enter or another key selects as before", () => {
		expect(rowPickKey(key("Enter", { ctrlKey: true }), false)).toEqual({ kind: "pick", mode: "toggle" });
		expect(rowPickKey(key("Enter", { metaKey: true }), true)).toEqual({ kind: "pick", mode: "toggle" });
		expect(rowPickKey(key("Enter", { shiftKey: true }), false)).toEqual({ kind: "pick", mode: "range" });
		expect(rowPickKey(key("Enter"), false)).toBeNull();
		expect(rowPickKey(key("a", { ctrlKey: true }), false)).toBeNull();
	});

	test("each key runs its handler, and another key none", () => {
		const ran: string[] = [];
		const on = { pick: (mode: string) => ran.push(mode), remove: () => ran.push("remove") };
		rowKeyHandler(key("Delete"), false, on)?.();
		rowKeyHandler(key("Enter", { shiftKey: true }), false, on)?.();
		expect(rowKeyHandler(key("Enter"), false, on)).toBeNull();
		expect(ran).toEqual(["remove", "range"]);
	});
});

describe("the picks", () => {
	test("Ctrl-click toggles a row and makes it the anchor; the last one unpicked leaves none", () => {
		const one = togglePick(null, SHOP, "/b");
		expect(one).toEqual({ repository: SHOP, paths: ["/b"], anchor: "/b" });
		const two = togglePick(one, SHOP, "/d");
		expect(two).toEqual({ repository: SHOP, paths: ["/b", "/d"], anchor: "/d" });
		expect(togglePick(two, SHOP, "/b")).toEqual({ repository: SHOP, paths: ["/d"], anchor: "/b" });
		expect(togglePick(togglePick(two, SHOP, "/b"), SHOP, "/d")).toBeNull();
	});

	test("a row of another repository starts the picks afresh there", () => {
		const two = togglePick(togglePick(null, SHOP, "/a"), SHOP, "/b");
		expect(togglePick(two, OTHER, "/x")).toEqual({ repository: OTHER, paths: ["/x"], anchor: "/x" });
		expect(rangePick(two, OTHER, "/x", ["/x", "/y"])).toEqual({ repository: OTHER, paths: ["/x"], anchor: "/x" });
	});

	test("Shift-click picks the drawn rows from the anchor, either way, in place of the picks before", () => {
		const anchored = togglePick(null, SHOP, "/b");
		expect(rangePick(anchored, SHOP, "/d", ORDER)).toEqual({ repository: SHOP, paths: ["/b", "/c", "/d"], anchor: "/b" });
		expect(rangePick(anchored, SHOP, "/a", ORDER).paths).toEqual(["/a", "/b"]);
		// The anchor stays, so a second Shift-click ranges from it again.
		const ranged = rangePick(anchored, SHOP, "/e", ORDER);
		expect(rangePick(ranged, SHOP, "/c", ORDER).paths).toEqual(["/b", "/c"]);
	});

	test("Shift-click with no anchor, or one no longer drawn, picks only that row", () => {
		expect(rangePick(null, SHOP, "/c", ORDER)).toEqual({ repository: SHOP, paths: ["/c"], anchor: "/c" });
		expect(rangePick({ repository: SHOP, paths: ["/gone"], anchor: "/gone" }, SHOP, "/c", ORDER).paths).toEqual(["/c"]);
	});

	test("pickedAfter does what the mode says", () => {
		expect(pickedAfter(null, SHOP, "/c", "toggle", ORDER)?.paths).toEqual(["/c"]);
		expect(pickedAfter({ repository: SHOP, paths: ["/a"], anchor: "/a" }, SHOP, "/c", "range", ORDER)?.paths).toEqual(["/a", "/b", "/c"]);
	});

	test("only the drawn rows of the repository count, in the order drawn", () => {
		const picks = { repository: SHOP, paths: ["/d", "/hidden", "/a"], anchor: "/a" };
		expect(pickedInOrder(picks, SHOP, ORDER)).toEqual(["/a", "/d"]);
		expect(pickedInOrder(picks, OTHER, ORDER)).toEqual([]);
		expect(pickedInOrder(null, SHOP, ORDER)).toEqual([]);
	});
});

const [primary, coupons, ciCache] = sampleMergedRepository.worktrees as [Worktree, Worktree, Worktree];
const awake: PickedRow["snooze"] = { snoozed: false, note: null };
const row = (worktree: Worktree, extra: Partial<PickedRow> = {}): PickedRow => ({ worktree, snooze: awake, removing: false, ...extra });
const states = (rows: PickedRow[]) => Object.fromEntries(pickedMenuItems(rows).map(item => [item.id, item.note ?? "on"]));

describe("the menu of picked rows", () => {
	test("offers only Snooze, Wake, and Done, each on only when it is for every picked row", () => {
		expect(pickedMenuItems([row(coupons), row(ciCache)]).map(item => item.label)).toEqual(["Snooze", "Wake", "Done"]);
		expect(states([row(coupons), row(ciCache)])).toEqual({ snooze: "on", wake: "feat/coupons: It is not snoozed.", done: "on" });
	});

	test("an off entry names the first row that holds it back, and why", () => {
		const snoozed = { snoozed: true, note: null };
		expect(states([row(coupons, { snooze: snoozed }), row(ciCache, { snooze: snoozed })])).toEqual({ snooze: "feat/coupons: It is snoozed already.", wake: "on", done: "on" });
		expect(states([row(coupons), row(ciCache, { snooze: { snoozed: false, note: "It has no sessions to put to sleep." } })]).snooze).toBe("chore/ci-cache: It has no sessions to put to sleep.");
		expect(states([row(coupons), row(ciCache, { removing: true })]).done).toBe(`chore/ci-cache: ${BEING_REMOVED_REASON}`);
	});

	test("Done is never on with the primary checkout picked", () => {
		expect(states([row(primary), row(coupons)]).done).toBe(`main: ${DONE_PRIMARY_NOTE}`);
		expect(pickedMenuAction([row(primary), row(coupons)], "done")).toBeNull();
		expect(pickedMenuAction([row(coupons), row(ciCache)], "done")).toBe("done");
		expect(pickedMenuAction([row(coupons), row(ciCache)], "wake")).toBeNull();
		expect(pickedMenuAction([row(coupons), row(ciCache)], "rebase")).toBeNull();
	});
});

describe("what the Delete key is about", () => {
	test("the row's own Done with nothing picked, the one picked row's Done, or the confirm for several", () => {
		expect(deleteKeyTarget([])).toEqual({ kind: "row" });
		expect(deleteKeyTarget([row(ciCache)])).toEqual({ kind: "one", worktree: ciCache });
		expect(deleteKeyTarget([row(coupons), row(ciCache)])).toEqual({ kind: "picked" });
	});

	test("several with Done off say why, rather than doing nothing", () => {
		expect(deleteKeyTarget([row(primary), row(coupons)])).toEqual({ kind: "refused", note: `main: ${DONE_PRIMARY_NOTE}` });
	});

	test("each case runs its own handler", () => {
		const ran: string[] = [];
		const on = { row: () => ran.push("row"), one: (worktree: Worktree) => ran.push(`one ${worktree.path}`), picked: () => ran.push("picked"), refused: (note: string) => ran.push(note) };
		runDeleteKey([], on);
		runDeleteKey([row(coupons)], on);
		runDeleteKey([row(coupons), row(ciCache)], on);
		runDeleteKey([row(primary), row(coupons)], on);
		expect(ran).toEqual(["row", `one ${coupons.path}`, "picked", `main: ${DONE_PRIMARY_NOTE}`]);
	});
});

describe("the words", () => {
	test("the line above the rows, the nested choice, and what Snooze and Wake do to a row", () => {
		expect(describePicks(3)).toBe("3 worktrees picked. Right-click one for what to do with all, Delete removes them, Escape clears.");
		expect(describeNestedChoice(1)).toBe("Include the 1 agent worktree nested under them");
		expect(describeSleepEffect("snooze", 2)).toBe("2 running sessions go to sleep. What they printed is not kept.");
		expect(describeSleepEffect("wake", 1)).toBe("1 sleeping session starts again, each in its conversation.");
	});

	test("the Done confirm says Delete anyway with Keep once a ticked row would lose something", () => {
		expect(describePickedDoneHeading(2, "shop", false)).toEqual({ title: "Remove 2 worktrees from shop?", cancelLabel: "Cancel" });
		expect(describePickedDoneHeading(2, "shop", true)).toEqual({ title: "Delete anyway?", cancelLabel: "Keep" });
		expect(describePickedDoneHeading(0, "shop", false).title).toBe("Remove picked worktrees from shop?");
	});

	test("the toast at the end names every worktree that was not done", () => {
		expect(describePickedEnded("done", "shop", 3, [])).toBe("Removed 3 worktrees in shop.");
		expect(describePickedEnded("done", "shop", 2, ["a"])).toBe("Removed 2 of 3 worktrees in shop. Not removed: a.");
		expect(describePickedEnded("snooze", "shop", 0, ["a", "b", "c"])).toBe("None of 3 worktrees in shop was snoozed. Not snoozed: a, b and c.");
		expect(describePickedEnded("wake", "shop", 1, ["b"])).toBe("Woke 1 of 2 worktrees in shop. Not woken: b.");
	});
});
