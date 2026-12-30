import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { otherReads } from "./support/phone";
import { type PhonePage, browserPath, openPhonePage, openPhoneTestPage } from "./support/browser";
import { phonePageFolder } from "./support/phone-page-build";

/*
 * The Review tab of issue 1520 in the phone page's demo (the mock engine, on sample data), in headless Chrome at a
 * phone's size: opened from a row's new review chip, a decision, an older round, and that nothing overflows and every
 * control can be touched on the smallest phone. The page is built as it ships.
 */

setDefaultTimeout(60_000);

const worktree = sampleRepositories[0]!.worktrees.find(each => each.branch === "feat/github-issue-lookup")!;
const ROW = `[data-worktree-path='${worktree.path}']`;
const PANEL = "[data-panel=review]";
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-review-")));
	pageFolder = await phonePageFolder();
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
const seen = (expression: string, what: string) => phone!.until(expression, what);
const one = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const text = (selector: string) => phone!.evaluate<string | null>(`${one(selector)}?.textContent ?? null`);
const texts = (selector: string) => phone!.evaluate<string[]>(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(each => each.textContent)`);
const count = (selector: string) => phone!.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);

/** The demo's Review tab, opened from the row's chip, on the smallest phone. */
async function openReview(): Promise<PhonePage> {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	const page = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
	phone = page;
	await page.turn("upright", true);
	await seen(one("[data-screen=welcome]"), "the welcome screen showed");
	await page.tap(".button-second");
	await seen(one(`${ROW} .row-new-review`), "the row's chip showed");
	await page.tap(`${ROW} .row-new-review`);
	await seen(one(`${PANEL} .report-finding`), "the review showed");
	return page;
}

test.skipIf(browserPath === null)("the chip opens the Review tab at the latest round, which clears it, and everything fits 320px with 44px controls", async () => {
	const page = await openReview();
	expect(await text(".tab[aria-selected=true]")).toBe("Review");
	expect(await count(`${PANEL} .report-verdict-label`)).toBe(1);
	// Everything below the questions starts folded, as Details and the score's reasons do.
	expect(await texts(`${PANEL} .pull-fold[aria-expanded=true]`)).toEqual([expect.stringMatching(/^Open questions/)]);
	for (const fold of await phone!.evaluate<string[]>(`[...document.querySelectorAll("${PANEL} .pull-fold[aria-expanded=false]")].map(each => each.dataset.section)`)) {
		await page.tap(`${PANEL} [data-section=${fold}]`);
		await seen(one(`#review-${fold}`), `${fold} opened`);
	}
	expect(await phone!.evaluate<boolean>(`document.documentElement.scrollWidth <= innerWidth && ${one(PANEL)}.scrollWidth <= ${one(PANEL)}.clientWidth`)).toBe(true);
	expect(await phone!.evaluate<string[]>(`[...document.querySelectorAll("${PANEL} :is(button, a, select, textarea), .tab")].map(each => [each.textContent, each.getBoundingClientRect().height]).filter(([, height]) => height < 43.5).map(String)`)).toEqual([]);
	await page.tap(".back");
	await seen(one("[data-screen=workspace]"), "Workspace showed");
	await seen(`!${one(`${ROW} .row-new-review`)}`, "the chip went");
});

test.skipIf(browserPath === null)("a tap decides a finding, with its command shown, and an older round is read-only", async () => {
	const page = await openReview();
	const finding = `${PANEL} .report-finding:first-of-type`;
	expect(await text(`${finding} .report-command`)).toMatch(/^Runs timber __app-review decide --finding=\S+ --pick=…$/);
	const before = await text(`${PANEL} .report-count .row-detail`);
	await page.tap(`${finding} [data-pick=leave]`);
	await seen(`${one(`${finding} [data-pick=leave]`)}.getAttribute("aria-pressed") === "true" && !${one(`${finding} .report-pending`)}`, "Leave was saved");
	expect(await text(`${finding} .report-command`)).toMatch(/--pick=leave$/);
	expect(await text(`${PANEL} .report-count .row-detail`)).not.toBe(before);
	// Other waits for its note and Save.
	await page.tap(`${finding} [data-pick=other]`);
	await seen(one(`${finding} textarea`), "the note showed");
	expect(await phone!.evaluate(`${one(`${finding} [data-action=save-text]`)}.disabled`)).toBe(true);
	await phone!.evaluate(`${one(`${finding} textarea`)}.focus()`);
	// A phone's keyboard adds the space; Timber keeps the note without it.
	await page.type("Cap it at five tries. ");
	await page.tap(`${finding} [data-action=save-text]`);
	await seen(`!${one(`${finding} .report-pending`)} && ${one(`${finding} [data-action=save-text]`)}.disabled`, "the note was saved");
	expect(await phone!.evaluate(`${one(`${finding} textarea`)}.value`)).toBe("Cap it at five tries.");
	// An older round shows its decisions and takes none.
	await phone!.evaluate(`(() => { const select = ${one(`${PANEL} select`)}; select.value = "1"; select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
	await seen(`${one(`${PANEL} .report-older`)} && ${one(`${PANEL} .report-finding`)}`, "round 1 showed");
	expect(await text(`${PANEL} .report-older .report-sync-text`)).toBe("Round 1 of 2: older rounds are read-only. Decide on the latest round.");
	expect(await count(`${PANEL} [data-pick], ${PANEL} textarea, ${PANEL} [data-place=sync]`)).toBe(0);
	await page.tap(`${PANEL} .report-older button`);
	await seen(one(`${PANEL} [data-pick]`), "the latest round came back");
});

test.skipIf(browserPath === null)("a finding's path:line opens its diff at that line, and Back returns to the review", async () => {
	const page = await openReview();
	await page.tap(`${PANEL} [data-finding=backoff-unbounded] [data-action=open-line]`);
	await seen(one("[data-screen=diff]"), "the diff opened");
	const line = one('[data-screen=diff] [data-new-line="4"]');
	await seen(`${line} && ${line}.getBoundingClientRect().top >= 0 && ${line}.getBoundingClientRect().bottom <= innerHeight`, "line 4 was in view");
	await page.tap(".back");
	await seen(one(PANEL), "the review came back");
});

test.skipIf(browserPath === null)("a file the branch's changes do not list is said on its card", async () => {
	const page = await openReview();
	const finding = `${PANEL} [data-finding=error-wording]`;
	await page.tap(`${finding} [data-action=open-line]`);
	await seen(one(`${finding} .report-problem`), "the card said why");
	expect(await text(`${finding} .report-problem`)).toBe("src/gone.ts is not among the branch's changes against its base.");
	expect(await count("[data-screen=diff]")).toBe(0);
});

test.skipIf(browserPath === null)("Copy and Send to agent at the end give the decided findings, shown before they go, and open the agent they went to", async () => {
	const page = await openReview();
	const finding = `${PANEL} .report-finding:first-of-type`;
	await page.tap(`${finding} [data-pick=fix]`);
	await seen(`!${one(`${PANEL} [data-action=send-decisions]`)}.disabled && !${one(`${finding} .report-pending`)}`, "Fix was saved");
	// The page is plain http, so the copy command does it, inside the tap.
	await page.tap(`${PANEL} [data-action=copy-decisions]`);
	await seen(`${one(`${PANEL} .report-send [role=status]`)} || ${one(`${PANEL} .report-copy`)}`, "Copy answered");
	expect(await phone!.evaluate<boolean>(`[...document.querySelectorAll("${PANEL} .report-send button")].every(each => each.getBoundingClientRect().height >= 43.5)`)).toBe(true);
	await page.tap(`${PANEL} [data-action=send-decisions]`);
	const sheet = "[data-sheet=send-decisions]";
	await seen(`${one(`${sheet} [data-commands]`)}`, "the message showed");
	const places = await phone!.evaluate<string[]>(`[...document.querySelectorAll("${sheet} [data-place]")].map(each => each.dataset.place)`);
	expect(places).toContain("new");
	await page.tap(`${sheet} [data-place=new]`);
	await seen(`${one(`${sheet} [data-place=new]`)}.getAttribute("aria-pressed") === "true"`, "New was picked");
	const shown = await texts(`${sheet} [data-commands]`);
	expect(shown).toHaveLength(2);
	expect(shown[1]).toStartWith("Review decisions for ");
	expect(await phone!.evaluate<boolean>(`${one(`${sheet} .sheet`)}.scrollWidth <= ${one(`${sheet} .sheet`)}.clientWidth && document.documentElement.scrollWidth <= innerWidth`)).toBe(true);
	expect(await phone!.evaluate<string[]>(`[...document.querySelectorAll("${sheet} button")].map(each => [each.textContent, each.getBoundingClientRect().height]).filter(([, height]) => height < 43.5).map(String)`)).toEqual([]);
	// The sheet takes no press the moment it opens (../src/phone/run-guard.ts), so it is pressed until it takes one.
	await seen(`(() => { const run = ${one(`${sheet} [data-action=run]`)}; if (run && !run.disabled) run.click(); return !${one(sheet)}; })()`, "the review was sent");
	await seen(one("[data-screen=terminal]"), "the agent's terminal opened");
});

test.skipIf(browserPath === null)("a message that changed is read again, and Send takes no press until the new one has been shown", async () => {
	const page = await openPhoneTestPage("phone-send-page.tsx");
	phone = page;
	await seen("window.sendTest !== undefined", "the page read the demo's review");
	await page.tap("[data-action=send-decisions]");
	const sheet = "[data-sheet=send-decisions]";
	const run = `${one(`${sheet} [data-action=run]`)}`;
	const ask = <T,>(expression: string) => phone!.evaluate<T>(`window.sendTest.${expression}`);
	await seen(one(sheet), "the sheet opened");
	await ask("answer(0, 'The first message')");
	await seen(one(`${sheet} [data-commands]`), "the message showed");
	await ask("pass(1000)");
	await phone!.evaluate(`${run}.click()`);
	await seen("window.sendTest.reads() === 2", "it was read again");
	// While the desktop reads, nothing of the message before is left to send.
	expect(await count(`${sheet} [data-commands]`)).toBe(0);
	expect(await phone!.evaluate<boolean>(`${run}?.disabled ?? true`)).toBe(true);
	await ask("pass(1000)");
	await ask("answer(1, 'The second message')");
	await seen(`[...document.querySelectorAll("${sheet} [data-commands]")].some(each => each.textContent.includes("The second message"))`, "the new message showed");
	// A press on its way when the new one showed is not taken.
	await phone!.evaluate(`${run}.click()`);
	expect(await ask<number>("sends()")).toBe(1);
	await ask("pass(1000)");
	await phone!.evaluate(`${run}.click()`);
	await seen("window.sendTest.sends() === 2", "the new message was sent");
});
