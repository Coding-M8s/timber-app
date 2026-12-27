import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { RUN_GUARD_MS } from "../src/phone/run-guard";
import { otherReads } from "./support/phone";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";
import { pressAndHold } from "./support/phone-press";
import { ATTEMPT_FIXED } from "../src/phone/moves";

/*
 * Issue 920: an arena on the phone, in the demo (the mock engine's sample arena: one agent working, one done, one
 * manual attempt) in headless Chrome at 390 by 844 and turned to 844 by 390. The rows under the arena on Workspace,
 * the Arena screen, the two attempts compared file by file with the switch between them, and Keep after the sheet says
 * what it removes. The page is built as it ships; the bridge only serves it.
 */

setDefaultTimeout(90_000);

const projectRoot = resolve(import.meta.dirname, "..");
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-arena-")));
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
const tap = (selector: string) => phone!.tap(selector);
const text = (selector: string) => phone!.evaluate<string | null>(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? null`);
const texts = (selector: string) => phone!.evaluate<string[]>(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(element => element.textContent.trim())`);

/** The demo, on Workspace, upright or sideways. */
async function openDemo(sideways = false): Promise<void> {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	phone = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
	if (sideways) await phone.turn("sideways");
	await screen("welcome");
	await tap(".button-second");
	await screen("workspace");
	await phone.until(`document.querySelector("[data-arena-open]")`, "the arena's header showed");
}

/** Whether every control that matches is at least 44px tall, and none is missing. */
async function tall(selector: string, count: number): Promise<void> {
	const heights = await phone!.evaluate<number[]>(`[...document.querySelectorAll(${JSON.stringify(selector)})].filter(element => element.checkVisibility()).map(element => Math.round(element.getBoundingClientRect().height))`);
	expect([selector, heights.length]).toEqual([selector, count]);
	expect([selector, heights.filter(height => height < 44)]).toEqual([selector, []]);
}

/** The page itself never scrolls: only panels inside it do. */
async function pageStays(what: string): Promise<void> {
	expect([what, await phone!.evaluate<boolean>(`document.scrollingElement.scrollHeight <= innerHeight && document.scrollingElement.scrollWidth <= innerWidth && document.scrollingElement.scrollTop === 0`)]).toEqual([what, true]);
}

/** Opens the arena from its header on Workspace, and waits for the comparison to be read, which brings Keep. */
async function openArena(): Promise<void> {
	await tap("[data-arena-open=retry-backoff]");
	await screen("arena");
	await phone!.until(`document.querySelectorAll("[data-keep]").length === 3`, "Keep showed once the comparison was read");
}

for (const sideways of [false, true]) {
	describe.skipIf(browserPath === null)(sideways ? "the arena on a phone turned sideways (844 by 390)" : "the arena on an upright phone (390 by 844)", () => {
		test("Workspace draws the plain rows, then the arena's header, then its attempts named by their labels, all tall enough to tap", async () => {
			await openDemo(sideways);
			const order = await phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-screen=workspace] section[data-repository=\\"/work/timber\\"] > *")].map(element => element.getAttribute("data-arena") ? "arena" : element.matches(".worktree-item") ? "row" : "other")`);
			expect(order.lastIndexOf("row")).toBeLessThan(order.indexOf("arena"));
			expect(await texts("[data-arena=retry-backoff] .row-name")).toEqual(["codex-1", "claude-1", "manual-1"]);
			expect(await text("[data-arena-open] .arena-name")).toBe("Arena retry-backoff");
			expect(await text("[data-arena-open] .arena-beta")).toBe("Beta");
			expect(await text("[data-arena-open] .arena-detail")).toBe("3 attempts from main @ 2222222");
			await tall("[data-arena-open]", 1);
			// A row is its name line and the line under it, which opens the worktree too.
			await tall("[data-arena=retry-backoff] .worktree-item", 3);
			await pageStays("workspace");
		});

		test("a press and hold on an attempt opens its tag sheet, whose moves are off and say why", async () => {
			await openDemo(sideways);
			await pressAndHold(phone!, "[data-arena=retry-backoff] .worktree-item .row-name");
			await phone!.until(`document.querySelector("[data-sheet=color] [data-move-step]")`, "the attempt's sheet opened");
			expect(await text("[data-move-here]")).toBe("Place: under Arena retry-backoff");
			expect(await texts("[data-move-step] .row-detail")).toEqual([ATTEMPT_FIXED, ATTEMPT_FIXED]);
			expect(await phone!.evaluate(`[...document.querySelectorAll("[data-move-step]")].every(row => row.getAttribute("aria-disabled") === "true")`)).toBe(true);
			expect(await phone!.evaluate(`document.querySelectorAll("[data-sheet=color] [data-choice]").length > 0`)).toBe(true);
			await pageStays("workspace");
		});

		test("the Arena screen says each attempt as the desktop does, offers Keep and Compare changes, and opens an attempt with Back returning to the arena", async () => {
			await openDemo(sideways);
			await openArena();
			expect(await text("[data-arena-summary]")).toBe("1 working, 1 done, 1 manual");
			expect(await texts(".arena-label")).toEqual(["codex-1", "claude-1", "manual-1"]);
			expect(await texts(".arena-words")).toEqual(["Working", "Done", "Manual"]);
			expect(await texts("[data-attempt] .arena-tool")).toEqual(["codex", "claude", "manual"]);
			expect(await text("[data-arena-command] code")).toBe("timber arena pick retry-backoff --inspect --json");
			await tall("[data-open]:not(.settings-gear):not(.limits-open)", 3);
			await tall("[data-keep]", 3);
			await tall("[data-action=compare]", 1);
			await pageStays("arena");

			// A manual attempt has no session: its worktree opens, and Back goes back to the arena, not Workspace.
			await tap("[data-open=manual-1]");
			await screen("worktree");
			await tap("button[aria-label='Back to Workspace']");
			await screen("arena");
			// An agent's card opens its session's Terminal screen, and Back from it is the worktree, then the arena.
			await tap("[data-open=codex-1]");
			await screen("terminal");
		});

		test("Compare changes lists every file either attempt changed with what each did, and a file opens for A or B with the switch keeping it", async () => {
			await openDemo(sideways);
			await openArena();
			await tap("[data-action=compare]");
			await screen("arena-compare");
			await phone!.until(`document.querySelectorAll("[data-file]").length === 4`, "the joined list showed");
			expect(await texts("[data-file] .compare-path")).toEqual(["README.md", "src/backoff.ts", "src/retry.ts", "tests/retry.test.ts"]);
			expect(await phone!.evaluate(`document.querySelector("[data-chooser=a]").value + " " + document.querySelector("[data-chooser=b]").value`)).toBe("codex-1 claude-1");
			const sides = (file: string) => phone!.evaluate<string[]>(`[...document.querySelectorAll("[data-file='${file}'] .compare-side")].map(element => element.textContent)`);
			expect(await sides("src/backoff.ts")).toEqual(["A+2 -0", "Bnot changed"]);
			expect(await sides("tests/retry.test.ts")).toEqual(["Anot changed", "B+5 -0"]);
			expect((await sides("src/retry.ts")).every(side => !side.includes("not changed"))).toBe(true);
			await tall("[data-file]", 4);
			await tall("select", 2);
			await pageStays("compare");

			// A file both changed: A's diff, then B's with the switch, the same file.
			await tap("[data-file='src/retry.ts']");
			await screen("diff");
			await phone!.until(`document.querySelector(".diff-pane")?.textContent.includes("backoffMilliseconds")`, "A's diff drew");
			expect(await text(".diff-path")).toBe("src/retry.ts");
			expect(await phone!.evaluate(`document.querySelector("[data-switch=a]").getAttribute("aria-pressed")`)).toBe("true");
			await tall("[data-switch]", 2);
			await tap("[data-switch=b]");
			await phone!.until(`document.querySelector(".diff-path")?.textContent === "src/retry.ts" && document.querySelector("[data-switch=b]").getAttribute("aria-pressed") === "true" && document.querySelector(".diff-pane")?.textContent.includes("line6")`, "B's diff of the same file drew");
			expect(await phone!.evaluate(`document.querySelector(".diff-pane").textContent.includes("backoffMilliseconds")`)).toBe(false);
			await pageStays("diff");

			// Next goes to the next file of the joined list; A's own file is not B's: B says it did not change it.
			await tap("[data-step=previous]");
			await phone!.until(`document.querySelector(".diff-path")?.textContent === "src/backoff.ts"`, "the previous file opened");
			await phone!.until(`document.querySelector("[data-not-changed]")`, "B says it did not change src/backoff.ts");
			expect(await text("[data-not-changed]")).toBe("claude-1 did not change this file. codex-1 did.");
			await tap("[data-switch=a]");
			await phone!.until(`document.querySelector(".diff-pane")?.textContent.includes("backoff")`, "A's diff of src/backoff.ts drew");
			await tap("button[aria-label='Back to the comparison']");
			await screen("arena-compare");
			await tap("button[aria-label='Back to arena retry-backoff']");
			await screen("arena");
		});

		test("Keep waits for the sheet to say what it removes, runs once however often it is pressed, and leaves for Workspace with the outcome when the winner took the arena's name", async () => {
			await openDemo(sideways);
			await openArena();
			await tap("[data-keep=manual-1]");
			await phone!.until(`document.querySelector("[data-sheet=keep]")`, "the Keep sheet opened");
			await phone!.until(`document.querySelector("[data-action=keep]:not([disabled])")`, "Keep waited for the comparison read again");
			const notes = (await texts("[data-keep-note]")).join(" ");
			expect(notes).toContain("Removed: codex-1, claude-1.");
			expect(notes).toContain("Ends these sessions first: Codex, Claude Code.");
			expect(await text("[data-commands=sheet]")).toBe("timber arena pick retry-backoff --winner manual-1 --take-name --result-file <temporary file>");
			await tall("[data-sheet=keep] button", 2);
			await Bun.sleep(RUN_GUARD_MS + 100);
			// Two presses in one go: Keep runs once.
			await phone!.evaluate(`(() => { const button = document.querySelector("[data-action=keep]"); button.click(); button.click(); })()`);
			await phone!.until(`document.querySelector("[data-screen=workspace]") && document.querySelector("[data-keep-notice=done]")`, "Workspace showed what the Keep came to");
			expect(await phone!.evaluate(`document.querySelectorAll("[data-outcome]").length`)).toBe(1);
			expect(await text("[data-keep-notice] [data-outcome-title]")).toContain("Kept manual-1");
			const lines = (await texts("[data-keep-lines] li")).join(" | ");
			expect(lines).toContain("manual-1: Kept as the winner");
			expect(lines).toContain("codex-1: ");
			// The arena is gone from the list, and the kept attempt is a plain worktree again.
			expect(await phone!.evaluate(`document.querySelector("[data-arena-open]")`)).toBeNull();
			await pageStays("workspace after Keep");
			await tap("[data-action=dismiss-keep]");
			await phone!.until(`!document.querySelector("[data-keep-notice]")`, "the notice was dismissed");
		});
	});
}
