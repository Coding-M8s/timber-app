import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Terminal in its groups (issue 592): Appearance, Copy and paste (issue 901), Find (issue 1126), Emoji (issue 1124), New sessions,
 * and When Timber quits (issue 171). A size that cannot be read is told under Text size, between it
 * and Cursor, and each row after the first has its hairline along its top,
 * Cursor's included, with its label as far below it as the others'.
 * Layout and drawn borders need a real browser, so this is skipped where
 * none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const SIZE = `${PANEL}.querySelector('input[inputmode="numeric"]')`;
const SAVE = `[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save")`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Terminal in groups", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("shows Appearance, then Copy and paste, then Find, then Emoji, then New sessions, then When Timber quits, then Recordings, with a hairline above every row after the first", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "terminal" })`);
		await page.until(`${PANEL}?.querySelector('input[name="terminal-cursor"]') != null`, "Terminal showed");
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`)).toEqual(["Appearance", "Copy and paste", "Find", "Emoji", "New sessions", "When Timber quits", "Recordings"]);
		expect(await page.evaluate<boolean>(`[...${PANEL}.querySelectorAll(".settings-group")].map(group => group.getBoundingClientRect().top).every((top, index, tops) => index === 0 || top > tops[index - 1])`)).toBe(true);
		// Font, Text size, then Cursor: the two after Font each have a line along their top edge,
		// and each row's label sits the same distance below it.
		const rows = await page.evaluate<{ border: string; labelGap: number }[]>(`[...${PANEL}.querySelector(".settings-rows").children].map(row => ({
			border: getComputedStyle(row).borderTopWidth,
			labelGap: Math.round(row.querySelector(".field-label").getBoundingClientRect().top - row.getBoundingClientRect().top - row.clientTop),
		}))`);
		expect(rows.map(row => row.border)).toEqual(["0px", "1px", "1px"]);
		expect(rows.map(row => row.labelGap)).toEqual([14, 14, 14]);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("tells a size that cannot be read under Text size, above Cursor, and holds Save", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "terminal" })`);
		await page.until(`${SIZE} != null`, "Terminal showed");
		await page.evaluate(`(() => {
			const input = ${SIZE};
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "big");
			input.dispatchEvent(new Event("input", { bubbles: true }));
		})()`);
		const ERROR = `${PANEL}.querySelector('[role="alert"]')`;
		await page.until(`${ERROR}?.textContent === "The text size is a number from 10 to 24."`, "the size's problem showed");
		const place = await page.evaluate<{ described: boolean; below: boolean; above: boolean }>(`(() => {
			const input = ${SIZE};
			const error = ${ERROR};
			const cursor = ${PANEL}.querySelector('input[name="terminal-cursor"]').closest("fieldset");
			return {
				described: input.getAttribute("aria-describedby") === error.id,
				below: error.getBoundingClientRect().top >= input.getBoundingClientRect().bottom,
				above: error.getBoundingClientRect().bottom <= cursor.getBoundingClientRect().top,
			};
		})()`);
		expect(place).toEqual({ described: true, below: true, above: true });
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("true");
		await page.evaluate(`(() => {
			const input = ${SIZE};
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "13");
			input.dispatchEvent(new Event("input", { bubbles: true }));
		})()`);
		await page.until(`${ERROR} == null`, "the problem went away");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
