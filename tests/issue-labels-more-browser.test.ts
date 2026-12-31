import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * A few labels per issue, with a "+N more" button for the rest (issue 765):
 * a List row shows four, a Board card three, and the button shows the rest
 * of that one issue's labels in place, then hides them again with the
 * keyboard kept on it. Layout and focus need a real browser, so this is
 * skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const TIMBER = JSON.stringify("/work/timber");
const BOARD = `document.querySelector(".issues-board")`;
const ADDED = ["l1", "l2", "l3", "l4", "l5", "l6", "l7", "l8"];
/** Marks the card or row of #41, and of #42 to compare with, so real clicks can find them. */
const mark = (item: string) => `(() => {
	for (const one of ${BOARD}.querySelectorAll(${JSON.stringify(item)})) {
		if (one.textContent.includes("#41")) one.dataset.test = "many";
		else if (one.textContent.includes("#42")) one.dataset.test = "other";
	}
})()`;
const MANY = `${BOARD}.querySelector("[data-test=many]")`;
const OTHER = `${BOARD}.querySelector("[data-test=other]")`;
/** What a card or row shows of its labels now. */
const labelsOf = (item: string) => `({
	chips: [...${item}.querySelectorAll(".label-chip-name")].map(name => name.textContent),
	button: ${item}.querySelector(".label-chip-more")?.textContent ?? null,
	name: ${item}.querySelector(".label-chip-more")?.getAttribute("aria-label") ?? null,
	expanded: ${item}.querySelector(".label-chip-more")?.getAttribute("aria-expanded") ?? null,
	focused: document.activeElement === ${item}.querySelector(".label-chip-more"),
})`;
/** Whether the window stays its own height, every panel scrolling inside it. */
const WINDOW_FITS = "document.scrollingElement.scrollHeight <= innerHeight && document.body.scrollHeight <= innerHeight";

describe.skipIf(browserPath === null || process.platform === "win32")("an issue's labels past the cap", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		// #41 has enhancement and area: issues; eight more make ten.
		await page.evaluate(`${ENGINE}.updateIssue(${TIMBER}, "41", { tracker: "github", addLabels: ${JSON.stringify(ADDED)} })`);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** Opens /work/timber's open issues in a view, read again, with #41's card or row marked. */
	async function showView(view: "list" | "board") {
		const item = view === "list" ? ".issue-row" : ".issue-card";
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardList(${TIMBER}, "open")`);
		await page.evaluate(`${STORE}.pickBoardView(${TIMBER}, ${JSON.stringify(view)})`);
		await page.evaluate(`${STORE}.refreshBoard(${TIMBER})`);
		await page.until(`[...${BOARD}?.querySelectorAll(${JSON.stringify(item)}) ?? []].some(one => one.textContent.includes("#41") && one.querySelector(".label-chip-more") != null)`, `the ${view} showed #41's labels`);
		await page.evaluate(mark(item));
		if (view === "board") await boardDrawn();
	}

	/**
	 * A Board card is drawn at 117 pixels at first and grows to its own height a moment later (its
	 * `content-visibility: auto` in IssueViews.css), moving the cards below it, so a press at where a button
	 * was misses it. Bring #41's button to where the click will need it, then wait until every card in view
	 * ends where its last part does. A card out of view stays at its first height, so only those in view count.
	 */
	async function boardDrawn() {
		// The Changes view's commit graph reads its first page as the window opens (issue 836): wait it out,
		// so its drawing does not land between the cards' measure and the click.
		await page.until(`document.querySelector('.graph-scroll[aria-busy="true"]') == null`, "the commit graph was read");
		await page.evaluate(`${MANY}.querySelector(".label-chip-more").scrollIntoView({ block: "nearest" })`);
		await page.until(`[...${BOARD}.querySelectorAll(".issue-card")].every(card => {
			const box = card.getBoundingClientRect();
			const scroller = card.closest(".board-cards").getBoundingClientRect();
			return box.bottom <= scroller.top || box.top >= scroller.bottom || card.lastElementChild.getBoundingClientRect().bottom <= box.bottom + 1;
		})`, "the cards in view were drawn in full");
	}

	/** Takes labels off #41 or puts them back, then reads the board again. */
	async function relabel(change: "addLabels" | "removeLabels", labels: readonly string[]) {
		await page.evaluate(`${ENGINE}.updateIssue(${TIMBER}, "41", { tracker: "github", ${change}: ${JSON.stringify(labels)} })`);
		await page.evaluate(`${STORE}.refreshBoard(${TIMBER})`);
	}

	test("a List row with ten labels shows four and \"+6 more\", which shows the rest of that row only, and Show less gives the keyboard back", async () => {
		// At the test page's 1300px the List's other columns already need more room than its panel has, so a wider window shows what labels add.
		const [width, height] = await page.evaluate<[number, number]>("[innerWidth, innerHeight]");
		await page.resize(1600, height);
		try {
			await listRow();
		} finally {
			await page.resize(width, height);
		}
	}, 30_000);

	async function listRow() {
		await showView("list");
		const scroll = `${BOARD}.querySelector(".issue-table-scroll")`;
		const measure = `({
			labels: ${MANY}.querySelector(".label-chips").parentElement.getBoundingClientRect().width,
			button: ${MANY}.querySelector(".label-chip-more").getBoundingClientRect().width,
			firstLine: new Set([...${MANY}.querySelectorAll(".label-chips > .label-chip")].map(chip => chip.getBoundingClientRect().top)).size,
			other: ${OTHER}.getBoundingClientRect().height,
			sideways: ${scroll}.scrollWidth > ${scroll}.clientWidth,
			taller: ${MANY}.getBoundingClientRect().height > ${OTHER}.getBoundingClientRect().height,
			fits: ${WINDOW_FITS},
		})`;
		type Sizes = { labels: number; button: number; firstLine: number; other: number; sideways: boolean; taller: boolean; fits: boolean };
		const before = await page.evaluate<Sizes>(measure);
		expect(await page.evaluate(labelsOf(MANY))).toEqual({ chips: ["enhancement", "area: issues", "l1", "l2"], button: "+6 more", name: "Show 6 more labels", expanded: "false", focused: false });
		expect(before).toMatchObject({ firstLine: 1, sideways: false, taller: false, fits: true });
		expect(await page.accessibleName(`[data-test=many] .label-chip-more`)).toBe("Show 6 more labels");

		await page.click(`[data-test=many] .label-chip-more`);
		await page.until(`${MANY}.querySelectorAll(".label-chip-name").length === 10`, "the row showed every label");
		expect(await page.evaluate(labelsOf(MANY))).toEqual({ chips: ["enhancement", "area: issues", ...ADDED], button: "Show less", name: null, expanded: "true", focused: true });
		expect(await page.accessibleName(`[data-test=many] .label-chip-more`)).toBe("Show less");
		// Only this row grows: its first four labels keep their line, so the Labels column keeps room for them, losing at most
		// the button that moved below; the other rows keep their height, and nothing scrolls sideways.
		const after = await page.evaluate<Sizes>(measure);
		expect(after).toMatchObject({ firstLine: 1, other: before.other, sideways: false, taller: true, fits: true });
		expect(after.labels).toBeGreaterThanOrEqual(before.labels - before.button - 5);
		expect(await page.evaluate<number>(`${BOARD}.querySelectorAll(".issue-row .label-chips.open").length`)).toBe(1);

		await page.press("Enter");
		await page.until(`${MANY}.querySelectorAll(".label-chip-name").length === 4`, "Show less hid the rest");
		expect(await page.evaluate(labelsOf(MANY))).toEqual({ chips: ["enhancement", "area: issues", "l1", "l2"], button: "+6 more", name: "Show 6 more labels", expanded: "false", focused: true });
		expect(await page.evaluate<Sizes>(measure)).toEqual(before);

		await page.press(" ");
		await page.until(`${MANY}.querySelectorAll(".label-chip-name").length === 10`, "Space showed every label");
		await page.press(" ");
		await page.until(`${MANY}.querySelectorAll(".label-chip-name").length === 4`, "Space hid them again");
		expect(await page.evaluate<boolean>(`document.activeElement === ${MANY}.querySelector(".label-chip-more")`)).toBe(true);

		// Opened, then down to the cap, the button goes; labels added back start hidden again.
		await page.press(" ");
		await page.until(`${MANY}.querySelectorAll(".label-chip-name").length === 10`, "Space showed every label");
		await relabel("removeLabels", ADDED.slice(2));
		await page.until(`${MANY}.querySelectorAll(".label-chip-name").length === 4 && ${MANY}.querySelector(".label-chip-more") == null`, "four labels left, and no button");
		await relabel("addLabels", ADDED.slice(2));
		await page.until(`${MANY}.querySelector(".label-chip-more") != null`, "the button came back");
		expect(await page.evaluate(labelsOf(MANY))).toMatchObject({ chips: ["enhancement", "area: issues", "l1", "l2"], button: "+6 more", expanded: "false" });
	}

	test("a Board card with ten labels shows three and \"+7 more\", which opens on that card only, and Show less hides them again", async () => {
		await showView("board");
		expect(await page.evaluate(labelsOf(MANY))).toEqual({ chips: ["enhancement", "area: issues", "l1"], button: "+7 more", name: "Show 7 more labels", expanded: "false", focused: false });
		const other = await page.evaluate<number>(`${OTHER}.getBoundingClientRect().height`);

		await page.click(`[data-test=many] .label-chip-more`);
		await page.until(`${MANY}.querySelectorAll(".label-chip-name").length === 10`, "the card showed every label");
		expect(await page.evaluate(labelsOf(MANY))).toEqual({ chips: ["enhancement", "area: issues", ...ADDED], button: "Show less", name: null, expanded: "true", focused: true });
		expect(await page.evaluate<{ open: number; other: number }>(`({ open: ${BOARD}.querySelectorAll(".label-chips.open").length, other: ${OTHER}.getBoundingClientRect().height })`)).toEqual({ open: 1, other });
		// Pressing the button starts no drag and opens no details.
		expect(await page.evaluate<boolean>(`${BOARD}.querySelector(".board-columns.dragging") == null && document.querySelector(".issue-details") == null`)).toBe(true);

		await page.press("Enter");
		await page.until(`${MANY}.querySelectorAll(".label-chip-name").length === 3`, "Show less hid the rest");
		expect(await page.evaluate(labelsOf(MANY))).toEqual({ chips: ["enhancement", "area: issues", "l1"], button: "+7 more", name: "Show 7 more labels", expanded: "false", focused: true });

		await page.press(" ");
		await page.until(`${MANY}.querySelectorAll(".label-chip-name").length === 10`, "Space showed every label");
		await page.press(" ");
		await page.until(`${MANY}.querySelectorAll(".label-chip-name").length === 3`, "Space hid them again");
		expect(await page.evaluate<boolean>(`document.activeElement === ${MANY}.querySelector(".label-chip-more")`)).toBe(true);
	}, 30_000);

	test("in a short window, a card and a row with their labels open scroll inside their panels: the window never scrolls", async () => {
		const [width, height] = await page.evaluate<[number, number]>("[innerWidth, innerHeight]");
		// Short enough that the List of five rows, one of them open, outgrows its panel too.
		await page.resize(1270, 400);
		try {
			const panelScrolls = (panel: string) => `(() => { const box = ${panel}; return box.scrollHeight > box.clientHeight && getComputedStyle(box).overflowY === "auto"; })()`;
			await showView("board");
			await page.click(`[data-test=many] .label-chip-more`);
			await page.until(`${MANY}.querySelectorAll(".label-chip-name").length === 10`, "the card showed every label");
			expect(await page.evaluate<[boolean, boolean]>(`[${WINDOW_FITS}, ${panelScrolls(`${MANY}.closest(".board-cards")`)}]`)).toEqual([true, true]);
			await showView("list");
			// Under the Issues screen's tabs the List is short here: put the button mid-panel, clear of the scrollbar WebKit draws over its bottom edge.
			await page.evaluate(`${MANY}.querySelector(".label-chip-more").scrollIntoView({ block: "center", inline: "nearest" })`);
			await page.click(`[data-test=many] .label-chip-more`);
			await page.until(`${MANY}.querySelectorAll(".label-chip-name").length === 10`, "the row showed every label");
			expect(await page.evaluate<[boolean, boolean]>(`[${WINDOW_FITS}, ${panelScrolls(`${BOARD}.querySelector(".issue-table-scroll")`)}]`)).toEqual([true, true]);
			// Where the List is short of room, the first four labels still keep their line, above the rest.
			expect(await page.evaluate<number>(`new Set([...${MANY}.querySelectorAll(".label-chips > .label-chip")].map(chip => chip.getBoundingClientRect().top)).size`)).toBe(1);
		} finally {
			await page.resize(width, height);
		}
	}, 30_000);
});
