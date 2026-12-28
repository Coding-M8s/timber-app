import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * An arena header's color (issue 891) in a real browser, over the mock
 * engine: More, a right-click, and Shift+F10 open its menu, Color holds the
 * same entries as a repository header's, a pick tints the header with the
 * bar a colored repository header has, Custom... opens the color dialog, and
 * a click still shows the dashboard. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const REPOSITORY = "/work/timber";
const HEAD = ".arena-head-row";
const MENU = '.worktree-menu[role="menu"]';
const HEADER_DIALOG = "dialog.header-color-dialog[open]";
const entry = (label: string) => `[...document.querySelectorAll(".worktree-menu-item")].find(item => item.querySelector(".session-menu-label")?.textContent === ${JSON.stringify(label)})`;
const labels = (selector: string) => `[...document.querySelectorAll("${selector} .worktree-menu-item .session-menu-label")].map(label => label.textContent)`;

describe.skipIf(browserPath === null || process.platform === "win32")("an arena header's color in a real browser", () => {
	let page: BrowserPage;

	const at = async (label: string) => page.evaluate<{ x: number; y: number }>(`(() => { const box = ${entry(label)}.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
	const closeMenu = async () => {
		await page.press("Escape");
		await page.until(`document.querySelector(".worktree-menu") === null`, "the menu closed");
	};

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 700);
		await page.evaluate(`${STORE}.newArena({ repository: ${JSON.stringify(REPOSITORY)}, name: "demo", task: "make login faster", base: null, groups: [
			{ kind: "tool", tool: "codex", model: null, effort: null, runs: 2 },
		] })`);
		await page.until(`document.querySelector("${HEAD} .arena-more") !== null`, "the arena's header with More");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("More opens a menu with Color, whose entries are a repository header's", async () => {
		await page.click(`${HEAD} .arena-more`);
		await page.until(`document.querySelector('${MENU}') !== null`, "the arena's menu opened");
		expect(await page.evaluate<string[]>(labels(".worktree-menu:not(.worktree-submenu)"))).toEqual(["Color"]);
		expect(await page.evaluate<string>(`document.querySelector('${MENU}').getAttribute("aria-label")`)).toBe("Actions for Arena demo");
		await page.clickAt(await at("Color"));
		await page.until(`${entry("No color")} !== undefined`, "the Color menu opened");
		expect(await page.evaluate<string[]>(labels(".worktree-submenu"))).toEqual(["Color 1", "Color 2", "Color 3", "Color 4", "Color 5", "Custom...", "No color"]);
		await page.clickAt(await at("Color 3"));
		await page.until(`document.querySelector("${HEAD}.colored")?.style.getPropertyValue("--tag") === "var(--tag-3)"`, "the header was tinted");
		expect(await page.evaluate<number>(`${STORE}.getState().sidebarTags.arenas[${JSON.stringify(REPOSITORY)}].demo`)).toBe(3);
	}, 60_000);

	test("a colored header draws the tint and the bar of a colored repository header, and a click still shows the dashboard, selected", async () => {
		const look = await page.evaluate<{ fill: string; bar: string; barWidth: string; content: string }>(`(() => {
			const head = document.querySelector("${HEAD}.colored");
			const bar = getComputedStyle(head, "::before");
			return { fill: getComputedStyle(head).backgroundColor, bar: bar.backgroundColor, barWidth: bar.width, content: bar.content };
		})()`);
		expect(look.fill).not.toBe("rgba(0, 0, 0, 0)");
		expect(look.content).toBe('""');
		expect(look.barWidth).toBe("3px");
		// Left edge only (issue 1414) keeps the bar and takes the tint away, and Full color brings it back.
		const fill = `getComputedStyle(document.querySelector("${HEAD}.colored")).backgroundColor`;
		await page.evaluate(`${STORE}.savePreferences({ worktreeColors: "edge" }).then(() => true)`);
		await page.until(`${fill} === "rgba(0, 0, 0, 0)"`, "the tint went");
		expect(await page.evaluate<string>(`getComputedStyle(document.querySelector("${HEAD}.colored"), "::before").width`)).toBe("3px");
		await page.evaluate(`${STORE}.savePreferences({ worktreeColors: "full" }).then(() => true)`);
		await page.until(`${fill} === ${JSON.stringify(look.fill)}`, "the tint came back");
		await page.click(`${HEAD} .arena-head`);
		await page.until(`document.querySelector(".arena-dashboard") !== null`, "the dashboard");
		expect(await page.evaluate<string | null>(`document.querySelector("${HEAD} .arena-head").getAttribute("aria-current")`)).toBe("true");
		expect(await page.evaluate<boolean>(`document.querySelector("${HEAD}").classList.contains("colored")`)).toBe(true);
	}, 60_000);

	test("a right-click opens the same menu, and No color takes the tint away", async () => {
		const box = await page.middle(`${HEAD} .arena-head`);
		await page.evaluate(`document.querySelector("${HEAD} .arena-head").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: ${box.x}, clientY: ${box.y} }))`);
		await page.until(`document.querySelector('${MENU}') !== null`, "the arena's menu opened");
		await page.clickAt(await at("Color"));
		await page.until(`${entry("No color")} !== undefined`, "the Color menu opened");
		expect(await page.evaluate<string | null>(`${entry("Color 3")}.getAttribute("aria-checked")`)).toBe("true");
		await page.clickAt(await at("No color"));
		await page.until(`document.querySelector("${HEAD}.colored") === null && document.querySelector(".worktree-menu") === null`, "the tint went");
	}, 60_000);

	test("Shift+F10 on the header opens its menu, and Escape gives the keyboard back to the header", async () => {
		await page.evaluate(`document.querySelector("${HEAD} .arena-head").focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector('${MENU}') !== null`, "the arena's menu opened");
		await closeMenu();
		await page.until(`document.activeElement === document.querySelector("${HEAD} .arena-head")`, "the header has the keyboard again");
	}, 60_000);

	test("Custom... opens the color dialog for the arena, and the color picked shows and is saved", async () => {
		await page.click(`${HEAD} .arena-more`);
		await page.until(`document.querySelector('${MENU}') !== null`, "the arena's menu opened");
		await page.clickAt(await at("Color"));
		await page.until(`${entry("Custom...")} !== undefined`, "the Color menu opened");
		await page.clickAt(await at("Custom..."));
		await page.until(`document.querySelector("${HEADER_DIALOG} .color-picker-square") !== null`, "the color dialog opened with the picker");
		expect(await page.evaluate<string>(`JSON.stringify(${STORE}.getState().dialog)`)).toBe(JSON.stringify({ kind: "header-color", target: { kind: "arena", repository: REPOSITORY, name: "demo" } }));
		expect(await page.evaluate<string>(`document.querySelector("${HEADER_DIALOG}").textContent`)).toContain("Arena demo");
		await page.click(`${HEADER_DIALOG} .color-picker-hex input`);
		await page.evaluate(`document.querySelector("${HEADER_DIALOG} .color-picker-hex input").select()`);
		await page.type("#3366ff");
		await page.click(`${HEADER_DIALOG} button[type=submit]`);
		await page.until(`document.querySelector(${JSON.stringify(HEADER_DIALOG)}) === null`, "Save closed the dialog");
		expect(await page.evaluate<string>(`${STORE}.getState().sidebarTags.arenas[${JSON.stringify(REPOSITORY)}].demo`)).toBe("#3366ff");
		await page.until(`document.querySelector("${HEAD}.colored")?.style.getPropertyValue("--tag") === "#3366ff"`, "the header was drawn in the color");
	}, 60_000);
});
