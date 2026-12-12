import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MIN_CHOPS_WIDTH } from "../src/shared/layout";
import { OVERLAY_NOTE, RAIL_WIDTH } from "../src/mainview/side-panel-format";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The side panel's rail in a real browser, over the mock engine (issue
 * 757): showing, switching, and hiding a view from it and where the
 * keyboard goes, its counts, its menu, the panel and the sidebar on either
 * side or both on one, the panel lying on top in a narrow window, and the
 * window itself never scrolling. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const TIMBER = "/work/timber";
const PANEL = `document.getElementById("chops-panel")`;
const PANEL_HIDDEN = `${PANEL} === null`;
const SHOWN = (view: string) => `document.querySelector('#chops-panel[data-view="${view}"]') !== null`;
const RAIL = (view: string) => `#side-panel-rail-${view}`;
const ACTIVE = `(() => {
	const active = document.activeElement;
	if (!active || active === document.body) return "nothing";
	return active.id || active.getAttribute("aria-label") || active.className;
})()`;
type Box = { left: number; right: number; top: number; bottom: number };
const BOX = (selector: string) => `(() => { const { left, right, top, bottom } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { left, right, top, bottom }; })()`;
const WINDOW_STILL = `document.scrollingElement.scrollHeight <= window.innerHeight && document.body.scrollHeight <= window.innerHeight`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the side panel's rail in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.resize(1400, 900);
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(RAIL("files"))}) !== null`, "the rail showed");
	}, 30_000);

	const box = (selector: string) => page.evaluate<Box>(BOX(selector));
	const sides = (sidebarSide: string, sidePanelSide: string) => page.evaluate(`${STORE}.savePreferences({ sidebarSide: ${JSON.stringify(sidebarSide)}, sidePanelSide: ${JSON.stringify(sidePanelSide)} })`);

	test("the rail lists Files, Changes, Chops, Bots, and Workflows, as a vertical toolbar of one tab stop", async () => {
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll(".side-panel-rail-button")].map(button => button.id)`)).toEqual(["files", "changes", "chops", "bots", "workflows"].map(view => `side-panel-rail-${view}`));
		expect(await page.evaluate<string | null>(`document.querySelector(".side-panel-rail").getAttribute("aria-orientation")`)).toBe("vertical");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll(".side-panel-rail-button")].map(button => button.getAttribute("tabindex"))`)).toEqual(["0", "-1", "-1", "-1", "-1"]);
		await page.evaluate(`document.querySelector(${JSON.stringify(RAIL("files"))}).focus()`);
		await page.press("ArrowDown");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-changes");
		await page.press("End");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-workflows");
		await page.press("ArrowDown");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-files");
		await page.press("ArrowUp");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-workflows");
		await page.press("Home");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-files");
		// Turning chops off takes their button away.
		await page.evaluate(`${STORE}.savePreferences({ useChops: false })`);
		await page.until(`document.querySelector(${JSON.stringify(RAIL("chops"))}) === null`, "the Chops button went");
	}, 30_000);

	test("a button shows its view, another switches to its own, and pressed again it hides the panel, the keyboard staying on the rail", async () => {
		await page.click(RAIL("files"));
		await page.until(SHOWN("files"), "the files showed");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-files");
		await page.click(RAIL("bots"));
		await page.until(SHOWN("bots"), "the bots showed");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-bots");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll(".side-panel-rail-button")].map(button => button.getAttribute("aria-pressed"))`)).toEqual(["false", "false", "false", "true", "false"]);
		expect(await page.evaluate<string | null>(`document.querySelector(${JSON.stringify(RAIL("bots"))}).getAttribute("aria-controls")`)).toBe("chops-panel");
		await page.press("Enter");
		await page.until(PANEL_HIDDEN, "the panel hid");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-bots");
	}, 30_000);

	test("Ctrl+Shift+B shows the bots and gives them the keyboard; pressed again it gives the keyboard back", async () => {
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		const before = await page.evaluate<string>(ACTIVE);
		await page.press("B", "ctrlShift");
		await page.until(SHOWN("bots"), "the bots showed");
		await page.until(`${PANEL}.contains(document.activeElement)`, "the panel took the keyboard");
		await page.press("B", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		expect(await page.evaluate<string>(ACTIVE)).toBe(before);
	}, 30_000);

	test("the counts show on the rail while the panel is hidden, 99+ past 99, with the full count in the name", async () => {
		const item = (key: number) => `{ bot: "review-watcher", key: "${key}", kind: "notify", detail: "Review #${key}", worktree: null, url: null }`;
		await page.evaluate(`${STORE}.addBotItem(${JSON.stringify(TIMBER)}, ${item(1)})`);
		await page.until(`document.querySelector("${RAIL("bots")} .side-panel-rail-badge")?.textContent === "1"`, "the rail counted the item");
		expect(await page.evaluate<boolean>(`document.querySelector("${RAIL("bots")} .side-panel-rail-badge").classList.contains("needs-you")`)).toBe(true);
		expect(await page.accessibleName(RAIL("bots"))).toBe("Bots, 1 needs you");
		await page.evaluate(`(() => { for (let key = 2; key <= 120; key += 1) ${STORE}.addBotItem(${JSON.stringify(TIMBER)}, { bot: "review-watcher", key: String(key), kind: "notify", detail: "Review", worktree: null, url: null }); })()`);
		await page.until(`document.querySelector("${RAIL("bots")} .side-panel-rail-badge")?.textContent === "99+"`, "the count capped at 99+");
		expect(await page.accessibleName(RAIL("bots"))).toBe("Bots, 120 need you");
		expect(await page.evaluate<boolean>(PANEL_HIDDEN)).toBe(true);
		// The tooltip has the full count, and opens toward the inside of the window on either side.
		for (const side of ["right", "left"] as const) {
			await sides("left", side);
			await page.until(`document.querySelector(".side-panel-rail.at-${side}") !== null`, `the rail went ${side}`);
			await page.hover(RAIL("bots"));
			await page.until(`document.querySelector('.side-panel-rail [role="tooltip"]') !== null`, "the tooltip showed");
			expect(await page.evaluate<string>(`document.querySelector('.side-panel-rail [role="tooltip"]').textContent`)).toContain("120 need you");
			const tip = await box('.side-panel-rail [role="tooltip"]');
			const rail = await box(".side-panel-rail");
			expect(tip.left).toBeGreaterThanOrEqual(0);
			expect(tip.right).toBeLessThanOrEqual(await page.evaluate<number>("innerWidth"));
			expect(side === "right" ? tip.right <= rail.left : tip.left >= rail.right).toBe(true);
			await page.pointAt({ x: 700, y: 450 });
		}
	}, 30_000);

	test("the rail's menu moves the panel to the other side, by Shift+F10", async () => {
		await page.evaluate(`document.querySelector(${JSON.stringify(RAIL("files"))}).focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector('.side-panel-rail [role="menu"]') !== null`, "the menu opened");
		expect(await page.evaluate<string>(`document.activeElement.textContent`)).toBe("Move side panel to the left");
		await page.press("Enter");
		await page.until(`${STORE}.getState().preferences.sidePanelSide === "left"`, "the panel moved left");
		await page.until(`document.querySelector(".side-panel-rail").getBoundingClientRect().left === 0`, "the rail went to the left edge");
	}, 30_000);

	for (const [sidebarSide, sidePanelSide, order] of [
		["left", "right", ["sidebar", "workspace", "panel", "rail"]],
		["right", "left", ["rail", "panel", "workspace", "sidebar"]],
		["left", "left", ["rail", "panel", "sidebar", "workspace"]],
		["right", "right", ["workspace", "sidebar", "panel", "rail"]],
	] as const) {
		test(`sidebar ${sidebarSide} and panel ${sidePanelSide}: ${order.join(", ")}, each resize edge on its panel's inner side`, async () => {
			await sides(sidebarSide, sidePanelSide);
			await page.click(RAIL("files"));
			await page.until(SHOWN("files"), "the files showed");
			const parts = { rail: ".side-panel-rail", panel: "#chops-panel", sidebar: ".sidebar", workspace: ".workspace" };
			const lefts = await Promise.all(order.map(part => box(parts[part]).then(drawn => drawn.left)));
			expect([...lefts].sort((a, b) => a - b)).toEqual(lefts);
			const rail = await box(parts.rail);
			expect(rail.right - rail.left).toBe(RAIL_WIDTH);
			expect(sidePanelSide === "left" ? rail.left : await page.evaluate<number>("innerWidth") - rail.right).toBe(0);
			// The panel's resizer touches its inner side, toward the workspace.
			const panel = await box(parts.panel);
			const resizer = await box(".chops-resizer");
			expect(sidePanelSide === "left" ? resizer.left >= panel.right - 1 : resizer.right <= panel.left + 1).toBe(true);
			// The arrow pointing away from the panel's side widens it.
			const width = await page.evaluate<number>(`${STORE}.getState().layout.chopsWidth`);
			await page.evaluate(`document.querySelector(".chops-resizer").focus()`);
			await page.press(sidePanelSide === "left" ? "ArrowRight" : "ArrowLeft");
			expect(await page.evaluate<number>(`${STORE}.getState().layout.chopsWidth`)).toBeGreaterThan(width);
		}, 30_000);
	}

	for (const sidePanelSide of ["left", "right"] as const) {
		test(`at a ${MIN_CHOPS_WIDTH} pixel panel on the ${sidePanelSide}, nothing in the header, the toolbar, or the rail overlaps`, async () => {
			await sides("left", sidePanelSide);
			await page.evaluate(`${STORE}.resizeChopsPanel(${MIN_CHOPS_WIDTH})`);
			for (const view of ["files", "changes", "chops", "bots", "workflows"]) {
				await page.click(RAIL(view));
				await page.until(SHOWN(view), `the ${view} showed`);
				expect((await box("#chops-panel")).right - (await box("#chops-panel")).left).toBe(MIN_CHOPS_WIDTH);
				const overlaps = await page.evaluate<string[]>(`(() => {
					const found = [];
					for (const row of document.querySelectorAll("#chops-panel .side-panel-head, #chops-panel .side-panel-toolbar, #chops-panel .side-panel-toolbar > *, .side-panel-rail")) {
						const outer = row.getBoundingClientRect();
						// A filter's search icon and clear button sit inside its box on purpose.
						const children = [...row.children].filter(child => getComputedStyle(child).display !== "none" && getComputedStyle(child).position !== "absolute" && !child.classList.contains("visually-hidden")).map(child => [child, child.getBoundingClientRect()]).filter(([, box]) => box.width > 0);
						for (const [child, box] of children) if (box.left < outer.left - 0.5 || box.right > outer.right + 0.5) found.push("outside: " + (child.className || child.tagName));
						for (const [index, [one, a]] of children.entries()) for (const [other, b] of children.slice(index + 1)) {
							if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) found.push((one.className || one.tagName) + " over " + (other.className || other.tagName));
						}
					}
					return found;
				})()`);
				expect(overlaps).toEqual([]);
			}
		}, 30_000);
	}

	test("in a narrow window the panel lies on top next to the rail and says so; Escape, a press outside, and Close hide it", async () => {
		await page.resize(800, 700);
		await page.click(RAIL("files"));
		await page.until(SHOWN("files"), "the files showed");
		expect(await page.evaluate<boolean>(`${PANEL}.classList.contains("overlay")`)).toBe(true);
		expect(await page.evaluate<string>(`${PANEL}.querySelector(".side-panel-overlay-note").textContent`)).toBe(OVERLAY_NOTE);
		const panel = await box("#chops-panel");
		const rail = await box(".side-panel-rail");
		expect(panel.right).toBe(rail.left);
		// A rail click leaves the keyboard on the rail, and Escape there hides the panel on top too.
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-files");
		await page.press("Escape");
		await page.until(PANEL_HIDDEN, "Escape on the rail hid it");
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-rail-files");
		await page.click(RAIL("files"));
		await page.until(SHOWN("files"), "the files showed again");
		// The workspace keeps its width under it.
		expect(await page.evaluate<number>(`document.querySelector(".workspace").getBoundingClientRect().width`)).toBeGreaterThanOrEqual(360);
		await page.evaluate(`${PANEL}.focus()`);
		await page.press("Escape");
		await page.until(PANEL_HIDDEN, "Escape hid it");
		await page.click(RAIL("changes"));
		await page.until(SHOWN("changes"), "the changes showed");
		await page.clickAt({ x: 200, y: 400 });
		await page.until(PANEL_HIDDEN, "a press outside hid it");
		await page.click(RAIL("bots"));
		await page.until(SHOWN("bots"), "the bots showed");
		await page.click(".chops-panel-close");
		await page.until(PANEL_HIDDEN, "Close hid it");
		expect(await page.evaluate<boolean>(WINDOW_STILL)).toBe(true);
	}, 30_000);

	test("Escape in a chop's menu on top closes only the menu", async () => {
		await page.evaluate(`${STORE}.savePreferences({ chops: [{ name: "Hello", kind: "command", text: "pwd", description: "", agent: null, repository: null, sound: null }] })`);
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
		await page.resize(800, 700);
		await page.click(RAIL("chops"));
		await page.until(`document.querySelector('[data-chop-actions="Hello"]') !== null`, "Hello was listed");
		await page.click('[data-chop-actions="Hello"]');
		await page.until(`document.querySelector('#chops-panel [role="menu"]') !== null`, "the chop's menu opened");
		await page.press("Escape");
		await page.until(`document.querySelector('#chops-panel [role="menu"]') === null`, "the menu closed");
		expect(await page.evaluate<boolean>(SHOWN("chops"))).toBe(true);
	}, 30_000);

	test("at 300% zoom, a 1280 by 900 window is 427 by 300 pixels: the panel lies on top, inside the window, and Escape hides it", async () => {
		await page.resize(427, 300);
		await page.click(RAIL("chops"));
		await page.until(SHOWN("chops"), "the chops showed");
		const panel = await box("#chops-panel");
		expect(panel.left).toBeGreaterThan(0);
		expect(panel.right).toBeLessThanOrEqual(427 - RAIL_WIDTH);
		expect(await page.evaluate<boolean>(WINDOW_STILL)).toBe(true);
		await page.evaluate(`${PANEL}.focus()`);
		await page.press("Escape");
		await page.until(PANEL_HIDDEN, "Escape hid it");
	}, 30_000);

	test("with a long list the panel's body scrolls and the window stays its height", async () => {
		const chops = Array.from({ length: 60 }, (_, index) => ({ name: `Chop ${index}`, kind: "command", text: "pwd", description: "", agent: null, repository: null, sound: null }));
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify(chops)} })`);
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
		await page.resize(1400, 600);
		await page.click(RAIL("chops"));
		await page.until(`document.querySelectorAll("#chops-panel .chops-panel-item").length >= 60`, "the chops were listed");
		expect(await page.evaluate<boolean>(`(() => { const body = document.querySelector("#chops-panel .side-panel-body"); return body.scrollHeight > body.clientHeight; })()`)).toBe(true);
		expect(await page.evaluate<boolean>(WINDOW_STILL)).toBe(true);
		expect(await page.evaluate<string>(`getComputedStyle(document.querySelector("#chops-panel .side-panel-body")).position`)).toBe("relative");
	}, 30_000);
});
