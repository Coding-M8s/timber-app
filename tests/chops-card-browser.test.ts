import { describe, expect, test } from "bun:test";
import { MAX_CHOPS_WIDTH, MIN_CHOPS_WIDTH } from "../src/shared/layout";
import { type BrowserPage, browserPath } from "./support/browser";
import { BUTTON, NAME_FIELD, PANEL_SHOWN, STORE, openChopsPage } from "./support/chops-panel";

/**
 * A chop's card (issue 1451) in a real browser, over the mock engine: what
 * opens and closes it by pointer and by keyboard, what its buttons do, and
 * that it fits beside the panel. When it opens is also tested without a
 * window, in hover-card.test.ts. Skipped where no browser is installed.
 */

const CARD = `document.querySelector(".chop-card")`;
const CARD_OF = (name: string) => `${CARD}?.getAttribute("aria-label") === ${JSON.stringify(`Details of ${name}`)}`;
const NO_CARD = `${CARD} === null`;
const ROW = (name: string) => `[data-chop-main="${name}"]`;
const ON_ROW = (name: string) => `document.activeElement?.dataset.chopMain === ${JSON.stringify(name)}`;
const LINES = `[...${CARD}.querySelectorAll("dl > div")].map(line => line.querySelector("dt").textContent + ": " + line.querySelector("dd").firstChild.textContent)`;
const LONG = Array.from({ length: 80 }, (_, index) => `echo "line ${index + 1} of a long script"`).join("\n");
const chop = (name: string, more: object = {}) => ({ name, kind: "command", text: "pwd", description: "", agent: null, repository: null, sound: null, ...more });

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("a chop's card in a real browser", () => {
	let page: BrowserPage;
	openChopsPage(opened => (page = opened));

	/** Show the panel with Hello, Long, and the sample file's three, by its button or, for the keyboard, by its shortcut. */
	async function open(by: "pointer" | "keys") {
		await page.pointAt({ x: 5, y: 450 });
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify([
			chop("Hello", { description: "Says where it runs", repository: "/work/timber", sound: { kind: "bundled", name: "ping" } }),
			chop("Long", { text: LONG }),
		])} })`);
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
		await page.until(`${STORE}.getState().chops?.list?.chops?.length === 5`, "the chops were read");
		if (by === "keys") await page.press("K", "ctrlShift");
		else await page.click(BUTTON);
		await page.until(`${PANEL_SHOWN} && document.querySelector(${JSON.stringify(ROW("Hello"))}) !== null`, "the panel listed Hello");
	}

	test("resting on a chop shows its card with its text, where it runs, where it comes from, and its sound; the pointer can move into it, and leaving closes it", async () => {
		await open("pointer");
		await page.hover(ROW("Hello"));
		expect(await page.evaluate<boolean>(NO_CARD)).toBe(true);
		await page.until(CARD_OF("Hello"), "the card showed after a rest");
		const branch = await page.evaluate<string>(`${STORE}.getState().repositories[0].worktrees[1].branch`);
		expect(await page.evaluate<string>(`${CARD}.querySelector("header").innerText`)).toBe("Hello\n\nSays where it runs");
		expect(await page.evaluate<string>(`${CARD}.querySelector("pre").textContent`)).toBe("pwd");
		expect(await page.evaluate<string[]>(LINES)).toEqual([`Runs in: a new terminal, in ${branch}`, "From: Yours, for timber", "Sound: Ping"]);
		expect(await page.evaluate<string[]>(`[...${CARD}.querySelectorAll("footer button")].map(button => button.getAttribute("aria-label"))`)).toEqual(["Add to Favorites", "Copy command", "Edit", "Run Hello"]);
		// Across the gap and onto the card it stays; off it, it goes.
		const at = await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${CARD}.getBoundingClientRect(); return { x: box.right - 30, y: box.top + 20 }; })()`);
		await page.moveTo(at);
		await Bun.sleep(500);
		expect(await page.evaluate<boolean>(CARD_OF("Hello"))).toBe(true);
		await page.pointAt({ x: 5, y: 450 });
		await page.until(NO_CARD, "the card closed");
	}, 30_000);

	test("one card at a time, and the next follows the first; a chop from the file can only be viewed, and says it asks until it was approved", async () => {
		await open("pointer");
		await page.hover(ROW("Hello"));
		await page.until(CARD_OF("Hello"), "Hello's card showed");
		await page.hover(ROW("Dev server"));
		await page.until(CARD_OF("Dev server"), "Dev server's card followed");
		expect(await page.evaluate<number>(`document.querySelectorAll(".chop-card").length`)).toBe(1);
		expect(await page.evaluate<string>(`${CARD}.querySelector(".chop-card-note").textContent`)).toBe("Asks before its first run");
		expect(await page.evaluate<string[]>(`[...${CARD}.querySelectorAll("footer button")].map(button => button.getAttribute("aria-label"))`)).toEqual(["Add to Favorites", "Copy command", "View", "Run Dev server"]);
		// Run asks, as the row's does; once approved, the card no longer says it will.
		await page.click(".chop-card .chop-card-run");
		await page.until(`${STORE}.getState().dialog?.kind === "approve-chop"`, "the approval was asked");
		await page.until(NO_CARD, "the card closed");
		await page.evaluate(`${STORE}.closeDialog()`);
		const worktree = `${STORE}.getState().repositories[0].worktrees[1].id`;
		await page.evaluate(`${STORE}.runChop("/work/timber", ${worktree}, "Dev server", { cols: 80, rows: 24 }, { approve: "bun run dev:web" }).then(() => true)`);
		await page.until(`${STORE}.getState().chops.list.asking.includes("Dev server") === false`, "the chops were read again");
		await page.pointAt({ x: 5, y: 450 });
		await page.hover(ROW("Dev server"));
		await page.until(CARD_OF("Dev server"), "Dev server's card showed again");
		expect(await page.evaluate<number>(`${CARD}.querySelectorAll(".chop-card-note").length`)).toBe(0);
	}, 30_000);

	test("by keyboard: focus shows it, the arrows move it, Escape closes it and nothing else, and Space shows it again", async () => {
		await open("keys");
		await page.until(ON_ROW("Hello"), "the first chop took the keyboard");
		await page.until(CARD_OF("Hello"), "its card showed");
		expect(await page.evaluate<string>(`${CARD}.querySelector(".chop-card-run").textContent`)).toBe("Run↵");
		await page.press("ArrowDown");
		await page.until(CARD_OF("Long"), "the next chop's card followed");
		await page.press("Escape");
		await page.until(NO_CARD, "Escape closed it");
		expect(await page.evaluate<boolean>(PANEL_SHOWN)).toBe(true);
		expect(await page.evaluate<boolean>(ON_ROW("Long"))).toBe(true);
		await page.press(" ");
		await page.until(CARD_OF("Long"), "Space showed it");
		await page.press(" ");
		await page.until(NO_CARD, "Space put it away");
	}, 30_000);

	test("Tab goes through the row's buttons into the card, which stays, and Escape there gives the keyboard back to the row", async () => {
		await open("keys");
		await page.until(CARD_OF("Hello"), "the first chop's card showed");
		for (let presses = 0; presses < 3; presses++) await page.press("Tab");
		expect(await page.evaluate<boolean>(`document.activeElement === ${CARD}.querySelector("pre")`)).toBe(true);
		await Bun.sleep(400);
		expect(await page.evaluate<boolean>(CARD_OF("Hello"))).toBe(true);
		await page.press("Tab");
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("aria-label")`)).toBe("Add to Favorites");
		await page.press("Escape");
		await page.until(NO_CARD, "Escape closed it");
		expect(await page.evaluate<boolean>(ON_ROW("Hello"))).toBe(true);
		// The row it went back to does not show it again by itself.
		await Bun.sleep(400);
		expect(await page.evaluate<boolean>(NO_CARD)).toBe(true);
	}, 30_000);

	test("its star pins the chop, Copy puts its text on the clipboard, Edit opens the form, and Run runs it, on a tile's card too", async () => {
		await open("pointer");
		const show = async (name: string) => {
			await page.click(ROW(name));
			await page.until(CARD_OF(name), `a click showed the card of ${name}`);
		};
		await show("Hello");
		await page.click('.chop-card [aria-label="Copy command"]');
		await page.until(`window.timberTestEngine.readClipboard().then(text => text === "pwd")`, "the command was copied");
		await page.until(`${STORE}.getState().toasts.some(toast => toast.text === "Copied Hello.")`, "the app said so");
		await page.click('.chop-card [aria-label="Add to Favorites"]');
		await page.until(`${STORE}.getState().preferences.chopOrder["/work/timber"]?.favorites.join() === "Hello"`, "Hello was pinned");
		// A click on a tile runs it, so its card shows for a resting pointer.
		const rest = async () => {
			await page.pointAt({ x: 5, y: 450 });
			await page.hover(ROW("Hello"));
			await page.until(CARD_OF("Hello"), "resting on the tile showed its card");
		};
		await rest();
		expect(await page.evaluate<string | null>(`document.querySelector('.chop-card [aria-label="Remove from Favorites"]').getAttribute("aria-pressed")`)).toBe("true");
		await page.click('.chop-card [aria-label="Edit"]');
		await page.until(`document.activeElement?.matches(${JSON.stringify(NAME_FIELD)}) === true`, "the form took the keyboard");
		expect(await page.evaluate<boolean>(NO_CARD)).toBe(true);
		await page.press("Escape");
		await page.until(`document.querySelector(${JSON.stringify(ROW("Hello"))}) !== null`, "the tile came back");
		await rest();
		await page.click(".chop-card .chop-card-run");
		await page.until(`${STORE}.getState().terminals.some(session => session.name === "Hello")`, "Hello ran");
	}, 30_000);

	test("no card comes while a chop is dragged or its menu is open, and scrolling the list closes one", async () => {
		await open("pointer");
		await page.hover(ROW("Hello"));
		await page.until(CARD_OF("Hello"), "the card showed");
		const from = await page.middle(ROW("Hello"));
		const to = await page.middle(ROW("Dev server"));
		await page.dragTo(from, { x: to.x, y: to.bottom - 2 });
		await page.until(`document.querySelector("#chops-panel .dragging") !== null`, "the drag began");
		await Bun.sleep(500);
		expect(await page.evaluate<boolean>(NO_CARD)).toBe(true);
		await page.release();
		await page.until(`document.querySelector("#chops-panel .dragging") === null`, "the drag ended");
		// The click that ends a drag opens nothing.
		await Bun.sleep(100);
		expect(await page.evaluate<boolean>(NO_CARD)).toBe(true);
		await page.click('[data-chop-actions="Test"]');
		await page.until(`document.querySelector('[role="menu"]') !== null`, "the menu opened");
		// Nor over another row while the menu is open.
		await page.hover(ROW("Hello"));
		await Bun.sleep(500);
		expect(await page.evaluate<boolean>(NO_CARD)).toBe(true);
		await page.press("Escape");
		await page.until(`document.querySelector('[role="menu"]') === null`, "the menu closed");
		await page.resize(1300, 260);
		await page.click(ROW("Test"));
		await page.until(CARD_OF("Test"), "a click showed the card");
		await page.evaluate(`document.querySelector("#chops-panel .chops-panel-body").scrollBy(0, 40)`);
		await page.until(NO_CARD, "scrolling closed it");
		await page.resize(1300, 900);
	}, 30_000);

	for (const side of ["left", "right"] as const) {
		test(`with the panel on the ${side}, at its narrowest and widest and on top in a narrow window, the card is inside the window, a long text scrolls in it, and the page does not`, async () => {
			await open("pointer");
			await page.evaluate(`${STORE}.savePreferences({ sidePanelSide: ${JSON.stringify(side)} })`);
			await page.until(`document.querySelector(".side-panel-rail.at-${side}") !== null`, `the panel went to the ${side}`);
			for (const [width, height, panel] of [[1300, 800, MIN_CHOPS_WIDTH], [1700, 800, MAX_CHOPS_WIDTH], [700, 600, 320], [427, 400, MIN_CHOPS_WIDTH]] as const) {
				const at = `${width} by ${height}, panel ${panel}`;
				await page.resize(width, height);
				await page.evaluate(`${STORE}.resizeChopsPanel(${panel})`);
				await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
				await page.click(ROW("Long"));
				await page.until(CARD_OF("Long"), `the card showed at ${at}`);
				const seen = await page.evaluate<Record<string, boolean>>(`(() => {
					const box = ${CARD}.getBoundingClientRect(), panel = document.getElementById("chops-panel").getBoundingClientRect(), text = ${CARD}.querySelector("pre");
					const run = ${CARD}.querySelector(".chop-card-run").getBoundingClientRect();
					return {
						inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight,
						beside: ${width < 800} || box.right <= panel.left || box.left >= panel.right,
						scrolls: text.scrollHeight > text.clientHeight && text.clientHeight >= 38,
						run: run.bottom <= box.bottom && run.right <= box.right,
						still: document.scrollingElement.scrollHeight <= innerHeight && document.scrollingElement.scrollWidth <= innerWidth,
					};
				})()`);
				expect<Record<string, unknown>>({ at, ...seen }).toEqual({ at, inside: true, beside: true, scrolls: true, run: true, still: true });
				const text = await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${CARD}.querySelector("pre").getBoundingClientRect(); return { x: box.left + 40, y: box.top + 20 }; })()`);
				await page.wheelAt(text, 120);
				await page.until(`${CARD}?.querySelector("pre").scrollTop > 0`, `the wheel scrolled the text at ${at}`);
				await page.press("Escape");
				await page.until(NO_CARD, `Escape closed it at ${at}`);
				expect(await page.evaluate<boolean>(PANEL_SHOWN)).toBe(true);
			}
		}, 60_000);
	}
});
