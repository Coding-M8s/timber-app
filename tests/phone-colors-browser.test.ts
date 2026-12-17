import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { type PhoneBridge, type PhoneHandlers, startPhoneBridge } from "../src/bun/phone-bridge";
import { createPhonePairing } from "../src/bun/phone-pairing";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { otherReads } from "./support/phone";
import { PRESS_MS } from "../src/phone/press";
import { holdUntilLifted, pressAndHold } from "./support/phone-press";
import { type PhonePage, browserPath, openPhonePage } from "./support/browser";

/*
 * Issue 912 in the demo on sample data, in headless Chrome with real touches: the Workspace list in the desktop's
 * full colors or at the left edge only, the setting that switches them and keeps its choice, and the sheet that a
 * press and hold on a row or a header opens to pick its tag or color. The release of a press must do nothing else.
 */

setDefaultTimeout(90_000);

const projectRoot = resolve(import.meta.dirname, "..");
const timber = sampleRepositories[0]!;
const linked = timber.worktrees.find(worktree => worktree.path.endsWith("feat-github-issue-lookup"))!;
const experiment = timber.worktrees.find(worktree => worktree.path.endsWith("fix-macos-portability"))!;
const item = (path: string) => `.worktree-item[data-worktree-path="${path}"]`;
const timberHead = `section[data-repository="${timber.path}"] .repository-head`;
const clientsHeader = `section[data-group] .repository-group-header`;
let root: string;
let pageFolder: string;
let bridge: PhoneBridge | null = null;
let phone: PhonePage | null = null;

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-colors-")));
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
const evaluate = <Value>(expression: string) => phone!.evaluate<Value>(expression);

/** The demo on Workspace, in a fresh page. `kept` is what the phone had saved for Worktree colors, if anything. */
async function openDemo(options: { kept?: string; way?: "sideways" | "upright"; scheme?: "light" | "dark" } = {}): Promise<void> {
	bridge = startPhoneBridge({
		host: "127.0.0.1", port: 0, pageFolder, handlers, log: () => {},
		pairing: createPhonePairing({ file: join(root, "store", "phone.json"), desktopName: "Test desktop" }),
	});
	phone = await openPhonePage(`http://127.0.0.1:${bridge.port}/`);
	if (options.kept !== undefined) await evaluate(`localStorage.setItem("timber-phone-worktree-colors", ${JSON.stringify(options.kept)})`);
	if (options.scheme !== undefined) await phone.colorScheme(options.scheme);
	if (options.way !== undefined) await phone.turn(options.way);
	if (options.kept !== undefined) await phone.open(`http://127.0.0.1:${bridge.port}/`);
	await screen("welcome");
	await phone.tap(".button-second");
	await screen("workspace");
	await phone.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
}

const colorsMode = () => evaluate<string>(`document.querySelector(".workspace-list").dataset.colors`);
const sheet = () => evaluate<boolean>(`document.querySelector("[data-sheet=color]") !== null`);
const sheetTitle = () => evaluate<string>(`document.querySelector("[data-sheet=color] .sheet-title")?.textContent ?? ""`);
const hasSheet = (open: boolean) => phone!.until(`${open ? "" : "!"}document.querySelector("[data-sheet=color]")`, open ? "the sheet opened" : "the sheet closed");
/** The tint layer a row or header is drawn with: its background image, which is "none" without one. */
const backgroundOf = (selector: string) => evaluate<string>(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).backgroundImage`);
const tagOfRow = (path: string) => evaluate<string>(`document.querySelector(${JSON.stringify(item(path))}).dataset.tag`);
const customProperty = (selector: string, name: string) => evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).style.getPropertyValue(${JSON.stringify(name)})`);
const screenName = () => evaluate<string>(`document.querySelector("main.screen").dataset.screen`);
/** The height of the first element that matches. */
const heightOf = (selector: string) => evaluate<number>(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().height`);

describe.skipIf(browserPath === null)("the Workspace list's colors on the phone page", () => {
	test("the rows and the colored headers are tinted in Full color with the desktop's tag colors, and Left edge only keeps the bar", async () => {
		await openDemo();
		expect(await colorsMode()).toBe("full");
		// The Experiment tag is the theme's color 3, drawn as --tag by the desktop's own tagStyle.
		expect(await customProperty(item(experiment.path), "--tag")).toBe("var(--tag-3)");
		expect(await tagOfRow(experiment.path)).toBe("tag-1");
		const tinted = await backgroundOf(item(experiment.path));
		expect(tinted).toContain("linear-gradient");
		// The tint is the color at the theme's strength, the desktop's own mix.
		const probe = await evaluate<string>(`(() => {
			const probe = document.createElement("div");
			probe.style.background = "color-mix(in srgb, var(--tag-3) var(--tag-tint, 16%), transparent)";
			document.body.append(probe);
			const color = getComputedStyle(probe).backgroundColor;
			probe.remove();
			return color;
		})()`);
		expect(tinted).toContain(probe);
		// A colored repository header and a colored group header have the tint too, and a bar.
		expect(await backgroundOf(timberHead)).toContain("linear-gradient");
		expect(await backgroundOf(clientsHeader)).toContain("linear-gradient");
		expect(await customProperty(timberHead, "--tag")).toBe("var(--tag-3)");
		expect(await customProperty(clientsHeader, "--tag")).toBe("var(--tag-2)");
		// A header with no color is as it was.
		expect(await evaluate(`document.querySelector("section[data-repository]:not([data-repository='${timber.path}']) .repository-head.colored")`)).toBeNull();
	});

	test("the setting on the Settings screen switches full color and the left edge at once, and is kept after a reload", async () => {
		await openDemo();
		await phone!.tap("[data-open=settings]");
		await screen("settings");
		expect(await evaluate(`document.querySelector("[data-colors-row] .push-title").textContent`)).toBe("Worktree colors");
		expect(await evaluate(`[...document.querySelectorAll("[data-colors-row] .mode-label")].map(label => label.textContent)`)).toEqual(["Full color", "Left edge only"]);
		expect(await evaluate(`document.querySelector("[data-colors-row] .push-note").textContent`)).toBe("Press and hold a worktree or a header in the list to pick its tag or color. This choice stays on this phone.");
		// The options are at least 44px high.
		expect(await evaluate<number>(`Math.min(...[...document.querySelectorAll("[data-colors-row] .mode-option")].map(option => option.getBoundingClientRect().height))`)).toBeGreaterThanOrEqual(44);
		await phone!.tap("[data-colors-row] .mode-option:nth-child(2)");
		expect(await evaluate(`localStorage.getItem("timber-phone-worktree-colors")`)).toBe("edge");
		await phone!.tap(".back");
		await screen("workspace");
		expect(await colorsMode()).toBe("edge");
		expect(await backgroundOf(item(experiment.path))).toBe("none");
		expect(await backgroundOf(timberHead)).toBe("none");
		// The stripe stays, and a colored header shows its bar alone.
		expect(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(`${item(experiment.path)} .stripe`)})).width`)).toBe("3px");
		expect(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(timberHead)}), "::before").width`)).toBe("3px");
		expect(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(timberHead)}), "::before").backgroundColor`)).not.toBe("rgba(0, 0, 0, 0)");

		// Kept: a reload and the demo again, and the switch shows it too.
		await phone!.open(`http://127.0.0.1:${bridge!.port}/`);
		await screen("welcome");
		await phone!.tap(".button-second");
		await screen("workspace");
		await phone!.until(`document.querySelector("button[data-worktree]")`, "the sample worktrees showed");
		expect(await colorsMode()).toBe("edge");
		await phone!.tap("[data-open=settings]");
		await screen("settings");
		expect(await evaluate(`[...document.querySelectorAll("[data-colors-row] .mode-radio")].map(radio => radio.checked)`)).toEqual([false, true]);
		await phone!.tap("[data-colors-row] .mode-option:nth-child(1)");
		await phone!.tap(".back");
		await screen("workspace");
		expect(await colorsMode()).toBe("full");
		expect(await backgroundOf(item(experiment.path))).toContain("linear-gradient");
		expect(await evaluate(`localStorage.getItem("timber-phone-worktree-colors")`)).toBe("full");
	});

	test("a value that is not a choice is Full color", async () => {
		await openDemo({ kept: "sepia" });
		expect(await colorsMode()).toBe("full");
	});
});

describe.skipIf(browserPath === null)("a press and hold on the Workspace list opens a sheet to pick a tag or a color", () => {
	test("on a worktree's row it opens its tags, the release opens nothing else, and a choice is saved at once and shows with no refresh", async () => {
		await openDemo();
		const row = item(linked.path);
		expect(await tagOfRow(linked.path)).toBe("review");
		// The row is read out with its tag's name, so the color is never the only sign.
		expect(await evaluate(`document.querySelector(${JSON.stringify(`${row} .worktree-row`)}).getAttribute("aria-label")`)).toBe("feat/github-issue-lookup Worktree, Tag: Review");

		await holdUntilLifted(phone!, `${row} .row-name`);
		// Held, it could still be dragged (issue 913), so the sheet waits for the release. The release must not open the worktree or press anything in the sheet.
		expect(await sheet()).toBe(false);
		await phone!.finger.up();
		await hasSheet(true);
		expect(await sheetTitle()).toBe("Tag of feat/github-issue-lookup");
		await Bun.sleep(700);
		expect(await screenName()).toBe("workspace");
		expect(await sheet()).toBe(true);
		expect(await tagOfRow(linked.path)).toBe("review");
		expect(await evaluate(`[...document.querySelectorAll("[data-sheet=color] .chip")].map(chip => [chip.textContent, chip.getAttribute("aria-pressed")])`)).toEqual([["Work", "false"], ["Review", "true"], ["Experiment", "false"], ["Docs", "false"], ["Release", "false"]]);
		// Every choice is at least 44px high, and the page itself does not scroll.
		expect(await evaluate<number>(`Math.min(...[...document.querySelectorAll("[data-sheet=color] button")].map(button => button.getBoundingClientRect().height))`)).toBeGreaterThanOrEqual(44);
		expect(await evaluate(`document.documentElement.scrollHeight <= innerHeight && document.scrollingElement.scrollTop === 0`)).toBe(true);

		await phone!.tap(`[data-sheet=color] [data-choice="tag:tag-2"]`);
		await hasSheet(false);
		await phone!.until(`document.querySelector(${JSON.stringify(row)}).dataset.tag === "tag-2"`, "the row showed its new tag");
		expect(await screenName()).toBe("workspace");
		expect(await customProperty(row, "--tag")).toBe("var(--tag-4)");
		expect(await evaluate(`document.querySelector(${JSON.stringify(`${row} .worktree-row`)}).getAttribute("aria-label")`)).toBe("feat/github-issue-lookup Worktree, Tag: Docs");
	});

	test("a plain tap on a row still opens the worktree", async () => {
		await openDemo();
		await phone!.tap(`${item(linked.path)} .worktree-row`);
		await screen("worktree");
	});

	test("on a repository's header it opens its colors, and a theme color, a custom color, and No color are saved and shown at once", async () => {
		await openDemo();
		const other = sampleRepositories[1]!;
		const head = `section[data-repository="${other.path}"] .repository-head`;
		expect(await evaluate(`document.querySelector(${JSON.stringify(head)}).classList.contains("colored")`)).toBe(false);
		await pressAndHold(phone!, `${head} .repository-name`);
		await hasSheet(true);
		expect(await sheetTitle()).toBe(`Color of ${other.name}`);
		expect(await screenName()).toBe("workspace");
		expect(await evaluate(`[...document.querySelectorAll("[data-sheet=color] .chip")].map(chip => chip.textContent)`)).toEqual(["Color 1", "Color 2", "Color 3", "Color 4", "Color 5", "Custom...", "No color"]);
		expect(await evaluate(`document.querySelector("[data-sheet=color] [data-choice=color-none]").getAttribute("aria-pressed")`)).toBe("true");
		await phone!.tap(`[data-sheet=color] [data-choice="color-4"]`);
		await hasSheet(false);
		await phone!.until(`document.querySelector(${JSON.stringify(`${head}.colored`)})`, "the header was colored");
		expect(await customProperty(head, "--tag")).toBe("var(--tag-4)");
		expect(await backgroundOf(head)).toContain("linear-gradient");

		// The same header again: the color it has is the one pressed, and Custom... opens the picker with Save.
		await pressAndHold(phone!, `${head} .repository-name`);
		await hasSheet(true);
		expect(await evaluate(`document.querySelector("[data-sheet=color] [data-choice=color-4]").getAttribute("aria-pressed")`)).toBe("true");
		await phone!.tap(`[data-sheet=color] [data-choice="color-custom"]`);
		await phone!.until(`document.querySelector("[data-panel=custom-color] .color-picker-square")`, "the picker showed");
		// The hue strip and the square are made for a thumb.
		expect(await heightOf("[data-panel=custom-color] .color-picker-hue")).toBeGreaterThanOrEqual(44);
		expect(await evaluate(`getComputedStyle(document.querySelector(".color-picker-square")).touchAction`)).toBe("none");
		expect(await evaluate<number>(`Math.min(...[...document.querySelectorAll("[data-sheet=color] button, [data-sheet=color] input")].map(control => control.getBoundingClientRect().height))`)).toBeGreaterThanOrEqual(44);
		expect(await evaluate<number>(`Math.min(...[...document.querySelectorAll("[data-sheet=color] input")].map(input => parseFloat(getComputedStyle(input).fontSize)))`)).toBeGreaterThanOrEqual(16);
		await phone!.tap(".color-picker-square");
		const picked = await evaluate<string>(`document.querySelector(".color-picker-hex .field-input").value`);
		expect(picked).toMatch(/^#[0-9a-f]{6}$/);
		await phone!.tap(`[data-action="save-color"]`);
		await hasSheet(false);
		await phone!.until(`document.querySelector(${JSON.stringify(head)}).style.getPropertyValue("--tag") === ${JSON.stringify(picked)}`, "the header showed the custom color");
		// A custom color's own tint, which follows the theme.
		expect(await customProperty(head, "--tag-tint")).toMatch(/^\d+%$/);

		await pressAndHold(phone!, `${head} .repository-name`);
		await hasSheet(true);
		expect(await evaluate(`document.querySelector("[data-sheet=color] [data-choice=color-custom]").getAttribute("aria-pressed")`)).toBe("true");
		await phone!.tap(`[data-sheet=color] [data-choice="color-none"]`);
		await hasSheet(false);
		await phone!.until(`!document.querySelector(${JSON.stringify(head)}).classList.contains("colored")`, "the header lost its color");
		expect(await backgroundOf(head)).toBe("none");
	});

	test("a group's name is a button at least 44px high, whose tap opens its color, and a press and hold does too", async () => {
		await openDemo();
		expect(await heightOf(`${clientsHeader} .repository-group-name`)).toBeGreaterThanOrEqual(44);
		expect(await heightOf(clientsHeader)).toBeGreaterThanOrEqual(44);
		await phone!.tap(`${clientsHeader} .repository-group-name`);
		await hasSheet(true);
		expect(await sheetTitle()).toBe("Color of Clients");
		expect(await evaluate(`document.querySelector("[data-sheet=color] [data-choice=color-2]").getAttribute("aria-pressed")`)).toBe("true");
		await phone!.tap(`[data-sheet=color] [data-action=cancel]`);
		await hasSheet(false);

		await pressAndHold(phone!, `${clientsHeader} .repository-group-count`);
		await hasSheet(true);
		await phone!.tap(`[data-sheet=color] [data-choice="color-5"]`);
		await hasSheet(false);
		await phone!.until(`document.querySelector(${JSON.stringify(clientsHeader)}).style.getPropertyValue("--tag") === "var(--tag-5)"`, "the group showed its color");
	});

	test("in Left edge only a color can be picked as well, and a header shows its bar", async () => {
		await openDemo({ kept: "edge" });
		expect(await colorsMode()).toBe("edge");
		const other = sampleRepositories[1]!;
		const head = `section[data-repository="${other.path}"] .repository-head`;
		await pressAndHold(phone!, `${head} .repository-name`);
		await hasSheet(true);
		await phone!.tap(`[data-sheet=color] [data-choice="color-1"]`);
		await hasSheet(false);
		await phone!.until(`document.querySelector(${JSON.stringify(`${head}.colored`)})`, "the header was colored");
		expect(await backgroundOf(head)).toBe("none");
		expect(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(head)}), "::before").width`)).toBe("3px");
		const row = item(experiment.path);
		await pressAndHold(phone!, `${row} .row-name`);
		await hasSheet(true);
		await phone!.tap(`[data-sheet=color] [data-choice="tag:work"]`);
		await hasSheet(false);
		await phone!.until(`document.querySelector(${JSON.stringify(row)}).dataset.tag === "work"`, "the row showed Work");
		expect(await backgroundOf(row)).toBe("none");
	});

	test("a press on a button inside a row or a header opens the sheet, and its own action does not run on release", async () => {
		await openDemo();
		const row = item(linked.path);
		const agent = `${row} .row-agent-button`;
		expect(await evaluate(`document.querySelector(${JSON.stringify(agent)}) !== null`)).toBe(true);
		await pressAndHold(phone!, agent);
		await hasSheet(true);
		expect(await sheetTitle()).toBe("Tag of feat/github-issue-lookup");
		await Bun.sleep(600);
		expect(await screenName()).toBe("workspace");
		await phone!.tap(`[data-sheet=color] [data-action=cancel]`);
		await hasSheet(false);

		// The + and the fold button of a header.
		await pressAndHold(phone!, `${timberHead} .group-new`);
		await hasSheet(true);
		await Bun.sleep(600);
		expect(await screenName()).toBe("workspace");
		await phone!.tap(`[data-sheet=color] [data-action=cancel]`);
		await hasSheet(false);
		await pressAndHold(phone!, `${timberHead} .repository-fold`);
		await hasSheet(true);
		await Bun.sleep(600);
		expect(await evaluate(`document.querySelector(${JSON.stringify(`${timberHead} .repository-fold`)}).getAttribute("aria-expanded")`)).toBe("true");
		await phone!.tap(`[data-sheet=color] [data-action=cancel]`);
		await hasSheet(false);

		// A tap after all that is a tap again: the repository folds.
		await phone!.tap(`${timberHead} .repository-fold`);
		await phone!.until(`document.querySelector(${JSON.stringify(`${timberHead} .repository-fold`)}).getAttribute("aria-expanded") === "false"`, "the repository folded");
	});

	test("a finger that moves, a scroll, and a tap are not a press, and a menu key's context menu is", async () => {
		await openDemo();
		const row = item(experiment.path);
		// A finger that moves 40px before the wait is over is a scroll or a swipe, and one lifted before it is over is a tap.
		// Each is sent in one task, and the page's own later timer ends the wait, so a slow machine cannot turn either into a press.
		for (const [type, y] of [["pointermove", 40], ["pointerup", 0]] as const) {
			await evaluate(`(() => {
				const name = document.querySelector(${JSON.stringify(`${row} .row-name`)});
				const send = (type, y) => name.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, pointerType: "touch", clientX: 100, clientY: 300 + y }));
				send("pointerdown", 0);
				send("${type}", ${y});
				return new Promise(resolve => setTimeout(resolve, ${PRESS_MS + 100}));
			})()`);
			expect(await sheet()).toBe(false);
		}
		// The context menu from the keyboard's menu key, TalkBack, or a mouse's right button opens it once, and the page keeps the browser's own menu away.
		expect(await evaluate<boolean>(`!document.querySelector(${JSON.stringify(`${row} .worktree-row`)}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`)).toBe(true);
		await hasSheet(true);
		expect(await evaluate(`document.querySelectorAll("[data-sheet=color]").length`)).toBe(1);
		expect(await sheetTitle()).toBe("Tag of fix/macos-portability");
	});

	test("the touch of a hold pulls nothing, and a click from the keyboard is let through while the release's own is swallowed", async () => {
		await openDemo();
		const first = `section[data-repository] .repository-head`;
		const at = await holdUntilLifted(phone!, `${first} .repository-name`);
		expect(await evaluate(`document.querySelector(".workspace-list").scrollTop`)).toBe(0);
		// The finger goes on down for 200px: with the list at its top, that would pull it. It drags the repository instead, and back where it was it is put down with no move.
		for (let step = 1; step <= 5; step += 1) await phone!.finger.move({ x: at.x, y: at.y + step * 40 });
		expect(await heightOf(".pull")).toBe(0);
		await phone!.finger.move(at);
		await phone!.finger.up();
		await Bun.sleep(600);
		expect(await evaluate(`document.querySelector(".pull").textContent`)).toBe("");
		// The release's own click went nowhere: the repository is still open. What was dragged opens no sheet.
		expect(await evaluate(`document.querySelector(${JSON.stringify(`${first} .repository-fold`)}).getAttribute("aria-expanded")`)).toBe("true");
		expect(await sheet()).toBe(false);
		// While the release's click is waited for, one the keyboard makes has no press under it (detail 0), so it is let through.
		await holdUntilLifted(phone!, `${timberHead} .repository-name`);
		await evaluate(`document.querySelector(${JSON.stringify(`${timberHead} .repository-fold`)}).click()`);
		await phone!.until(`document.querySelector(${JSON.stringify(`${timberHead} .repository-fold`)}).getAttribute("aria-expanded") === "false"`, "the keyboard's click folded the repository");
		// The release after it still does nothing: the repository stays folded.
		await phone!.finger.up();
		await hasSheet(true);
		await Bun.sleep(600);
		expect(await evaluate(`document.querySelector(${JSON.stringify(`${timberHead} .repository-fold`)}).getAttribute("aria-expanded")`)).toBe("false");
	});

	test("the click a release makes after a press and hold is swallowed, once, as iOS and a mouse send it", async () => {
		await openDemo();
		// Chrome sends no click after a long touch, so the events are sent here. Each group is one task.
		const send = (events: string) => evaluate(`(() => {
			const row = document.querySelector(${JSON.stringify(`${item(linked.path)} .worktree-row`)});
			const pointer = type => row.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, pointerType: "touch", clientX: 100, clientY: 300 }));
			const click = () => row.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
			${events}
		})()`);
		await send(`pointer("pointerdown");`);
		await phone!.until(`document.querySelector("[data-lifted]")`, "the hold was over");
		await send(`pointer("pointerup"); click();`);
		await hasSheet(true);
		expect(await screenName()).toBe("workspace");
		// The next tap's click is its own, and opens the worktree: nothing else kept the first one from it.
		await send(`pointer("pointerdown"); pointer("pointerup"); click();`);
		await screen("worktree");
	});

	test("the phone's back gesture closes the sheet and stays on Workspace", async () => {
		await openDemo();
		const before = await evaluate<number>(`history.length`);
		await phone!.tap(`${clientsHeader} .repository-group-name`);
		await hasSheet(true);
		await phone!.until(`history.length > ${before}`, "the sheet added its history entry");
		await evaluate(`history.back()`);
		await hasSheet(false);
		expect(await screenName()).toBe("workspace");
	});

	test("a tap on the backdrop closes the sheet", async () => {
		await openDemo();
		await pressAndHold(phone!, `${item(experiment.path)} .row-name`);
		await hasSheet(true);
		expect(await evaluate(`document.querySelector("[data-sheet=color] [data-blocker]")`)).toBeNull();
		// The backdrop closes it: a tap above the sheet, which is more than half the page high with its moves (issue 913).
		const above = await evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector("[data-sheet=color] .sheet").getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top / 2 }; })()`);
		expect(above.y).toBeGreaterThan(0);
		await phone!.finger.down(above);
		await phone!.finger.up();
		await hasSheet(false);
	});

	for (const way of ["upright", "sideways"] as const) {
		for (const scheme of ["light", "dark"] as const) {
			test(`${way}, in ${scheme}, every choice is 44px high and the page does not scroll`, async () => {
				await openDemo({ way, scheme });
				const row = item(experiment.path);
				expect(await backgroundOf(row)).toContain("linear-gradient");
				await pressAndHold(phone!, `${row} .row-name`);
				await hasSheet(true);
				expect(await evaluate<number>(`Math.min(...[...document.querySelectorAll("[data-sheet=color] .chip")].map(chip => chip.getBoundingClientRect().height))`)).toBeGreaterThanOrEqual(44);
				expect(await evaluate(`document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth`)).toBe(true);
				const box = await evaluate<{ left: number; right: number; width: number }>(`(() => { const box = document.querySelector("[data-sheet=color] .sheet").getBoundingClientRect(); return { left: box.left, right: box.right, width: innerWidth }; })()`);
				expect(box.left).toBeGreaterThanOrEqual(0);
				expect(box.right).toBeLessThanOrEqual(box.width);
				await phone!.tap(`[data-sheet=color] [data-action=cancel]`);
				await hasSheet(false);
				// A group's header and a repository's are 44px high and keep clear of the notch.
				expect(await heightOf(`${clientsHeader} .repository-group-name`)).toBeGreaterThanOrEqual(44);
				if (way === "sideways") {
					expect(await evaluate<number>(`document.querySelector(${JSON.stringify(`${timberHead} .repository-name`)}).getBoundingClientRect().left`)).toBeGreaterThanOrEqual(47);
					expect(await evaluate<number>(`document.querySelector(${JSON.stringify(`${clientsHeader} .repository-group-name`)}).getBoundingClientRect().left`)).toBeGreaterThanOrEqual(47);
				}
			});
		}
	}
});
