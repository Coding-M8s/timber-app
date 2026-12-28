import { describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath } from "./support/browser";
import { BUTTON, NAME_FIELD, ROW_NAMES, SET_VALUE, STORE, openChopsPage } from "./support/chops-panel";

/**
 * Favorite tiles, recent chops, and groups in the chops panel (issue 1453) in
 * a real browser, over the mock engine. What goes where is also tested
 * without a window, in chop-groups.test.ts and chops-panel-layout.test.ts.
 * Skipped where no browser is installed.
 */

const TILE = (name: string) => `#chops-panel .chop-tile[data-chop-main="${name}"]`;
const HEADINGS = `[...document.querySelectorAll("#chops-panel .chops-panel-section")].map(heading => heading.textContent).join()`;
const GROUPS = `[...document.querySelectorAll("#chops-panel .chop-group")].map(group => group.querySelector(".chop-group-word").textContent + " " + group.querySelector(".chop-group-count").textContent + (group.getAttribute("aria-expanded") === "true" ? " open" : "")).join()`;
const COLUMNS = `getComputedStyle(document.querySelector("#chops-panel .chops-panel-tiles")).gridTemplateColumns.split(" ").length`;
const ON = `(document.activeElement?.dataset.chopMain ?? document.activeElement?.dataset.chopGroup ?? document.activeElement?.id ?? "").replace("\\n", ":")`;
const RECENT = `(${STORE}.getState().preferences.recentChops["/work/timber"] ?? []).join()`;
const STARTED = (name: string) => `${STORE}.getState().terminals.filter(session => session.name === ${JSON.stringify(name)}).length`;
const FAVORITES = `(${STORE}.getState().preferences.chopOrder["/work/timber"]?.favorites ?? []).join()`;
const STILL = `document.scrollingElement.scrollHeight <= innerHeight && document.scrollingElement.scrollTop === 0`;

const chop = (name: string) => ({ name, kind: "command", text: "true", description: "", agent: null, repository: null, sound: null });
const several = (word: string, count: number) => Array.from({ length: count }, (_, index) => chop(`${word} ${index + 1}`));

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("tiles, recent chops, and groups in a real browser", () => {
	let page: BrowserPage;
	openChopsPage(opened => (page = opened));

	/** Show the panel with these chops and the sample file's Test, Dev server, and Review the diff. */
	async function open(chops: object[], favorites: string[] = [], recent: string[] = []) {
		await page.pointAt({ x: 5, y: 450 });
		await page.evaluate(`${STORE}.savePreferences(${JSON.stringify({ chops, chopOrder: { "/work/timber": { favorites, rest: [] } }, recentChops: { "/work/timber": recent } })})`);
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
		await page.until(`${STORE}.getState().chops?.list?.chops?.length === ${chops.length + 3}`, "the chops were read");
		await page.click(BUTTON);
		await page.until(`document.querySelector("#chops-panel .chops-panel-item") !== null`, "the panel listed the chops");
	}

	const focus = (name: string) => page.evaluate(`document.querySelector('#chops-panel [data-chop-main="${name}"]').focus()`);

	test("one click on a tile runs it, a play mark takes its icon's place, and one from the file still asks first", async () => {
		await open([chop("Logs"), chop("Lint")], ["Logs", "Test"]);
		expect(await page.evaluate<string>(HEADINGS)).toBe("Favorites,Other chops");
		const mark = (name: string) => page.evaluate<string[]>(`["chop-kind-icon", "chop-play-icon"].map(icon => getComputedStyle(document.querySelector(${JSON.stringify(TILE(name))}).querySelector("." + icon)).display)`);
		expect(await mark("Logs")).toEqual(["block", "none"]);
		await page.hover(TILE("Logs"));
		expect(await mark("Logs")).toEqual(["none", "block"]);
		await page.click(TILE("Logs"));
		await page.until(`${STARTED("Logs")} === 1`, "Logs ran");
		await page.until(`${RECENT} === "Logs"`, "it was kept as recent");
		await page.click(TILE("Test"));
		await page.until(`${STORE}.getState().dialog?.kind === "approve-chop"`, "Test asked first");
		expect(await page.evaluate<number>(STARTED("Test"))).toBe(0);
		expect(await page.evaluate<string>(RECENT)).toBe("Logs");
	}, 30_000);

	test("on a tile Enter runs its chop once, and Space shows its card and runs nothing", async () => {
		await open([chop("Logs"), chop("Lint")], ["Logs"]);
		await focus("Logs");
		await page.press("Escape");
		await page.press(" ");
		await page.until(`document.querySelector(".chop-card")?.getAttribute("aria-label") === "Details of Logs"`, "Space showed the card");
		await Bun.sleep(200);
		expect(await page.evaluate<number>(`${STORE}.getState().terminals.length`)).toBe(0);
		await page.press("Enter");
		await page.until(`${STARTED("Logs")} > 0`, "Enter ran it");
		await Bun.sleep(300);
		expect(await page.evaluate<number>(STARTED("Logs"))).toBe(1);
	}, 30_000);

	test("the tiles stand in two columns, never more, and in one while the panel is narrow", async () => {
		await open([chop("Logs"), chop("Lint")], ["Logs", "Test", "Lint"]);
		for (const [width, columns] of [[320, 2], [560, 2], [240, 1]] as const) {
			await page.evaluate(`${STORE}.resizeChopsPanel(${width})`);
			await page.until(`${COLUMNS} === ${columns}`, `${columns} columns at ${width}`);
		}
	}, 30_000);

	test("a chop dragged onto Favorites is added, also when there is none; a tile dragged out is removed, and the click that ends a drag runs nothing", async () => {
		await open([chop("Logs"), chop("Lint")]);
		let from = await page.middle(`#chops-panel [data-chop-main="Lint"]`);
		const top = await page.middle(`#chops-panel [data-chop-row="Logs"]`);
		await page.dragTo(from, { x: from.x, y: top.top + 2 });
		await page.until(`document.querySelector("#chops-panel .chops-panel-drop.active") !== null`, "the drop zone showed");
		await page.release();
		await page.until(`${FAVORITES} === "Lint"`, "Lint was added");
		await page.until(`document.querySelector(${JSON.stringify(TILE("Lint"))}) !== null`, "it is a tile");
		// Beside Lint, onto its right half.
		from = await page.middle(`#chops-panel [data-chop-main="Dev server"]`);
		let to = await page.middle(TILE("Lint"));
		await page.dragTo(from, { x: to.x + 30, y: to.y });
		await page.until(`document.querySelector('#chops-panel [data-chop-row="Lint"].drop-after') !== null`, "the line is after Lint");
		await page.release();
		await page.until(`${FAVORITES} === "Lint,Dev server"`, "Dev server was added after it");
		await page.until(`${STORE}.getState().chopOrderAim === null`, "the order was saved");
		// Sideways, before the first.
		from = await page.middle(TILE("Dev server"));
		to = await page.middle(TILE("Lint"));
		await page.dragTo(from, { x: to.x - 30, y: to.y });
		await page.release();
		await page.until(`${FAVORITES} === "Dev server,Lint"`, "the tiles changed places");
		await page.until(`${STORE}.getState().chopOrderAim === null`, "the order was saved");
		from = await page.middle(TILE("Lint"));
		to = await page.middle(`#chops-panel [data-chop-row="Logs"]`);
		await page.dragTo(from, { x: to.x, y: to.y + 30 });
		await page.release();
		await page.until(`${FAVORITES} === "Dev server"`, "Lint left Favorites");
		await Bun.sleep(100);
		expect(await page.evaluate<number>(`${STORE}.getState().terminals.length`)).toBe(0);
	}, 30_000);

	test("tiles change places with Alt and any arrow, and keep the keyboard", async () => {
		await open([chop("Logs"), chop("Lint")], ["Logs", "Test", "Lint"]);
		await focus("Logs");
		await page.press("ArrowRight", "alt");
		await page.until(`${FAVORITES} === "Test,Logs,Lint"`, "Right moved it on");
		await page.press("ArrowDown", "alt");
		await page.until(`${FAVORITES} === "Test,Lint,Logs"`, "Down moved it on");
		await page.press("ArrowLeft", "alt");
		await page.until(`${FAVORITES} === "Test,Logs,Lint"`, "Left moved it back");
		expect(await page.evaluate<string>(ON)).toBe("Logs");
	}, 30_000);

	test("from 13 chops the last ones run come first, then a group for each word three share, then the rest; with 12 there are none", async () => {
		await open([...several("Deploy", 4), ...several("test:e2e", 3), chop("Logs"), chop("Lint")], ["Deploy 1"], ["Deploy 1", "Lint", "Deploy 3", "Test", "Logs"]);
		expect(await page.evaluate<string>(HEADINGS)).toBe("Favorites,Other chops");
		await page.evaluate(`${STORE}.savePreferences({ chops: [...${STORE}.getState().preferences.chops, ${JSON.stringify(chop("Seed"))}] })`);
		await page.until(`${HEADINGS} === "Favorites,Recent,All chops,Other"`, "the sections came with the thirteenth");
		expect(await page.evaluate<string>(GROUPS)).toBe("Deploy 3 open,test 4 open");
		expect(await page.evaluate<string>(`[...document.querySelectorAll('#chops-panel [aria-label="Recent chops of timber"] .chop-row-name')].map(name => name.textContent).join()`)).toBe("Lint,Deploy 3,Test");
		expect(await page.evaluate<string>(`document.querySelector('#chops-panel [data-chop-main="Deploy 2"] .chop-row-shared').textContent`)).toBe("Deploy");
		// The count is the whole list's, not the kind's.
		await page.click('#chops-panel [data-chop-kind="command"]');
		expect(await page.evaluate<string>(HEADINGS)).toBe("Favorites,Recent,All chops,Other");
	}, 30_000);

	test("from 21 the groups start closed, the keyboard goes through everything, and what was opened is kept for the repository", async () => {
		await open([...several("Deploy", 9), ...several("Seed", 9), chop("Logs")], ["Logs", "Test"], ["Dev server"]);
		expect(await page.evaluate<string>(GROUPS)).toBe("Deploy 9,Seed 9");
		await focus("Logs");
		const walk: string[] = [];
		for (const key of ["ArrowRight", "ArrowDown", "ArrowDown", "ArrowRight", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowDown", "ArrowDown", "Home", "ArrowUp"] as const) {
			await page.press(key);
			walk.push(await page.evaluate<string>(ON));
		}
		expect(walk.slice(0, -1)).toEqual(["Test", "recent:Dev server", "group:deploy", "group:deploy", "Deploy 1", "group:deploy", "group:deploy", "group:seed", "Dev server", "Review the diff", "Logs"]);
		expect(await page.evaluate<boolean>(`document.activeElement.matches("#chops-panel input")`)).toBe(true);
		await page.click('#chops-panel [data-chop-group$="seed"]');
		await page.until(`${GROUPS} === "Deploy 9,Seed 9 open"`, "a click opened Seed");
		expect(await page.evaluate<unknown>(`${STORE}.getState().layout.chopGroups`)).toEqual({ "/work/timber": { deploy: false, seed: true } });
	}, 30_000);

	test("a chop moves within its group, and one run from its recent row says why it does not move there", async () => {
		await open([...several("Deploy", 9), ...several("Seed", 9)], [], ["Deploy 2"]);
		await page.click('#chops-panel [data-chop-group$="deploy"]');
		await focus("Deploy 2");
		await page.press("ArrowUp", "alt");
		await page.until(`${ROW_NAMES}.includes("Deploy 2,Deploy 1,Deploy 3")`, "it moved up in its group");
		const said = `document.querySelector('#chops-panel p[aria-live="polite"]').textContent.trim()`;
		expect(await page.evaluate<string>(said)).toBe("Deploy 2, 1 of 9 in Deploy.");
		await page.evaluate(`document.querySelector('#chops-panel [aria-label="Recent chops of timber"] [data-chop-main]').focus()`);
		await page.press("ArrowDown", "alt");
		await page.until(`${said}.toLowerCase().includes("recent")`, "it said why");
		expect(await page.evaluate<boolean>(`${ROW_NAMES}.includes("Deploy 2,Deploy 1,Deploy 3")`)).toBe(true);
	}, 30_000);

	test("a tile dragged out goes into its closed group; a recent chop renamed stays recent, and a deleted one leaves", async () => {
		await open([...several("Deploy", 9), ...several("Seed", 9)], ["Seed 1"], ["Deploy 2", "Deploy 3"]);
		const from = await page.middle(TILE("Seed 1"));
		const to = await page.middle('#chops-panel [data-chop-group$="seed"]');
		await page.dragTo(from, { x: to.x, y: to.y });
		await page.until(`document.querySelector("#chops-panel .chops-panel-group.drop-after [data-chop-group$='seed']") !== null`, "the line is at its group");
		await page.release();
		await page.until(`${FAVORITES} === "" && ${GROUPS} === "Deploy 9,Seed 9"`, "it went into the group");
		await page.until(`document.activeElement?.matches("[data-chop-group$='seed']") === true`, "its group's heading has the keyboard");
		await page.evaluate(`document.querySelector('#chops-panel [aria-label="Recent chops of timber"] [data-chop-main$="Deploy 2"]').focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector('[role="menu"]') !== null`, "its menu opened");
		await page.evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent.includes("Edit")).click()`);
		await page.until(`document.querySelector(${JSON.stringify(NAME_FIELD)}) !== null`, "the form opened in the recent row's place");
		expect(await page.evaluate<number>(`document.querySelectorAll("#chops-panel .chop-editor").length`)).toBe(1);
		await page.evaluate(SET_VALUE(NAME_FIELD, "Ship"));
		await page.press("Enter");
		await page.until(`${RECENT} === "Ship,Deploy 3"`, "the renamed chop is still recent");
		await page.evaluate(`document.querySelector('#chops-panel [aria-label="Recent chops of timber"] [data-chop-main$="Deploy 3"]').focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector('[role="menu"]') !== null`, "the menu opened");
		await page.evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent.includes("Delete")).click()`);
		await page.until(`[...document.querySelectorAll("#chops-panel button")].some(button => /^Delete/.test(button.textContent))`, "it asked");
		await page.evaluate(`[...document.querySelectorAll("#chops-panel button")].find(button => /^Delete/.test(button.textContent)).click()`);
		await page.until(`${RECENT} === "Ship"`, "the deleted chop left");
	}, 30_000);

	test("saving a chop whose group is closed opens the group, with the keyboard on its row", async () => {
		await open([...several("Deploy", 9), ...several("Seed", 9)]);
		await page.click('#chops-panel button[aria-label="New chop"]');
		await page.until(`document.querySelector(${JSON.stringify(NAME_FIELD)}) !== null`, "the form opened");
		await page.evaluate(SET_VALUE(NAME_FIELD, "Seed all"));
		await page.evaluate(SET_VALUE("#chops-panel .chop-editor textarea", "true"));
		await page.evaluate(`document.querySelector(${JSON.stringify(NAME_FIELD)}).focus()`);
		await page.press("Enter");
		await page.until(`document.activeElement?.closest('[data-chop-row="Seed all"]') !== null`, "its row has the keyboard");
		expect(await page.evaluate<string>(GROUPS)).toBe("Deploy 9,Seed 10 open");
	}, 30_000);

	test("with every group open in a low window the list scrolls and the page stays the window's height", async () => {
		await open([...several("Deploy", 20), ...several("Seed", 20)], ["Test", "Seed 1", "Deploy 1"]);
		await page.resize(1300, 420);
		await page.evaluate(`document.querySelectorAll("#chops-panel .chop-group").forEach(group => group.click())`);
		await page.until(`${ROW_NAMES}.split(",").length === 43`, "every group opened");
		const body = `document.querySelector("#chops-panel .chops-panel-body")`;
		expect(await page.evaluate<boolean>(`${body}.scrollHeight > ${body}.clientHeight && ${STILL}`)).toBe(true);
		await focus("Test");
		await page.press("End");
		expect(await page.evaluate<boolean>(`${body}.scrollTop > 0 && ${STILL}`)).toBe(true);
		await page.resize(1300, 900);
	}, 30_000);
});
