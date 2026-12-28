import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MAX_CHOPS_WIDTH, MIN_CHOPS_WIDTH } from "../src/shared/layout";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The side panel's rows in a real browser, over the mock engine (issue 757):
 * in Changes (Base and Uncommitted, with and without review notes), Chops
 * (with and without its search box), and Bots, at the narrowest and the widest panel,
 * on either side and at a short and a tall window, nothing in a row, the
 * header, the toolbar, the commit box pinned above the files, or the footer
 * lies over its neighbor, the commit box's and the footer's parts never run
 * under each other, a name stays on one line, and text cut
 * short ends in an ellipsis. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.getElementById("chops-panel")`;
const LONG_CHOP = "Deploy the preview to staging";

/**
 * What is wrong with the panel's layout, as a list of findings: siblings
 * that overlap, in a row or a bar; parts of the pinned commit box or the
 * footer that run under each other; a name on more than one line; and text cut short with no ellipsis.
 * Boxes are what shows, cut by every ancestor that hides its overflow.
 */
const PROBLEMS = `(() => {
	const panel = ${PANEL};
	const found = [];
	const name = element => (element.className && typeof element.className === "string" ? element.className.split(" ")[0] : element.tagName) + (element.dataset?.bot ?? element.dataset?.chopRow ?? "");
	const shown = element => {
		let box = element.getBoundingClientRect();
		let { left, right, top, bottom } = box;
		for (let at = element.parentElement; at && at !== document.body; at = at.parentElement) {
			const style = getComputedStyle(at);
			if (style.overflowX === "visible" && style.overflowY === "visible") continue;
			const clip = at.getBoundingClientRect();
			left = Math.max(left, clip.left); right = Math.min(right, clip.right); top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom);
		}
		return { left, right, top, bottom, width: right - left, height: bottom - top };
	};
	const drawn = element => {
		const style = getComputedStyle(element);
		if (style.display === "none" || style.visibility === "hidden" || style.position === "absolute" || style.position === "fixed" || element.classList.contains("visually-hidden")) return null;
		const box = shown(element);
		return box.width > 0.5 && box.height > 0.5 ? box : null;
	};
	const over = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
	const rows = [
		".side-panel-head", ".side-panel-toolbar", ".side-panel-toolbar > *", ".side-panel-pinned", ".side-panel-pinned > *", ".side-panel-footer", ".side-panel-footer > *",
		".review-head", ".review-panel", ".review-body", ".review-bar", ".commit-box", ".commit-box > *", ".commit-actions",
		".change-file", ".chop-row", ".chop-row-actions", ".side-panel-search", ".bots-row", ".bots-row-head", ".bots-slack", ".bots-actions",
	];
	for (const row of panel.querySelectorAll(rows.join(", "))) {
		if (!drawn(row)) continue;
		const children = [...row.children].map(child => [child, drawn(child)]).filter(([, box]) => box !== null);
		for (const [index, [one, a]] of children.entries()) for (const [other, b] of children.slice(index + 1)) {
			if (over(a, b)) found.push(name(row) + ": " + name(one) + " over " + name(other));
		}
	}
	// The parts of the commit box above the files and of the footer, however deep, never run under each other.
	const parts = [...panel.querySelectorAll(":is(.side-panel-pinned, .side-panel-footer) :is(.review-head, .review-body, .review-hint, .review-item, .review-bar, .commit-top, .commit-message, .commit-actions, .commit-from-base button)")].map(part => [part, drawn(part)]).filter(([, box]) => box !== null);
	for (const [index, [one, a]] of parts.entries()) for (const [other, b] of parts.slice(index + 1)) {
		if (!one.contains(other) && !other.contains(one) && over(a, b)) found.push("pinned or footer: " + name(one) + " over " + name(other));
	}
	// A name keeps one line: it ends in an ellipsis rather than breaking.
	for (const element of panel.querySelectorAll(".chop-row-name, .bots-row-name")) {
		const box = element.getBoundingClientRect();
		if (box.height > parseFloat(getComputedStyle(element).lineHeight || "20") * 1.5 + 2) found.push("two lines: " + element.textContent);
	}
	// Text cut short says so with an ellipsis.
	for (const element of panel.querySelectorAll("*")) {
		const style = getComputedStyle(element);
		if (!drawn(element) || style.whiteSpace !== "nowrap" || style.overflowX !== "hidden") continue;
		const text = [...element.childNodes].some(node => node.nodeType === 3 && node.textContent.trim() !== "");
		if (text && element.scrollWidth > element.clientWidth + 1 && style.textOverflow !== "ellipsis") found.push("cut, no ellipsis: " + name(element));
	}
	return found;
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("the side panel's rows in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
	}, 30_000);

	/** Lay the window and panel out, and wait for the panel to take its place. */
	async function layOut(side: "left" | "right", width: number, height: number) {
		await page.evaluate(`${STORE}.savePreferences({ sidePanelSide: ${JSON.stringify(side)} })`);
		await page.resize(1700, height);
		await page.evaluate(`${STORE}.resizeChopsPanel(${width})`);
		await page.until(`${PANEL} !== null && Math.round(${PANEL}.getBoundingClientRect().width) === ${width} && document.querySelector(".side-panel-rail.at-${side}") !== null`, `the panel took ${width} pixels on the ${side}`);
		await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
	}

	/** Check every side, width, and height, after `show` puts the view in the state to check. */
	async function expectTidy(what: string, show: () => Promise<void>, heights: readonly number[] = [780]) {
		for (const side of ["right", "left"] as const) {
			for (const width of [MIN_CHOPS_WIDTH, 320, MAX_CHOPS_WIDTH]) {
				for (const height of heights) {
					await layOut(side, width, height);
					await show();
					await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
					expect({ at: `${what}, ${width} pixels on the ${side}, ${height} tall`, problems: await page.evaluate<string[]>(PROBLEMS) }).toEqual({ at: `${what}, ${width} pixels on the ${side}, ${height} tall`, problems: [] });
					expect(await page.evaluate<boolean>(`document.scrollingElement.scrollHeight <= window.innerHeight`)).toBe(true);
				}
			}
		}
	}

	/** Write a note on the first line of a changed file of the feature worktree, from its diff. */
	async function writeNote(path: string, text: string) {
		await page.evaluate(`[...document.querySelectorAll(".change-file")].find(button => button.title === ${JSON.stringify(path)}).click()`);
		await page.until(`document.querySelector(".diff-note-target") !== null`, `the diff of ${path} showed`);
		await page.click(".diff-note-target");
		await page.until(`document.querySelector(".diff-body .note-field") === document.activeElement`, "the note's field took the keyboard");
		await page.type(text);
		await page.evaluate(`[...document.querySelectorAll(".diff-body button")].find(button => button.textContent === "Save note").click()`);
		await page.until(`[...document.querySelectorAll(".diff-note-text")].some(note => note.textContent === ${JSON.stringify(text)})`, "the note was kept");
	}

	for (const compared of ["base", "uncommitted"] as const) {
		test(`Changes in ${compared === "base" ? "Base" : "Uncommitted"}, with no notes and then with notes: the commit box above the files and the footer's hint and heading never run under each other`, async () => {
			await page.evaluate(`${STORE}.showSidePanel("changes")`);
			await page.until(`document.querySelector(".change-file") !== null`, "the changed files were listed");
			const show = async () => {
				await page.evaluate(`${STORE}.compareChanges(${JSON.stringify(compared)})`);
				await page.until(compared === "base" ? `document.querySelector(".changes-panel .commit-from-base") !== null` : `document.querySelector(".changes-panel .commit-box textarea") !== null`, "the commit box showed");
			};
			await expectTidy(`Changes in ${compared}, no notes`, show, [480, 780]);
			await layOut("right", MAX_CHOPS_WIDTH, 780);
			await page.evaluate(`${STORE}.compareChanges("base")`);
			await page.until(`document.querySelector('.change-file[title="README.md"]') !== null`, "README.md was listed");
			await writeNote("README.md", "Why change the retries?");
			await writeNote("src/changed-1.ts", "Sort these imports, and say why the order matters here.");
			await expectTidy(`Changes in ${compared}, two notes`, show, [480, 780]);
		}, 120_000);
	}

	test("Changes' toolbar has no Compare with label, Uncommitted and Base fill its row in halves, and the filter is on the same edges", async () => {
		await page.evaluate(`${STORE}.showSidePanel("changes")`);
		await page.until(`document.querySelector(".chops-panel")?.dataset.view === "changes"`, "changes showed");
		await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
		const bar = await page.evaluate<{ text: string; switcher: number[]; halves: number[]; filter: number[] }>(`(() => {
			const bar = document.querySelector(".side-panel-toolbar");
			const box = element => element.getBoundingClientRect();
			const edges = element => [Math.round(box(element).left - box(bar).left), Math.round(box(bar).right - box(element).right)];
			const options = [...bar.querySelectorAll(".mode-switch .mode-option")];
			return {
				text: options.map(option => option.innerText.replace(/[0-9\\s]+/g, " ").trim()).join(", ") + (bar.innerText.includes("Compare with") ? ", Compare with" : ""),
				switcher: edges(bar.querySelector(".mode-switch")),
				halves: options.map(option => Math.round(box(option).width)),
				filter: edges(bar.querySelector("input:not([type=radio])")),
			};
		})()`);
		expect(bar.text).toBe("Uncommitted, Base");
		expect(bar.halves.length).toBe(2);
		expect(Math.abs(bar.halves[0]! - bar.halves[1]!)).toBeLessThanOrEqual(1);
		expect(bar.switcher).toEqual(bar.filter);
	}, 60_000);

	test("Chops, few and many: icon, name, menu, and Run on one line, the search box with its kinds, and a long name ends in an ellipsis", async () => {
		const chops = Array.from({ length: 9 }, (_, index) => ({ name: index === 0 ? LONG_CHOP : `Mine ${index}`, kind: "command", text: "echo one\necho two", description: "", agent: null, repository: null, sound: null }));
		await page.evaluate(`${STORE}.showSidePanel("chops")`);
		await page.until(`document.querySelector('[data-chop-row="Dev server"]') !== null`, "the chops were listed");
		const show = async () => void await page.hover('[data-chop-main="Dev server"]');
		await expectTidy("Chops, few", show);
		await page.evaluate(`${STORE}.savePreferences({ chops: ${JSON.stringify(chops)} })`);
		await page.until(`document.querySelectorAll("[data-chop-kind]").length === 2`, "the search box showed with its kinds");
		await expectTidy("Chops, many", show);
		await layOut("right", MIN_CHOPS_WIDTH, 780);
		await page.hover(`[data-chop-main="${LONG_CHOP}"]`);
		const name = `document.querySelector(${JSON.stringify(`[data-chop-row="${LONG_CHOP}"] .chop-row-name`)})`;
		await page.until(`${name}.scrollWidth > ${name}.clientWidth && getComputedStyle(${name}).textOverflow === "ellipsis"`, "the long name ended in an ellipsis");
	}, 120_000);

	test("Bots: name, state pill, and switch on one line, Log and the menu on the actions line, Connect Slack at the end of its line", async () => {
		await page.evaluate(`${STORE}.showSidePanel("bots")`);
		await page.until(`document.querySelector('[data-bot="slack-teammate"]') !== null`, "the bots were listed");
		await expectTidy("Bots", async () => {});
		await layOut("right", MIN_CHOPS_WIDTH, 780);
		const row = (bot: string) => `document.querySelector('[data-bot="${bot}"]')`;
		// The state is a pill, and the switch sits at the right edge of the first line.
		expect(await page.evaluate<boolean>(`(() => { const pill = getComputedStyle(${row("bug-fixer")}.querySelector(".bots-state")); const dot = getComputedStyle(${row("bug-fixer")}.querySelector(".bots-state"), "::before"); return pill.borderRadius === "9px" && dot.content === '""' && dot.borderRadius === "50%"; })()`)).toBe(true);
		expect(await page.evaluate<boolean>(`(() => { const head = ${row("bug-fixer")}.querySelector(".bots-row-head").getBoundingClientRect(); const knob = ${row("bug-fixer")}.querySelector(".bots-switch").getBoundingClientRect(); return Math.abs(head.right - knob.right) < 1; })()`)).toBe(true);
		// The menu is on the actions line at the right, with Log on the left.
		expect(await page.evaluate<boolean>(`(() => { const line = ${row("bug-fixer")}.querySelector(".bots-actions"); const log = line.querySelector(".bots-log-toggle").getBoundingClientRect(); const menu = line.querySelector(".side-panel-more").getBoundingClientRect(); return log.right < menu.left && Math.abs(line.getBoundingClientRect().right - menu.right) < 1; })()`)).toBe(true);
		// The summary keeps one line and says it is cut; its whole text is in its tooltip.
		expect(await page.evaluate<boolean>(`(() => { const summary = ${row("bug-fixer")}.querySelector(".bots-row-summary"); return summary.scrollWidth > summary.clientWidth && getComputedStyle(summary).textOverflow === "ellipsis" && summary.title === summary.textContent; })()`)).toBe(true);
		// Connect Slack ends the Slack line, beside its words.
		expect(await page.evaluate<boolean>(`(() => { const line = ${row("slack-helper")}.querySelector(".bots-slack"); const text = line.querySelector(".bots-slack-text").getBoundingClientRect(); const connect = line.querySelector(".bots-slack-action").getBoundingClientRect(); return Math.abs(connect.right - line.getBoundingClientRect().right) < 1 && connect.top < text.bottom && text.top < connect.bottom; })()`)).toBe(true);
	}, 120_000);
});
