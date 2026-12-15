import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Rendering (issue 593): in the Renderer group, the DMA-BUF
 * renderer's choices as the radio chips other sections use, with what this
 * run uses under them, in one row of the group's panel. Save and the
 * restart offer work as before. In the Compositing group (issue 902), a
 * switch for GPU compositing, saved the same way. Layout and clicks need a
 * real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const SAVE = `[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save")`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Rendering in one group", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("shows the choices in one row of the Renderer panel, with the status under them", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "rendering" })`);
		await page.until(`${PANEL}?.querySelector('input[name="dmabuf"]') != null`, "Rendering showed");
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`)).toEqual(["Renderer", "Compositing"]);
		const layout = await page.evaluate<{ rows: number; labelGap: number; chipsInOneLine: boolean; hintBelow: boolean; hintInside: boolean }>(`(() => {
			const rows = ${PANEL}.querySelector(".settings-rows");
			const row = rows.firstElementChild;
			const chips = [...row.querySelectorAll("label.check")].map(chip => chip.getBoundingClientRect());
			const hint = row.querySelector(".field-hint").getBoundingClientRect();
			const panel = rows.getBoundingClientRect();
			return {
				rows: rows.children.length,
				labelGap: Math.round(row.querySelector(".field-label").getBoundingClientRect().top - row.getBoundingClientRect().top - row.clientTop),
				chipsInOneLine: chips.every(chip => chip.top === chips[0].top),
				hintBelow: chips.every(chip => hint.top >= chip.bottom),
				hintInside: hint.left >= panel.left && hint.right <= panel.right && hint.bottom <= panel.bottom,
			};
		})()`);
		expect(layout).toEqual({ rows: 1, labelGap: 14, chipsInOneLine: true, hintBelow: true, hintInside: true });
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Save saves the choice and offers a restart", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "rendering" })`);
		await page.until(`${PANEL}?.querySelector('input[name="dmabuf"]') != null`, "Rendering showed");
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("true");
		await page.evaluate(`${PANEL}.querySelector('input[name="dmabuf"][value="off"]').click()`);
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.dmabuf === "off"`, "the choice was saved");
		await page.until(`[...${PANEL}.querySelectorAll("button")].some(button => button.textContent === "Restart now")`, "a restart was offered");
		expect(await page.evaluate<string>(`${PANEL}.querySelector(".field-hint").textContent`)).toContain("Restart the app to use the saved choice.");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Save saves GPU compositing turned off and offers a restart (issue 902)", async () => {
		await page.reload();
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "rendering" })`);
		await page.until(`${PANEL}?.querySelector('input[name="compositing"]') != null`, "Rendering showed");
		expect(await page.evaluate<boolean>(`${PANEL}.querySelector('input[name="compositing"]').checked`)).toBe(true);
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("true");
		await page.evaluate(`${PANEL}.querySelector('input[name="compositing"]').click()`);
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.compositing === false`, "the choice was saved");
		await page.until(`[...${PANEL}.querySelectorAll("button")].some(button => button.textContent === "Restart now")`, "a restart was offered");
		const hint = await page.evaluate<string>(`document.getElementById(${PANEL}.querySelector('input[name="compositing"]').getAttribute("aria-describedby")).textContent`);
		expect(hint).toContain("Restart the app to use the saved choice.");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
