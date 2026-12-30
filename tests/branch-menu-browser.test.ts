import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The menu of a branch in the Changes view's Branches section in a real
 * browser, over the mock engine (issue 1613): the ways it opens, its keys,
 * where the keyboard goes, and that it stays in the window and goes with its
 * row. What each entry does is tested without a window in
 * ./branch-menu.test.tsx. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const MENU = `document.querySelector(".worktree-menu")`;
const BODY = `document.querySelector('[aria-label="Branches"] .facts-body')`;
const STILL = `document.scrollingElement.scrollHeight <= window.innerHeight && document.scrollingElement.scrollWidth <= window.innerWidth`;
/** Enough branches that the section scrolls. */
const MANY = Array.from({ length: 60 }, (_, at) => `spare/${String(at).padStart(2, "0")}`);
const rowOf = (branch: string) => `[...document.querySelectorAll("button.facts-row")].find(row => row.querySelector(".facts-name").textContent === ${JSON.stringify(branch)})`;
const onEntry = (label: string) => `document.activeElement?.closest(".worktree-menu") != null && document.activeElement.querySelector(".session-menu-label")?.textContent === ${JSON.stringify(label)}`;

type Box = { left: number; top: number; right: number; bottom: number };

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("a branch's menu in a real browser", () => {
	let page: BrowserPage;

	const box = (element: string) => page.evaluate<Box>(`(() => { const { left, top, right, bottom } = ${element}.getBoundingClientRect(); return { left, top, right, bottom }; })()`);
	const open = () => page.until(onEntry("Open in worktree"), "the menu opened and took the keyboard");
	const closed = () => page.until(`${MENU} === null`, "the menu closed");
	const backOn = (branch: string) => page.until(`${MENU} === null && document.activeElement === ${rowOf(branch)}`, "the row had the keyboard again");
	const focus = (branch: string) => page.evaluate(`${rowOf(branch)}.focus()`);
	/** The branches the section lists, top to bottom: the mock orders them by their last commit. */
	const listed = () => page.evaluate<string[]>(`[...document.querySelectorAll("button.facts-row .facts-name")].map(name => name.textContent)`);

	/** Press the pointer on a row, away from its edges. */
	async function click(branch: string) {
		const { left, top, bottom } = await box(rowOf(branch));
		await page.clickAt({ x: Math.round(left) + 40, y: Math.round((top + bottom) / 2) });
	}

	/** The menu is under the row, or above it where the window ends, and inside the window. */
	async function byTheRow(branch: string) {
		const row = await box(rowOf(branch));
		const menu = await box(MENU);
		const window = await page.evaluate<{ width: number; height: number }>(`({ width: innerWidth, height: innerHeight })`);
		expect(menu.left >= 0 && menu.top >= 0 && menu.right <= window.width && menu.bottom <= window.height).toBe(true);
		expect(Math.abs(menu.top - row.bottom) <= 1 || menu.bottom <= row.bottom).toBe(true);
	}

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.resize(1400, 900);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(() => {
			const repository = ${STORE}.getState().repositories[0];
			${ENGINE}.setBranches(repository.path, ${JSON.stringify(MANY)}.map(selector => ({ kind: "local", selector })));
			${STORE}.select(repository.worktrees[1].id);
			${STORE}.showSidePanel("changes");
			${STORE}.setSectionFolded("branches", false);
		})()`);
		await page.until(`${rowOf(MANY.at(-1)!)} !== undefined && ${rowOf(MANY[0]!)} !== undefined && document.querySelector(".graph-row") !== null`, "the branches and the graph showed");
		// The end of the read with a spinner reads the sections again and may move the rows: let that be over too.
		await page.until(`${STORE}.getState().operations.length === 0 && document.querySelector(".changes-spinner") === null`, "the first reads ended");
		await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
	}, 30_000);

	test("a click opens it by the row and runs nothing; the arrows move, and Escape gives the row the keyboard", async () => {
		const [branch] = await listed();
		const asked = await page.evaluate<number>(`${ENGINE}.historyRequests().length`);
		await click(branch!);
		await open();
		await byTheRow(branch!);
		expect(await page.evaluate<string>(`${rowOf(branch!)}.getAttribute("aria-expanded")`)).toBe("true");
		expect(await page.evaluate<number>(`${ENGINE}.historyRequests().length`)).toBe(asked);
		await page.press("ArrowDown");
		await page.until(onEntry("Copy name"), "Down went to Copy name");
		await page.press("ArrowUp");
		await page.press("ArrowUp");
		await page.until(onEntry("Show in graph"), "Up wrapped to Show in graph");
		await page.press("Escape");
		await backOn(branch!);
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
	}, 30_000);

	test("Enter on a row opens it, and Enter on an entry chooses it: Open in worktree opens New worktree, which gives the row the keyboard back", async () => {
		const [branch] = await listed();
		await focus(branch!);
		await page.press("Enter");
		await open();
		await page.press("Enter");
		await page.until(`[...document.querySelectorAll("dialog[open] input")].some(input => input.value === ${JSON.stringify(branch)})`, "New worktree opened with the branch filled in");
		await page.press("Escape");
		await page.until(`document.querySelector("dialog[open]") === null && document.activeElement === ${rowOf(branch!)}`, "the row had the keyboard again");
	}, 30_000);

	test("a right-click opens it at the pointer, and Shift+F10 and the menu key under the row, where a contextmenu event after the key moves nothing", async () => {
		const [branch] = await listed();
		const context = (x: number, y: number) => page.evaluate(`${rowOf(branch!)}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y} }))`);
		const row = await box(rowOf(branch!));
		const at = { x: Math.round(row.left) + 30, y: Math.round(row.top) + 5 };
		await context(at.x, at.y);
		await open();
		const pointed = await box(MENU);
		expect(Math.abs(pointed.left - at.x)).toBeLessThanOrEqual(1);
		expect(Math.abs(pointed.top - at.y)).toBeLessThanOrEqual(1);
		await page.press("Escape");
		await backOn(branch!);
		for (const key of ["Shift+F10", "ContextMenu"]) {
			await focus(branch!);
			if (key === "ContextMenu") await page.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true, cancelable: true }))`);
			else await page.press("F10", "shift");
			await open();
			await byTheRow(branch!);
			const place = await box(MENU);
			await context(at.x + 50, at.y);
			await Bun.sleep(100);
			expect(await box(MENU)).toEqual(place);
			await page.press("Escape");
			await backOn(branch!);
		}
	}, 30_000);

	test("on a row low in the scrolled section it stays open and in the window, also where the panel holds fixed boxes, and scrolling the section puts it away without scrolling back", async () => {
		const branch = (await listed()).at(-1)!;
		for (const contain of ["", "layout"]) {
			// Layout containment makes the panel hold fixed boxes, as a size container did in older engines.
			await page.evaluate(`document.querySelector(".changes-panel").style.contain = "${contain}"`);
			await page.evaluate(`${BODY}.scrollTop = ${BODY}.scrollHeight`);
			await Bun.sleep(100);
			await click(branch);
			await open();
			await byTheRow(branch);
			await Bun.sleep(100);
			expect(await page.evaluate<boolean>(`${MENU} !== null`)).toBe(true);
			await page.evaluate(`${BODY}.scrollTop = 0`);
			await closed();
			await Bun.sleep(100);
			expect(await page.evaluate<number>(`${BODY}.scrollTop`)).toBe(0);
			expect(await page.evaluate<boolean>(STILL)).toBe(true);
		}
	}, 30_000);

	test("it goes when its branch leaves the list, and does not come back with it", async () => {
		const [branch, other] = await listed();
		const reload = () => page.evaluate(`${STORE}.reloadRepository(${STORE}.getState().repositories[0].path)`);
		const list = (names: readonly string[]) => page.evaluate(`${ENGINE}.setBranches(${STORE}.getState().repositories[0].path, ${JSON.stringify(names)}.map(selector => ({ kind: "local", selector })))`);
		// The section reads its rows again, with no press outside the menu: a fetch changes what they are read by.
		const reread = async () => {
			await page.evaluate(`${STORE}.fetchNow(${STORE}.getState().repositories[0].path)`);
			await reload();
		};
		await click(branch!);
		await open();
		await list(MANY.filter(name => name !== branch));
		await reread();
		await page.until(`${rowOf(branch!)} === undefined && ${rowOf(other!)} !== undefined`, "the branch left the list");
		await closed();
		await list(MANY);
		await reread();
		await page.until(`${rowOf(branch!)} !== undefined`, "the branch came back");
		expect(await page.evaluate<boolean>(`${MENU} === null`)).toBe(true);
	}, 30_000);
});
