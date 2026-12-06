import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sampleMergedAdminRepository, sampleMergedRepository } from "../src/mainview/engine/mock";
import { describeDoneApply } from "../src/shared/timber-done";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Clean up merged for a whole group (issue 690), with real clicks and keys
 * in a real browser, which is skipped where none is installed. The folded
 * group's menu offers it first; one dialog holds a section per repository
 * with merged worktrees; Select all and none and the boxes work across
 * sections; Remove removes only the ticked ones, one at a time; and a
 * repository that leaves the list drops its section, until the dialog
 * closes with none left.
 */

const STORE = "window.timberTestStore";
const STOREFRONT = sampleMergedRepository.path;
const ADMIN = sampleMergedAdminRepository.path;
const worktreeOf = (repository: string, branch: string) => `${repository}-worktrees/${branch.replaceAll("/", "-")}`;

const DIALOG = "dialog[open]";
const READY = (name: string) => `${DIALOG} ul[aria-label="Ready in ${name}"]`;
const BOX = (name: string, row: number) => `${READY(name)} li:nth-child(${row}) input[type="checkbox"]`;
const SELECT_ALL = `${DIALOG} [aria-label="Ready worktrees in every repository"] button:nth-of-type(1)`;
const SELECT_NONE = `${DIALOG} [aria-label="Ready worktrees in every repository"] button:nth-of-type(2)`;
const REMOVE = `${DIALOG} .dialog-buttons button:last-child`;
const MENU_OPEN = `document.querySelector('[role="menu"]') !== null`;
const ACTIVE = `(document.activeElement && document.activeElement.textContent)`;

interface Look {
	title: string;
	sections: string[];
	ticked: boolean[];
	remove: string;
	removeOn: boolean;
	command: string;
}

const LOOK = `(() => {
	const dialog = document.querySelector(${JSON.stringify(DIALOG)});
	const remove = document.querySelector(${JSON.stringify(REMOVE)});
	return {
		title: dialog.querySelector("h2").textContent,
		sections: [...dialog.querySelectorAll("section.clean-up-repository")].map(section => section.getAttribute("aria-label")),
		ticked: [...dialog.querySelectorAll('section.clean-up-repository input[type="checkbox"]')].map(box => box.checked),
		remove: remove.textContent,
		removeOn: !remove.disabled,
		command: dialog.querySelector('[aria-label="Command that will run"]').textContent,
	};
})()`;

const listed = (repository: string, path: string) => `${STORE}.getState().repositories.find(repository => repository.path === ${JSON.stringify(repository)}).worktrees.some(worktree => worktree.path === ${JSON.stringify(path)})`;
const readyCount = (name: string) => `document.querySelectorAll(${JSON.stringify(`${READY(name)} li`)}).length`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("Clean up merged for a whole group, in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("group-clean-up-page.tsx");
		await page.until(`${STORE}.getState().pullRequests[${JSON.stringify(STOREFRONT)}]?.ok === true && ${STORE}.getState().pullRequests[${JSON.stringify(ADMIN)}]?.ok === true`, "both repositories' pull requests were read");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** Open Clean up merged from the folded Shop group's menu, by its More button and the keyboard. */
	async function openFromFoldedGroup() {
		const header = `[data-group="shop"] > .repository-group-head .repository-group-header`;
		if (await page.evaluate<string | null>(`document.querySelector(${JSON.stringify(header)}).getAttribute("aria-expanded")`) === "true") await page.click(header);
		await page.until(`document.querySelector(${JSON.stringify(header)}).getAttribute("aria-expanded") === "false"`, "the group folded");
		await page.click(`[aria-label="More for group Shop"]`);
		await page.until(MENU_OPEN, "the group's menu opened");
		await page.until(`${ACTIVE}.startsWith("Clean up merged")`, "Clean up merged came first and took the keyboard");
		await page.press("Enter");
		await page.until(`document.querySelector(${JSON.stringify(DIALOG)}) !== null`, "the dialog opened");
	}

	test("from the folded group's menu: a section per repository, ticks across them, and Remove removes only the ticked ones", async () => {
		await page.resize(520, 900);
		await openFromFoldedGroup();
		await page.until(`${readyCount("storefront")} === 3 && ${readyCount("storefront-admin")} === 2 && !document.querySelector(${JSON.stringify(REMOVE)}).disabled`, "both sections showed their Ready rows");

		const first = await page.evaluate<Look>(LOOK);
		expect(first.title).toBe("Clean up merged worktrees in Shop");
		// timber has nothing merged and old-prototype's folder is gone, so neither has a section.
		expect(first.sections).toEqual(["storefront", "storefront-admin"]);
		expect(first.ticked).toEqual([true, true, true, true, true]);
		expect(first.remove).toBe("Remove 5 worktrees");

		await page.click(SELECT_NONE);
		const none = await page.evaluate<Look>(LOOK);
		expect(none.ticked).toEqual([false, false, false, false, false]);
		expect(none.removeOn).toBe(false);
		expect(none.command).toBe("No worktree is ticked, so Remove runs nothing.");

		await page.click(SELECT_ALL);
		expect((await page.evaluate<Look>(LOOK)).ticked).toEqual([true, true, true, true, true]);

		// Leave only feat/coupons ticked in each repository; the mock engine refuses fix/currency-rounding anyway.
		for (const box of [BOX("storefront", 2), BOX("storefront", 3), BOX("storefront-admin", 2)]) {
			// To the middle of the dialog first, so the box is not under its foot, which stays in view.
			await page.evaluate(`document.querySelector(${JSON.stringify(box)}).scrollIntoView({ block: "center" })`);
			await page.click(box);
		}
		const some = await page.evaluate<Look>(LOOK);
		expect(some.ticked).toEqual([true, false, false, true, false]);
		expect(some.remove).toBe("Remove 2 worktrees");
		expect(some.command).toBe([worktreeOf(STOREFRONT, "feat/coupons"), worktreeOf(ADMIN, "feat/coupons")].map(describeDoneApply).join("\n"));

		await page.click(REMOVE);
		await page.until(`!${listed(STOREFRONT, worktreeOf(STOREFRONT, "feat/coupons"))} && !${listed(ADMIN, worktreeOf(ADMIN, "feat/coupons"))} && ${STORE}.getState().removals.length === 0`, "both ticked worktrees were removed and the runs ended");
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(DIALOG)}) === null`)).toBe(true);
		for (const [repository, branch] of [[STOREFRONT, "chore/ci-cache"], [STOREFRONT, "fix/currency-rounding"], [ADMIN, "chore/ci-cache"]] as const) {
			expect(await page.evaluate<boolean>(listed(repository, worktreeOf(repository, branch)))).toBe(true);
		}
		const toasts = await page.evaluate<string[]>(`${STORE}.getState().toasts.map(toast => toast.text)`);
		expect(toasts).toContain("Removed 1 merged worktree from storefront.");
		expect(toasts).toContain("Removed 1 merged worktree from storefront-admin.");
	}, 60_000);

	test("a repository that leaves the list drops its section, and the dialog closes once none is left", async () => {
		await openFromFoldedGroup();
		await page.until(`${readyCount("storefront")} > 0 && ${readyCount("storefront-admin")} > 0 && !document.querySelector(${JSON.stringify(REMOVE)}).disabled`, "both sections showed Ready rows");
		const before = await page.evaluate<Look>(LOOK);
		const admin = await page.evaluate<number>(readyCount("storefront-admin"));
		await page.evaluate(`${STORE}.removeRepository(${JSON.stringify(ADMIN)})`);
		await page.until(`JSON.stringify([...document.querySelectorAll("${DIALOG} section.clean-up-repository")].map(section => section.getAttribute("aria-label"))) === '["storefront"]'`, "storefront-admin's section dropped out");
		const left = await page.evaluate<Look>(LOOK);
		// Every Ready row starts ticked, so Remove counts the rows of storefront-admin no more.
		expect(left.remove).toBe(`Remove ${Number(before.remove.split(" ")[1]) - admin} worktrees`);
		expect(left.command).not.toContain(ADMIN);
		await page.evaluate(`${STORE}.removeRepository(${JSON.stringify(STOREFRONT)})`);
		await page.until(`document.querySelector(${JSON.stringify(DIALOG)}) === null`, "the dialog closed with no section left");
	}, 60_000);
});
