import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The commit box in a real browser, over the mock engine: typing and
 * Ctrl+Enter commits, Enter alone is a new line, Base's Commit… switches to
 * Uncommitted with the box focused, Push after a commit opens the row's
 * Push dialog, and the box sits above the files and grows with its text up
 * to its limit, or keeps the size it was stretched to (issue 908). The words and the store are tested without a window in
 * ./commit-box.test.tsx, and Git itself in ./commit-staged.test.ts. Skipped
 * where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";

const FILES = [
	{ change: { area: "staged", kind: "modified", path: "src/rules.ts", previousPath: null }, patch: "diff --git a/src/rules.ts b/src/rules.ts\n--- a/src/rules.ts\n+++ b/src/rules.ts\n@@ -1 +1 @@\n-a\n+b\n" },
	{ change: { area: "unstaged", kind: "modified", path: "src/total.ts", previousPath: null }, patch: "diff --git a/src/total.ts b/src/total.ts\n--- a/src/total.ts\n+++ b/src/total.ts\n@@ -1 +1 @@\n-a\n+b\n" },
];

const BOX = `document.querySelector(".commit-message")`;
const lines = (count: number) => Array.from({ length: count }, (_, n) => `Line ${n + 1} of the message`).join("\n");
const setMessage = (text: string) => `${STORE}.setCommitMessage(${STORE}.getState().changes.worktree, ${JSON.stringify(text)})`;
/** The box's height, whether its text all shows, and the window's height. */
const MEASURE = `(() => { const box = ${BOX}; return { height: box.offsetHeight, fits: box.scrollHeight <= box.clientHeight + 1, window: window.innerHeight }; })()`;
type Measured = { height: number; fits: boolean; window: number };
/** The part the box is pinned in shows it all, with no scroll bar. */
const PINNED_STILL = `(() => { const pinned = document.querySelector(".side-panel-pinned"); return pinned.scrollHeight <= pinned.clientHeight && pinned.offsetWidth === pinned.clientWidth; })()`;
const BUTTON = `document.querySelector(".commit-button")`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("committing in a real browser", () => {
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
			const feature = repository.worktrees[1];
			${ENGINE}.setFileChanges(feature.path, ${JSON.stringify(FILES)});
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, feature.id);
			await ${STORE}.compareChanges("uncommitted");
		})()`);
		await page.until(`document.querySelectorAll(".change-file").length === 2 && ${BOX} !== null`, "the files and the box showed");
	}, 30_000);

	test("typing a message enables Commit, Enter is a new line, and Ctrl+Enter commits", async () => {
		expect(await page.evaluate<boolean>(`${BUTTON}.disabled`)).toBe(true);
		await page.evaluate(`${BOX}.focus()`);
		await page.type("Add the rules");
		await page.press("Enter");
		await page.type("Second line");
		expect(await page.evaluate<string>(`${BOX}.value`)).toBe("Add the rules\nSecond line");
		expect(await page.evaluate<boolean>(`${BUTTON}.disabled`)).toBe(false);
		await page.press("Enter", "ctrl");
		await page.until(`document.querySelector(".commit-done")?.textContent.startsWith("Committed ") === true`, "the commit showed");
		expect(await page.evaluate<{ message: string }[]>(`${ENGINE}.commits()`)).toMatchObject([{ message: "Add the rules\nSecond line" }]);
		expect(await page.evaluate<string>(`${BOX}.value`)).toBe("");
		// The note shows as the commit answers; the list is read again just after.
		await page.until(`document.querySelectorAll(".change-group[aria-label=Staged] .change-file").length === 0`, "the list was read again without the staged file");
		// Push opens the row's Push dialog, which shows timber publish before anything runs.
		await page.click(".commit-done .text-button");
		await page.until(`document.querySelector("dialog[open]")?.textContent.includes("timber publish") === true`, "the Push dialog showed its command");
		expect(await page.evaluate<number>(`${ENGINE}.commits().length`)).toBe(1);
	}, 30_000);

	test("where Push skips its dialog, Push beside the commit shows its command and pushes once, and the keyboard goes to the row", async () => {
		await page.evaluate(`window.timberTestStore.savePreferences({ push: { ask: false, skip: [] } })`);
		await page.evaluate(`${ENGINE}.holdSyncActions()`);
		await page.evaluate(`${BOX}.focus()`);
		await page.type("Add the rules");
		await page.press("Enter", "ctrl");
		const push = `document.querySelector(".commit-done .text-button")`;
		await page.until(`${push} !== null`, "Push showed");
		expect(await page.evaluate<string>(`${push}.title`)).toContain("Runs timber publish --result-file <temporary file> -- ");
		expect(await page.evaluate<string | null>(`${push}.getAttribute("aria-haspopup")`)).toBeNull();
		await page.evaluate(`${push}.focus()`);
		await page.click(".commit-done .text-button");
		await page.until(`${push}.getAttribute("aria-busy") === "true"`, "Push said it runs");
		await page.click(".commit-done .text-button");
		expect(await page.evaluate<number>(`${ENGINE}.syncActionRequests().length`)).toBe(1);
		await page.evaluate(`${ENGINE}.releaseSyncActions()`);
		await page.until(`${push} === null`, "Push went once the branch was pushed");
		expect(await page.evaluate<boolean>(`document.querySelector("dialog[open]") === null`)).toBe(true);
		await page.until(`document.activeElement?.classList.contains("row") === true`, "the keyboard went to the row");
	}, 30_000);

	test("a failing hook's output shows, and the message stays to try again", async () => {
		await page.evaluate(`${ENGINE}.failCommits("pre-commit: lint failed\\nsrc/rules.ts:1 unused variable")`);
		await page.evaluate(`${BOX}.focus()`);
		await page.type("Add the rules");
		await page.click(".commit-button");
		await page.until(`document.querySelector(".commit-box [role=alert]")?.textContent.includes("unused variable") === true`, "the hook's output showed");
		expect(await page.evaluate<string>(`${BOX}.value`)).toBe("Add the rules");
		expect(await page.evaluate<string>(`document.querySelector(".commit-output").textContent`)).toBe("pre-commit: lint failed\nsrc/rules.ts:1 unused variable");
		expect(await page.evaluate<number>(`${ENGINE}.commits().length`)).toBe(0);
	}, 30_000);

	test("Base's Commit… switches to Uncommitted with the box focused", async () => {
		await page.evaluate(`${STORE}.compareChanges("base")`);
		await page.until(`${STORE}.getState().changes?.compared === "base" && document.querySelector(".commit-from-base button") !== null`, "Base showed Commit…");
		expect(await page.evaluate<boolean>(`${BOX} === null`)).toBe(true);
		await page.click(".commit-from-base button");
		await page.until(`document.activeElement === ${BOX}`, "the message box took the keyboard");
		expect(await page.evaluate<string>(`${STORE}.getState().changes.compared`)).toBe("uncommitted");
	}, 30_000);

	for (const side of ["right", "left"] as const) {
		test(`with the panel on the ${side}, the box is above the files, grows to show 15 lines, and stops at 40% of the window past that`, async () => {
			await page.evaluate(`${STORE}.savePreferences({ sidePanelSide: ${JSON.stringify(side)} })`);
			await page.until(`document.querySelector(".side-panel-rail.at-${side}") !== null`, `the panel moved to the ${side}`);
			// Pinned under the toolbar and above the files, which scroll on their own.
			expect(await page.evaluate<boolean>(`(() => {
				const pinned = document.querySelector(".changes-panel .side-panel-pinned");
				return pinned.contains(${BOX}) && pinned.previousElementSibling.classList.contains("side-panel-toolbar") && pinned.nextElementSibling.classList.contains("changes-panel-body");
			})()`)).toBe(true);
			const small = await page.evaluate<Measured>(MEASURE);
			await page.evaluate(`${BOX}.focus()`);
			await page.type("One");
			for (const word of ["Two", "Three", "Four", "Five"]) {
				await page.press("Enter");
				await page.type(word);
			}
			const typed = await page.evaluate<Measured>(MEASURE);
			expect(typed.fits).toBe(true);
			expect(typed.height).toBeGreaterThan(small.height);
			// 15 lines show in full in a window 700 pixels tall, as docs/design.md says.
			await page.resize(1400, 700);
			await page.evaluate(setMessage(lines(15)));
			const fifteen = await page.evaluate<Measured>(MEASURE);
			expect(fifteen.fits).toBe(true);
			expect(fifteen.height).toBeLessThan(fifteen.window * 0.4);
			// Nor does the part it is pinned in scroll, or take a scroll bar, while the files have room.
			expect(await page.evaluate<boolean>(PINNED_STILL)).toBe(true);
			// Narrower, its lines wrap again and it grows to show them all.
			await page.evaluate(setMessage(Array.from({ length: 4 }, () => "A long line that wraps into more lines when the panel is narrower than it is now").join("\n")));
			const wide = await page.evaluate<Measured>(MEASURE);
			await page.evaluate(`${STORE}.resizeChopsPanel(240)`);
			await page.until(`${BOX}.offsetHeight > ${wide.height} && ${BOX}.scrollHeight <= ${BOX}.clientHeight + 1`, "the box grew as its lines wrapped");
			await page.evaluate(`${STORE}.resizeChopsPanel(320)`);
			await page.resize(1400, 900);
			await page.evaluate(setMessage(lines(60)));
			const long = await page.evaluate<Measured>(MEASURE);
			expect(long.fits).toBe(false);
			expect(Math.abs(long.height - long.window * 0.4)).toBeLessThanOrEqual(1);
			// The files keep their room and stay usable, and the window never scrolls.
			expect(await page.evaluate<boolean>(`(() => {
				const body = document.querySelector(".changes-panel-body").getBoundingClientRect();
				const file = document.querySelector(".change-file").getBoundingClientRect();
				return body.height >= 72 && file.top >= body.top && file.bottom <= body.bottom;
			})()`)).toBe(true);
			expect(await page.evaluate<boolean>(`document.scrollingElement.scrollHeight <= window.innerHeight`)).toBe(true);
			expect(await page.evaluate<boolean>(PINNED_STILL)).toBe(true);
			await page.evaluate(setMessage(""));
			expect((await page.evaluate<Measured>(MEASURE)).height).toBe(small.height);
		}, 30_000);
	}

	test("in a short window the box stops at its limit, and the pinned part, not the window, scrolls", async () => {
		await page.resize(1400, 480);
		await page.evaluate(setMessage(lines(60)));
		await page.evaluate(`${ENGINE}.failCommits(${JSON.stringify(lines(30))})`);
		await page.click(".commit-button");
		await page.until(`document.querySelector(".commit-box [role=alert]") !== null`, "the hook's output showed");
		expect(await page.evaluate<boolean>(`document.querySelector(".changes-panel-body").getBoundingClientRect().height >= 72`)).toBe(true);
		expect(await page.evaluate<boolean>(`document.scrollingElement.scrollHeight <= window.innerHeight`)).toBe(true);
		expect(await page.evaluate<string>(`getComputedStyle(document.querySelector(".side-panel-pinned")).position`)).toBe("relative");
	}, 30_000);

	test("in a short window, changing the message leaves the pinned part scrolled where it was", async () => {
		await page.resize(1400, 480);
		await page.evaluate(setMessage(lines(60)));
		const frames = `const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));`;
		// Let the box settle at its new size, scroll the pinned part to its end, then change the message by one character.
		const scrolls = await page.evaluate<{ before: number; after: number }>(`(async () => {
			${frames}
			await frames();
			const pinned = document.querySelector(".side-panel-pinned");
			pinned.scrollTop = pinned.scrollHeight;
			const before = pinned.scrollTop;
			${STORE}.setCommitMessage(${STORE}.getState().changes.worktree, ${JSON.stringify(lines(60))} + "!");
			await frames();
			return { before, after: pinned.scrollTop };
		})()`);
		expect(scrolls.before).toBeGreaterThan(0);
		expect(scrolls.after).toBe(scrolls.before);
	}, 30_000);

	test("stretched by hand, the box keeps its size as text is typed and through Base, until it is emptied; a commit makes it small again", async () => {
		const small = await page.evaluate<Measured>(MEASURE);
		const grip = await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${BOX}.getBoundingClientRect(); return { x: Math.round(box.right - 3), y: Math.round(box.bottom - 3) }; })()`);
		await page.dragTo(grip, { x: grip.x, y: grip.y + 120 });
		await page.release();
		await page.until(`${BOX}.offsetHeight > ${small.height + 100}`, "the box was stretched");
		const stretched = (await page.evaluate<Measured>(MEASURE)).height;
		await page.evaluate(`${BOX}.focus()`);
		await page.type("Add the rules");
		for (let n = 0; n < 3; n += 1) {
			await page.press("Enter");
			await page.type("More");
		}
		expect((await page.evaluate<Measured>(MEASURE)).height).toBe(stretched);
		await page.evaluate(setMessage(lines(40)));
		expect((await page.evaluate<Measured>(MEASURE)).height).toBe(stretched);
		await page.evaluate(`${STORE}.compareChanges("base")`);
		await page.until(`${BOX} === null`, "Base showed Commit…");
		await page.evaluate(`${STORE}.compareChanges("uncommitted")`);
		await page.until(`${BOX} !== null`, "the box came back");
		expect((await page.evaluate<Measured>(MEASURE)).height).toBe(stretched);
		// Emptied while Base shows, as by a commit that ends there, it lets go of the size too.
		await page.evaluate(`${STORE}.compareChanges("base")`);
		await page.until(`${BOX} === null`, "Base showed Commit…");
		await page.evaluate(setMessage(""));
		await page.evaluate(`${STORE}.compareChanges("uncommitted")`);
		await page.until(`${BOX} !== null`, "the box came back");
		expect((await page.evaluate<Measured>(MEASURE)).height).toBe(small.height);
		await page.evaluate(setMessage(lines(20)));
		expect((await page.evaluate<Measured>(MEASURE)).height).toBeGreaterThan(stretched);
		await page.dragTo(await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${BOX}.getBoundingClientRect(); return { x: Math.round(box.right - 3), y: Math.round(box.bottom - 3) }; })()`), { x: grip.x, y: grip.y + 120 });
		await page.release();
		await page.until(`Math.abs(${BOX}.offsetHeight - ${stretched}) <= 2`, "the box was stretched again");
		// Emptied, it lets go of the size, and grows with its text again.
		await page.evaluate(setMessage(""));
		expect((await page.evaluate<Measured>(MEASURE)).height).toBe(small.height);
		await page.evaluate(setMessage(lines(8)));
		expect(await page.evaluate<Measured>(MEASURE)).toMatchObject({ fits: true });
		// A commit empties it, so it is small again after.
		await page.dragTo(await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${BOX}.getBoundingClientRect(); return { x: Math.round(box.right - 3), y: Math.round(box.bottom - 3) }; })()`), { x: grip.x, y: grip.y + 200 });
		await page.release();
		await page.click(".commit-button");
		await page.until(`document.querySelector(".commit-done") !== null`, "the commit showed");
		expect((await page.evaluate<Measured>(MEASURE)).height).toBe(small.height);
	}, 30_000);
});
