import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { otherReads } from "./support/phone";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";

/*
 * The Pull request tab of issue 819 in the phone page's demo (the mock engine, on sample data), in headless Chrome at
 * a phone's size: opened from a Workspace row and from the line under the Worktree header, its sections, folding,
 * and that nothing overflows sideways on the smallest phone. The page is built as it ships.
 */

setDefaultTimeout(60_000);

const projectRoot = resolve(import.meta.dirname, "..");
const timber = sampleRepositories[0]!;
const worktreeAt = (branch: string) => timber.worktrees.find(worktree => worktree.branch === branch)!;
const BRANCH = "feat/github-issue-lookup";
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-pull-")));
	pageFolder = join(root, "page");
	await build({ configFile: join(projectRoot, "vite.phone.config.ts"), logLevel: "silent", build: { outDir: pageFolder, emptyOutDir: true } });
	mkdirSync(join(root, "store"));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(async () => {
	await phone?.close();
	phone = null;
	bridge?.stop();
	bridge = null;
});

const handlers: PhoneHandlers = { listRepositories: async () => [], listTerminals: async () => [], ...otherReads };
const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const text = (selector: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const texts = (selector: string) => phone!.evaluate<string[]>(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(each => each.textContent)`);
const selectedTab = () => phone!.evaluate<string | null>(`document.querySelector(".tab[aria-selected=true]")?.textContent ?? null`);
const rowOf = (branch: string) => `[data-worktree-path='${worktreeAt(branch).path}']`;

/** The page, in the demo, on the Workspace list, once the pull requests have been read onto the rows. */
async function openWorkspace(small = false): Promise<PhonePage> {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	const page = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
	phone = page;
	if (small) await page.turn("upright", true);
	await screen("welcome");
	await page.tap(".button-second");
	await screen("workspace");
	await page.until(`document.querySelector("${rowOf(BRANCH)} .row-lead-link")`, "the pull request showed on the row");
	return page;
}

test.skipIf(browserPath === null)("tapping PR #42 on a row opens the worktree on its Pull request tab, with every section, and Back goes to Workspace", async () => {
	const page = await openWorkspace();
	await page.tap(`${rowOf(BRANCH)} .row-lead-link`);
	await screen("worktree");
	await page.until(`document.querySelector("[data-panel=pull-request]")`, "the tab showed");
	expect(await selectedTab()).toBe("Pull request");
	expect(await text(".pull-title")).toBe("Look up GitHub issues by number");
	expect(await text(".pull-state")).toBe("Open");
	expect(await texts(".pull-fold")).toEqual(["Checks · 4", "Review · 2", "Comments · 8", "Description", "Issue", "Issue comments · 2"]);
	expect(await texts("#pull-checks .pull-name")).toEqual(["test", "lint", "typecheck", "docs"]);
	expect(await text("#pull-comments [role=status]")).toBe("8 comments on #42.");
	expect(await text("#pull-comments .pull-thread:first-of-type")).toContain("Thanks! A few small things.");
	// The pull request opens nothing in the browser by itself: its only link is Open in browser, and each check's.
	expect(await phone!.evaluate(`document.querySelector(".pull-screen a.button-second").target`)).toBe("_blank");
	await page.tap(".back");
	await screen("workspace");
});

test.skipIf(browserPath === null)("failing checks come first, in the color of an error, and a check with no link is drawn without one", async () => {
	const page = await openWorkspace();
	await page.tap(`${rowOf("fix/macos-portability")} .row-lead-link`);
	await page.until(`document.querySelector("#pull-checks")`, "the checks showed");
	expect(await texts("#pull-checks .pull-name")).toEqual(["test (macos)", "legacy status", "test (ubuntu)", "lint"]);
	expect(await text("#pull-checks .row-detail.failing")).toBe("failing");
	expect(await text("#pull-checks .pull-said")).toMatch(/^Checks fail/);
	expect(await phone!.evaluate(`document.querySelectorAll("#pull-checks a.pull-row").length`)).toBe(3);
	expect(await phone!.evaluate(`document.querySelectorAll("#pull-checks div.pull-row .pull-no-link").length`)).toBe(1);
	expect(await text("#pull-review .pull-said b")).toBe("Changes requested.");
});

test.skipIf(browserPath === null)("tapping the row's name still opens the worktree, on Sessions", async () => {
	const page = await openWorkspace();
	await page.tap(`${rowOf(BRANCH)} .worktree-row`);
	await screen("worktree");
	expect(await selectedTab()).toBe("Sessions");
});

test.skipIf(browserPath === null)("the line under the header is on every tab and chooses the Pull request tab", async () => {
	const page = await openWorkspace();
	await page.tap(`${rowOf(BRANCH)} .worktree-row`);
	await screen("worktree");
	expect(await text("[data-action=open-pull-request]")).toContain("PR #42");
	expect(await phone!.evaluate(`document.querySelector("[data-action=open-pull-request]").getAttribute("aria-label")`)).toMatch(/^Pull request #42, /);
	const before = await phone!.evaluate<number>(`document.querySelector(".tabs").getBoundingClientRect().top`);
	await page.tap(".tab:nth-child(2)");
	await page.until(`document.querySelector("[data-file-path]")`, "the changes showed");
	expect(await phone!.evaluate<number>(`document.querySelector(".tabs").getBoundingClientRect().top`)).toBe(before);
	await page.tap("[data-action=open-pull-request]");
	await page.until(`document.querySelector("[data-panel=pull-request]")`, "the tab showed");
	expect(await selectedTab()).toBe("Pull request");
	await page.tap(".tab:nth-child(2)");
	await page.until(`document.querySelector("[data-file-path]")`, "the Changes tab again");
	expect(await selectedTab()).toBe("Changes");
});

test.skipIf(browserPath === null)("a section folds and unfolds, and stays folded after changing tabs", async () => {
	const page = await openWorkspace();
	await page.tap(`${rowOf(BRANCH)} .row-lead-link`);
	await page.until(`document.querySelector("[data-section=checks]")`, "the sections showed");
	expect(await phone!.evaluate(`document.querySelector("[data-section=checks]").getBoundingClientRect().height >= 44`)).toBe(true);
	expect(await phone!.evaluate(`document.querySelector("[data-section=checks]").getAttribute("aria-expanded")`)).toBe("true");
	await page.tap("[data-section=checks]");
	await page.until(`document.querySelector("[data-section=checks]").getAttribute("aria-expanded") === "false" && !document.querySelector("#pull-checks")`, "Checks folded");
	await page.tap(".tab:nth-child(1)");
	await page.until(`!document.querySelector("[data-panel=pull-request]")`, "Sessions showed");
	await page.tap(".tab:nth-child(5)");
	await page.until(`document.querySelector("[data-section=checks]")`, "the tab showed again");
	expect(await phone!.evaluate(`document.querySelector("[data-section=checks]").getAttribute("aria-expanded")`)).toBe("false");
	// A folded section's heading keeps its place on screen.
	await page.tap("[data-section=checks]");
	await page.until(`document.querySelector("#pull-checks")`, "Checks opened");
});

test.skipIf(browserPath === null)("the issue shows with its description and comments, and its sections fold", async () => {
	const page = await openWorkspace();
	await page.tap(`${rowOf(BRANCH)} .row-lead-link`);
	await page.until(`document.querySelector("#pull-issue .pull-issue-text")`, "the issue's details were read");
	expect(await text("#pull-issue .pull-issue-title")).toBe("Look up GitHub issues by number");
	expect(await text("#pull-issue .pull-issue-text")).toContain("Look up a GitHub issue by its number");
	expect(await texts("#pull-issue-comments .pull-who b")).toEqual(["jo-park", "octo-sam"]);
	await page.tap("[data-section=issue-comments]");
	await page.until(`!document.querySelector("#pull-issue-comments")`, "the issue's comments folded");
});

test.skipIf(browserPath === null)("nothing overflows sideways on the smallest phone, and the tabs scroll if they do not fit", async () => {
	const page = await openWorkspace(true);
	await page.tap(`${rowOf(BRANCH)} .row-lead-link`);
	await page.until(`document.querySelector("[data-panel=pull-request]")`, "the tab showed");
	await page.until(`document.querySelector("#pull-comments .pull-thread")`, "the comments showed");
	expect(await phone!.evaluate(`window.innerWidth`)).toBe(320);
	expect(await phone!.evaluate(`document.documentElement.scrollWidth <= window.innerWidth`)).toBe(true);
	expect(await phone!.evaluate(`(() => { const list = document.querySelector(".pull-screen"); return list.scrollWidth <= list.clientWidth; })()`)).toBe(true);
	expect(await phone!.evaluate(`(() => { const tabs = document.querySelector(".tabs"); return tabs.scrollWidth <= tabs.clientWidth || getComputedStyle(tabs).overflowX === "auto"; })()`)).toBe(true);
	// The chosen tab is scrolled into view, so its name is whole.
	expect(await phone!.evaluate(`document.querySelector("[data-tab=pull-request]").getBoundingClientRect().right <= window.innerWidth`)).toBe(true);
	// The detail of an outdated thread is not cut.
	expect(await phone!.evaluate(`(() => { const detail = document.querySelector(".pull-where .row-detail"); return detail === null || detail.scrollWidth <= detail.clientWidth; })()`)).toBe(true);
});
