import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ARENA_MODE_LABEL as ARENA } from "../src/mainview/arena-format";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The New worktree dialog's mode switch (issue 543): a click on a mode puts
 * the keyboard in that mode's first field, so typing goes there, and the
 * arrow keys change the mode without leaving the switch. Focus and keys need
 * a real browser, so this is skipped where none is installed.
 */

const REPOSITORY = "/work/timber";
const OPTION = (label: string) => `[...document.querySelectorAll("dialog[open] .mode-option")].find(option => option.textContent === ${JSON.stringify(label)})`;
const SELECTED = `document.querySelector("dialog[open] .mode-option.selected").textContent`;
const ON_SWITCH = `document.activeElement?.classList.contains("mode-radio") === true`;
const BRANCH = `document.querySelector('dialog[open] input[aria-autocomplete="list"]:not([name])')`;
const NAME = `document.querySelector("dialog[open] input[name=name]")`;
const ARENA_NAME = `(document.querySelector("dialog[open] .arena-task") ? ${NAME} : null)`;
const NEW_NAME = `(document.querySelector("dialog[open] .name-field") && !document.querySelector("dialog[open] .arena-task") ? ${NAME} : null)`;

/** Lets any focus moved by a timer or a late default action land before the next look. */
const settle = () => new Promise(resolve => setTimeout(resolve, 150));

describe.skipIf(browserPath === null || process.platform === "win32")("the New worktree mode switch in a real browser", () => {
	let page: BrowserPage;

	const pick = async (label: string) => {
		const at = await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${OPTION(label)}.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
		await page.clickAt(at);
		await page.until(`${SELECTED} === ${JSON.stringify(label)}`, `${label} was picked`);
		await settle();
	};

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1280, 900);
		await page.evaluate(`window.timberTestStore.openDialog({ kind: "new-worktree", repository: ${JSON.stringify(REPOSITORY)}, mode: "new" })`);
		await page.until(`${NEW_NAME} !== null && document.activeElement === ${NEW_NAME}`, "the dialog opened with the keyboard in Name");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("clicking Existing branch puts the keyboard in the Branch field", async () => {
		await pick("Existing branch");
		expect(await page.evaluate<boolean>(`document.activeElement === ${BRANCH}`)).toBe(true);
		await page.type("main");
		expect(await page.evaluate<string>(`${BRANCH}.value`)).toBe("main");
	});

	test("clicking Arena puts the keyboard in the arena's Name field", async () => {
		await pick(ARENA);
		expect(await page.evaluate<boolean>(`document.activeElement === ${ARENA_NAME}`)).toBe(true);
		await page.type("race");
		expect(await page.evaluate<string>(`${ARENA_NAME}.value`)).toBe("race");
	});

	test("clicking New branch puts the keyboard back in Name", async () => {
		await pick("New branch");
		expect(await page.evaluate<boolean>(`document.activeElement === ${NEW_NAME}`)).toBe(true);
		await page.type("fix-login");
		expect(await page.evaluate<string>(`${NEW_NAME}.value`)).toBe("fix-login");
	});

	test("a click that reaches the radio with no press count, as WebKitGTK sends one, still puts the keyboard in the mode's first field", async () => {
		// WebKit hits the label's text and passes the radio a click whose detail is 0. A pointer press on the label, then the label's own click, does the same here.
		const pressThenClick = async (label: string) => {
			await page.evaluate(`(() => { const option = ${OPTION(label)}; option.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" })); option.click(); })()`);
			await page.until(`${SELECTED} === ${JSON.stringify(label)}`, `${label} was picked`);
			await settle();
		};
		await pressThenClick("Existing branch");
		expect(await page.evaluate<boolean>(`document.activeElement === ${BRANCH}`)).toBe(true);
		await pressThenClick("New branch");
		expect(await page.evaluate<boolean>(`document.activeElement === ${NEW_NAME}`)).toBe(true);
	});

	test("the arrow keys change the mode and keep the keyboard on the switch", async () => {
		await page.evaluate(`document.querySelector("dialog[open] .mode-radio:checked").focus()`);
		for (const [key, label] of [["ArrowRight", "Existing branch"], ["ArrowRight", ARENA], ["ArrowLeft", "Existing branch"], ["ArrowLeft", "New branch"]] as const) {
			await page.press(key);
			await page.until(`${SELECTED} === ${JSON.stringify(label)}`, `${key} picked ${label}`);
			await settle();
			expect(await page.evaluate<boolean>(ON_SWITCH)).toBe(true);
			expect(await page.evaluate<boolean>(`document.activeElement.checked`)).toBe(true);
		}
		// Typing on the switch fills no field.
		await page.type("x");
		expect(await page.evaluate<string>(`${NEW_NAME}.value`)).toBe("fix-login");
	});

	test("Back to the form puts the keyboard back in Name", async () => {
		await page.evaluate(`window.timberTestEngine.endCommands("stops-after-create")`);
		await page.click("dialog[open] button[type=submit]");
		const BACK = `[...document.querySelectorAll("dialog[open] .dialog-outcome button")].find(button => button.textContent === "Back to the form")`;
		await page.until(`${BACK} !== undefined && !${BACK}.disabled`, "New branch offered Run setup");
		await page.evaluate(`${BACK}.focus()`);
		await page.press("Enter");
		await page.until(`${NEW_NAME} !== null`, "the form showed again");
		await settle();
		expect(await page.evaluate<boolean>(`document.activeElement === ${NEW_NAME}`)).toBe(true);
	});

	test("an edit in Existing branch after a run kept its worktree leaves the keyboard where it is", async () => {
		await pick("Existing branch");
		await page.evaluate(`${BRANCH}.select()`);
		await page.type("chore/update-deps");
		await page.click("dialog[open] button[type=submit]");
		await page.until(`document.querySelector("dialog[open] .dialog-note[role=status]") !== null && !document.querySelector("dialog[open] select[name=workflow]").disabled`, "Existing branch kept the worktree");
		const WORKFLOW = `document.querySelector("dialog[open] select[name=workflow]")`;
		await page.evaluate(`${WORKFLOW}.focus()`);
		const before = await page.evaluate<string>(`${WORKFLOW}.value`);
		// The edit forgets the kept worktree, which is no step back to a form.
		await page.press("ArrowDown");
		await page.until(`${WORKFLOW}.value !== ${JSON.stringify(before)}`, "the arrow changed the workflow");
		await settle();
		expect(await page.evaluate<boolean>(`document.activeElement === ${WORKFLOW}`)).toBe(true);
	});
});
