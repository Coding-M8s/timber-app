import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, About in its groups (issue 601): the shared header with no
 * Save, then Version, Updates, Saved keys, Licenses as a card each, and
 * Uninstall as a danger zone, its panel edged in the error color. The Uninstall panel is
 * one row before and while it asks, and Cancel gives the focus back to
 * Uninstall Timber. Layout needs a real browser, so this is skipped where
 * none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const UNINSTALL_ROWS = `${PANEL}.querySelector(".settings-group.danger-zone > .settings-rows")`;
const button = (text: string) => `[...${PANEL}.querySelectorAll("button")].find(button => button.textContent.trim() === ${JSON.stringify(text)})`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, About in its groups", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const open = async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "about" })`);
		await page.until(`${button("Uninstall Timber")} != null`, "About showed with Uninstall Timber");
	};

	test("opens with the shared header and no Save, then the groups top to bottom, in a wide window and a narrow one", async () => {
		await open();
		const layout = `(() => {
			const titles = [...${PANEL}.querySelectorAll(".settings-group-title")];
			const tops = titles.map(title => title.getBoundingClientRect().top);
			const panel = ${PANEL}.getBoundingClientRect();
			return {
				head: ${PANEL}.querySelector(".settings-section-head .settings-section-text")?.textContent ?? null,
				titles: titles.map(title => title.textContent),
				topToBottom: tops.every((top, index) => index === 0 || top > tops[index - 1]),
				save: ${button("Save")} != null,
				cards: ${PANEL}.querySelectorAll('ul.settings-cards[aria-label="Licenses"] > li.settings-card').length,
				overflow: [...${PANEL}.querySelectorAll(".settings-group, .settings-card, .button")].filter(element => element.getBoundingClientRect().right > panel.right + 0.5).length,
			};
		})()`;
		const expected = {
			head: "The app's version, the Timber in use, updates, where the app keeps its keys, the licenses of what the app bundles, and uninstalling. Nothing here is saved.",
			titles: ["Version", "Updates", "Saved keys", "Licenses", "Uninstall"],
			topToBottom: true,
			save: false,
			cards: 7,
			overflow: 0,
		};
		expect(await page.evaluate<Record<string, unknown>>(layout)).toEqual(expected);
		// Saved keys asks where the keys are once the section shows.
		await page.until(`${PANEL}.textContent.includes("In the system keyring.")`, "Saved keys said where the keys are");
		await page.resize(360, 800);
		expect(await page.evaluate<Record<string, unknown>>(layout)).toEqual(expected);
		await page.resize(1280, 800);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("edges the Uninstall panel in the error color, and Updates' in the usual one", async () => {
		await open();
		const colors = await page.evaluate<{ uninstall: string; error: string; updates: string }>(`(() => {
			const probe = document.createElement("span");
			probe.style.color = "var(--error)";
			${PANEL}.append(probe);
			const error = getComputedStyle(probe).color;
			probe.remove();
			const updates = [...${PANEL}.querySelectorAll(".settings-group")].find(group => group.querySelector(".settings-group-title").textContent === "Updates").querySelector(".settings-rows");
			return { uninstall: getComputedStyle(${UNINSTALL_ROWS}).borderTopColor, error, updates: getComputedStyle(updates).borderTopColor };
		})()`);
		expect(colors.uninstall).toBe(colors.error);
		expect(colors.updates).not.toBe(colors.error);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("asks before uninstalling in one row of its panel, with focus on Cancel, and Cancel gives the focus back", async () => {
		await open();
		expect(await page.evaluate<number>(`${UNINSTALL_ROWS}.children.length`)).toBe(1);
		await page.evaluate(`${button("Uninstall Timber")}.click()`);
		await page.until(`${button("Uninstall and quit")} != null`, "the uninstall question showed");
		const asking = await page.evaluate<{ rows: number; focus: string | undefined; end: boolean }>(`(() => {
			const row = ${button("Cancel")}.parentElement;
			return {
				rows: ${UNINSTALL_ROWS}.children.length,
				focus: document.activeElement?.textContent,
				end: row.matches(".button-row.end") && Math.abs(${button("Uninstall and quit")}.getBoundingClientRect().right - row.getBoundingClientRect().right) < 1,
			};
		})()`);
		expect(asking).toEqual({ rows: 1, focus: "Cancel", end: true });
		await page.evaluate(`${button("Cancel")}.click()`);
		await page.until(`document.activeElement?.textContent === "Uninstall Timber"`, "the focus went back to Uninstall Timber");
		expect(await page.evaluate<number>(`${UNINSTALL_ROWS}.children.length`)).toBe(1);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
