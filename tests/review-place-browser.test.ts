import { describe, expect, test } from "bun:test";
import { sampleReviewRound } from "../src/mainview/engine/mock-review-artifacts";
import { type BrowserPage, browserPath, openSidebarPageForEach } from "./support/browser";

/**
 * Coming back to where the person left off in a worktree's review (issue
 * 1175), in a real browser over the mock engine: from another tab, from a
 * finding's diff, and from another worktree, each with its own place, with
 * the sections that were open open again. The place is a part of the report
 * and its offset, so it holds when the text wraps again, and a sync or a
 * saved decision above the view does not move it. Another round starts at
 * the top. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const FIRST = "/work/timber-worktrees/feat-github-issue-lookup";
const SECOND = "/work/timber-worktrees/fix-macos-portability";
const PANEL = `document.querySelector(".report-tab")`;
const CARD = (title: string) => `[...document.querySelectorAll(".report-finding")].find(card => card.querySelector(".report-finding-title").textContent === ${JSON.stringify(title)})`;
const FOLD = (title: string) => `[...document.querySelectorAll(".report-details")].find(fold => fold.querySelector("summary").textContent.startsWith(${JSON.stringify(title)}))`;
/** How far a finding's title is below the panel's top edge. */
const TITLE_AT = (title: string) => `${CARD(title)}.querySelector(".report-finding-title").getBoundingClientRect().top - ${PANEL}.getBoundingClientRect().top`;

/** The sample's second round, its first finding long enough to wrap over many lines. */
function longRound(): Record<string, unknown> {
	const round = sampleReviewRound(2) as { findings: Record<string, unknown>[] };
	const long = "The retry waits twice as long each time, and nothing stops it from waiting for hours when the remote never answers. ".repeat(12);
	return { ...round, findings: round.findings.map((finding, index) => index === 0 ? { ...finding, problem: long } : finding) };
}

describe.skipIf(browserPath === null || process.platform === "win32")("the place in a review", () => {
	let page: BrowserPage;

	const idOf = (path: string) => `${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(path)}).id`;
	const select = (path: string) => page.evaluate(`void ${STORE}.select(${idOf(path)})`);
	/** Two frames, so a scroll's event and every size change were heard. */
	const settle = () => page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(null))))");
	const publish = (path: string, round: Record<string, unknown>) => page.evaluate(`void ${ENGINE}.publishReviewRound(${JSON.stringify(path)}, ${JSON.stringify(round)})`);
	const sync = (path: string) => page.evaluate(`${STORE}.syncReview(${idOf(path)}).then(() => null)`);

	/** Show the Review tab of the worktree selected, by a click on its tab. */
	async function showReview() {
		await page.until(`document.querySelector("#tab-review") != null`, "the Review tab was there");
		await page.click("#tab-review");
		await page.until(`${PANEL} != null`, "the review showed");
		await settle();
	}

	/** Scroll the report, as the wheel would, so a finding's title is `offset` pixels below the panel's top. */
	async function scrollTo(title: string, offset: number) {
		await page.evaluate(`void (${PANEL}.scrollTop += ${TITLE_AT(title)} - ${offset})`);
		await settle();
		const at = await titleAt(title);
		expect(Math.abs(at - offset)).toBeLessThan(2);
		return at;
	}
	const titleAt = (title: string) => page.evaluate<number>(TITLE_AT(title));
	const scrollTop = () => page.evaluate<number>(`${PANEL}.scrollTop`);

	async function pickRound(round: number, verdict: string) {
		await page.evaluate(`(() => {
			const select = document.querySelector(".report-round-select");
			Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "${round}");
			select.dispatchEvent(new Event("change", { bubbles: true }));
		})()`);
		await page.until(`document.querySelector(".report-verdict")?.textContent.startsWith(${JSON.stringify(verdict)})`, `round ${round} showed`);
		await settle();
	}

	openSidebarPageForEach(opened => {
		page = opened;
	}, async () => {
		await page.resize(1270, 520);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await publish(FIRST, longRound());
		await publish(SECOND, longRound());
		await select(FIRST);
		await showReview();
		await page.until(`document.querySelectorAll(".report-round-select option").length === 3 && document.querySelector(".report-sync").classList.contains("in-step")`, "the long round came in");
		await settle();
	});

	test("another tab and back shows the same place, by the wheel too", async () => {
		const at = await scrollTo("Lookups are not cached", 40);
		await page.click("#tab-workspace");
		await page.until(`${PANEL} == null`, "the Workspace tab showed");
		await showReview();
		expect(await titleAt("Lookups are not cached")).toBeCloseTo(at, 0);

		const box = await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${PANEL}.getBoundingClientRect(); return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) }; })()`);
		const before = await scrollTop();
		await page.wheelAt(box, 150);
		await page.until(`${PANEL}.scrollTop > ${before} + 100`, "the wheel scrolled the report");
		await Bun.sleep(300);
		const wheeled = await titleAt("Lookups are not cached");
		await page.click("#tab-pull-request");
		await page.until(`${PANEL} == null`, "the Pull request tab showed");
		await showReview();
		expect(await titleAt("Lookups are not cached")).toBeCloseTo(wheeled, 0);
	}, 30_000);

	test("a finding's path:line and back shows the same finding", async () => {
		// Its path:line, above the title, clear of the room for the score bar: a click scrolls it out of that first.
		await scrollTo("No test for a slow remote", 90);
		await page.evaluate(`${CARD("No test for a slow remote")}.querySelector(".report-place").setAttribute("data-test", "place")`);
		await page.click(`[data-test="place"]`);
		await page.until(`document.querySelector(".changes-diff") != null`, "the diff showed");
		await showReview();
		expect(await titleAt("No test for a slow remote")).toBeCloseTo(90, 0);
	}, 30_000);

	test("each worktree keeps its own place", async () => {
		const first = await scrollTo("Lookups are not cached", 40);
		await select(SECOND);
		await showReview();
		await page.until(`${CARD("No test for a slow remote")} != null`, "the other worktree's review showed");
		// Never seen before, so at its top.
		expect(await scrollTop()).toBe(0);
		const second = await scrollTo("No test for a slow remote", 25);
		await select(FIRST);
		await showReview();
		expect(await titleAt("Lookups are not cached")).toBeCloseTo(first, 0);
		await select(SECOND);
		await showReview();
		expect(await titleAt("No test for a slow remote")).toBeCloseTo(second, 0);
	}, 30_000);

	test("sections that were open are open again, with the pictures read, and the place under them holds", async () => {
		for (const title of ["How the score", "Evidence", "Checked and dismissed"]) await page.evaluate(`${FOLD(title)}.querySelector("summary").click()`);
		await page.until(`document.querySelector(".report-shot img")?.complete`, "the picture was read");
		await settle();
		const FOLLOW_UP = `[...document.querySelectorAll(".report-list li")].find(item => item.textContent === "Share the backoff with the fetcher.").getBoundingClientRect().top - ${PANEL}.getBoundingClientRect().top`;
		// Past the picture, which is read again and grows after the report shows.
		await page.resize(1270, 330);
		await page.evaluate(`void (${PANEL}.scrollTop += ${FOLLOW_UP} - 5)`);
		await settle();
		const at = await page.evaluate<number>(FOLLOW_UP);
		await page.click("#tab-workspace");
		await page.until(`${PANEL} == null`, "the Workspace tab showed");
		await showReview();
		expect(await page.evaluate(`[...document.querySelectorAll(".report-details")].map(fold => fold.open)`)).toEqual([true, true, true]);
		await page.until(`document.querySelector(".report-shot img")?.complete`, "the picture was read again");
		await settle();
		expect(await page.evaluate<number>(FOLLOW_UP)).toBeCloseTo(at, 0);

		// One closed again stays closed.
		await page.evaluate(`${FOLD("Evidence")}.querySelector("summary").click()`);
		await settle();
		await page.click("#tab-workspace");
		await page.until(`${PANEL} == null`, "the Workspace tab showed");
		await showReview();
		expect(await page.evaluate(`[...document.querySelectorAll(".report-details")].map(fold => fold.open)`)).toEqual([true, false, true]);
	}, 30_000);

	test("a section closed while the view is inside it does not pull the report about", async () => {
		await page.evaluate(`${FOLD("How the score")}.querySelector("summary").click()`);
		await settle();
		const DEDUCTION = `${FOLD("How the score")}.querySelectorAll("li")[1].getBoundingClientRect().top - ${PANEL}.getBoundingClientRect().top`;
		await page.evaluate(`void (${PANEL}.scrollTop += ${DEDUCTION} - 2)`);
		await settle();
		// By a script, as the keyboard does on a heading scrolled out of view.
		await page.evaluate(`${FOLD("How the score")}.open = false`);
		await settle();
		const after = await scrollTop();
		expect(after).toBeGreaterThan(0);
		// Updates after it leave the view alone.
		for (const size of [1.01, 1]) {
			await page.evaluate(`void ${STORE}.savePreferences({ reviewTextSize: ${size} })`);
			await settle();
		}
		await sync(FIRST);
		await settle();
		expect(Math.abs(await scrollTop() - after)).toBeLessThan(3);
	}, 30_000);

	test("the place holds when the width or the text size changes, shown or away", async () => {
		const at = await scrollTo("Lookups are not cached", 0);
		const height = await page.evaluate<number>(`${CARD("Backoff without a limit")}.offsetHeight`);
		await page.resize(900, 520);
		await settle();
		expect(await page.evaluate<number>(`${CARD("Backoff without a limit")}.offsetHeight`)).not.toBe(height);
		expect(Math.abs(await titleAt("Lookups are not cached") - at)).toBeLessThan(2);

		await page.evaluate(`void ${STORE}.savePreferences({ reviewTextSize: 1.3 })`);
		await page.until(`parseFloat(getComputedStyle(${PANEL}).fontSize) > 16`, "the text grew");
		await settle();
		expect(Math.abs(await titleAt("Lookups are not cached") - at)).toBeLessThan(2);

		await page.click("#tab-workspace");
		await page.until(`${PANEL} == null`, "the Workspace tab showed");
		await page.resize(1270, 520);
		await page.evaluate(`void ${STORE}.savePreferences({ reviewTextSize: 1 })`);
		await showReview();
		expect(Math.abs(await titleAt("Lookups are not cached") - at)).toBeLessThan(2);
	}, 30_000);

	test("a place inside a long text stays at the same part of it when the text wraps again", async () => {
		const PART = `(() => { const text = ${CARD("Backoff without a limit")}.querySelector("p.report-text").getBoundingClientRect(); return (${PANEL}.getBoundingClientRect().top - text.top) / text.height; })()`;
		await page.evaluate(`void (() => { const text = ${CARD("Backoff without a limit")}.querySelector("p.report-text").getBoundingClientRect(); ${PANEL}.scrollTop += text.top + text.height * 0.6 - ${PANEL}.getBoundingClientRect().top; })()`);
		await settle();
		expect(await page.evaluate<number>(PART)).toBeCloseTo(0.6, 1);
		await page.resize(900, 520);
		await settle();
		expect(await page.evaluate<number>(PART)).toBeCloseTo(0.6, 1);
	}, 30_000);

	test("a sync that adds a decision above the view, and a decision saved, do not move it", async () => {
		const at = await scrollTo("Lookups are not cached", 40);
		const top = await scrollTop();
		await page.evaluate(`void ${ENGINE}.addReviewViewer(${JSON.stringify(FIRST)}, { login: "dee-ray", picks: { "slow-remote-test": "fix" }, notes: { "slow-remote-test": "With a remote that waits a second." } })`);
		await sync(FIRST);
		await page.until(`${CARD("No test for a slow remote")}.textContent.includes("With a remote that waits a second.")`, "the other viewer's pick came in");
		await settle();
		expect(await titleAt("Lookups are not cached")).toBeCloseTo(at, 0);
		// The report above did grow.
		expect(await scrollTop()).toBeGreaterThan(top + 5);

		await page.evaluate(`void ${STORE}.decideReview(${idOf(FIRST)}, { kind: "finding", slug: "backoff-unbounded", pick: "fix", note: null })`);
		await page.until(`${ENGINE}.reviewRuns().some(run => run.action === "decide") && document.querySelector(".report-footer-text").textContent.startsWith("1 finding") && document.querySelector(".report-pending") == null`, "the decision was saved");
		await settle();
		expect(await titleAt("Lookups are not cached")).toBeCloseTo(at, 0);
	}, 30_000);

	test("picking another round, and back, starts at the top each time", async () => {
		await page.evaluate(`${FOLD("How the score")}.querySelector("summary").click()`);
		await scrollTo("Lookups are not cached", 40);
		await pickRound(2, "Needs changes");
		await page.until(`document.querySelector(".report-older") != null`, "the older round was read");
		await settle();
		expect(await scrollTop()).toBe(0);
		expect(await page.evaluate(`${FOLD("How the score")}.open`)).toBe(false);
		await scrollTo("Lookups are not cached", 40);
		await pickRound(3, "Needs changes");
		await page.until(`document.querySelector(".report-older") == null`, "the latest round showed");
		await settle();
		expect(await scrollTop()).toBe(0);
		// Nothing of the older round stays: one score, one evidence, one dismissed.
		expect(await page.evaluate(`[...document.querySelectorAll(".report-details > summary")].map(summary => summary.textContent)`)).toEqual(["How the score was reached", "Evidence (1)", "Checked and dismissed (1)"]);
	}, 30_000);

	test("a new round starts at the top, come while the review shows or while away", async () => {
		await scrollTo("Lookups are not cached", 40);
		await publish(FIRST, longRound());
		await sync(FIRST);
		await page.until(`document.querySelectorAll(".report-round-select option").length === 4`, "the new round came in");
		await settle();
		expect(await scrollTop()).toBe(0);

		await scrollTo("Lookups are not cached", 40);
		await page.click("#tab-workspace");
		await page.until(`${PANEL} == null`, "the Workspace tab showed");
		await publish(FIRST, longRound());
		await sync(FIRST);
		await showReview();
		await page.until(`document.querySelectorAll(".report-round-select option").length === 5`, "the next round came in");
		expect(await scrollTop()).toBe(0);
	}, 30_000);
});
