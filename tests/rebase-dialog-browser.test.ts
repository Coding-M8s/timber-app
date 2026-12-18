import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The Rebase dialog in a real browser over the mock engine: picking another
 * base from the whole list, and the conflicts view's keyboard and scrolling.
 * The rest is tested without a window. Skipped where no browser is installed.
 */

/** A clean sample worktree, so the pretend rebase runs, on the saved base origin/main. */
const CLEAN = "/work/timber-worktrees/fix-macos-portability";
const DIALOG = `document.querySelector("dialog[open]")`;
const INPUT = "dialog[open] input[role=combobox]";
const OPTIONS = `[...document.querySelectorAll("dialog[open] .branch-name")].map(option => option.textContent)`;

describe.skipIf(browserPath === null || process.platform === "win32")("the Rebase dialog", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.evaluate(`(() => {
			const store = window.timberTestStore;
			const repository = store.getState().repositories.find(candidate => candidate.path === "/work/timber");
			const worktree = repository.worktrees.find(candidate => candidate.path === ${JSON.stringify(CLEAN)});
			store.select(worktree.id);
			store.openDialog({ kind: "rebase-worktree", repository: repository.path, worktree: worktree.id });
		})()`);
		await page.until(`${OPTIONS}.length > 1`, "the branches were listed");
	}, 30_000);

	const value = () => page.evaluate<string>(`document.querySelector(${JSON.stringify(INPUT)}).value`);
	const chosen = () => page.evaluate<string>(`document.querySelector("dialog[open] .branch-option.chosen .branch-name")?.textContent ?? ""`);

	const marked = () => page.evaluate<boolean>(`document.querySelector("dialog[open] .branch-input-kind") !== null`);
	const command = () => page.evaluate<string>(`document.querySelector("dialog[open] .dialog-command").textContent`);

	test("lists every branch with the saved base first and checked, and a pick changes the plan and the command", async () => {
		expect(await value()).toBe("origin/main");
		expect(await page.evaluate<string[]>(OPTIONS)).toContain("main");
		expect(await page.evaluate<string[]>(OPTIONS)).not.toContain("refs/heads/main");
		expect((await page.evaluate<string[]>(OPTIONS))[0]).toBe("origin/main");
		expect(await chosen()).toBe("origin/main");
		// Down goes on from the checked one, and Enter takes the marked one without running the rebase.
		await page.press("ArrowDown");
		await page.press("Enter");
		const picked = await value();
		expect(picked).not.toBe("origin/main");
		await page.until(`document.querySelector("dialog[open] .branch-option.chosen .branch-name")?.textContent === ${JSON.stringify(picked)}`, "the pick was checked");
		// The branch after the saved base is a local one: shown by its name, marked local, given to Timber by its full ref.
		expect(await marked()).toBe(true);
		expect(await command()).toContain(`--base refs/heads/${picked} `);
		expect((await page.evaluate<string[]>(OPTIONS)).length).toBeGreaterThan(1);
	}, 30_000);

	test("picking local main marks it local and passes refs/heads/main, and editing the text drops the marker", async () => {
		await page.evaluate(`document.querySelector(${JSON.stringify(INPUT)}).select()`);
		await page.type("main");
		await page.until(`${OPTIONS}.includes("main")`, "local main was listed");
		await page.evaluate(`[...document.querySelectorAll("dialog[open] .branch-option")].find(option => option.querySelector(".branch-name").textContent === "main" && option.querySelector(".branch-kind").textContent.endsWith("local")).click()`);
		await page.until(`document.querySelector(${JSON.stringify(INPUT)}).value === "main"`, "main was picked");
		expect(await marked()).toBe(true);
		expect(await command()).toContain("--base refs/heads/main ");
		// Typed, a plain name means the remote branch, as Timber reads it.
		await page.press("Backspace");
		await page.type("n");
		await page.until(`document.querySelector("dialog[open] .branch-input-kind") === null`, "the marker went");
		expect(await value()).toBe("main");
		expect(await command()).toContain("--base main ");
	}, 30_000);

	test("the notes under More sit as the dialog's other notes do, with no space of the failure details' own", async () => {
		await page.evaluate(`document.querySelector("dialog[open] details.failure-details").open = true`);
		const margins = await page.evaluate<string[]>(`[...document.querySelectorAll("dialog[open] details.failure-details > .dialog-note")].map(note => getComputedStyle(note).marginTop)`);
		await page.evaluate(`document.querySelector("dialog[open] details.failure-details").open = false`);
		expect(margins.length).toBeGreaterThan(1);
		expect(margins).toEqual(margins.map(() => "0px"));
	}, 30_000);

	test("typing narrows the list", async () => {
		await page.evaluate(`document.querySelector(${JSON.stringify(INPUT)}).select()`);
		await page.type("spike");
		await page.until(`${OPTIONS}.length > 0 && ${OPTIONS}.every(name => name.includes("spike"))`, "only matches were listed");
	}, 30_000);

	test("conflicts start with the keyboard on no button, and in a short window only the dialog scrolls", async () => {
		await page.evaluate(`window.timberTestEngine.endRebaseResults("conflicts")`);
		await page.resize(900, 420);
		await page.click("dialog[open] button[type=submit]");
		await page.until(`${DIALOG}?.textContent.includes("stopped on conflicts") === true`, "the conflicts showed");
		expect(await page.evaluate<string>(`document.activeElement.localName`)).toBe("h2");
		expect(await page.evaluate<boolean>(`${DIALOG}.scrollHeight > ${DIALOG}.clientHeight`)).toBe(true);
		expect(await page.evaluate<boolean>(`document.documentElement.scrollHeight === innerHeight`)).toBe(true);
	}, 30_000);
});
