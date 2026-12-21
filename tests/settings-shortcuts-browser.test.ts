import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Shortcuts in its groups (issue 596): General, Panels, Terminal, Sidebar, New,
 * Chops, and Fixed keys, top to bottom, with the terminal note said once,
 * and a field that keeps its place when Reset shows beside it. Layout needs
 * a real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const FIELD = `${PANEL}.querySelector('.shortcut-field[data-shortcut="palette"]')`;
const RESET = `${FIELD}.querySelector("button")`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Shortcuts in groups", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("shows General, Panels, Terminal, Sidebar, New, Chops, then Fixed keys, top to bottom, and the terminal note once", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "shortcuts" })`);
		await page.until(`${FIELD} != null`, "Shortcuts showed");
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`)).toEqual(["General", "Panels", "Terminal", "Sidebar", "New", "Chops", "Fixed keys"]);
		expect(await page.evaluate<boolean>(`[...${PANEL}.querySelectorAll(".settings-group")].map(group => group.getBoundingClientRect().top).every((top, index, tops) => index === 0 || top > tops[index - 1])`)).toBe(true);
		expect(await page.evaluate<number>(`${PANEL}.textContent.split("in a terminal too").length - 1`)).toBe(1);
		expect(await page.evaluate<number>(`${PANEL}.querySelectorAll(".timber-block-title").length`)).toBe(0);
		// Each shortcut is a row of its group's panel.
		expect(await page.evaluate<boolean>(`[...${PANEL}.querySelectorAll(".shortcut-field")].every(field => field.parentElement.matches(".settings-rows"))`)).toBe(true);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("a field keeps its width and its row its size when Reset shows, in a wide window and a narrow one, and Reset puts the key back", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "shortcuts" })`);
		await page.until(`${FIELD} != null`, "Shortcuts showed");
		const measure = `(() => {
			const input = ${FIELD}.querySelector("input").getBoundingClientRect();
			const row = ${FIELD}.getBoundingClientRect();
			return { input: [input.left, input.width], row: [row.width, row.height] };
		})()`;
		const before = await page.evaluate<{ input: number[]; row: number[] }>(measure);
		expect(await page.evaluate<boolean>(`${RESET} == null`)).toBe(true);
		await page.evaluate(`${FIELD}.querySelector("input").focus()`);
		await page.press("Y", "ctrlShift");
		await page.until(`${RESET}?.textContent === "Reset"`, "Reset showed");
		expect(await page.evaluate<{ input: number[]; row: number[] }>(measure)).toEqual(before);
		// Reset lines up with the field, top and bottom.
		expect(await page.evaluate<number[]>(`(() => {
			const input = ${FIELD}.querySelector("input").getBoundingClientRect();
			const reset = ${RESET}.getBoundingClientRect();
			return [reset.top - input.top, reset.height - input.height];
		})()`)).toEqual([0, 0]);
		// In a narrow window too, the field keeps its width and Reset fits beside it.
		await page.resize(360, 800);
		const narrowWith = await page.evaluate<{ input: number[]; row: number[] }>(measure);
		expect(await page.evaluate<boolean>(`${RESET}.getBoundingClientRect().right <= ${FIELD}.getBoundingClientRect().right`)).toBe(true);
		await page.evaluate(`${RESET}.click()`);
		await page.until(`${RESET} == null && ${FIELD}.querySelector("input").value === "Ctrl+Shift+P"`, "Reset put the default back");
		expect(await page.evaluate<{ input: number[]; row: number[] }>(measure)).toEqual(narrowWith);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
