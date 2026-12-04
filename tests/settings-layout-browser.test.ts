import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Layout in its three groups (issue 589): Window, Plan limits, and
 * Files. Tab reaches the fields in the order they are drawn, and Save keeps
 * a zoom the zoom keys saved after another field was changed, as each field
 * followed what is saved until it was changed before. Focus and clicks need
 * a real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const SAVE = `[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save")`;
/** What has the keyboard, in words: a radio's group and value, else the field's label, else its text. */
const FOCUSED = `(() => {
	const element = document.activeElement;
	if (element instanceof HTMLInputElement && element.type === "radio") return element.name + ":" + element.value;
	if (element instanceof HTMLInputElement && element.type === "checkbox") return element.closest("label").querySelector(".check-text").firstChild.textContent;
	if (element instanceof HTMLSelectElement) return element.labels[0].textContent;
	return element.textContent;
})()`;

/** Choose `value` in Layout's Zoom list, as a person picking it does. */
function pickZoom(page: BrowserPage, value: string): Promise<unknown> {
	return page.evaluate(`(() => {
		const select = ${PANEL}.querySelector("select");
		Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, ${JSON.stringify(value)});
		select.dispatchEvent(new Event("change", { bubbles: true }));
	})()`);
}

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Layout in groups", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("shows Window, Plan limits, and Files in order, and Tab follows them to Save", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="sidebar-side"]') != null`, "Layout showed");
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`)).toEqual(["Window", "Plan limits", "Files"]);
		// Each group is drawn below the one before it.
		expect(await page.evaluate<boolean>(`[...${PANEL}.querySelectorAll(".settings-group")].map(group => group.getBoundingClientRect().top).every((top, index, tops) => index === 0 || top > tops[index - 1])`)).toBe(true);
		await page.evaluate(`${PANEL}.querySelector('input[name="sidebar-side"]:checked').focus()`);
		const order = [await page.evaluate<string>(FOCUSED)];
		for (let step = 0; step < 4; step += 1) {
			await page.press("Tab");
			order.push(await page.evaluate<string>(FOCUSED));
		}
		expect(order).toEqual(["sidebar-side:left", "Zoom", "plan-limits-place:title-bar", "Show ignored files", "Save"]);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Save keeps a zoom the zoom keys saved after the side was changed", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="sidebar-side"]') != null`, "Layout showed");
		expect(await page.evaluate<number>(`${STORE}.getState().preferences.zoom`)).toBe(1);
		await page.evaluate(`${PANEL}.querySelector('input[name="sidebar-side"][value="right"]').click()`);
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
		await page.evaluate(`${STORE}.changeZoom("in")`);
		await page.until(`${STORE}.getState().preferences.zoom === 1.1`, "the zoom key saved the zoom");
		await page.until(`${PANEL}.querySelector("select").value === "1.1"`, "Layout shows the new zoom");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.sidebarSide === "right"`, "the side was saved");
		expect(await page.evaluate<number>(`${STORE}.getState().preferences.zoom`)).toBe(1.1);
		await page.until(`${PANEL}.textContent.includes("Saved")`, "Layout said Saved");
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("true");
		await page.evaluate(`${STORE}.savePreferences({ sidebarSide: "left", zoom: 1 })`);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("a zoom chosen and put back follows a zoom the keys save, and Save stays unavailable", async () => {
		const SELECT = `${PANEL}.querySelector("select")`;
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${SELECT} != null`, "Layout showed");
		await pickZoom(page, "1.25");
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
		await pickZoom(page, "1");
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "true"`, "Save was put away");
		await page.evaluate(`${STORE}.changeZoom("in")`);
		await page.until(`${STORE}.getState().preferences.zoom === 1.1`, "the zoom key saved the zoom");
		await page.until(`${SELECT}.value === "1.1"`, "Layout follows the saved zoom");
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("true");
		await page.evaluate(`${STORE}.savePreferences({ zoom: 1 })`);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Save saves every choice of the three groups at once", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		await page.until(`${PANEL}?.querySelector('input[name="sidebar-side"]') != null`, "Layout showed");
		await page.evaluate(`${PANEL}.querySelector('input[name="sidebar-side"][value="right"]').click()`);
		await pickZoom(page, "1.5");
		await page.evaluate(`${PANEL}.querySelector('input[name="plan-limits-place"][value="sidebar"]').click()`);
		await page.evaluate(`${PANEL}.querySelector('input[type="checkbox"]').click()`);
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${PANEL}.textContent.includes("Saved")`, "Layout said Saved");
		const saved = await page.evaluate<Record<string, unknown>>(`(({ sidebarSide, zoom, planLimitsPlace, showIgnoredFiles }) => ({ sidebarSide, zoom, planLimitsPlace, showIgnoredFiles }))(${STORE}.getState().preferences)`);
		expect(saved).toEqual({ sidebarSide: "right", zoom: 1.5, planLimitsPlace: "sidebar", showIgnoredFiles: false });
		await page.evaluate(`${STORE}.savePreferences({ sidebarSide: "left", zoom: 1, planLimitsPlace: "title-bar", showIgnoredFiles: true })`);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
