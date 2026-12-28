import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Picking an issue in New branch fills Name with its branch name and keeps
 * the keyboard there (issue 1469). Focus, the caret, and keys need a real
 * browser, so this is skipped where none is installed.
 */

const NAME = `document.querySelector("dialog[open] input[name=name]")`;
const LIST = `document.querySelector("dialog[open] .suggestion-list")`;
const LINK = `document.querySelector("dialog[open] .name-link")`;
const COMMAND = `document.querySelector("dialog[open] .dialog-command").textContent`;

const CREATE = `[...document.querySelectorAll("dialog[open] button")].find(button => button.textContent === "Create worktree")`;

const settle = () => new Promise(resolve => setTimeout(resolve, 400));

describe.skipIf(browserPath === null || process.platform === "win32")("a picked issue's branch name in New branch, in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1280, 900);
		await page.evaluate(`window.timberTestStore.openDialog({ kind: "new-worktree", repository: "/work/timber", mode: "new" })`);
		await page.until(`${NAME} !== null && document.activeElement === ${NAME} && ${LIST} !== null`, "the dialog opened with the open issues listed");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("a click fills the branch name, and typing goes on at its end without a list", async () => {
		await page.click("dialog[open] .suggestion");
		await page.until(`${NAME}.value === "GH-41-look-up-github-issues-by-number"`, "the branch name filled Name");
		expect(await page.evaluate<string>(`${LINK}.querySelector(".name-link-issue").textContent`)).toBe("Linked to #41");
		await page.type("-again");
		await settle();
		expect(await page.evaluate<string>(`${NAME}.value`)).toBe("GH-41-look-up-github-issues-by-number-again");
		expect(await page.evaluate<boolean>(`${LIST} === null`)).toBe(true);
		expect(await page.evaluate<string>(COMMAND)).toContain("--branch GH-41-look-up-github-issues-by-number-again ");
		expect(await page.evaluate<string>(COMMAND)).toEndWith("-- github:41");
		expect(await page.evaluate<boolean>(`${CREATE}.disabled`)).toBe(false);
	});

	test("Enter creates nothing from a name without the issue's ID, and says why", async () => {
		await page.evaluate(`${NAME}.select()`);
		await page.type("login");
		await page.until(`${LINK}.querySelector(".field-error") !== null`, "the name was explained");
		expect(await page.evaluate<boolean>(`${CREATE}.disabled`)).toBe(true);
		await page.press("Enter");
		await settle();
		expect(await page.evaluate<boolean>(`document.querySelector("dialog[open]") !== null`)).toBe(true);
	});

	test("Remove link keeps the text and gives the keyboard back to Name, with no list until it is edited", async () => {
		await page.click("dialog[open] [data-action=unlink]");
		await page.until(`${LINK} === null`, "the link was removed");
		await settle();
		expect(await page.evaluate<boolean>(`document.activeElement === ${NAME}`)).toBe(true);
		expect(await page.evaluate<string>(`${NAME}.value`)).toBe("login");
		expect(await page.evaluate<boolean>(`${LIST} === null`)).toBe(true);
		expect(await page.evaluate<string>(COMMAND)).not.toContain("--branch");
	});
});
