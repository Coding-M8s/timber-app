import { describe, expect, test } from "bun:test";
import { sampleReviewRound } from "../src/mainview/engine/mock-review-artifacts";
import { type BrowserPage, browserPath, openSidebarPageForEach } from "./support/browser";

/**
 * What each finding took off the score, and the score bar (issue 1176), in a
 * real browser over the mock engine: the total on a finding's card with its
 * reasons a click or a key away, the deductions that lead to their findings,
 * a review from before deductions named findings, and the bar that keeps the
 * score in view without covering what is scrolled to. Skipped where no
 * browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const WORKTREE = "/work/timber-worktrees/feat-github-issue-lookup";
const PANEL = `document.querySelector(".report-tab")`;
const CARD = (slug: string) => `document.querySelector('[data-finding="${slug}"]')`;
const POINTS = (slug: string) => `${CARD(slug)}.querySelector(".report-points-button")`;
const WHY = (slug: string) => `[...${CARD(slug)}.querySelectorAll(".report-why li")].map(item => [...item.children].map(part => part.textContent))`;
const FOLD = `[...document.querySelectorAll(".report-details")].find(fold => fold.querySelector("summary").textContent === "How the score was reached")`;
const LINK = (reason: string) => `[...${FOLD}.querySelectorAll("button")].find(button => button.textContent === ${JSON.stringify(reason)})`;
const ROW = `document.querySelector(".report-score-bar")`;
const SHOWN = `getComputedStyle(${ROW}).visibility === "visible"`;
/** What each card says about points: its button's or its words' text, or null for nothing. */
const ON_CARDS = `[...document.querySelectorAll(".report-finding")].map(card => card.querySelector(".report-points-button, .report-no-points")?.textContent ?? null)`;

describe.skipIf(browserPath === null || process.platform === "win32")("the points of a review", () => {
	let page: BrowserPage;

	const ID = `${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(WORKTREE)}).id`;
	const settle = () => page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(null))))");

	/** Click what an expression finds, with the real pointer. */
	async function click(expression: string) {
		await page.evaluate(`(() => { document.querySelector("[data-test]")?.removeAttribute("data-test"); (${expression}).setAttribute("data-test", "it"); })()`);
		await page.click(`[data-test="it"]`);
	}

	async function pickRound(round: number, verdict: string) {
		await page.evaluate(`(() => {
			const select = document.querySelector(".report-round-select");
			Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "${round}");
			select.dispatchEvent(new Event("change", { bubbles: true }));
		})()`);
		await page.until(`document.querySelector(".report-verdict")?.textContent === ${JSON.stringify(verdict)}`, `round ${round} showed`);
		await settle();
	}

	async function publish(round: Record<string, unknown>, verdict: string) {
		await page.evaluate(`void ${ENGINE}.publishReviewRound(${JSON.stringify(WORKTREE)}, ${JSON.stringify(round)})`);
		await page.evaluate(`${STORE}.syncReview(${ID}).then(() => null)`);
		await page.until(`document.querySelector(".report-verdict")?.textContent === ${JSON.stringify(verdict)}`, "the new round came in");
		await settle();
	}

	openSidebarPageForEach(opened => {
		page = opened;
	}, async () => {
		await page.resize(1270, 520);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`void ${STORE}.select(${ID})`);
		await page.until(`document.querySelector("#tab-review") != null`, "the Review tab was there");
		await page.click("#tab-review");
		await page.until(`document.querySelector(".report-sync")?.classList.contains("in-step")`, "the review showed, synced once");
		await settle();
	});

	test("a finding shows its total, and a click or a key shows and hides the reasons", async () => {
		expect(await page.evaluate(ON_CARDS)).toEqual(["-15", "-4", "no points off", "no points off", "no points off"]);
		const button = POINTS("backoff-unbounded");
		expect(await page.evaluate(`[${button}.getAttribute("aria-label"), ${button}.getAttribute("aria-expanded")]`)).toEqual(["15 points off the score. Show why", "false"]);
		await click(button);
		const reasons = [["-12", "Backoff grows without a limit."], ["-3", "A person cannot stop a retry that waits."]];
		expect(await page.evaluate(WHY("backoff-unbounded"))).toEqual(reasons);
		expect(await page.evaluate(`document.getElementById(${button}.getAttribute("aria-controls")) === ${CARD("backoff-unbounded")}.querySelector(".report-why")`)).toBe(true);
		await click(button);
		expect(await page.evaluate(WHY("backoff-unbounded"))).toEqual([]);

		await page.evaluate(`${button}.focus()`);
		await page.press("Enter");
		await page.until(`${button}.getAttribute("aria-expanded") === "true"`, "Enter showed the reasons");
		expect(await page.evaluate(`document.activeElement === ${button}`)).toBe(true);

		// Open again after another tab, as the sections are (issue 1175).
		await page.click("#tab-workspace");
		await page.until(`${PANEL} == null`, "the Workspace tab showed");
		await page.click("#tab-review");
		await page.until(`${PANEL} != null`, "the review showed again");
		expect(await page.evaluate(WHY("backoff-unbounded"))).toEqual(reasons);
	}, 30_000);

	test("a new round starts with the reasons closed, on a finding it still has", async () => {
		await click(POINTS("backoff-unbounded"));
		expect(await page.evaluate(`${WHY("backoff-unbounded")}.length`)).toBe(2);
		await publish({ ...sampleReviewRound(2), score: { value: 80, deductions: [{ points: 20, reason: "Still no limit.", finding: "backoff-unbounded" }] } }, "Needs changes80 / 100");
		expect(await page.evaluate(`[${POINTS("backoff-unbounded")}.textContent, ${WHY("backoff-unbounded")}.length]`)).toEqual(["-20", 0]);
	}, 30_000);

	test("a linked deduction leads to its finding, clear of the bar and marked for a moment, at the largest text too", async () => {
		// Enough under it that the finding can come to the top.
		await page.resize(1270, 400);
		for (const size of [1, 1.5]) {
			await page.evaluate(`void ${STORE}.savePreferences({ reviewTextSize: ${size} })`);
			await page.evaluate(`void (${PANEL}.scrollTop = 0)`);
			await page.evaluate(`void (${FOLD}.open = true)`);
			await settle();
			await click(LINK("No test covers a slow remote."));
			await page.until(SHOWN, "the score bar showed");
			const at = await page.evaluate<Record<string, unknown>>(`({
				gap: ${CARD("slow-remote-test")}.getBoundingClientRect().top - ${ROW}.getBoundingClientRect().bottom,
				focused: document.activeElement === ${CARD("slow-remote-test")},
				marked: ${CARD("slow-remote-test")}.getAnimations().length,
			})`);
			expect(at).toMatchObject({ focused: true, marked: 1 });
			expect(at.gap).toBeGreaterThan(2);
			expect(at.gap).toBeLessThan(20);
			await page.until(`${CARD("slow-remote-test")}.getAnimations().length === 0`, "the mark went");
		}
	}, 30_000);

	test("a deduction for no finding is marked, and is not a link", async () => {
		await page.evaluate(`void (${FOLD}.open = true)`);
		expect(await page.evaluate(`[...${FOLD}.querySelectorAll("li")].map(item => [item.textContent, item.querySelector("button") !== null])`)).toEqual([
			["-12Backoff grows without a limit.", true], ["-3A person cannot stop a retry that waits.", true], ["-4No test covers a slow remote.", true],
			["-3Retrying a slow remote is only partly done. (not from a finding)", false],
		]);
	}, 30_000);

	test("a review without links shows no points on its cards and marks nothing, and each round has its own", async () => {
		await pickRound(1, "Blocked54 / 100");
		expect(await page.evaluate(ON_CARDS)).toEqual([null, null]);
		expect(await page.evaluate(`[...${FOLD}.querySelectorAll("li")].map(item => item.textContent)`)).toEqual(["-30Requests fail at start.", "-16No test reads the config."]);
		expect(await page.evaluate(`${FOLD}.querySelectorAll("button").length`)).toBe(0);
		expect(await page.evaluate(`${ROW}.textContent`)).toBe("Blocked54 / 100Back to top");

		// A newer round with other points: the one before it keeps its own.
		await pickRound(2, "Needs changes78 / 100");
		const next = { ...sampleReviewRound(2), score: { value: 93, deductions: [{ points: 7, reason: "The name is long.", finding: "backoff-name" }] } };
		await publish(next, "Needs changes93 / 100");
		expect(await page.evaluate(ON_CARDS)).toEqual(["no points off", "no points off", "no points off", "-7", "no points off"]);
		await pickRound(2, "Needs changes78 / 100");
		expect(await page.evaluate(ON_CARDS)).toEqual(["-15", "-4", "no points off", "no points off", "no points off"]);
		expect(await page.evaluate(`${ROW}.textContent`)).toBe("Needs changes78 / 100Back to top");
	}, 30_000);

	test("the score bar shows only while the score box is out of view, at the top edge, moves nothing, and Back to top goes back", async () => {
		expect(await page.evaluate(SHOWN)).toBe(false);
		const height = await page.evaluate<number>(`${PANEL}.scrollHeight`);
		// A sliver of the box is still in view: no bar.
		await page.evaluate(`void (${PANEL}.scrollTop += document.querySelector(".report-verdict").getBoundingClientRect().bottom - ${PANEL}.getBoundingClientRect().top - 3)`);
		await settle();
		await settle();
		expect(await page.evaluate(SHOWN)).toBe(false);
		await page.evaluate(`void (${PANEL}.scrollTop += 10)`);
		await page.until(SHOWN, "the bar showed");
		expect(await page.evaluate(`${ROW}.textContent`)).toBe("Needs changes78 / 100Back to top");
		expect(await page.evaluate(`(() => { const row = ${ROW}.getBoundingClientRect(), panel = ${PANEL}.getBoundingClientRect(); return [Math.round(row.top - panel.top), Math.round(row.left - panel.left), Math.round(row.width - ${PANEL}.clientWidth)]; })()`)).toEqual([0, 0, 0]);
		expect(await page.evaluate<number>(`${PANEL}.scrollHeight`)).toBe(height);
		// Drawn over the report, not under it, and the wheel over it still scrolls the report.
		const MIDDLE = (part: string) => `(() => { const box = ${part}.getBoundingClientRect(); return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) }; })()`;
		const button = await page.evaluate<{ x: number; y: number }>(MIDDLE(`${ROW}.querySelector("button")`));
		expect(await page.evaluate(`document.elementFromPoint(${button.x}, ${button.y}).textContent`)).toBe("Back to top");
		const before = await page.evaluate<number>(`${PANEL}.scrollTop`);
		await page.wheelAt(await page.evaluate(MIDDLE(ROW)), 100);
		await page.until(`${PANEL}.scrollTop > ${before} + 50`, "the wheel over the bar scrolled the report");

		await page.clickAt(button);
		await page.until(`!(${SHOWN})`, "the bar went");
		expect(await page.evaluate(`[${PANEL}.scrollTop, document.activeElement === document.querySelector(".report-verdict")]`)).toEqual([0, true]);
	}, 30_000);

	test("the bar covers nothing the keyboard goes to, backwards through the report", async () => {
		await page.evaluate(`void (${PANEL}.scrollTop = ${PANEL}.scrollHeight)`);
		await page.until(SHOWN, "the bar showed");
		await page.evaluate(`[...${PANEL}.querySelectorAll(".report-question textarea")].at(-1).focus({ preventScroll: true })`);
		let checked = 0;
		for (let step = 0; step < 40; step++) {
			await page.press("Tab", "shift");
			await settle();
			const overlap = await page.evaluate<number | null>(`(() => {
				const at = document.activeElement;
				if (!${PANEL}.contains(at) || ${ROW}.contains(at) || !(${SHOWN})) return null;
				return ${ROW}.getBoundingClientRect().bottom - (at.closest(".report-choice") ?? at).getBoundingClientRect().top;
			})()`);
			if (overlap === null) continue;
			expect(overlap).toBeLessThanOrEqual(0);
			checked++;
		}
		expect(checked).toBeGreaterThan(5);
	}, 30_000);

	test("Tab onto Back to top does not move the report", async () => {
		await page.evaluate(`void (${PANEL}.scrollTop = 400)`);
		await page.until(SHOWN, "the bar showed");
		await page.evaluate(`document.querySelector("#tab-review").focus()`);
		for (let step = 0; step < 5 && !await page.evaluate(`${ROW}.contains(document.activeElement)`); step++) await page.press("Tab");
		await settle();
		expect(await page.evaluate(`[${ROW}.contains(document.activeElement), ${PANEL}.scrollTop]`)).toEqual([true, 400]);
	}, 30_000);

	test("a review without a score has no bar and no points", async () => {
		const { score: _score, ...unscored } = sampleReviewRound(2);
		await publish(unscored, "Needs changes");
		await page.evaluate(`void (${PANEL}.scrollTop = ${PANEL}.scrollHeight)`);
		await settle();
		expect(await page.evaluate(ROW)).toBeNull();
		expect(await page.evaluate(ON_CARDS)).toEqual([null, null, null, null, null]);
	}, 30_000);

	test("the points, the reasons, and the bar follow the review text size", async () => {
		await click(POINTS("backoff-unbounded"));
		await page.evaluate(`void (${PANEL}.scrollTop = ${PANEL}.scrollHeight)`);
		await page.until(SHOWN, "the bar showed");
		const sizes = () => page.evaluate<number[]>(`[${POINTS("backoff-unbounded")}, ${CARD("backoff-unbounded")}.querySelector(".report-why li"), ${CARD("lookup-cache")}.querySelector(".report-no-points"), ${ROW}, ${ROW}.querySelector("button")].map(part => parseFloat(getComputedStyle(part).fontSize)).concat(${ROW}.offsetHeight)`);
		const before = await sizes();
		await page.evaluate(`void ${STORE}.savePreferences({ reviewTextSize: 1.5 })`);
		await page.until(`parseFloat(getComputedStyle(${PANEL}).fontSize) > 19`, "the text grew");
		const after = await sizes();
		for (const [index, size] of before.entries()) expect(after[index]! / size).toBeCloseTo(1.5, 1);
	}, 30_000);
});
