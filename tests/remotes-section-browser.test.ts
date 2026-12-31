import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The Changes view's Remotes section in a real browser, over the mock engine
 * (issue 1618): folding, the filter, the menus and where the keyboard goes,
 * the cut of a long list, and that the window still never scrolls. What it
 * draws and does is tested without a window in ./remotes-section.test.tsx.
 * Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const SECTION = `document.querySelector('[aria-label="Remotes"].facts-panel')`;
const MENU = `document.querySelector(".worktree-menu")`;
const STILL = `document.scrollingElement.scrollHeight <= window.innerHeight && document.scrollingElement.scrollWidth <= window.innerWidth`;
const head = (remote: string) => `[...document.querySelectorAll("button.remote-head")].find(row => row.querySelector(".facts-name").textContent === ${JSON.stringify(remote)})`;
const rowOf = (branch: string) => `[...document.querySelectorAll("button.remote-branch")].find(row => row.querySelector(".facts-name").textContent === ${JSON.stringify(branch)})`;
const onEntry = (label: string) => `document.activeElement?.closest(".worktree-menu") != null && document.activeElement.querySelector(".session-menu-label")?.textContent === ${JSON.stringify(label)}`;
/** More branches than the section draws. */
const MANY = Array.from({ length: 600 }, (_, at) => `origin/spare/${String(at).padStart(3, "0")}`);

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("Remotes in a real browser", () => {
	let page: BrowserPage;

	const rows = () => page.evaluate<number>(`document.querySelectorAll("button.remote-branch").length`);
	/** Press a key on the row that has the keyboard. */
	const key = (name: string, shift = false) => page.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(name)}, shiftKey: ${shift}, bubbles: true, cancelable: true }))`);
	const choose = async (label: string) => {
		await page.evaluate(`[...document.querySelectorAll(".worktree-menu button")].find(entry => entry.querySelector(".session-menu-label").textContent === ${JSON.stringify(label)}).click()`);
		await page.until(`${MENU} === null`, "the menu closed");
	};
	const unfold = async () => {
		await page.evaluate(`${head("origin")}.click()`);
		await page.until(`document.querySelector("button.remote-branch") !== null`, "the branches showed");
	};
	const filter = (text: string) => page.evaluate(`(() => {
		const input = ${SECTION}.querySelector('input[type="search"]');
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(text)});
		input.dispatchEvent(new Event("input", { bubbles: true }));
	})()`);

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
			const repository = ${STORE}.getState().repositories[0];
			${ENGINE}.setBranches(repository.path, ${JSON.stringify(MANY)}.map(selector => ({ kind: "remote", selector })));
			${STORE}.select(repository.worktrees[1].id);
			${STORE}.showSidePanel("changes");
			${STORE}.setSectionFolded("remotes", false);
		})()`);
		await page.until(`${head("origin")} !== undefined && document.querySelector(".graph-row") !== null`, "the remotes and the graph showed");
		await page.until(`${STORE}.getState().operations.length === 0 && document.querySelector(".changes-spinner") === null`, "the first reads ended");
	}, 30_000);

	test("a remote unfolds to its newest 500 branches and says it is cut; the filter finds the rest, and the window never scrolls", async () => {
		expect(await rows()).toBe(0);
		await unfold();
		expect(await rows()).toBe(500);
		expect(await page.evaluate<string>(`${SECTION}.textContent`)).toContain("Showing the newest 500 of 600 branches.");
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
		await filter("spare/599");
		await page.until(`document.querySelectorAll("button.remote-branch").length === 1`, "the filter narrowed the list");
		await filter("no such branch");
		await page.until(`${SECTION}.textContent.includes("No branch matches.")`, "it said nothing matched");
	});

	test("a screen reader hears how many branches a remote has after its name (issue 1622)", async () => {
		expect(await page.accessibleName(".remote-head")).toStartWith("origin, 500+, ");
	});

	test("a click opens a branch's menu, and Show in graph reads it into the graph", async () => {
		await unfold();
		await page.evaluate(`${rowOf("spare/000")}.click()`);
		await page.until(onEntry("Open in worktree"), "the menu opened and took the keyboard");
		await choose("Show in graph");
		await page.until(`document.querySelector(".graph-ref-name")?.textContent === "origin/spare/000"`, "the graph named the branch");
	});

	test("Open in worktree opens New worktree with the remote name filled in", async () => {
		await unfold();
		await page.evaluate(`${rowOf("spare/000")}.click()`);
		await page.until(onEntry("Open in worktree"), "the menu opened");
		await choose("Open in worktree");
		await page.until(`${STORE}.getState().dialog?.selector === "origin/spare/000"`, "New worktree opened");
	});

	test("Shift+F10 on a remote opens its menu without folding it, and Escape gives the row the keyboard", async () => {
		await page.evaluate(`${head("origin")}.focus()`);
		// Focusing may scroll the section, and a scroll puts a menu away: let it be over.
		await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
		await key("F10", true);
		await page.until(onEntry("Copy address"), "the menu opened and took the keyboard");
		await key("Escape");
		await page.until(`${MENU} === null && document.activeElement === ${head("origin")}`, "the row had the keyboard again");
		expect(await rows()).toBe(0);
	});

	test("with several worktrees, a second menu asks which, and choosing one selects it", async () => {
		const chosen = await page.evaluate<string>(`(() => {
			const repository = ${STORE}.getState().repositories[0];
			const [, one, two] = repository.worktrees;
			const read = ${ENGINE}.readRemoteBranches;
			${ENGINE}.readRemoteBranches = async request => {
				const answer = await read(request);
				answer.remotes[0].branches[0].followers = [one, two].map(worktree => ({ branch: worktree.branch, worktree: worktree.path }));
				return answer;
			};
			return two.id;
		})()`);
		await unfold();
		const first = await page.evaluate<string>(`document.querySelector("button.remote-branch .facts-name").textContent`);
		await page.evaluate(`${rowOf(first)}.click()`);
		await page.until(onEntry("Open in worktree"), "the menu opened");
		await page.evaluate(`document.activeElement.click()`);
		await page.until(`${MENU}?.getAttribute("aria-label").startsWith("Open which worktree of origin/")`, "it asked which worktree");
		await page.evaluate(`document.querySelectorAll(".worktree-menu button")[1].click()`);
		await page.until(`${MENU} === null && ${STORE}.getState().selection.worktree === ${JSON.stringify(chosen)}`, "the chosen worktree was selected");
	});
});
