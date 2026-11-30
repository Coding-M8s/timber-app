import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Where a repository's ports open (issue 514), in a real browser over the
 * mock engine: the Ports list at localhost, Address... saving a template
 * with its live preview, and the list using it at once. Everything else is
 * tested without a window. Skipped where no browser is installed.
 */

const DIALOG = `document.querySelector(".port-address-dialog")`;
const TEMPLATE = "http://www.example.localhost:{port}";
const buttonTitled = (prefix: string) => `[...document.querySelectorAll(".ports-list button")].filter(button => button.title.startsWith(${JSON.stringify(prefix)})).map(button => button.title)`;
const pressButton = (scope: string, text: string) => `[...document.querySelectorAll(${JSON.stringify(`${scope} button`)})].find(button => button.textContent === ${JSON.stringify(text)}).click()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("port addresses in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`window.timberTestStore?.getState().loaded === true`, "the list loaded");
		await page.evaluate(`window.timberTestStore.select(window.timberTestStore.getState().repositories[0].worktrees.find(worktree => worktree.branch === "feat/github-issue-lookup").id)`);
		await page.until(`document.querySelector(".ports-button")?.textContent === "7 ports"`, "the ports item showed");
	});

	test("Address... saves a template with a live preview, and the list opens and copies at it", async () => {
		await page.click(".ports-button");
		await page.until(`document.querySelector(".ports-list") !== null`, "the list opened");
		const before = await page.evaluate<string[]>(buttonTitled("Open "));
		expect(before.every(title => title.startsWith("Open http://localhost:"))).toBe(true);

		await page.evaluate(pressButton(".ports-list", "Address..."));
		await page.until(`${DIALOG}?.open === true`, "the dialog opened");
		expect(await page.evaluate<boolean>(`document.querySelector(".ports-list") === null`)).toBe(true);
		expect(await page.evaluate<string>(`${DIALOG}.querySelector("input").placeholder`)).toBe("http://localhost:{port}");
		const port = await page.evaluate<string>(`${DIALOG}.querySelector(".port-address-preview").textContent.match(/Port (\\d+)/)[1]`);

		await page.type("http://shop.localhost");
		await page.until(`${DIALOG}.querySelector(".port-address-preview").textContent === "The address needs {port} where the port goes."`, "the preview said why");
		expect(await page.evaluate<boolean>(`${DIALOG}.querySelector('button[type="submit"]').disabled`)).toBe(true);

		await page.evaluate(`(() => { const input = ${DIALOG}.querySelector("input"); input.select(); })()`);
		await page.type(TEMPLATE);
		await page.until(`${DIALOG}.querySelector(".port-address-preview").textContent === "Port ${port} opens http://www.example.localhost:${port}."`, "the preview showed the address");
		await page.press("Enter");
		await page.until(`${DIALOG} === null`, "the dialog closed");
		await page.until(`[...document.querySelectorAll(".toast")].some(toast => toast.textContent.includes("Ports of timber open at ${TEMPLATE}."))`, "the toast said so");

		await page.click(".ports-button");
		await page.until(`document.querySelector(".ports-list") !== null`, "the list opened again");
		const after = await page.evaluate<string[]>(buttonTitled("Open "));
		expect(after.length).toBe(before.length);
		expect(after.every(title => /^Open http:\/\/www\.example\.localhost:\d+$/.test(title))).toBe(true);
		const copy = await page.evaluate<string>(`document.querySelector(".ports-list .ports-line button[title^='Copy']").title`);
		await page.evaluate(`document.querySelector(".ports-list .ports-line button[title^='Copy']").click()`);
		await page.until(`[...document.querySelectorAll(".toast")].some(toast => toast.textContent.includes(${JSON.stringify("Copied ")} + ${JSON.stringify(copy.slice("Copy ".length))}))`, "the copied toast named the address");
	}, 30_000);

	test("saving an empty field clears the template, back to localhost", async () => {
		await page.evaluate(`window.timberTestStore.setPortAddress("/work/timber", ${JSON.stringify(TEMPLATE)})`);
		await page.click(".ports-button");
		await page.until(`document.querySelector(".ports-list") !== null`, "the list opened");
		await page.evaluate(pressButton(".ports-list", "Address..."));
		await page.until(`${DIALOG}?.open === true`, "the dialog opened");
		expect(await page.evaluate<string>(`${DIALOG}.querySelector("input").value`)).toBe(TEMPLATE);
		await page.evaluate(`${DIALOG}.querySelector("input").select()`);
		await page.press("Delete");
		await page.until(`${DIALOG}.querySelector(".port-address-preview").textContent.includes("opens http://localhost:")`, "the preview showed localhost");
		await page.press("Enter");
		await page.until(`${DIALOG} === null`, "the dialog closed");
		expect(await page.evaluate<Record<string, string>>(`window.timberTestStore.getState().portAddresses`)).toEqual({});
	}, 30_000);
});
