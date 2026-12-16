import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { DEMO_CONFLICT_WORKTREE } from "../src/phone/demo-engine";
import { RUN_GUARD_MS } from "../src/phone/run-guard";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { otherReads } from "./support/phone";

/*
 * Merge conflicts on the Changes tab (issue 817) in the phone page's demo (the mock engine, on sample data), in
 * headless Chrome at a phone's size. The demo's sample worktree with a conflict is in the middle of a merge. What Git
 * does is tested in ./phone-conflicts.test.ts.
 */

setDefaultTimeout(60_000);

const projectRoot = resolve(import.meta.dirname, "..");
/** A folder to keep pictures of each step in, to look at by hand. Not set in CI. */
const pictures = process.env.PHONE_PICTURES;
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-conflicts-page-")));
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

async function picture(page: PhonePage, name: string): Promise<void> {
	if (pictures) writeFileSync(join(pictures, `${name}.png`), await page.screenshot());
}

test.skipIf(browserPath === null)("a conflict is resolved with one side from its sheet, then the merge is aborted, and the window never scrolls", async () => {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	const page = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
	phone = page;
	const text = (selector: string) => page.evaluate<string>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ""`);
	const has = (selector: string) => page.evaluate<boolean>(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	const fits = () => page.evaluate<boolean>(`document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth`);

	await page.until(`document.querySelector("[data-screen=welcome]")`, "the Welcome screen showed");
	await page.tap(".button-second");
	const row = `button[data-path="${DEMO_CONFLICT_WORKTREE}"]`;
	await page.until(`document.querySelector(${JSON.stringify(row)})`, "the sample worktrees showed");
	await page.tap(row);
	await page.until(`document.querySelector(".tabs")`, "the worktree showed");
	await page.tap(".tabs .tab:nth-child(2)");
	await page.until(`document.querySelector("[data-side=ours]")`, "the conflict showed its sides");

	// The conflict is in its own group, first, with both sides big enough to tap, and nothing to finish yet.
	expect(await page.evaluate(`document.querySelector("[data-panel=changes] section").dataset.area`)).toBe("conflicted");
	expect(await page.evaluate<number[]>(`[...document.querySelectorAll("[data-conflict] button")].map(button => button.getBoundingClientRect().height)`)).toEqual([44, 44]);
	expect(await text(".finish-bar")).toContain("1 file in conflict");
	expect(await has("[data-action=continue-operation]")).toBe(false);
	expect(await has("[data-action=abort-operation]")).toBe(false);
	expect(await fits()).toBe(true);
	await picture(page, "1-conflict");

	// Each side shows its commands first, and the back gesture closes the sheet with nothing run.
	await page.tap("[data-side=theirs]");
	expect(await text("[data-commands=sheet]")).toBe("git checkout --theirs -- src/limits.ts\ngit add -- src/limits.ts");
	await picture(page, "2-sheet");
	await page.evaluate(`history.back()`);
	await page.until(`!document.querySelector(".sheet")`, "back closed the sheet");
	expect(await has("[data-side=ours]")).toBe(true);

	await page.tap("[data-side=ours]");
	await Bun.sleep(RUN_GUARD_MS + 50);
	await page.tap("[data-action=run]");
	await page.until(`document.querySelector("[data-action=continue-operation]")`, "Continue showed once no file is in conflict");
	expect(await text("[data-note=conflicts]")).toBe("Kept ours in src/limits.ts.");
	expect(await has("[data-area=conflicted]")).toBe(false);
	await picture(page, "3-resolved");

	await page.tap("[data-action=abort-operation]");
	expect(await text("[data-commands=sheet]")).toBe("git merge --abort");
	await picture(page, "4-abort");
	await Bun.sleep(RUN_GUARD_MS + 50);
	await page.tap("[data-action=run]");
	await page.until(`!document.querySelector(".finish-bar")`, "the merge was aborted");
	expect(await text("[data-note=conflicts]")).toBe("The merge is aborted.");
	expect(await fits()).toBe(true);
});
