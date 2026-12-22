import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Deleting several reviews together in Settings, Repository, Reviews (issue
 * 1184), in a real browser over the mock engine: what is ticked is what is
 * deleted, the list is read once after, and closing Settings stops nothing.
 * Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = "/work/timber";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const GROUP = `[...${PANEL}.querySelectorAll(".settings-group")].find(group => group.querySelector(".settings-group-title")?.textContent === "Reviews")`;
const button = (label: string) => `[...${GROUP}.querySelectorAll("button")].find(button => button.textContent === ${JSON.stringify(label)})`;
const BOXES = `[...${GROUP}.querySelectorAll("input[type=checkbox]")]`;
const BRANCHES = ["feat/a", "feat/b", "feat/c"];

describe.skipIf(browserPath === null || process.platform === "win32")("Deleting several reviews in Settings", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const open = async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "repository", repository: ${JSON.stringify(REPOSITORY)} })`);
		await page.until(`${PANEL} !== null && ${GROUP} !== undefined`, "the Reviews group showed");
	};

	/** Settings on the list of three reviews, with every deletion held until `window.letGo()` and every read counted. */
	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}?.getState().repositories.length > 0`, "the repositories were read");
		await page.evaluate(`(() => {
			const engine = ${ENGINE};
			engine.setRemoteReviews(${JSON.stringify(REPOSITORY)}, ${JSON.stringify(BRANCHES.map((branch, index) => ({ branch, rounds: 1, pullRequest: { number: index + 1, state: "merged", author: "you" }, viewerIsAuthor: true })))});
			const remove = engine.deleteReview;
			const list = engine.listReviews;
			const waiting = [];
			window.reads = 0;
			window.letGo = () => waiting.shift()?.() !== undefined;
			window.heldCount = () => waiting.length;
			engine.deleteReview = async request => {
				await new Promise(resolve => waiting.push(() => { resolve(); return true; }));
				return remove(request);
			};
			engine.listReviews = request => { window.reads++; return list(request); };
		})()`);
		await open();
		await page.evaluate(`${button("List my reviews")}.click()`);
		await page.until(`${BOXES}.length === 3`, "the reviews were listed");
	});

	const letGo = async () => {
		await page.until("window.heldCount() === 1", "a deletion was under way");
		await page.evaluate("window.letGo()");
	};

	const startTwo = async () => {
		await page.evaluate(`${BOXES}[0].click()`);
		await page.evaluate(`${BOXES}[2].click()`);
		await page.evaluate(`${button("Delete 2 reviews…")}.click()`);
		await page.until(`${button("Delete all of these for everyone")} !== undefined`, "it asked");
		expect(await page.evaluate<number>("window.heldCount()")).toBe(0);
		await page.evaluate(`${button("Delete all of these for everyone")}.click()`);
		await page.until(`${GROUP}.textContent.includes("Deleting review 1 of 2: feat/a")`, "the progress showed");
	};

	test("deletes only what is ticked, with ticks and buttons off meanwhile, then reads the list once", async () => {
		await page.evaluate(`${button("Select all")}.click()`);
		expect(await page.evaluate<boolean[]>(`${BOXES}.map(box => box.checked)`)).toEqual([true, true, true]);
		await page.evaluate(`${button("Select none")}.click()`);
		expect(await page.evaluate<boolean>(`${button("Delete reviews…")}.disabled`)).toBe(true);
		await startTwo();
		expect(await page.evaluate<boolean>(`${BOXES}.every(box => box.disabled) && [...${GROUP}.querySelectorAll("button")].every(button => button.disabled)`)).toBe(true);
		await letGo();
		await page.until(`${GROUP}.textContent.includes("Deleting review 2 of 2: feat/c")`, "the second began");
		expect(await page.evaluate<number>("window.reads")).toBe(1);
		await letGo();
		await page.until(`${BOXES}.length === 1`, "the list was read again");
		expect(await page.evaluate<string[]>(`${ENGINE}.deletedReviews()`)).toEqual(["feat/a", "feat/c"]);
		expect(await page.evaluate<boolean>(`${GROUP}.textContent.includes("Deleted 2 reviews for everyone.")`)).toBe(true);
		expect(await page.evaluate<boolean>(`${BOXES}[0].checked`)).toBe(false);
		expect(await page.evaluate<number>("window.reads")).toBe(2);
	}, 30_000);

	test("closing Settings does not stop the run, which shows on reopening, and a toast says how it ended", async () => {
		await page.evaluate(`${ENGINE}.setReviewDeleteEnding("feat/c", "failed")`);
		await startTwo();
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.until(`document.querySelector("dialog.settings-dialog")?.open !== true`, "Settings closed");
		await letGo();
		await open();
		await page.until(`${GROUP}.textContent.includes("Deleting review 2 of 2: feat/c")`, "the run showed again");
		expect(await page.evaluate<boolean>(`${button("List my reviews")}.disabled`)).toBe(true);
		await page.evaluate(`${STORE}.closeDialog()`);
		await letGo();
		await page.until(`document.querySelector(".toasts").textContent.includes("Deleted 1 of 2 reviews in timber. Not confirmed deleted: feat/c.")`, "the toast showed");
		await open();
		expect(await page.evaluate<boolean>(`${GROUP}.textContent.includes("The remote refused to delete refs/timber/reviews/feat/c.")`)).toBe(true);
		// Nothing is read until asked: only the list before the run was.
		expect(await page.evaluate<number>("window.reads")).toBe(1);
	}, 30_000);

	test("the question fits the panel in a narrow window", async () => {
		await page.resize(360, 800);
		await page.evaluate(`${button("Select all")}.click()`);
		await page.evaluate(`${button("Delete 3 reviews…")}.click()`);
		await page.until(`${button("Delete all of these for everyone")} !== undefined`, "it asked");
		expect(await page.evaluate<number>(`${PANEL}.scrollWidth - ${PANEL}.clientWidth`)).toBe(0);
		await page.resize(1280, 800);
	}, 30_000);
});
