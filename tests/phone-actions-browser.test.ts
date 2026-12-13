import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { setupCommandFor } from "../src/phone/action-plan";
import { otherReads } from "./support/phone";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";

/*
 * The Actions tab, New worktree, and the Rebase, Run setup, and pull request sheets of issue 455 in the phone page's
 * demo (the mock engine, on sample data), in headless Chrome at a phone's size. The page is built as it ships. The
 * bridge only serves it: the demo opens no socket.
 */

setDefaultTimeout(60_000);

const projectRoot = resolve(import.meta.dirname, "..");
const timber = sampleRepositories[0]!;
const worktreeAt = (branch: string) => timber.worktrees.find(worktree => worktree.branch === branch)!;
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-actions-")));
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

/** The page, in the demo, on the Workspace screen. */
async function openWorkspace(): Promise<PhonePage> {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	const page = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
	phone = page;
	await screen("welcome");
	await page.tap(".button-second");
	await screen("workspace");
	await page.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
	return page;
}

/** The page, in the demo, on a worktree's Actions tab. */
async function openActions(branch: string): Promise<PhonePage> {
	const page = await openWorkspace();
	await page.tap(`button[data-path="${worktreeAt(branch).path}"]`);
	await screen("worktree");
	await page.tap(".tab:nth-child(4)");
	await page.until(`document.querySelector("[data-panel=actions]")`, "the Actions tab showed");
	return page;
}

const screen = (name: string) => phone!.until(`document.querySelector("[data-screen=${name}]")`, `the ${name} screen showed`);
const text = (selector: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const style = (selector: string) => phone!.evaluate<Record<string, string>>(`(() => {
	const computed = getComputedStyle(document.querySelector(${JSON.stringify(selector)}));
	return { height: computed.height, radius: computed.borderTopLeftRadius, size: computed.fontSize, weight: computed.fontWeight, family: computed.fontFamily, border: computed.borderTopWidth, minHeight: computed.minHeight };
})()`);

test.skipIf(browserPath === null)("Actions lists its rows, each tall enough to tap, and Open a shell goes to a terminal", async () => {
	const page = await openActions("feat/github-issue-lookup");
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-action-row]")].map(row => row.querySelector(".row-name").textContent)`)).toEqual([
		"New worktree…", "Open a shell", "Run setup", "Rebase onto origin/main", "Open pull request…",
	]);
	expect(await style("[data-action-row=shell]")).toMatchObject({ minHeight: "56px" });
	expect(await phone!.evaluate(`document.querySelector("[data-action-row=shell]").getBoundingClientRect().height >= 44`)).toBe(true);
	await page.tap("[data-action-row=shell]");
	await screen("terminal");
});

test.skipIf(browserPath === null)("New worktree shows its command as you type, then creates the worktree with its tag, and Workspace shows it", async () => {
	const page = await openActions("feat/github-issue-lookup");
	await page.tap("[data-action-row=new-worktree]");
	await screen("new-worktree");
	// The header names the repository: there is no heading repeating it in the form.
	expect(await phone!.evaluate(`document.querySelector(".commit-title") === null && document.querySelector("[data-screen=new-worktree] header").textContent.includes("timber")`)).toBe(true);
	expect(await style("[data-field=name] input")).toMatchObject({ height: "44px", radius: "10px" });
	expect(await style(".chip")).toMatchObject({ height: "44px", radius: "10px" });
	expect(await phone!.evaluate(`document.querySelector("[data-tag=work]").style.borderColor`)).not.toBe("");
	expect(await style("[data-tag=work]")).toMatchObject({ border: "2px" });
	// The agents saved and found on the desktop come first, the first one chosen; Shell and None follow.
	await page.until(`document.querySelectorAll("[data-start]").length > 2`, "the agents showed");
	expect(await phone!.evaluate(`document.querySelector("[data-start][aria-pressed=true]").dataset.start.startsWith("agent:")`)).toBe(true);
	expect(await phone!.evaluate(`[...document.querySelectorAll("[data-start]")].slice(-2).map(chip => chip.dataset.start)`)).toEqual(["shell", "none"]);
	expect(await style("[data-start][aria-pressed=true]")).toMatchObject({ border: "2px" });
	expect(await style("[data-start]:not([aria-pressed=true])")).toMatchObject({ border: "1px" });
	expect(await phone!.evaluate(`document.querySelector("[data-switch=setup] input").checked`)).toBe(true);
	expect(await phone!.evaluate(`document.querySelector("[data-action=create]").disabled`)).toBe(true);
	expect(await text("[data-commands=setup]")).toContain("timber open --setup");

	await page.tap("[data-field=name] input");
	await page.type("fix the login");
	await page.until(`document.querySelector("[data-commands=new]").textContent.includes("fix the login")`, "the command followed the name");
	expect(await text("[data-commands=new]")).toMatch(/^timber new /);
	expect(await phone!.evaluate(`document.querySelector("[data-action=create]").disabled`)).toBe(false);

	await page.tap("[data-tag=review]");
	await page.tap("[data-start=none]");
	await page.tap("[data-action=create]");
	await screen("workspace");
	await page.until(`document.querySelector("[data-tag=review][data-worktree]")`, "the new worktree showed with its tag");
	expect(await phone!.evaluate(`document.querySelectorAll("[data-tag=review][data-worktree]").length`)).toBe(1);
});

test.skipIf(browserPath === null)("Cancel and Create sit side by side in a bar at the bottom, at least 44px high and inside the 390 by 844 screen, while the form scrolls above", async () => {
	const page = await openActions("feat/github-issue-lookup");
	await page.tap("[data-action-row=new-worktree]");
	await screen("new-worktree");
	const boxes = () => phone!.evaluate<Array<{ top: number; bottom: number; left: number; right: number; height: number }>>(`["[data-action=cancel]", "[data-action=create]"].map(selector => { const box = document.querySelector(selector).getBoundingClientRect(); return { top: box.top, bottom: box.bottom, left: box.left, right: box.right, height: box.height }; })`);
	const check = async () => {
		const [cancel, create] = await boxes();
		expect(await phone!.evaluate(`[innerWidth, innerHeight]`)).toEqual([390, 844]);
		for (const box of [cancel!, create!]) {
			expect(box.height).toBeGreaterThanOrEqual(44);
			expect(box.top).toBeGreaterThanOrEqual(0);
			expect(box.left).toBeGreaterThanOrEqual(0);
			expect(box.bottom).toBeLessThanOrEqual(844);
			expect(box.right).toBeLessThanOrEqual(390);
		}
		expect(cancel!.top).toBe(create!.top);
		expect(cancel!.right).toBeLessThanOrEqual(create!.left);
	};
	await check();
	// The form scrolls above the bar, which does not move: the bar is below the form's last line.
	expect(await phone!.evaluate(`document.querySelector(".scroller").getBoundingClientRect().bottom <= document.querySelector(".form-foot").getBoundingClientRect().top + 1`)).toBe(true);
	// The form scrolled to its end still leaves the buttons where they were.
	await page.tap("[data-field=name] input");
	await page.type("a name");
	await phone!.evaluate(`document.querySelector(".scroller").scrollTop = 10000`);
	await check();
});

test.skipIf(browserPath === null)("the + on a repository header opens New worktree, Back and Cancel return to Workspace, and Create shows the new row in view", async () => {
	const page = await openWorkspace();
	const plus = `[data-new-worktree="${timber.path}"]`;
	const inTimber = JSON.stringify(`section[data-repository="${timber.path}"]`).slice(1, -1);
	// The header is the fold button (the arrow and the name), then Fetch, then the +, the last two each 36px by 36px.
	expect(await phone!.evaluate(`[...document.querySelector("${inTimber} .repository-head").querySelectorAll("button")].map(button => button.className.split(" ").find(name => name === "repository-fold" || name === "group-fetch" || name === "group-new"))`)).toEqual(["repository-fold", "group-fetch", "group-new"]);
	for (const selector of [plus, `[data-fetch="${timber.path}"]`]) {
		expect(await phone!.evaluate(`(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [box.width, box.height]; })()`)).toEqual([36, 36]);
	}
	await page.tap(plus);
	await screen("new-worktree");
	// Back, and then Cancel, return to Workspace, not to a worktree.
	await page.tap("button[aria-label=Back]");
	await screen("workspace");
	await page.tap(plus);
	await screen("new-worktree");
	await page.tap("[data-action=cancel]");
	await screen("workspace");

	const before = await phone!.evaluate<number>(`document.querySelectorAll("${inTimber} [data-worktree-path]").length`);
	await page.tap(plus);
	await screen("new-worktree");
	await page.tap("[data-field=name] input");
	await page.type("from the plus");
	await page.tap("[data-start=none]");
	await page.tap("[data-action=create]");
	await screen("workspace");
	await page.until(`document.querySelectorAll("${inTimber} [data-worktree-path]").length === ${before + 1}`, "the new row showed under its repository");
	expect(await phone!.evaluate(`(() => {
		const row = document.querySelector("${inTimber} [data-worktree-path*='from-the-plus']").getBoundingClientRect();
		const scroller = document.querySelector(".scroller").getBoundingClientRect();
		return row.top >= scroller.top - 1 && row.bottom <= scroller.bottom + 1 && window.scrollY === 0;
	})()`)).toBe(true);
});

test.skipIf(browserPath === null)("in the demo a repository folds by tapping its name, the + on a folded one opens it for the new row, and nothing is saved", async () => {
	const page = await openWorkspace();
	const section = `section[data-repository="${timber.path}"]`;
	const inTimber = JSON.stringify(section).slice(1, -1);
	const rows = () => page.evaluate<number>(`document.querySelectorAll("${inTimber} [data-worktree-path]").length`);
	const total = await rows();
	expect(total).toBeGreaterThan(0);
	await page.tap(`${section} .repository-fold`);
	await page.until(`document.querySelector("${inTimber} .repository-fold").getAttribute("aria-expanded") === "false"`, "the repository folded");
	expect(await rows()).toBe(0);
	// The other repositories stay open, and the demo keeps its folds in memory only.
	expect(await page.evaluate<number>(`document.querySelectorAll("[data-repository]:not(${inTimber}) [data-worktree-path]").length`)).toBeGreaterThan(0);
	expect(await page.evaluate(`localStorage.getItem("timber-phone-folded")`)).toBeNull();

	await page.tap(`[data-new-worktree="${timber.path}"]`);
	await screen("new-worktree");
	await page.tap("[data-field=name] input");
	await page.type("opens the fold");
	await page.tap("[data-start=none]");
	await page.tap("[data-action=create]");
	await screen("workspace");
	await page.until(`document.querySelector("${inTimber} [data-worktree-path*='opens-the-fold']")`, "the new row showed under its opened repository");
	expect(await page.evaluate(`document.querySelector("${inTimber} .repository-fold").getAttribute("aria-expanded")`)).toBe("true");
	expect(await page.evaluate(`(() => {
		const row = document.querySelector("${inTimber} [data-worktree-path*='opens-the-fold']").getBoundingClientRect();
		const scroller = document.querySelector(".scroller").getBoundingClientRect();
		return row.top >= scroller.top - 1 && row.bottom <= scroller.bottom + 1;
	})()`)).toBe(true);
	expect(await rows()).toBe(total + 1);
	expect(await page.evaluate(`localStorage.getItem("timber-phone-folded")`)).toBeNull();

	// Leaving the demo forgets its folds: a new demo starts open.
	await page.tap(`${section} .repository-fold`);
	await page.until(`document.querySelector("${inTimber} .repository-fold").getAttribute("aria-expanded") === "false"`, "the repository folded again");
	await page.tap("button.settings-open");
	await page.until(`document.querySelector("[data-action=disconnect]")`, "Settings opened");
	await page.tap("[data-action=disconnect]");
	await screen("welcome");
	await page.tap(".button-second");
	await screen("workspace");
	await page.until(`document.querySelector("${inTimber} [data-worktree-path]")`, "the new demo started open");
	expect(await page.evaluate(`localStorage.getItem("timber-phone-folded")`)).toBeNull();
});

test.skipIf(browserPath === null)("Back from New worktree opened on a worktree's Actions tab returns to that worktree", async () => {
	const page = await openActions("feat/github-issue-lookup");
	await page.tap("[data-action-row=new-worktree]");
	await screen("new-worktree");
	await page.tap("button[aria-label=Back]");
	await screen("worktree");
});

test.skipIf(browserPath === null)("Create worktree with a shell opens the setup terminal and the shell in the new worktree", async () => {
	const page = await openActions("feat/github-issue-lookup");
	await page.tap("[data-action-row=new-worktree]");
	await screen("new-worktree");
	await page.tap("[data-field=name] input");
	await page.type("add a shell");
	await page.tap("[data-start=shell]");
	await page.tap("[data-action=create]");
	await screen("workspace");
	await page.until(`document.querySelector("[data-worktree][data-path*='add-a-shell']")`, "the new worktree showed");
	await page.tap("[data-worktree][data-path*='add-a-shell']");
	await screen("worktree");
	await page.until(`document.querySelectorAll("[data-session]").length >= 2`, "the setup session and the shell showed");
});

test.skipIf(browserPath === null)("Rebase shows its command, runs, and says how it ended", async () => {
	const page = await openActions("feat/github-issue-lookup");
	await page.tap("[data-action-row=rebase]");
	await page.until(`document.querySelector("[data-sheet=rebase]")`, "the sheet opened");
	expect(await text(".sheet-title")).toMatch(/^Rebase .* onto origin\/main$/);
	expect(await text("[data-commands=sheet]")).toBe(`timber rebase --result-file <temporary file> -- ${worktreeAt("feat/github-issue-lookup").path}`);
	expect(await style(".sheet")).toMatchObject({ radius: "16px" });
	await page.tap("[data-action=run]");
	await page.until(`document.querySelector("[data-sheet=rebase] [data-outcome]")`, "the rebase ended");
	await page.tap("[data-action=cancel]");
	await page.until(`!document.querySelector("[data-sheet=rebase]")`, "the sheet closed");
});

test.skipIf(browserPath === null)("Open pull request starts with the last commit's subject, shows the command, and links the new pull request in a new tab", async () => {
	const page = await openActions("feat/github-issue-lookup");
	await page.tap("[data-action-row=pull-request]");
	await page.until(`document.querySelector("[data-sheet=pull-request]")`, "the sheet opened");
	await page.until(`document.querySelector("#pr-title").value !== ""`, "the title was filled");
	expect(await phone!.evaluate(`document.querySelector("#pr-title").value`)).toBe("Work on feat/github-issue-lookup");
	expect(await text("[data-commands=sheet]")).toContain("--title 'Work on feat/github-issue-lookup'");
	await page.tap("[data-switch=draft] input");
	await page.until(`document.querySelector("[data-commands=sheet]").textContent.includes("--draft")`, "Draft showed in the command");
	await page.tap("[data-action=run]");
	await page.until(`document.querySelector("[data-link=pull-request]")`, "the pull request linked");
	expect(await phone!.evaluate(`document.querySelector("[data-link=pull-request]").target`)).toBe("_blank");
	expect(await phone!.evaluate(`document.querySelector("[data-link=pull-request]").rel`)).toBe("noopener noreferrer");
});

test.skipIf(browserPath === null)("Run setup shows its command and starts setup in a terminal", async () => {
	const page = await openActions("feat/github-issue-lookup");
	await page.tap("[data-action-row=setup]");
	await page.until(`document.querySelector("[data-sheet=setup]")`, "the sheet opened");
	expect(await text("[data-commands=sheet]")).toBe(setupCommandFor(worktreeAt("feat/github-issue-lookup").path));
	await page.tap("[data-action=run]");
	await screen("terminal");
});
