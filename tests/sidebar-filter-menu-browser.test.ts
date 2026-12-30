import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The Filters menu with as many tags as there can be (issue 1636), in a real
 * browser over the mock engine: it keeps inside a short window and scrolls
 * its own entries, by the wheel and the keyboard, without putting itself
 * away, and the page never scrolls. A row's menu, which shares the look, lets
 * its Tag menu go as it scrolls, and is still put away by a scroll of the
 * list that holds it. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const MENU = `document.querySelector("[role=menu]")`;
const WIDTH = 900;
const HEIGHT = 420;
/** Twenty tags with the two the app comes with: the most there can be. */
const TAGS = Array.from({ length: 18 }, (_, at) => ({ id: `tag-${at + 1}`, name: `Tag ${at + 1}`, color: (at % 5) + 1 }));
/** Whether the menu's last entry, Clear filters, is in sight inside the menu. */
const CLEAR_IN_SIGHT = `(() => {
	const menu = ${MENU};
	const last = [...menu.querySelectorAll("[role^=menuitem]")].at(-1).getBoundingClientRect();
	const box = menu.getBoundingClientRect();
	return last.top >= box.top && last.bottom <= box.bottom;
})()`;
const FRAMES = `new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`;
const PAGE_KEPT = `document.scrollingElement.scrollTop === 0 && document.scrollingElement.scrollHeight <= window.innerHeight`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the Filters menu in a short window", () => {
	let page: BrowserPage;

	const open = async () => {
		await page.click(".sidebar-filters");
		await page.until(`${MENU}?.contains(document.activeElement) === true`, "the menu opened and had the keyboard");
	};

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.evaluate(`${STORE}.savePreferences({ tags: [...${STORE}.getState().preferences.tags, ...${JSON.stringify(TAGS)}] })`);
		await page.resize(WIDTH, HEIGHT);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("keeps inside the window, and the wheel and End reach Clear filters with the menu still open", async () => {
		await open();
		expect(await page.evaluate<boolean>(`${MENU}.getBoundingClientRect().bottom <= window.innerHeight && ${MENU}.getBoundingClientRect().top >= 0`)).toBe(true);
		expect(await page.evaluate<boolean>(CLEAR_IN_SIGHT)).toBe(false);
		await page.wheelAt(await page.middle("[role=menu]"), 2000);
		await page.until(CLEAR_IN_SIGHT, "the wheel reached Clear filters");
		await page.evaluate(FRAMES);
		expect(await page.evaluate<boolean>(PAGE_KEPT)).toBe(true);
		// The keyboard is still on the first entry, so End comes first, and Home shows the top again.
		await page.press("End");
		await page.press("Home");
		await page.until(`${MENU}.scrollTop < 8`, "Home went back to the top");
		await page.press("End");
		await page.until(CLEAR_IN_SIGHT, "End reached Clear filters");
		await page.press("Escape");
		await page.until(`${MENU} === null`, "the menu closed");
	}, 30_000);

	test("a row's menu that scrolls lets its Tag menu go, and the keyboard stays with the menu", async () => {
		const inSubmenu = `document.querySelector(".worktree-submenu")?.contains(document.activeElement) === true`;
		// The pointer is taken off the menu: an entry scrolled under it would open or close the Tag menu by itself.
		await page.pointAt({ x: WIDTH - 5, y: 5 });
		await page.resize(WIDTH, 260);
		await page.evaluate(`document.querySelector(".row-item .row").focus()`);
		// Focus may scroll the list, whose event, which comes with the next frame, is handled before the menu opens.
		await page.evaluate(FRAMES);
		await page.press("F10", "shift");
		await page.until(`${MENU}?.contains(document.activeElement) === true`, "the row's menu opened and had the keyboard");
		await page.evaluate(`(() => {
			const tag = [...${MENU}.querySelectorAll("[role=menuitem]")].find(entry => entry.textContent.startsWith("Tag"));
			tag.scrollIntoView({ block: "nearest" });
			tag.focus();
		})()`);
		await page.evaluate(FRAMES);
		await page.press("ArrowRight");
		await page.until(inSubmenu, "the Tag menu had the keyboard");
		await page.evaluate(`${MENU}.scrollTop += ${MENU}.scrollTop > 0 ? -30 : 30`);
		await page.until(`document.querySelector(".worktree-submenu") === null`, "the Tag menu went");
		expect(await page.evaluate<string>(`document.activeElement.textContent`)).toStartWith("Tag");
		await page.press("Escape");
		await page.until(`${MENU} === null`, "Escape closed the menu");
		await page.resize(WIDTH, HEIGHT);
	}, 30_000);

	test("a row's menu, which the list holds, is still put away by a scroll of the list", async () => {
		await page.evaluate(`document.querySelector(".row-item .row").focus()`);
		await page.press("F10", "shift");
		await page.until(`${MENU}?.contains(document.activeElement) === true`, "the row's menu opened and had the keyboard");
		await page.evaluate(`(() => {
			let list = ${MENU}.parentElement;
			while (list.scrollHeight <= list.clientHeight || getComputedStyle(list).overflowY === "visible") list = list.parentElement;
			list.scrollTop += 40;
		})()`);
		await page.until(`${MENU} === null`, "the scroll put the menu away");
		expect(await page.evaluate<boolean>(PAGE_KEPT)).toBe(true);
	}, 30_000);
});
