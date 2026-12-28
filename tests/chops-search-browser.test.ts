import { describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath } from "./support/browser";
import { BUTTON, NAME_FIELD, PANEL_SHOWN, ROW_NAMES, STORE, openChopsPage } from "./support/chops-panel";

/**
 * Finding and running a chop from the keyboard (issue 1452) in a real
 * browser, over the mock engine: typing, the picked result and its card,
 * the keys, and making a chop when none matches. What is found and in which
 * order is tested without a window, in chop-search.test.ts. Skipped where no
 * browser is installed.
 */

const BOX = `#chops-panel input[type="search"]`;
const IN_BOX = `document.activeElement?.matches(${JSON.stringify(BOX)}) === true`;
const QUERY = `document.querySelector(${JSON.stringify(BOX)}).value`;
const PICKED = `document.querySelector("#chops-panel .chop-row.picked")?.dataset.chopMain`;
const CARD_OF = (name: string) => `document.querySelector(".chop-card")?.getAttribute("aria-label") === ${JSON.stringify(`Details of ${name}`)}`;
const NO_CARD = `document.querySelector(".chop-card") === null`;
const FOOTER = `document.querySelector("#chops-panel .side-panel-footer").innerText.replace(/\\s+/g, " ").trim()`;
const STARTED = (name: string) => `${STORE}.getState().terminals.filter(session => session.name === ${JSON.stringify(name)}).length`;
const LISTED = `document.querySelectorAll("#chops-panel .chops-panel-item").length`;

const chop = (name: string, more: object = {}) => ({ name, kind: "command", text: "true", description: "", agent: null, repository: null, sound: null, ...more });
/** With the sample file's Test, Dev server, and Review the diff, 23 chops: enough that what a search finds scrolls in a low window, and that the group of fifteen starts closed. */
const CHOPS = [
	chop("Logs", { text: "docker compose logs --follow && ssh deploy@staging.example.com" }),
	chop("Deploy staging", { text: "echo staging" }),
	chop("Upgrade dependencies"),
	chop("Deploy docs", { text: "echo docs" }),
	chop("Explain", { kind: "prompt", text: "Explain this branch." }),
	...Array.from({ length: 15 }, (_, index) => chop(`Mine ${index + 1}`)),
];

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("searching the chops panel in a real browser", () => {
	let page: BrowserPage;
	openChopsPage(opened => (page = opened));

	/** Show the panel by its shortcut, with the keyboard in its search box. */
	async function open() {
		await page.pointAt({ x: 5, y: 450 });
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify(CHOPS)} })`);
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
		await page.until(`${STORE}.getState().chops?.list?.chops?.length === 23`, "the chops were read");
		await page.press("K", "ctrlShift");
		await page.until(IN_BOX, "the search box took the keyboard");
	}

	test("the best match is first and picked, its card shows, the arrows move the pick, and Enter runs it, all from the search box", async () => {
		await open();
		await page.type("dep");
		await page.until(`${ROW_NAMES} === "Deploy staging,Deploy docs,Upgrade dependencies,Logs"`, "the best matches came first");
		expect(await page.evaluate<string>(PICKED)).toBe("Deploy staging");
		expect(await page.evaluate<number>(`document.querySelectorAll("#chops-panel .chops-panel-section").length`)).toBe(0);
		await page.until(CARD_OF("Deploy staging"), "the first result's card showed");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll("#chops-panel .chop-row-name mark")].map(mark => mark.textContent)`)).toEqual(["Dep", "Dep", "dep"]);
		// A match in the text shows that part of it under the name.
		expect(await page.evaluate<string>(`document.querySelector("#chops-panel .chop-row-excerpt").textContent`)).toBe("…follow && ssh deploy@staging.example.com");
		expect(await page.evaluate<string>(`document.querySelector("#chops-panel .chop-row-excerpt mark").textContent`)).toBe("dep");
		expect(await page.evaluate<string>(FOOTER)).toBe("↵ Run ↑↓ Move Esc Clear");
		await page.press("ArrowUp");
		expect(await page.evaluate<string>(PICKED)).toBe("Deploy staging");
		await page.press("ArrowDown");
		expect(await page.evaluate<string>(PICKED)).toBe("Deploy docs");
		await page.until(CARD_OF("Deploy docs"), "the next result's card followed");
		expect(await page.evaluate<boolean>(`document.getElementById(document.activeElement.getAttribute("aria-activedescendant"))?.dataset.chopMain === "Deploy docs"`)).toBe(true);
		expect(await page.evaluate<boolean>(IN_BOX)).toBe(true);
		await page.press("Enter");
		await page.until(`${STARTED("Deploy docs")} === 1`, "Enter ran the picked result");
		expect(await page.evaluate<number>(STARTED("Deploy staging"))).toBe(0);
		await page.until(NO_CARD, "its card went");
		expect(await page.evaluate<boolean>(IN_BOX)).toBe(true);
	}, 30_000);

	test("one Escape clears the search and its card, and the panel stays; the footer says where a chop runs again", async () => {
		await open();
		await page.type("dep");
		await page.until(CARD_OF("Deploy staging"), "the card showed");
		await page.press("Escape");
		await page.until(`${QUERY} === "" && ${LISTED} === 8`, "Escape cleared the search");
		await page.until(NO_CARD, "the card went with it");
		expect(await page.evaluate<boolean>(PANEL_SHOWN)).toBe(true);
		expect(await page.evaluate<boolean>(IN_BOX)).toBe(true);
		expect(await page.evaluate<string>(FOOTER)).toStartWith("Runs in ");
		expect(await page.evaluate<boolean>(`${PICKED} === undefined`)).toBe(true);
	}, 30_000);

	test("Down goes from the empty box into the list and Up goes back; typing on a row, capitals too, starts a search in the box", async () => {
		await open();
		await page.press("ArrowDown");
		expect(await page.evaluate<string>(`document.activeElement.dataset.chopMain`)).toBeUndefined();
		expect(await page.evaluate<string>(`document.activeElement.querySelector(".chop-group-word").textContent`)).toBe("Mine");
		await page.press("ArrowUp");
		expect(await page.evaluate<boolean>(IN_BOX)).toBe(true);
		await page.press("ArrowDown");
		await page.press("ArrowDown");
		expect(await page.evaluate<string>(`document.activeElement.dataset.chopMain`)).toBe("Logs");
		await page.press("D", "shift");
		await page.until(IN_BOX, "the search box took the keyboard");
		await page.type("ocs");
		await page.until(`${QUERY} === "Docs"`, "what was typed is in the box, in order");
		await page.until(`${PICKED} === "Deploy docs"`, "the match was picked");
		await page.until(CARD_OF("Deploy docs"), "its card showed");
	}, 30_000);

	test("commands and prompts are searched together, until a kind is chosen", async () => {
		await open();
		await page.type("e");
		await page.until(`${ROW_NAMES}.split(",").includes("Explain") && ${ROW_NAMES}.split(",").includes("Mine 1")`, "both kinds were found");
		await page.click('#chops-panel [data-chop-kind="prompt"]');
		await page.until(`${ROW_NAMES} === "Explain,Review the diff"`, "only the prompts were found");
		await page.click(BOX);
		await page.type("zz");
		await page.until(`document.querySelector("#chops-panel .chops-panel-none h3")?.textContent === "No prompt matches"`, "the panel said no prompt matches");
	}, 30_000);

	test("with no match, New chop opens the form with the name typed, and Enter alone runs nothing", async () => {
		await open();
		await page.type("Seed the database");
		await page.until(`document.querySelector("#chops-panel .chops-panel-none h3")?.textContent === "No chop matches"`, "the panel said nothing matches");
		await page.press("Enter");
		expect(await page.evaluate<number>(`${STORE}.getState().terminals.length`)).toBe(0);
		expect(await page.evaluate<string>(`document.querySelector("#chops-panel .chops-panel-none button").textContent`)).toBe("New chop “Seed the database”");
		await page.click("#chops-panel .chops-panel-none button");
		await page.until(`document.activeElement?.matches(${JSON.stringify(NAME_FIELD)}) === true`, "the form took the keyboard");
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(NAME_FIELD)}).value`)).toBe("Seed the database");
		// Typing in the form is the form's.
		await page.type(" x");
		await page.press("Escape");
		await page.until(`document.querySelector("#chops-panel .chop-editor") === null`, "the list is back");
		expect(await page.evaluate<string>(QUERY)).toBe("Seed the database");
	}, 30_000);

	test("results are not moved: Alt+Down leaves the order and says why", async () => {
		await open();
		await page.type("dep");
		await page.until(`${PICKED} === "Deploy staging"`, "the search found it");
		await page.evaluate(`document.querySelector('#chops-panel [data-chop-main="Deploy staging"]').focus()`);
		await page.press("ArrowDown", "alt");
		await page.until(`[...document.querySelectorAll('#chops-panel [aria-live="polite"]')].some(region => region.textContent.startsWith("Clear the search to move a chop."))`, "the panel said why");
		expect(await page.evaluate<unknown>(`${STORE}.getState().preferences.chopOrder["/work/timber"] ?? null`)).toBeNull();
	}, 30_000);

	test("a result that cannot run says why in the footer, and Enter does nothing", async () => {
		await open();
		await page.evaluate(`(() => { const state = ${STORE}.getState(); const worktree = state.repositories[0].worktrees[1]; state.removals = [{ repository: state.repositories[0].path, worktree, toast: "", status: { kind: "running" } }]; })()`);
		await page.type("dep");
		await page.until(`${PICKED} === "Deploy staging"`, "the search found it");
		const reason = await page.evaluate<string>(`document.querySelector('#chops-panel [aria-label="Run Deploy staging"]').title`);
		expect(reason).not.toBe("");
		expect(await page.evaluate<string>(FOOTER)).toBe(reason);
		await page.press("Enter");
		await Bun.sleep(200);
		expect(await page.evaluate<number>(`${STORE}.getState().terminals.length`)).toBe(0);
	}, 30_000);

	test("in a low window the picked result stays in view with its card, at the narrowest too, and the page never scrolls", async () => {
		await open();
		await page.resize(1300, 420);
		await page.evaluate(`${STORE}.resizeChopsPanel(240)`);
		await page.type("mine");
		await page.until(`${LISTED} === 15`, "the search found fifteen");
		for (let presses = 0; presses < 14; presses++) await page.press("ArrowDown");
		await page.until(`${PICKED} === "Mine 15"`, "the last result was picked");
		await page.until(CARD_OF("Mine 15"), "its card showed after the list scrolled");
		const seen = await page.evaluate<Record<string, boolean>>(`(() => {
			const body = document.querySelector("#chops-panel .chops-panel-body").getBoundingClientRect(), row = document.querySelector("#chops-panel .chop-row.picked").getBoundingClientRect(), card = document.querySelector(".chop-card").getBoundingClientRect();
			return {
				row: row.top >= body.top && row.bottom <= body.bottom,
				card: card.top >= 0 && card.bottom <= innerHeight && card.left >= 0 && card.right <= innerWidth,
				still: document.scrollingElement.scrollHeight <= innerHeight && document.scrollingElement.scrollTop === 0,
			};
		})()`);
		expect(seen).toEqual({ row: true, card: true, still: true });
		await page.resize(1300, 900);
	}, 30_000);

	test("the pointer finds and runs one too", async () => {
		await open();
		await page.click(BUTTON);
		await page.click(BUTTON);
		await page.click(BOX);
		await page.type("docs");
		await page.until(`${PICKED} === "Deploy docs"`, "the search found it");
		await page.click('#chops-panel [aria-label="Run Deploy docs"]');
		await page.until(`${STARTED("Deploy docs")} === 1`, "Run ran it");
	}, 30_000);
});
