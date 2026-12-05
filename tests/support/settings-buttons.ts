import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SETTINGS_SECTIONS } from "../../src/mainview/store/state";
import { THEME_STYLE_ID, type Theme, themeStyleSheet } from "../../src/shared/theme";
import { MIN_WINDOW_WIDTH } from "../../src/shared/window-frame";
import { type BrowserPage, browserPath, openSidebarPage } from "./browser";

/**
 * What the Settings button tests share (issue 310). They are split in five
 * files, each built-in theme's narrow widths and its wide widths, and the
 * rest, so no one file holds a CI shard up on its own (issues 580 and 584).
 */

export const STORE = "window.timberTestStore";
export const ENGINE = "window.timberTestEngine";
// The narrowest window and each side of the width where the sections go below their list.
export const NARROW_WIDTHS = [MIN_WINDOW_WIDTH, 560, 561];
// Each side of the width where a connection test stacks, and a wide window.
export const WIDE_WIDTHS = [720, 721, 1040];
export const WIDTHS = [...NARROW_WIDTHS, ...WIDE_WIDTHS];
export const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;

/**
 * Each button in the shown section that breaks: its label on more than one
 * line, its text past its outline, or the button past the section's edges.
 * Empty when every button fits.
 */
export const MISFITS = `(() => {
	const panel = ${PANEL};
	const inner = panel.getBoundingClientRect();
	const left = inner.left + panel.clientLeft;
	const right = left + panel.clientWidth;
	const misfits = [];
	if (panel.scrollWidth > panel.clientWidth) misfits.push("the section scrolls sideways by " + (panel.scrollWidth - panel.clientWidth) + "px");
	for (const button of panel.querySelectorAll("button")) {
		const box = button.getBoundingClientRect();
		if (box.width === 0 && box.height === 0) continue;
		const name = button.getAttribute("aria-label") ?? button.textContent;
		const range = document.createRange();
		range.selectNodeContents(button);
		const lines = new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => Math.round(rect.top)));
		if (lines.size > 1) misfits.push(name + " takes " + lines.size + " lines");
		const text = range.getBoundingClientRect();
		if (text.left < box.left - 0.5 || text.right > box.right + 0.5 || text.top < box.top - 0.5 || text.bottom > box.bottom + 0.5) misfits.push(name + " spills out of its outline");
		if (box.left < left - 0.5 || box.right > right + 0.5) misfits.push(name + " passes the section's edge");
	}
	return misfits;
})()`;

export async function show(page: BrowserPage, section: string): Promise<void> {
	// Opened afresh, so Settings reads what the test just changed.
	await page.evaluate(`${STORE}.closeDialog()`);
	await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: ${JSON.stringify(section)} })`);
	await page.until(`document.querySelector(".settings-nav-item.selected") !== null && ${PANEL} !== null && ${PANEL}.querySelector(".settings-section") !== null`, `Settings showed ${section}`);
	// The Timber sections read their settings before their buttons show.
	await page.until(`!${PANEL}.textContent.includes("Reading")`, `${section} finished reading`);
}

/**
 * Settings button tests in a real browser, on one page with this theme on
 * it, as the main process would put it on. Layout needs a real browser, so
 * this is skipped where none is installed.
 */
export function describeSettingsButtons(theme: Theme, tests: (page: () => BrowserPage) => void): void {
	describe.skipIf(browserPath === null || process.platform === "win32")(`Settings buttons in a real browser, in ${theme.name}`, () => {
		let page: BrowserPage;

		beforeAll(async () => {
			page = await openSidebarPage();
			// The test page has no saved settings, so the theme is put on it here.
			const sheet = themeStyleSheet({ mode: "fixed", theme: theme.id });
			await page.evaluate(`(() => {
				const style = document.getElementById(${JSON.stringify(THEME_STYLE_ID)}) ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: ${JSON.stringify(THEME_STYLE_ID)} }));
				style.textContent = ${JSON.stringify(sheet)};
			})()`);
		}, 60_000);

		afterAll(async () => {
			await page?.close();
		});

		tests(() => page);
	});
}

/** At each of these widths, every section's buttons fit, in the theme the page has. */
export function everySectionAt(widths: number[]): (page: () => BrowserPage) => void {
	return page => {
		for (const width of widths) {
			test(`at ${width} px wide, every section's buttons keep their labels on one line inside their outlines`, async () => {
				await page().resize(width, 800);
				const misfits: string[] = [];
				for (const section of SETTINGS_SECTIONS) {
					await show(page(), section);
					for (const misfit of await page().evaluate<string[]>(MISFITS)) misfits.push(`${section}: ${misfit}`);
				}
				expect(misfits).toEqual([]);
			}, 60_000);
		}
	};
}
