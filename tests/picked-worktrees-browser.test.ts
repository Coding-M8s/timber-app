import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sampleMergedRepository } from "../src/mainview/engine/mock";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Picking several worktree rows (issue 849) with real clicks and keys in a
 * real browser: Ctrl-click toggles, Shift-click ranges inside the
 * repository, Escape and a plain click clear, a right-click on a picked row
 * shows only what all of them can do, and the Delete key opens the one
 * confirm, which lists each loss. The window keeps its height. Skipped where
 * no browser is installed.
 */

const STORE = "window.timberTestStore";
const STOREFRONT = JSON.stringify(sampleMergedRepository.path);
const at = (branch: string) => `/work/storefront-worktrees/${branch.replaceAll("/", "-")}`;
const COUPONS = at("feat/coupons");
const CI_CACHE = at("chore/ci-cache");
const CART = at("feat/cart-redesign");
const ROUNDING = at("fix/currency-rounding");
const WISHLIST = at("feat/wishlist");

const ROW = (path: string) => `.row-item[data-worktree-path="${path}"] > .row`;
const PICKED = `[...document.querySelectorAll(".row-item.picked")].map(item => item.dataset.worktreePath)`;
const NOTE = `document.querySelector(${JSON.stringify(`.group[data-repository="${sampleMergedRepository.path}"] .picks-note`)})?.textContent ?? null`;
const MENU = `[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map(entry => [entry.textContent, entry.getAttribute("aria-disabled") === "true"])`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("picking several worktrees in the sidebar, in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("browser-sample-page.tsx");
		await page.until(`${STORE}.getState().pullRequests[${STOREFRONT}]?.ok === true`, "the storefront's pull requests were read");
		await page.resize(520, 900);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const clickRow = async (path: string, modifier?: "ctrl" | "shift") => page.clickAt(await page.middle(ROW(path)), 1, modifier);

	test("Ctrl-click toggles rows, Shift-click picks a range from the last one, and Escape clears", async () => {
		await page.evaluate(`document.querySelector(${JSON.stringify(ROW(COUPONS))}).scrollIntoView({ block: "center" })`);
		const shown = await page.evaluate<string | null>(`${STORE}.getState().selection?.worktree ?? null`);
		await clickRow(COUPONS, "ctrl");
		await clickRow(CI_CACHE, "ctrl");
		expect(await page.evaluate<string[]>(PICKED)).toEqual([COUPONS, CI_CACHE]);
		expect(await page.evaluate<string | null>(NOTE)).toStartWith("2 worktrees picked.");
		// Picking never changes the worktree shown.
		expect(await page.evaluate<string | null>(`${STORE}.getState().selection?.worktree ?? null`)).toBe(shown);
		// The row has the keyboard, so Escape and Delete reach the sidebar.
		expect(await page.evaluate<string | null>(`document.activeElement?.closest(".row-item")?.dataset.worktreePath ?? null`)).toBe(CI_CACHE);

		await clickRow(COUPONS, "ctrl");
		expect(await page.evaluate<string[]>(PICKED)).toEqual([CI_CACHE]);

		// The row last Ctrl-clicked is the anchor, picked or not, as in a file manager.
		await clickRow(CART, "shift");
		expect(await page.evaluate<string[]>(PICKED)).toEqual([COUPONS, CI_CACHE, CART]);
		await clickRow(CI_CACHE, "ctrl");
		await clickRow(WISHLIST, "shift");
		expect(await page.evaluate<string[]>(PICKED)).toEqual([CI_CACHE, CART, ROUNDING, WISHLIST]);
		// The range picked no text on the way.
		expect(await page.evaluate<string>(`String(getSelection())`)).toBe("");

		await page.press("Escape");
		expect(await page.evaluate<string[]>(PICKED)).toEqual([]);
		expect(await page.evaluate<string | null>(NOTE)).toBeNull();
	});

	test("Ctrl+Enter picks the focused row, and a plain click clears the picks and selects", async () => {
		await clickRow(COUPONS, "ctrl");
		await page.evaluate(`document.querySelector(${JSON.stringify(ROW(CART))}).focus()`);
		await page.press("Enter", "ctrl");
		expect(await page.evaluate<string[]>(PICKED)).toEqual([COUPONS, CART]);
		await clickRow(WISHLIST);
		expect(await page.evaluate<string[]>(PICKED)).toEqual([]);
		expect(await page.evaluate<string | null>(`document.querySelector(".row-item.selected")?.dataset.worktreePath ?? null`)).toBe(WISHLIST);
	});

	test("a right-click on a picked row shows only Snooze, Wake, and Done, each off with the reason unless it is for all", async () => {
		await clickRow(COUPONS, "ctrl");
		await clickRow(CART, "ctrl");
		const middle = await page.middle(ROW(CART));
		await page.evaluate(`document.querySelector(${JSON.stringify(ROW(CART))}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: ${middle.x}, clientY: ${middle.y} }))`);
		await page.until(`document.querySelector('[role="menu"]') !== null`, "the menu opened");
		expect(await page.evaluate<string>(`document.querySelector('[role="menu"]').getAttribute("aria-label")`)).toBe("Actions for 2 picked worktrees");
		const entries = await page.evaluate<[string, boolean][]>(MENU);
		expect(entries.map(([label]) => label.split(/(?=[A-Z][a-z]+:)/)[0])).toEqual(["Snooze", "Wake", "Done"]);
		expect(entries.map(([, off]) => off)).toEqual([true, true, false]);
		// Escape closes the menu and leaves the picks.
		await page.press("Escape");
		await page.until(`document.querySelector('[role="menu"]') === null`, "the menu closed");
		expect(await page.evaluate<string[]>(PICKED)).toEqual([COUPONS, CART]);
	});

	test("a picked row still drags to a new place, and the drag keeps the picks and selects nothing", async () => {
		const order = `[...document.querySelectorAll(${JSON.stringify(`.group[data-repository="${sampleMergedRepository.path}"] li[data-row-path]`)})].map(item => item.dataset.rowPath)`;
		const selected = await page.evaluate<string | null>(`${STORE}.getState().selection?.worktree ?? null`);
		const from = await page.middle(ROW(CART));
		const above = await page.middle(ROW(COUPONS));
		await page.dragTo(from, { x: above.x, y: above.top + 2 });
		await page.release();
		await page.until(`${order}.indexOf(${JSON.stringify(CART)}) < ${order}.indexOf(${JSON.stringify(COUPONS)})`, "the picked row moved above coupons");
		expect(await page.evaluate<string[]>(PICKED)).toEqual([CART, COUPONS]);
		expect(await page.evaluate<string | null>(`${STORE}.getState().selection?.worktree ?? null`)).toBe(selected);
	});

	test("the Delete key opens the one confirm for both, with the loss, and the window keeps its height", async () => {
		await page.evaluate(`document.querySelector(${JSON.stringify(ROW(CART))}).focus()`);
		await page.press("Delete");
		await page.until(`document.querySelectorAll('dialog[open] ul[aria-label="To remove"] li').length === 2`, "both previews were Ready");
		const look = await page.evaluate<{ title: string; text: string; page: number; window: number }>(`(() => {
			const dialog = document.querySelector("dialog[open]");
			return { title: dialog.querySelector(".dialog-title").textContent, text: dialog.textContent, page: document.documentElement.scrollHeight, window: innerHeight };
		})()`);
		expect(look.title).toBe("Delete anyway?");
		expect(look.text).toContain("It has 2 modified files and 1 untracked file, which would be deleted.");
		expect(look.text).toContain("Remove 2 worktrees");
		expect(look.page).toBe(look.window);
		await page.press("Escape");
		await page.until(`document.querySelector("dialog[open]") === null`, "the confirm closed");
		// Nothing was removed by asking.
		expect(await page.evaluate<boolean>(`${STORE}.getState().repositories.find(repository => repository.path === ${STOREFRONT}).worktrees.some(worktree => worktree.path === ${JSON.stringify(CART)})`)).toBe(true);
	});

	test("while rows are picked, Delete on another row is about them: one opens its own Done, several with the primary checkout say why not", async () => {
		// Coupons and cart are picked from before. Unpick cart: the keyboard is on it, and only coupons is picked.
		await clickRow(CART, "ctrl");
		expect(await page.evaluate<string[]>(PICKED)).toEqual([COUPONS]);
		await page.press("Delete");
		await page.until(`document.querySelector("dialog[open] .dialog-title")?.textContent.includes("coupons") === true`, "the Done dialog of coupons opened");
		await page.press("Escape");
		await page.until(`document.querySelector("dialog[open]") === null`, "it closed");

		await clickRow(sampleMergedRepository.path, "ctrl");
		expect(await page.evaluate<string[]>(PICKED)).toEqual([sampleMergedRepository.path, COUPONS]);
		await page.evaluate(`document.querySelector(${JSON.stringify(ROW(WISHLIST))}).focus()`);
		await page.press("Delete");
		await page.until(`${STORE}.getState().toasts.some(toast => toast.text === "main: The primary checkout is never removed.")`, "a toast said why");
		expect(await page.evaluate<boolean>(`document.querySelector("dialog[open]") === null`)).toBe(true);
		await page.press("Escape");
		expect(await page.evaluate<string[]>(PICKED)).toEqual([]);
	});
});
