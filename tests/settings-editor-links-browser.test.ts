import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { TIMBER_EDITOR_DESCRIPTION } from "../src/mainview/timber-settings-format";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Editor and Timber's Editor group link to each other (issue 339):
 * a link shows the other section in place, so what was typed in the first
 * is kept, and the focus goes to the section's entry in the list, since the
 * link's own panel hides. The setup wizard's Editor step says the same as
 * Timber's Editor group, with no link, as it is not in Settings. Clicks and
 * focus need a real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const WIZARD = `document.querySelector("dialog.setup-wizard[open]")`;
const TITLE = `${PANEL}?.querySelector(".settings-section-title")?.textContent`;
const links = (label: string) => `[...${PANEL}.querySelectorAll('[role="group"]')].find(group => group.getAttribute("aria-label") === ${JSON.stringify(label)})`;
const link = (label: string, text: string) => `[...${links(label)}.querySelectorAll("button")].find(button => button.textContent === ${JSON.stringify(text)})`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Editor and Timber's Editor group link to each other", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("Editor shows Machine and back, keeping the choice not saved yet", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "editor" })`);
		await page.until(`${TITLE} === "Editor"`, "Editor showed");
		await page.evaluate(`${PANEL}.querySelector('input[name="editor-choice"][value="zed"]').click()`);
		await page.until(`${PANEL}.querySelector('input[name="editor-choice"][value="zed"]').checked`, "Zed was chosen");

		await page.evaluate(`${link("Timber's editor", "Machine")}.click()`);
		await page.until(`${TITLE} === "Machine"`, "Machine showed");
		expect(await page.evaluate<string>(`document.activeElement.textContent`)).toBe("Machine");
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("aria-current")`)).toBe("page");

		await page.until(`${links("The app's editor")} != null`, "Timber's Editor group showed");
		expect(await page.evaluate<boolean>(`${PANEL}.querySelector("form.timber-group").getAttribute("aria-describedby") !== null`)).toBe(true);
		await page.evaluate(`${link("The app's editor", "Editor")}.click()`);
		await page.until(`${TITLE} === "Editor"`, "Editor showed again");
		expect(await page.evaluate<string>(`document.activeElement.textContent`)).toBe("Editor");
		expect(await page.evaluate<boolean>(`${PANEL}.querySelector('input[name="editor-choice"][value="zed"]').checked`)).toBe(true);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Editor shows Repository", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "editor" })`);
		await page.until(`${TITLE} === "Editor"`, "Editor showed");
		await page.evaluate(`${link("Timber's editor", "Repository")}.click()`);
		await page.until(`${TITLE} === "Repository"`, "Repository showed");
		expect(await page.evaluate<string>(`document.activeElement.textContent`)).toBe("Repository");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("the setup wizard's Editor step says what uses it, with no link", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "set-up-timber", repository: "/work/api-server" })`);
		await page.until(`${WIZARD}?.querySelector("button[type=submit]").disabled === false`, "the wizard read the settings");
		await page.evaluate(`[...${WIZARD}.querySelectorAll(".dialog-buttons button")].find(button => button.textContent.trim().startsWith("Next")).click()`);
		await page.until(`${WIZARD}.querySelector(".wizard-step").textContent.endsWith(": Editor")`, "the wizard showed Editor");
		expect(await page.evaluate<string[]>(`[...${WIZARD}.querySelectorAll(".dialog-body .settings-section-text")].map(text => text.textContent)`)).toEqual([TIMBER_EDITOR_DESCRIPTION]);
		expect(await page.evaluate<number>(`${WIZARD}.querySelectorAll('.dialog-body [role="group"].preset-row:not([aria-label="Presets"])').length`)).toBe(0);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
