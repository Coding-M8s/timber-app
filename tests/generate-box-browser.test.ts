import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The box an agent writes in, in a real browser over the mock engine: a
 * message longer than the box never puts a line under Generate or Stop, in
 * the commit message box and in the pull request Description box, and the
 * window still does not scroll. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const FILES = [{ change: { area: "staged", kind: "modified", path: "src/rules.ts", previousPath: null }, patch: "diff --git a/src/rules.ts b/src/rules.ts\n--- a/src/rules.ts\n+++ b/src/rules.ts\n@@ -1 +1 @@\n-a\n+b\n" }];
const SPIKE = "/work/timber-worktrees/spike-new-idea";
const COMMIT_BOX = ".commit-box .commit-message";
const COMMIT_BUTTON = ".commit-box .generate-in-box";
const BODY_BOX = ".pull-create-body";
const BODY_BUTTON = ".generate-box:has(> .pull-create-body) .generate-in-box";
const LINES = Array.from({ length: 24 }, (_, index) => `Line ${index + 1} of a long message`).join("\n");

/** How far the button reaches into the part of the box that shows text, in pixels; 0 when it does not. */
const overlap = (box: string, button: string) => `(() => {
	const text = document.querySelector(${JSON.stringify(box)});
	// From the rectangle and the borders, since clientHeight rounds to whole pixels.
	const outer = text.getBoundingClientRect();
	const style = getComputedStyle(text);
	const top = outer.top + parseFloat(style.borderTopWidth);
	const bottom = outer.bottom - parseFloat(style.borderBottomWidth);
	const left = outer.left + parseFloat(style.borderLeftWidth);
	const right = outer.right - parseFloat(style.borderRightWidth);
	const button = document.querySelector(${JSON.stringify(button)}).getBoundingClientRect();
	const wide = Math.min(right, button.right) - Math.max(left, button.left);
	const tall = Math.min(bottom, button.bottom) - Math.max(top, button.top);
	return wide > 0 && tall > 0 ? wide * tall : 0;
})()`;

/** Whether the button sits inside the border of the box it writes in, in its lower right corner. */
const inCorner = (button: string) => `(() => {
	const element = document.querySelector(${JSON.stringify(button)});
	const box = element.closest(".generate-box").getBoundingClientRect();
	const at = element.getBoundingClientRect();
	return at.left > box.left && at.right <= box.right && at.top > box.top && at.bottom <= box.bottom && box.right - at.right < 16 && box.bottom - at.bottom < 16;
})()`;

/**
 * Whether the text overflows the box and it shows the last line, the one
 * being typed. The box's bottom padding may stay out of view, and a line's
 * height is rounded, so half a line is allowed.
 */
const scrolledToEnd = (box: string) => `(() => {
	const text = document.querySelector(${JSON.stringify(box)});
	const style = getComputedStyle(text);
	const slack = parseFloat(style.paddingBottom) + parseFloat(style.lineHeight) / 2;
	return text.scrollHeight > text.clientHeight && text.scrollTop > 0 && text.scrollTop + text.clientHeight >= text.scrollHeight - slack;
})()`;
const windowStill = `document.scrollingElement.scrollHeight <= window.innerHeight && document.body.scrollHeight <= window.innerHeight`;

describe.skipIf(browserPath === null)("the box an agent writes in, in a real browser", () => {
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
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const spike = repository.worktrees.find(candidate => candidate.path === ${JSON.stringify(SPIKE)});
			${ENGINE}.setGenerateDelay(60000);
			${ENGINE}.setFileChanges(spike.path, ${JSON.stringify(FILES)});
			${STORE}.select(spike.id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, spike.id);
			await ${STORE}.compareChanges("uncommitted");
			await ${STORE}.locateAgents();
		})()`);
		await page.until(`document.querySelector('${COMMIT_BUTTON}[aria-disabled="false"]') !== null`, "Generate may be pressed");
	}, 30_000);

	test("typing a message longer than the commit box puts no line under Generate or Stop", async () => {
		await page.click(COMMIT_BOX);
		await page.type(LINES);
		await page.until(scrolledToEnd(COMMIT_BOX), "the box scrolled to the line being typed");
		expect(await page.evaluate<number>(overlap(COMMIT_BOX, COMMIT_BUTTON))).toBe(0);
		expect(await page.evaluate<boolean>(inCorner(COMMIT_BUTTON))).toBe(true);
		expect(await page.evaluate<boolean>(windowStill)).toBe(true);
		// Stop takes the same place, and is clear of the text too.
		await page.evaluate(`${STORE}.setCommitMessage(${STORE}.getState().changes.worktree, "")`);
		await page.click(COMMIT_BUTTON);
		await page.until(`document.querySelector(${JSON.stringify(COMMIT_BUTTON)}).textContent === "Stop"`, "Stop showed");
		await page.evaluate(`${STORE}.setCommitMessage(${STORE}.getState().changes.worktree, ${JSON.stringify(LINES)})`);
		await page.evaluate(`(() => { const text = document.querySelector(${JSON.stringify(COMMIT_BOX)}); text.scrollTop = text.scrollHeight; })()`);
		await page.until(scrolledToEnd(COMMIT_BOX), "the box scrolled to its end");
		expect(await page.evaluate<number>(overlap(COMMIT_BOX, COMMIT_BUTTON))).toBe(0);
		expect(await page.evaluate<boolean>(inCorner(COMMIT_BUTTON))).toBe(true);
		await page.click(COMMIT_BUTTON);
		await page.until(`document.querySelector(${JSON.stringify(COMMIT_BUTTON)}).textContent === "Generate"`, "it stopped");
	}, 30_000);

	test("typing a description longer than its box puts no line under Generate", async () => {
		await page.evaluate(`${STORE}.showTab("pull-request")`);
		await page.until(`document.querySelector(${JSON.stringify(BODY_BUTTON)}) !== null`, "the Description box showed with Generate");
		await page.click(BODY_BOX);
		await page.type(LINES);
		await page.until(scrolledToEnd(BODY_BOX), "the box scrolled to the line being typed");
		expect(await page.evaluate<number>(overlap(BODY_BOX, BODY_BUTTON))).toBe(0);
		expect(await page.evaluate<boolean>(inCorner(BODY_BUTTON))).toBe(true);
		expect(await page.evaluate<boolean>(windowStill)).toBe(true);
	}, 30_000);
});
