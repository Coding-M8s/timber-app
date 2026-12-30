import { describe, expect, test } from "bun:test";
import { type OrderDragMemory, orderDragSteps, putOrderDragAway, scrollForPointer } from "../src/mainview/components/order-drag";
import { createMockEngine } from "../src/mainview/engine/mock";
import { type OrderDrag, orderDropPlace, orderMoves } from "../src/mainview/own-order-format";
import { describeRailMove, railButtonClass } from "../src/mainview/rail-order";
import { railKey, railTabStop } from "../src/mainview/side-panel-format";
import { offeredSidePanelViews } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { SIDE_PANEL_RAIL_ORDER, type SidePanelView } from "../src/shared/layout";
import { applyPreferenceChange, defaultPreferences, readPreferences, writePreferences } from "../src/shared/preferences";
import { placeInOwnOrder, reorderShown, stepInOwnOrder } from "../src/shared/own-order";
import { SIDE_PANEL_ORDER } from "../src/shared/side-panel-order";

/** The order of the rail's buttons (issue 832): reading it, filling it in, moving a view, and saving it. */

const settle = () => Bun.sleep(5);

/** The app's own order without Search, which shows only with Find and replace on (issue 1661). */
const OFFERED = SIDE_PANEL_RAIL_ORDER.filter(view => view !== "search");

describe("the saved order of the side panel's views", () => {
	test("none saved is the app's own order, and a view it does not name goes at the end", () => {
		expect(SIDE_PANEL_ORDER.full([])).toEqual([...SIDE_PANEL_RAIL_ORDER]);
		expect(SIDE_PANEL_ORDER.full(["bots", "chops"])).toEqual(["bots", "chops", "files", "search", "changes", "workflows", "containers"]);
		expect(SIDE_PANEL_ORDER.full(["workflows", "bots", "chops", "changes", "files"])).toEqual(["workflows", "bots", "chops", "changes", "files", "search", "containers"]);
	});

	test("a change must be views the app knows, each once", () => {
		expect(SIDE_PANEL_ORDER.read([])).toEqual([]);
		expect(SIDE_PANEL_ORDER.read(["bots", "files"])).toEqual(["bots", "files"]);
		for (const value of [null, "files", {}, ["files", "files"], ["files", "later"], [1]]) expect(SIDE_PANEL_ORDER.read(value)).toBeUndefined();
	});

	test("from the settings file, views it does not know and repeats are left out, and the rest keep their order", () => {
		expect(SIDE_PANEL_ORDER.salvage(["later", "bots", 3, "files", "bots", null])).toEqual(["bots", "files"]);
		expect(SIDE_PANEL_ORDER.salvage("bots")).toBeUndefined();
		expect(readPreferences({ sidePanelOrder: ["later", "bots", "files"] }).sidePanelOrder).toEqual(["bots", "files"]);
		expect(readPreferences({ sidePanelOrder: 7 }).sidePanelOrder).toEqual([]);
		expect(readPreferences({ sidebarSide: "left" }).sidePanelOrder).toEqual([]);
	});

	test("is written and read back, and a change it cannot read is refused", () => {
		const { preferences, unreadable } = applyPreferenceChange(defaultPreferences(), { sidePanelOrder: ["bots", "files"] });
		expect(unreadable).toEqual([]);
		expect(readPreferences(JSON.parse(JSON.stringify(writePreferences(preferences)))).sidePanelOrder).toEqual(["bots", "files"]);
		expect(applyPreferenceChange(preferences, { sidePanelOrder: ["later"] })).toEqual({ preferences, unreadable: ["sidePanelOrder"] });
	});
});

describe("moving a view", () => {
	const views: SidePanelView[] = ["files", "changes", "bots"];

	test("goes before another or to the end, and null when it stays where it is", () => {
		expect(placeInOwnOrder(views, "bots", "files")).toEqual(["bots", "files", "changes"]);
		expect(placeInOwnOrder(views, "files", null)).toEqual(["changes", "bots", "files"]);
		expect(placeInOwnOrder(views, "files", "bots")).toEqual(["changes", "files", "bots"]);
		expect(placeInOwnOrder(views, "files", "files")).toBeNull();
		expect(placeInOwnOrder(views, "files", "changes")).toBeNull();
		expect(placeInOwnOrder(views, "bots", null)).toBeNull();
		expect(placeInOwnOrder(views, "chops", "files")).toBeNull();
	});

	test("steps up or down, and null past an end", () => {
		expect(stepInOwnOrder(views, "changes", -1)).toEqual(["changes", "files", "bots"]);
		expect(stepInOwnOrder(views, "changes", 1)).toEqual(["files", "bots", "changes"]);
		expect(stepInOwnOrder(views, "files", -1)).toBeNull();
		expect(stepInOwnOrder(views, "bots", 1)).toBeNull();
		expect(stepInOwnOrder(views, "chops", 1)).toBeNull();
	});

	test("a view that is not shown keeps its place while the others move", () => {
		expect(reorderShown<SidePanelView>(["files", "changes", "chops", "bots", "workflows"], ["workflows", "files", "changes", "bots"])).toEqual(["workflows", "files", "chops", "changes", "bots"]);
		expect(reorderShown<SidePanelView>(["chops", "files", "changes"], ["changes", "files"])).toEqual(["chops", "changes", "files"]);
	});
});

describe("the rail while a button moves", () => {
	const slots = [{ id: "files", middle: 20 }, { id: "bots", middle: 60 }] as const;

	test("a dragged button lands before the first button whose middle is below the pointer, else at the end", () => {
		expect(orderDropPlace(slots, -50)).toBe("files");
		expect(orderDropPlace(slots, 40)).toBe("bots");
		expect(orderDropPlace(slots, 400)).toBeNull();
	});

	test("the line shows where it lands, and none where it would stay", () => {
		const views: SidePanelView[] = ["files", "changes", "bots"];
		const marks = (drag: OrderDrag<SidePanelView> | null) => views.map(view => railButtonClass(views, view, drag).replace("side-panel-rail-button", "").trim());
		expect(marks(null)).toEqual(["", "", ""]);
		expect(marks({ id: "bots", before: "files" })).toEqual(["drop-before", "", "dragging"]);
		expect(marks({ id: "files", before: null })).toEqual(["dragging", "", "drop-after"]);
		expect(marks({ id: "files", before: "changes" })).toEqual(["dragging", "", ""]);
	});

	/** The steps of a drag over a rail with one drop place, and what they asked for. */
	const dragged = () => {
		const memory: OrderDragMemory<SidePanelView> = { press: null, y: 0, ended: false };
		const shown: (OrderDrag<SidePanelView> | null)[] = [];
		const dropped: OrderDrag<SidePanelView>[] = [];
		const steps = orderDragSteps(memory, { dropAt: (_view, y) => y > 100 ? null : "files", show: drag => shown.push(drag), drop: drag => dropped.push(drag) });
		const move = (clientY: number, buttons = 1) => steps.onPointerMove({ pointerId: 1, clientY, buttons, currentTarget: { setPointerCapture: () => {} } });
		const down = (button = 0) => steps.onPointerDown("bots", { button, pointerId: 1, clientY: 50 });
		return { memory, shown, dropped, steps, move, down };
	};

	test("a press that hardly moves stays a click, and one that moves drops the button and swallows its click only", async () => {
		const { memory, shown, dropped, steps, move, down } = dragged();
		down();
		move(52);
		steps.onPointerUp({ pointerId: 1, clientY: 52 });
		expect([dropped, memory.ended]).toEqual([[], false]);
		down();
		move(20);
		expect(shown.at(-1)).toEqual({ id: "bots", before: "files" });
		// Another pointer's release is not this press's.
		steps.onPointerUp({ pointerId: 2, clientY: 20 });
		expect(dropped).toEqual([]);
		steps.onPointerUp({ pointerId: 1, clientY: 200 });
		expect(shown.at(-1)).toBeNull();
		expect(dropped).toEqual([{ id: "bots", before: null }]);
		expect(memory.ended).toBe(true);
		await settle();
		expect(memory.ended).toBe(false);
	});

	test("Escape puts a drag away until the button is let go, and drops nothing", () => {
		const { memory, shown, dropped, steps, move, down } = dragged();
		expect(putOrderDragAway(memory)).toBe(false);
		down();
		expect(putOrderDragAway(memory)).toBe(false);
		move(20);
		const before = shown.length;
		expect(putOrderDragAway(memory)).toBe(true);
		move(10);
		expect(shown.length).toBe(before);
		steps.onPointerUp({ pointerId: 1, clientY: 10 });
		expect(dropped).toEqual([]);
		// Its click is still the drag's, so it shows no view.
		expect(memory.ended).toBe(true);
	});

	test("the right button starts no drag, and a release the button did not hear ends the press", () => {
		const { memory, dropped, move, down } = dragged();
		down(2);
		expect(memory.press).toBeNull();
		down();
		move(20, 0);
		expect(memory.press).toBeNull();
		move(10);
		expect(dropped).toEqual([]);
	});

	test("a list that scrolls goes on near its ends, and not in its middle, at its end, or when there is none", () => {
		let at = 0;
		const list = {
			getBoundingClientRect: () => ({ top: 100, bottom: 300 }) as DOMRect,
			get scrollTop() {
				return at;
			},
			set scrollTop(to: number) {
				at = Math.max(0, Math.min(15, to));
			},
		};
		expect(scrollForPointer(list, 200)).toBe(false);
		expect(scrollForPointer(list, 110)).toBe(false);
		expect([scrollForPointer(list, 320), scrollForPointer(list, 320), scrollForPointer(list, 320), at]).toEqual([true, true, false, 15]);
		expect(scrollForPointer(list, 90)).toBe(true);
		expect(scrollForPointer(null, 90)).toBe(false);
	});

	test("the menu offers Move up and Move down only where there is a place to go", () => {
		const labels = (view: SidePanelView) => orderMoves<SidePanelView>(["files", "changes", "bots"], view).map(item => item.label);
		expect(labels("files")).toEqual(["Move down"]);
		expect(labels("changes")).toEqual(["Move up", "Move down"]);
		expect(labels("bots")).toEqual(["Move up"]);
		expect(orderMoves<SidePanelView>(["files", "changes"], "files")[0]!.order).toEqual(["changes", "files"]);
	});

	test("says the new place in words", () => {
		expect(describeRailMove(["changes", "files", "bots"], "files")).toBe("Files moved, 2 of 3");
	});

	test("the keys and the tab stop follow the order given", () => {
		const views: SidePanelView[] = ["bots", "files", "changes"];
		expect(railKey("ArrowDown", false, views, "bots", false)).toEqual({ kind: "move", to: "files" });
		expect(railKey("ArrowUp", false, views, "bots", false)).toEqual({ kind: "move", to: "changes" });
		expect(railKey("Home", false, views, "changes", false)).toEqual({ kind: "move", to: "bots" });
		expect(railKey("End", false, views, "bots", false)).toEqual({ kind: "move", to: "changes" });
		expect(railTabStop(views, null, null)).toBe("bots");
	});
});

describe("the order in the store", () => {
	const started = async (engine = createMockEngine()) => {
		const store = createAppStore(engine);
		store.start();
		await settle();
		return store;
	};

	test("shows at once, is saved, and a restarted store has it", async () => {
		const engine = createMockEngine();
		const store = await started(engine);
		const saving = store.arrangeSidePanel(["bots", "files", "changes", "chops", "workflows"]);
		expect(offeredSidePanelViews(store.getState())[0]).toBe("bots");
		await saving;
		expect(store.getState().shownFirst.sidePanelOrder).toBeUndefined();
		expect(offeredSidePanelViews((await started(engine)).getState())).toEqual(["bots", "files", "changes", "chops", "workflows", "containers"]);
		await store.resetSidePanelOrder();
		expect(store.getState().preferences.sidePanelOrder).toEqual([]);
		expect(offeredSidePanelViews(store.getState())).toEqual(OFFERED);
	});

	test("Search shows only with Find and replace on, and is moved as the rest", async () => {
		const store = await started();
		expect(offeredSidePanelViews(store.getState())).not.toContain("search");
		await store.savePreferences({ findAndReplace: true });
		expect(offeredSidePanelViews(store.getState())).toEqual([...SIDE_PANEL_RAIL_ORDER]);
		await store.arrangeSidePanel(["search", "files", "changes", "chops", "bots", "workflows", "containers"]);
		expect(offeredSidePanelViews(store.getState())[0]).toBe("search");
	});

	test("Chops keeps its place while it is off, also when the others move", async () => {
		const store = await started();
		await store.savePreferences({ useChops: false });
		await store.arrangeSidePanel(["workflows", "files", "changes", "bots"]);
		expect(offeredSidePanelViews(store.getState())).toEqual(["workflows", "files", "changes", "bots", "containers"]);
		await store.savePreferences({ useChops: true });
		expect(offeredSidePanelViews(store.getState())).toEqual(["workflows", "files", "chops", "changes", "bots", "containers"]);
	});

	test("a save that fails puts the saved order back and says why", async () => {
		const engine = createMockEngine();
		const store = await started({ ...engine, savePreferences: async () => ({ outcome: "failed", message: "The disk is full." }) });
		await store.arrangeSidePanel(["bots", "files", "changes", "chops", "workflows"]);
		expect(offeredSidePanelViews(store.getState())).toEqual(OFFERED);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual(["Could not save the order of the side panel's buttons. The disk is full."]);
	});
});
