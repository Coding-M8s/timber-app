import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Editor in its three groups (issue 594): Editor, Command, and
 * Preview, drawn top to bottom. Choosing None leaves out Command and
 * Preview, and choosing again brings them back with the keyboard still on
 * the choice. What is wrong with the command shows right under Command, in
 * place of its hint, so the field does not move, and Save still saves.
 * Layout and focus need a real browser, so this is skipped where none is
 * installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const TITLES = `[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`;
const COMMAND = `${PANEL}.querySelector("input.field-input.mono")`;
const SAVE = `[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save")`;
const choice = (value: string) => `${PANEL}.querySelector('input[name="editor-choice"][value="${value}"]')`;

/** Type `text` into Command, as a person does. */
function typeCommand(page: BrowserPage, text: string): Promise<unknown> {
	return page.evaluate(`(() => {
		const input = ${COMMAND};
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(text)});
		input.dispatchEvent(new Event("input", { bubbles: true }));
	})()`);
}

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Editor in groups", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("shows Editor, Command, and Preview in order, and None leaves out Command and Preview", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "editor" })`);
		await page.until(`${choice("zed")} != null`, "Editor showed");
		await page.evaluate(`${choice("zed")}.click()`);
		await page.until(`${COMMAND}?.value === "zed"`, "Zed was chosen");
		expect(await page.evaluate<string[]>(TITLES)).toEqual(["Editor", "Command", "Preview", "Opening a file", "File tabs", "Find and replace"]);
		expect(await page.evaluate<boolean>(`[...${PANEL}.querySelectorAll(".settings-group")].map(group => group.getBoundingClientRect().top).every((top, index, tops) => index === 0 || top > tops[index - 1])`)).toBe(true);

		await page.evaluate(`${choice("none")}.focus()`);
		await page.press(" ");
		await page.until(`${COMMAND} == null`, "Command went away");
		expect(await page.evaluate<string[]>(TITLES)).toEqual(["Editor", "Opening a file", "File tabs", "Find and replace"]);
		// The keyboard moves on to Other, which brings Command back, still on the choice.
		await page.press("ArrowUp");
		await page.until(`${COMMAND} != null`, "Command came back");
		expect(await page.evaluate<string>(`document.activeElement.name + ":" + document.activeElement.value`)).toBe("editor-choice:other");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("tells an unreadable command right under Command, in place of its hint, and the field stays put", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "editor" })`);
		await page.until(`${choice("vscode")} != null`, "Editor showed");
		await page.evaluate(`${choice("vscode")}.click()`);
		await page.until(`${COMMAND}?.value === "code"`, "VS Code was chosen");
		const NOTE = `document.getElementById(${COMMAND}.getAttribute("aria-describedby"))`;
		const before = await page.evaluate<{ top: number; gap: number }>(`({ top: ${COMMAND}.getBoundingClientRect().top, gap: ${NOTE}.getBoundingClientRect().top - ${COMMAND}.getBoundingClientRect().bottom })`);
		await typeCommand(page, `code "x`);
		await page.until(`${PANEL}.querySelector('[role="alert"]')?.textContent === "The double quote at character 6 is never closed."`, "the problem showed");
		const after = await page.evaluate<{ top: number; gap: number; described: boolean; preview: boolean }>(`({
			top: ${COMMAND}.getBoundingClientRect().top,
			gap: ${NOTE}.getBoundingClientRect().top - ${COMMAND}.getBoundingClientRect().bottom,
			described: ${NOTE} === ${PANEL}.querySelector('[role="alert"]'),
			preview: ${TITLES}.includes("Preview"),
		})`);
		expect(after).toEqual({ top: before.top, gap: before.gap, described: true, preview: false });
		expect(await page.evaluate<string>(`${SAVE}.getAttribute("aria-disabled")`)).toBe("true");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Save saves the command", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "editor" })`);
		await page.until(`${choice("other")} != null`, "Editor showed");
		await page.evaluate(`${choice("other")}.click()`);
		await page.until(`${COMMAND} != null`, "Command showed");
		await typeCommand(page, "code --wait");
		await page.until(`${SAVE}.getAttribute("aria-disabled") === "false"`, "Save was offered");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`JSON.stringify(${STORE}.getState().preferences.editor) === ${JSON.stringify(JSON.stringify({ command: "code --wait", terminal: false }))}`, "the command was saved");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("who last changed the cursor's line is on, and turns off and on at once, even while the command cannot be read", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "editor" })`);
		await page.until(`${choice("other")} != null`, "Editor showed");
		await page.evaluate(`${choice("other")}.click()`);
		await page.until(`${COMMAND} != null`, "Command showed");
		await typeCommand(page, `code "x`);
		const BLAME = `[...${PANEL}.querySelectorAll("label.check")].find(label => label.textContent.startsWith("Show who last changed the cursor's line")).querySelector("input")`;
		expect(await page.evaluate<boolean>(`${BLAME}.checked`)).toBe(true);
		await page.evaluate(`${BLAME}.click()`);
		await page.until(`${STORE}.getState().preferences.showLineBlame === false`, "the switch was saved off");
		await page.until(`${BLAME}.checked === false`, "the switch showed off");
		expect(await page.evaluate<string>(`${COMMAND}.value`)).toBe(`code "x`);
		await page.evaluate(`${BLAME}.click()`);
		await page.until(`${STORE}.getState().preferences.showLineBlame === true`, "the switch was saved on");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("a file opens in the preview tab, and Always open a new tab is chosen and saved at once (issue 910)", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "editor" })`);
		const RADIO = (value: string) => `${PANEL}.querySelector('input[name="file-opens-in"][value="${value}"]')`;
		await page.until(`${RADIO("tab")} != null`, "Opening a file showed");
		expect(await page.evaluate<boolean>(`${RADIO("preview")}.checked`)).toBe(true);
		await page.evaluate(`${RADIO("tab")}.click()`);
		await page.until(`${STORE}.getState().preferences.fileOpensIn === "tab"`, "the choice was saved");
		await page.until(`${RADIO("tab")}.checked === true`, "the choice showed");
		await page.evaluate(`${RADIO("preview")}.click()`);
		await page.until(`${STORE}.getState().preferences.fileOpensIn === "preview"`, "the default was saved again");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
