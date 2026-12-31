import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { HISTORY_PAGE } from "../src/shared/commit-history";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The Changes view's commit graph in a real browser, over the mock engine
 * (issue 836): rows with lanes and badges, more read as the list scrolls, a
 * click opens a commit's files and a click on a file its diff in a commit's
 * diff tab, resting on a row shows its commit card (issue 1214), All and a
 * branch from Branches change what is read, and the window never
 * scrolls. The store is tested without a window in
 * ./commit-graph-store.test.ts, and Git itself in ./commit-history.test.ts.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const ROWS = `document.querySelectorAll(".graph-row").length`;
const CARD = `document.querySelector(".commit-card")`;
/** Longer than the card takes to open, or to close. */
const SETTLE = 700;
const row = (at: number) => `.graph-item:nth-child(${at}) .graph-row`;
/**
 * Note each commit whose message is read, and answer each read with `answer`,
 * an expression of `real`, the engine's own answer.
 */
const readsAnswer = (answer: string) => `(() => {
	const engine = ${ENGINE};
	const own = engine.readCommitFiles.bind(engine);
	window.messageReads = [];
	engine.readCommitFiles = async request => {
		window.messageReads.push(request.commit);
		const real = await own(request);
		return ${answer};
	};
})()`;
const LONG = `{ ...real, message: "A subject wrapped\\nonto a second line\\n\\n" + Array.from({ length: 80 }, (_, line) => "Line " + line + " of the body.").join("\\n") }`;
const STILL = `document.scrollingElement.scrollHeight <= window.innerHeight && document.scrollingElement.scrollWidth <= window.innerWidth`;

describe.skipIf(browserPath === null || process.platform === "win32")("the commit graph in a real browser", () => {
	let page: BrowserPage;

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
			const feature = ${STORE}.getState().repositories[0].worktrees[1];
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
		})()`);
		await page.until(`${ROWS} === ${HISTORY_PAGE}`, "the first page of commits showed");
		// The end of the read with a spinner makes the graph read its first page again: let that be over too.
		await page.until(`${STORE}.getState().operations.length === 0 && document.querySelector(".changes-spinner") === null`, "the first reads ended");
		await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
		await page.until(`document.querySelector('.graph-scroll[aria-busy="false"]') !== null`, "the graph read its first page again");
	}, 30_000);

	test("the rows show the lanes, the worktree's branch, its pull request, and who and when; scrolling reads the next page, and the window stays its height", async () => {
		const first = await page.evaluate<{ badges: string[]; who: string; lanes: number }>(`(() => {
			const row = document.querySelector(".graph-row");
			return { badges: [...row.querySelectorAll(".graph-badge")].map(badge => badge.className), who: row.querySelector(".graph-who").textContent, lanes: row.querySelectorAll(".graph-lanes circle").length };
		})()`);
		expect(first.badges).toContain("graph-badge branch current");
		expect(first.lanes).toBe(1);
		expect(first.who).toMatch(/ · \S+$/);
		expect(await page.evaluate<string>(`getComputedStyle(document.querySelector(".graph-scroll")).position`)).toBe("relative");
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
		const asked = await page.evaluate<number>(`${ENGINE}.historyRequests().length`);
		await page.evaluate(`(() => { const scroll = document.querySelector(".graph-scroll"); scroll.scrollTop = scroll.scrollHeight; })()`);
		await page.until(`${ROWS} > ${HISTORY_PAGE}`, "the next page showed");
		// The next page is read from the tips the first pinned, after the rows already shown.
		expect(await page.evaluate<unknown>(`${ENGINE}.historyRequests()[${asked}]`)).toMatchObject({ skip: HISTORY_PAGE, tips: expect.any(Array) });
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
	}, 30_000);

	test("a click on a commit lists its files, and a click on a file opens its diff in a commit's diff tab, with Next file", async () => {
		// The first row, by itself: a click at a point could land on another row while the list still lays out.
		await page.evaluate(`document.querySelector(".graph-row").click()`);
		await page.until(`document.querySelectorAll(".graph-file").length > 1`, "the commit's files showed");
		expect(await page.evaluate<boolean>(`document.querySelector(".graph-item").classList.contains("opened") && document.querySelector(".graph-row").getAttribute("aria-expanded") === "true"`)).toBe(true);
		const name = await page.evaluate<string>(`document.querySelector(".graph-file .change-file-name").textContent`);
		await page.click(".graph-file");
		await page.until(`document.querySelector(".commit-diff .diff-line.added") !== null`, "the commit's diff showed");
		expect(await page.evaluate<string>(`document.querySelector(".commit-diff .diff-path").textContent`)).toEndWith(name);
		await page.click(`.commit-diff button[aria-label="Next file"]`);
		await page.until(`!document.querySelector(".commit-diff .diff-path").textContent.endsWith(${JSON.stringify(name)})`, "Next file went on");
		await page.click(".commit-diff .diff-close");
		await page.until(`document.querySelector(".commit-diff") === null`, "the tab closed");
		// The graph is read-only: nothing was committed, staged, or written.
		expect(await page.evaluate<number>(`${ENGINE}.commits().length`)).toBe(0);
	}, 30_000);

	test("All reads every branch, and a branch from Branches shows that branch until cleared; folded, the graph reads nothing", async () => {
		await page.evaluate(`[...document.querySelectorAll(".graph-head .mode-option")].find(option => option.textContent === "All").click()`);
		await page.until(`${ENGINE}.historyRequests().at(-1).scope === "all"`, "All was read");
		await page.evaluate(`document.querySelector('[data-section-head="branches"] .section-fold').click()`);
		await page.until(`document.querySelector(".facts-row") !== null`, "the branches showed");
		const branch = await page.evaluate<string>(`document.querySelector(".facts-row .facts-name").textContent`);
		await page.click(".facts-row");
		await page.until(`document.querySelector(".worktree-menu") !== null`, "the branch's menu opened");
		// Show in graph is the entry before the last, Delete branch.
		await page.press("End");
		await page.press("ArrowUp");
		await page.press("Enter");
		await page.until(`${ENGINE}.historyRequests().at(-1).ref === ${JSON.stringify(branch)}`, "the branch was read");
		expect(await page.evaluate<string>(`document.querySelector(".graph-ref-name").textContent`)).toBe(branch);
		await page.click(".graph-ref-clear");
		await page.until(`${ENGINE}.historyRequests().at(-1).scope === "branch"`, "This branch was read again");
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
		await page.evaluate(`document.querySelector(".graph-head .section-fold").click()`);
		await page.until(`document.querySelector(".graph-row") === null`, "the graph folded");
		const asked = await page.evaluate<number>(`${ENGINE}.historyRequests().length`);
		await page.evaluate(`${STORE}.reloadRepository(${STORE}.getState().repositories[0].path)`);
		await Bun.sleep(200);
		expect(await page.evaluate<number>(`${ENGINE}.historyRequests().length`)).toBe(asked);
	}, 30_000);

	/** Every box of the card is inside the window. */
	const INSIDE = `(() => { const box = ${CARD}.getBoundingClientRect(); return box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight; })()`;
	const middle = (selector: string) => page.evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`);
	const scrolled = () => page.evaluate<number>(`document.querySelector(".graph-scroll").scrollTop`);

	test("the pointer crossing many rows reads nothing; resting on one shows its whole message in a card that stays under the pointer, scrolls by itself, and closes on Escape", async () => {
		await page.evaluate(readsAnswer(LONG));
		// Only rows in sight: hovering one out of sight would scroll the list first.
		for (let at = 1; at <= 4; at++) await page.hover(row(at));
		await page.until(`${CARD}?.textContent.includes("Line 79 of the body.")`, "the card showed the whole message");
		expect(await page.evaluate<number>(`new Set(window.messageReads).size`)).toBe(1);
		expect(await page.evaluate<string>(`${CARD}.querySelector(".commit-card-subject").textContent`)).toBe("A subject wrapped");
		expect(await page.evaluate<string>(`${CARD}.querySelector(".commit-card-body").textContent`)).toStartWith("onto a second line");
		expect(await page.evaluate<boolean>(`${CARD}.matches(":popover-open") && ${CARD}.scrollHeight > ${CARD}.clientHeight`)).toBe(true);
		expect(await page.evaluate<boolean>(INSIDE)).toBe(true);
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(row(4))}).title === ""`)).toBe(true);
		const at = await middle(".commit-card");
		await page.pointAt(at);
		await Bun.sleep(SETTLE);
		await page.wheelAt(at, 200);
		await page.until(`${CARD}.scrollTop > 0`, "the wheel scrolled the card");
		// At its end the card keeps the wheel.
		for (let turn = 0; turn < 12; turn++) await page.wheelAt(at, 400);
		await Bun.sleep(SETTLE);
		expect(await scrolled()).toBe(0);
		expect(await page.evaluate<boolean>(`${CARD} !== null`)).toBe(true);
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
		await page.press("Escape");
		await page.until(`${CARD} === null`, "Escape closed the card");
	}, 30_000);

	test("a wheel over a card with nothing to scroll leaves the rows where they are; leaving closes it, and a click closes it and lists only files", async () => {
		await page.hover(row(1));
		await page.until(`${CARD}?.querySelector(".commit-card-note") === null`, "the card read its message");
		const at = await middle(".commit-card");
		await page.pointAt(at);
		await page.wheelAt(at, 300);
		await Bun.sleep(SETTLE);
		expect(await scrolled()).toBe(0);
		expect(await page.evaluate<boolean>(`${CARD} !== null`)).toBe(true);
		await page.hover(".changes-panel-body");
		await page.until(`${CARD} === null`, "leaving closed the card");
		await page.hover(row(1));
		await page.until(`${CARD} !== null`, "the card showed again");
		await page.click(row(1));
		await page.until(`document.querySelectorAll(".graph-file").length > 0`, "the files showed");
		await Bun.sleep(SETTLE);
		expect(await page.evaluate<boolean>(`${CARD} === null && document.querySelector(".graph-opened-head, .graph-opened-body") === null`)).toBe(true);
	}, 30_000);

	test("a row moved from under the pointer without a scroll takes its card with it, and the pointer leaves the keyboard's card open", async () => {
		// The first row's files wait, so they push the rows under it down once the pointer rests on the second.
		await page.evaluate(`(() => {
			const engine = ${ENGINE};
			const own = engine.readCommitFiles.bind(engine);
			let held = true;
			engine.readCommitFiles = async request => {
				const real = await own(request);
				if (!held) return real;
				held = false;
				return new Promise(answer => { window.answerFiles = () => answer(real); });
			};
		})()`);
		await page.click(row(1));
		await page.hover(row(2));
		await page.until(`${CARD} !== null`, "the second row's card showed");
		await page.evaluate(`window.answerFiles()`);
		await page.until(`${CARD} === null`, "the card went with its row");
		await page.hover(".changes-panel-body");
		await page.evaluate(`document.querySelector(".graph-row").focus()`);
		await page.press("ArrowDown");
		await page.until(`${CARD} !== null`, "the keyboard's card showed");
		await page.hover(".graph-head");
		await page.hover(row(1));
		await page.hover(".changes-panel-body");
		await Bun.sleep(SETTLE);
		expect(await page.evaluate<boolean>(`${CARD} !== null`)).toBe(true);
	}, 30_000);

	test("the card says it reads the message, then why it could not", async () => {
		await page.evaluate(readsAnswer(`new Promise(answer => { window.answerRead = () => answer({ outcome: "failed", message: "Git stopped" }); })`));
		await page.hover(row(1));
		await page.until(`${CARD}?.textContent.includes("Reading the message")`, "the card showed before the answer");
		await page.evaluate(`window.answerRead()`);
		await page.until(`${CARD}.querySelector(".commit-card-note.problem")?.textContent === "Git stopped"`, "the card said why");
	}, 30_000);

	test("arrow keys past the rows in sight read one message, for the row they stop on; Tab goes into its card, and Escape comes back", async () => {
		await page.evaluate(readsAnswer(LONG));
		await page.evaluate(`document.querySelector(".graph-row").focus()`);
		for (let step = 0; step < 30; step++) await page.press("ArrowDown");
		await page.until(`${CARD} !== null`, "the card of the focused row showed");
		await Bun.sleep(SETTLE);
		// The page is a development build, whose effects run twice: count the commits read, not the calls.
		expect(await page.evaluate<number>(`new Set(window.messageReads).size`)).toBe(1);
		expect(await page.evaluate<boolean>(`${CARD}.previousElementSibling === document.activeElement && document.activeElement === document.querySelectorAll(".graph-row")[30]`)).toBe(true);
		expect(await scrolled()).toBeGreaterThan(0);
		expect(await page.evaluate<boolean>(`document.getElementById(document.activeElement.getAttribute("aria-describedby")).textContent.includes("Line 79 of the body.")`)).toBe(true);
		await page.press("Tab");
		await page.until(`document.activeElement === ${CARD}`, "Tab went into the card");
		await Bun.sleep(SETTLE);
		await page.press("Escape");
		await page.until(`${CARD} === null`, "Escape closed the card");
		await Bun.sleep(SETTLE);
		expect(await page.evaluate<boolean>(`document.activeElement === document.querySelectorAll(".graph-row")[30] && ${CARD} === null && document.querySelector(".side-panel") !== null`)).toBe(true);
	}, 30_000);

	test("Escape is left to the part that has the keyboard outside the panel, and hides only the card of a panel lying on top", async () => {
		await page.evaluate(`window.addEventListener("keydown", event => { window.escapeTaken = event.defaultPrevented; })`);
		// An earlier test may have left the pointer on the first row, where WebKit reports no move.
		await page.hover(".changes-panel-body");
		await page.hover(row(1));
		await Bun.sleep(SETTLE);
		await page.until(`${CARD} !== null`, "the card showed");
		await page.evaluate(`document.activeElement.blur()`);
		await page.press("Escape");
		await page.until(`${CARD} === null`, "the card closed");
		expect(await page.evaluate<boolean>(`window.escapeTaken`)).toBe(false);
		await page.resize(700, 900);
		await page.until(`document.querySelector(".side-panel.overlay") !== null`, "the panel lay on top");
		await page.evaluate(`document.querySelector(".graph-row").focus()`);
		await page.press("ArrowDown");
		await page.until(`${CARD} !== null`, "the card showed");
		expect(await page.evaluate<boolean>(INSIDE)).toBe(true);
		await page.press("Escape");
		await page.until(`${CARD} === null`, "the card closed");
		expect(await page.evaluate<boolean>(`document.querySelector(".side-panel.overlay") !== null`)).toBe(true);
	}, 30_000);

	test("Settings turns the card off at once: a row has its tooltip again, and a click shows the message above the files", async () => {
		await page.evaluate(readsAnswer(LONG));
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "layout" })`);
		const toggle = `[...document.querySelectorAll("label.check")].find(label => label.textContent.startsWith("Show commit details on hover")).querySelector("input")`;
		await page.until(`document.querySelector("dialog[open] label.check") !== null`, "Settings opened");
		expect(await page.evaluate<boolean>(`${toggle}.checked`)).toBe(true);
		await page.evaluate(`${toggle}.click()`);
		await page.until(`${STORE}.getState().preferences.commitDetailsOnHover === false`, "the choice was saved");
		await page.evaluate(`document.querySelector("dialog[open]").close()`);
		await page.until(`document.querySelector("dialog[open]") === null && document.querySelector(".graph-row").title !== ""`, "the rows had their tooltips");
		await page.hover(row(1));
		await Bun.sleep(SETTLE);
		expect(await page.evaluate<boolean>(`${CARD} === null && window.messageReads.length === 0`)).toBe(true);
		await page.click(row(1));
		await page.until(`document.querySelector(".graph-opened-body")?.textContent.includes("Line 79 of the body.")`, "the message showed above the files");
		expect(await page.evaluate<boolean>(`document.querySelector(".graph-opened-head") !== null`)).toBe(true);
	}, 30_000);

	test("This branch and All each say what they show", async () => {
		const notes = await page.evaluate<string[]>(`[...document.querySelectorAll(".graph-head .mode-option")].map(option => option.title)`);
		expect(notes).toEqual(["Every commit the current branch contains.", "Also the commits of every other local branch, remote branch, tag, and worktree."]);
	}, 30_000);

	test("in a short window the graph's heading stays in sight, the foot scrolls to Review's, and the window never scrolls", async () => {
		await page.resize(1400, 420);
		await page.until(`window.innerHeight === 420`, "the window was short");
		const boxes = await page.evaluate<{ graph: number; review: number; panel: number; files: number }>(`(() => {
			const box = selector => document.querySelector(selector).getBoundingClientRect();
			const graph = box(".graph-head").bottom;
			document.querySelector(".review-head").scrollIntoView({ block: "nearest" });
			return { graph, review: box(".review-panel .review-head").bottom, panel: box(".changes-panel").bottom, files: box(".changes-panel-body").height };
		})()`);
		expect(boxes.graph).toBeLessThanOrEqual(boxes.panel);
		expect(boxes.review).toBeLessThanOrEqual(boxes.panel + 1);
		expect(boxes.files).toBeGreaterThanOrEqual(72);
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
	}, 30_000);
});
