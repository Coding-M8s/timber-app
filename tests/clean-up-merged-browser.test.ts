import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sampleMergedRepository } from "../src/mainview/engine/mock";
import { describeDoneApply } from "../src/shared/timber-done";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Clean up merged removes only the Ready worktrees whose box is ticked
 * (issue 532). Every Ready row starts ticked; Select none and Select all
 * change them all and keep the keyboard, Remove counts the ticked ones and is off at none, and the
 * commands shown are only theirs. Removing with one row unticked removes the
 * others and leaves that worktree in the list. Checked with real clicks in a
 * real browser, which is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const STOREFRONT = JSON.stringify(sampleMergedRepository.path);
const at = (branch: string) => `/work/storefront-worktrees/${branch.replaceAll("/", "-")}`;
const COUPONS = at("feat/coupons");
const CI_CACHE = at("chore/ci-cache");
const ROUNDING = at("fix/currency-rounding");

const READY = `dialog[open] ul[aria-label="Ready"]`;
// The Ready rows are coupons, ci-cache, and rounding, in the order of the list.
const BOX = (row: number) => `${READY} li:nth-child(${row}) input[type="checkbox"]`;
const SELECT_ALL = `dialog[open] [aria-label="Ready worktrees"] button:nth-of-type(1)`;
const SELECT_NONE = `dialog[open] [aria-label="Ready worktrees"] button:nth-of-type(2)`;
const REMOVE = `dialog[open] .dialog-buttons button:last-child`;

interface Look {
	ticked: boolean[];
	remove: string;
	removeOn: boolean;
	focused: string | null;
	command: string;
	sideways: number;
}

const LOOK = `(() => {
	const dialog = document.querySelector("dialog[open]");
	const remove = document.querySelector(${JSON.stringify(REMOVE)});
	return {
		ticked: [...document.querySelectorAll(${JSON.stringify(`${READY} input[type="checkbox"]`)})].map(box => box.checked),
		remove: remove.textContent,
		removeOn: !remove.disabled,
		focused: document.activeElement && document.activeElement.textContent,
		command: dialog.querySelector('[aria-label="Command that will run"]').textContent,
		sideways: dialog.scrollWidth - dialog.clientWidth,
	};
})()`;

const listed = (path: string) => `${STORE}.getState().repositories.find(repository => repository.path === ${STOREFRONT}).worktrees.some(worktree => worktree.path === ${JSON.stringify(path)})`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("choosing which merged worktrees Clean up merged removes, in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("browser-sample-page.tsx");
		await page.until(`${STORE}.getState().pullRequests[${STOREFRONT}]?.ok === true`, "the storefront's pull requests were read");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("the review switch starts on, keeps the keyboard, and previews every row again with what it says (issue 1183)", async () => {
		const SWITCH = `dialog[open] input[role="switch"]`;
		const PREVIEWS = `document.querySelector('dialog[open] [aria-label="Preview commands"]').textContent`;
		const ready = () => page.until(`document.querySelectorAll(${JSON.stringify(`${READY} li`)}).length === 3 && !document.querySelector(${JSON.stringify(REMOVE)}).disabled`, "the previews showed three Ready rows");
		const saying = `[...document.querySelectorAll(${JSON.stringify(`${READY} li`)})].filter(row => row.textContent.includes("is deleted for everyone")).length`;
		await page.resize(480, 820);
		await page.evaluate(`${STORE}.openDialog({ kind: "clean-up-merged", repository: ${STOREFRONT} })`);
		await ready();
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(SWITCH)}).checked`)).toBe(true);
		expect(await page.evaluate<string>(PREVIEWS)).not.toContain("--keep-review");
		expect(await page.evaluate<number>(saying)).toBe(3);
		expect((await page.evaluate<Look>(LOOK)).sideways).toBe(0);

		await page.click(SWITCH);
		await ready();
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(SWITCH)}).checked`)).toBe(false);
		expect(await page.evaluate<boolean>(`document.activeElement === document.querySelector(${JSON.stringify(SWITCH)})`)).toBe(true);
		expect((await page.evaluate<string>(PREVIEWS)).split("--keep-review")).toHaveLength(5);
		expect(await page.evaluate<number>(saying)).toBe(0);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 60_000);

	test("the boxes, Select all and none, and Remove's count, then removing only the ticked ones", async () => {
		await page.resize(480, 820);
		await page.evaluate(`${STORE}.openDialog({ kind: "clean-up-merged", repository: ${STOREFRONT} })`);
		await page.until(`document.querySelectorAll(${JSON.stringify(`${READY} li`)}).length === 3 && !document.querySelector(${JSON.stringify(REMOVE)}).disabled`, "the previews showed three Ready rows");

		const first = await page.evaluate<Look>(LOOK);
		expect(first.ticked).toEqual([true, true, true]);
		expect(first.remove).toBe("Remove 3 worktrees");
		// Narrow as it is, the dialog does not scroll sideways with the new buttons.
		expect(first.sideways).toBe(0);

		await page.click(SELECT_NONE);
		const none = await page.evaluate<Look>(LOOK);
		expect(none.ticked).toEqual([false, false, false]);
		expect(none.remove).toBe("Remove");
		expect(none.removeOn).toBe(false);
		// The button keeps the keyboard, so Select all is a Tab away.
		expect(none.focused).toBe("Select none");
		expect(none.command).toBe("No worktree is ticked, so Remove runs nothing.");

		await page.click(SELECT_ALL);
		expect((await page.evaluate<Look>(LOOK)).ticked).toEqual([true, true, true]);

		// Untick ci-cache, and rounding, whose removal the mock engine refuses, so the run ends with both still listed.
		await page.click(BOX(2));
		await page.click(BOX(3));
		const some = await page.evaluate<Look>(LOOK);
		expect(some.ticked).toEqual([true, false, false]);
		expect(some.remove).toBe("Remove 1 worktree");
		expect(some.removeOn).toBe(true);
		expect(some.command).toBe(describeDoneApply(COUPONS));

		await page.click(REMOVE);
		await page.until(`!${listed(COUPONS)} && ${STORE}.getState().removals.length === 0`, "coupons was removed and the run ended");
		expect(await page.evaluate<boolean>(listed(CI_CACHE))).toBe(true);
		expect(await page.evaluate<boolean>(listed(ROUNDING))).toBe(true);
		expect(await page.evaluate<string[]>(`${STORE}.getState().toasts.map(toast => toast.text)`)).toContain("Removed 1 merged worktree from storefront.");
	}, 60_000);
});
