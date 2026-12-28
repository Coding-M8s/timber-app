import { describe, expect, test } from "bun:test";
import { CHOPS_LIMITS, MAX_CHOPS_WIDTH, MIN_CHOPS_WIDTH } from "../src/shared/layout";
import { SIDE_PANEL_BIG_STEP, SIDEBAR_KEY_STEP, chopsWidthAfterDrag, chopsWidthAfterKey } from "../src/mainview/shell";
import {
	MIN_WORKSPACE_WIDTH, RAIL_WIDTH, panelMenuPlace, ariaKeys, bodyArrangement, describeRailCount, moveSidePanelLabel, otherSide, panelEscape, panelGeometry,
	railBadge, railButtonId, railButtonName, railKey, railTabStop, sidePanelAction, sidePanelButtonHint,
} from "../src/mainview/side-panel-format";

/**
 * The side panel's frame (issue 757), without a window: the rail's words
 * and counts, the order of the window's parts on either side, and whether
 * the panel fits beside the workspace or lies on top.
 */

describe("the rail's buttons", () => {
	test("a count shows on the corner up to 99, then 99+, and nothing at 0", () => {
		expect(railBadge(0)).toBe("");
		expect(railBadge(7)).toBe("7");
		expect(railBadge(99)).toBe("99");
		expect(railBadge(128)).toBe("99+");
	});

	test("the accessible name has the full count, in words", () => {
		expect(railButtonName("files", 0)).toBe("Files");
		expect(railButtonName("changes", 128)).toBe("Changes, 128 review notes");
		expect(railButtonName("changes", 1)).toBe("Changes, 1 review note");
		expect(railButtonName("bots", 2)).toBe("Bots, 2 need you");
		expect(railButtonName("bots", 1)).toBe("Bots, 1 needs you");
		expect(describeRailCount("bots", 0)).toBe("");
	});

	test("the tooltip and the description say Show or Hide, and the key as set, Cmd on macOS", () => {
		expect(sidePanelAction("files", false)).toBe("Show files");
		expect(sidePanelAction("files", true)).toBe("Hide files");
		expect(sidePanelAction("chops", false)).toBe("Show chops: saved commands and agent prompts");
		expect(sidePanelButtonHint("bots", false, false, "Ctrl+Shift+B")).toBe("Show bots (Ctrl+Shift+B)");
		expect(sidePanelButtonHint("changes", true, true, "Ctrl+Shift+G")).toBe("Hide changes (Cmd+Shift+G)");
		expect(ariaKeys("Ctrl+Shift+E", false)).toBe("Control+Shift+E");
		expect(ariaKeys("Ctrl+Shift+E", true)).toBe("Meta+Shift+E");
		expect(railButtonId("chops")).toBe("side-panel-rail-chops");
	});

	test("the rail is a vertical toolbar: Up and Down wrap, Home and End jump, Shift+F10 and the menu key open its menu", () => {
		const views = ["files", "changes", "chops", "bots"] as const;
		expect(railKey("ArrowDown", false, views, "files", false)).toEqual({ kind: "move", to: "changes" });
		expect(railKey("ArrowDown", false, views, "bots", false)).toEqual({ kind: "move", to: "files" });
		expect(railKey("ArrowUp", false, views, "files", false)).toEqual({ kind: "move", to: "bots" });
		expect(railKey("End", false, views, "files", false)).toEqual({ kind: "move", to: "bots" });
		expect(railKey("Home", false, views, "chops", false)).toEqual({ kind: "move", to: "files" });
		expect(railKey("F10", true, views, "chops", false)).toEqual({ kind: "menu" });
		expect(railKey("F10", false, views, "chops", false)).toBeNull();
		expect(railKey("ContextMenu", false, views, "chops", false)).toEqual({ kind: "menu" });
		expect(railKey("Enter", false, views, "chops", false)).toBeNull();
		// Escape hides the panel only while it lies on top; beside the workspace it is left to the page.
		expect(railKey("Escape", false, views, "files", true)).toEqual({ kind: "hide" });
		expect(railKey("Escape", false, views, "files", false)).toBeNull();
	});

	test("the one Tab stop is the view that shows, else the button last moved to, else the first", () => {
		const views = ["files", "changes", "bots"] as const;
		expect(railTabStop(views, "changes", "bots")).toBe("changes");
		expect(railTabStop(views, null, "bots")).toBe("bots");
		// Chops turned off: its button is gone, so the stop goes to the first.
		expect(railTabStop(views, "chops", "chops")).toBe("files");
	});

	test("the rail's menu and the palette offer the other side", () => {
		expect(moveSidePanelLabel("right")).toBe("Move side panel to the left");
		expect(moveSidePanelLabel("left")).toBe("Move side panel to the right");
		expect(otherSide("left")).toBe("right");
	});
});

describe("the window's parts on either side", () => {
	test("panel right, sidebar left (the default): sidebar, workspace, panel; the rail is at the right edge", () => {
		expect(bodyArrangement("left", "right")).toEqual(["sidebar", "sidebar-resizer", "workspace", "panel-resizer", "panel"]);
	});

	test("panel left, sidebar right: the mirror", () => {
		expect(bodyArrangement("right", "left")).toEqual(["panel", "panel-resizer", "workspace", "sidebar-resizer", "sidebar"]);
	});

	test("both on one side: stacked, the panel by the rail at the window's edge, then the sidebar, then the workspace", () => {
		expect(bodyArrangement("left", "left")).toEqual(["panel", "panel-resizer", "sidebar", "sidebar-resizer", "workspace"]);
		expect(bodyArrangement("right", "right")).toEqual(["workspace", "sidebar-resizer", "sidebar", "panel-resizer", "panel"]);
	});
});

describe("whether the panel fits beside the workspace", () => {
	test("a wide window draws it at its saved width beside the workspace", () => {
		expect(panelGeometry(1680, 272, 320)).toEqual({ overlay: false, width: 320 });
	});

	test("never wider than a third of the window, nor than leaves the workspace 360 pixels", () => {
		expect(panelGeometry(1680, 272, MAX_CHOPS_WIDTH)).toEqual({ overlay: false, width: MAX_CHOPS_WIDTH });
		expect(panelGeometry(1200, 272, MAX_CHOPS_WIDTH)).toEqual({ overlay: false, width: 400 });
		const width = 1000;
		const geometry = panelGeometry(width, 272, MAX_CHOPS_WIDTH);
		expect(geometry.overlay).toBe(false);
		expect(width - RAIL_WIDTH - 273 - 1 - geometry.width).toBeGreaterThanOrEqual(MIN_WORKSPACE_WIDTH);
	});

	test("when 240 pixels do not fit beside a 360 pixel workspace, it lies on top at its saved width", () => {
		// 1280 pixels at 200% zoom.
		expect(panelGeometry(640, 200, 320, true)).toEqual({ overlay: true, width: 320 });
		expect(panelGeometry(900, 272, 320)).toEqual({ overlay: true, width: 320 });
		// At 300% zoom the window is a few hundred pixels: the panel leaves some of it uncovered.
		expect(panelGeometry(330, 272, 320, true)).toEqual({ overlay: true, width: 330 - RAIL_WIDTH - 56 });
	});

	test("the smallest window beside which it still fits", () => {
		const fits = RAIL_WIDTH + 273 + 1 + MIN_WORKSPACE_WIDTH + MIN_CHOPS_WIDTH;
		expect(panelGeometry(fits, 272, 320)).toEqual({ overlay: false, width: MIN_CHOPS_WIDTH });
		expect(panelGeometry(fits - 1, 272, 320).overlay).toBe(true);
	});
});

describe("the panel's resize edge", () => {
	test("the arrow pointing away from the panel's side widens it, on either side", () => {
		expect(chopsWidthAfterKey(320, "ArrowLeft", "right")).toBe(320 + SIDEBAR_KEY_STEP);
		expect(chopsWidthAfterKey(320, "ArrowRight", "right")).toBe(320 - SIDEBAR_KEY_STEP);
		expect(chopsWidthAfterKey(320, "ArrowRight", "left")).toBe(320 + SIDEBAR_KEY_STEP);
		expect(chopsWidthAfterKey(320, "ArrowLeft", "left")).toBe(320 - SIDEBAR_KEY_STEP);
	});

	test("Shift takes bigger steps, Home and End go to the limits", () => {
		expect(chopsWidthAfterKey(320, "ArrowLeft", "right", true)).toBe(320 + SIDE_PANEL_BIG_STEP);
		expect(chopsWidthAfterKey(320, "ArrowLeft", "left", true)).toBe(320 - SIDE_PANEL_BIG_STEP);
		expect(chopsWidthAfterKey(MAX_CHOPS_WIDTH - 10, "ArrowRight", "left", true)).toBe(MAX_CHOPS_WIDTH);
		expect(chopsWidthAfterKey(320, "Home", "left", true)).toBe(CHOPS_LIMITS.min);
		expect(chopsWidthAfterKey(320, "End", "left")).toBe(CHOPS_LIMITS.max);
		expect(chopsWidthAfterKey(320, "Enter", "left", true)).toBeNull();
	});

	test("a drag follows the pointer: away from the panel's side widens it", () => {
		expect(chopsWidthAfterDrag(320, -40, "right")).toBe(360);
		expect(chopsWidthAfterDrag(320, 40, "left")).toBe(360);
		expect(chopsWidthAfterDrag(320, -4000, "left")).toBe(MIN_CHOPS_WIDTH);
	});
});

describe("where a view's menu goes (issue 757)", () => {
	const window = { width: 1300, height: 400 };
	test("under its button, right-aligned to it, while it fits", () => {
		expect(panelMenuPlace({ top: 100, bottom: 124, right: 1250 }, 90, window)).toEqual({ position: "fixed", top: 128, right: 50, left: "auto" });
	});
	test("over its button when it would not fit below, and below again when it fits neither way", () => {
		expect(panelMenuPlace({ top: 340, bottom: 364, right: 1250 }, 90, window)).toEqual({ position: "fixed", bottom: 64, top: "auto", right: 50, left: "auto" });
		expect(panelMenuPlace({ top: 60, bottom: 84, right: 1250 }, 380, window)).toMatchObject({ top: 88 });
	});
	test("measured from the panel's box, which holds a fixed box as the window would", () => {
		const frame = { top: 30, bottom: 380, right: 1256 };
		expect(panelMenuPlace({ top: 100, bottom: 124, right: 1250 }, 90, window, frame)).toEqual({ position: "fixed", top: 98, right: 6, left: "auto" });
		expect(panelMenuPlace({ top: 340, bottom: 364, right: 1250 }, 90, window, frame)).toEqual({ position: "fixed", bottom: 44, top: "auto", right: 6, left: "auto" });
	});
});

test("Escape goes back from a form inside the panel, else hides a panel that lies on top", () => {
	const escape = { key: "Escape", defaultPrevented: false };
	expect(panelEscape(escape, false, true)).toBe("back");
	expect(panelEscape(escape, true, true)).toBe("back");
	expect(panelEscape(escape, true, false)).toBe("hide");
	expect(panelEscape(escape, false, false)).toBeNull();
	expect(panelEscape({ ...escape, defaultPrevented: true }, true, true)).toBeNull();
	expect(panelEscape({ ...escape, key: "a" }, true, true)).toBeNull();
});
