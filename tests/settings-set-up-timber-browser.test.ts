import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings offers Set up Timber at any time (issue 527): Repository for the
 * repository it shows, set up or not, as the palette does, and Machine for
 * the machine defaults, as `timber setup --global`. The sidebar's prompt is
 * gone once a repository is set up or the prompt was put away, and was the
 * wizard's only way in. The click needs a real browser, so this is skipped
 * where none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const SET_UP = `[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Set up Timber")`;

describe.skipIf(browserPath === null || process.platform === "win32")("Set up Timber in Settings, Machine and Repository", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("in Machine, opens the setup wizard on the machine defaults, as timber setup --global", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "machine" })`);
		await page.until(`${PANEL} !== null && ${SET_UP} !== undefined && !${PANEL}.textContent.includes("Reading")`, "Machine showed Set up Timber");
		await page.evaluate(`${SET_UP}.click()`);
		await page.until(`${STORE}.getState().dialog?.kind === "set-up-timber"`, "the wizard opened");
		expect(await page.evaluate<unknown>(`${STORE}.getState().dialog.scope`)).toBe("machine");
		await page.until(`document.querySelector(".dialog-title")?.textContent === "Set up Timber for this machine"`, "the wizard is titled for the machine");
		expect(await page.evaluate<boolean>(`document.querySelector('input[type="radio"][value="machine"]').checked`)).toBe(true);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 60_000);

	test("in Repository, opens the setup wizard for the shown repository in place of Settings", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "repository" })`);
		await page.until(`${PANEL} !== null && ${SET_UP} !== undefined && !${PANEL}.textContent.includes("Reading")`, "Repository showed Set up Timber");
		const repository = await page.evaluate<string>(`${PANEL}.querySelector("select").value`);
		// The sample repository is set up, so the sidebar shows no prompt for it.
		expect(await page.evaluate<boolean>(`${STORE}.getState().repositories.find(candidate => candidate.path === ${JSON.stringify(repository)}).setup !== null`)).toBe(true);
		await page.evaluate(`${SET_UP}.click()`);
		await page.until(`${STORE}.getState().dialog?.kind === "set-up-timber"`, "the wizard opened");
		expect(await page.evaluate<unknown>(`${STORE}.getState().dialog`)).toEqual({ kind: "set-up-timber", repository, scope: "repository" });
	}, 60_000);
});
