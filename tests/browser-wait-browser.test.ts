import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * `page.until` itself (issue 1365), in a real browser: it tests what an
 * expression gives, waiting for a promise first. A promise is an object, so
 * a wait that tested the expression itself passed at once and checked
 * nothing. Skipped where no browser is installed.
 */
describe.skipIf(browserPath === null)("a wait in a browser test", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	// A wait that fails takes over 5 seconds.
	test("an expression that stays false fails with its message, as it is or as what a promise resolves to", async () => {
		const failures = await Promise.all(["false", "Promise.resolve(false)"].map(expression => page.until(expression, `${expression} held`).then(() => "passed", (error: Error) => error.message)));
		expect(failures).toEqual(["Never happened: false held", "Never happened: Promise.resolve(false) held"]);
	}, 30_000);

	test("an expression that turns true later is waited for, as it is or through a promise", async () => {
		await page.evaluate("window.timberTestRounds = 0");
		await page.until("++window.timberTestRounds === 3", "the third round came");
		expect(await page.evaluate<number>("window.timberTestRounds")).toBe(3);
		await page.until("new Promise(done => setTimeout(done, 10, ++window.timberTestRounds === 6))", "the sixth round came");
		expect(await page.evaluate<number>("window.timberTestRounds")).toBe(6);
	}, 30_000);

	test("a promise that rejects fails the wait with its error", async () => {
		const failure = await page.until(`Promise.reject(new Error("no clipboard"))`, "the text was copied").then(() => "passed", (error: Error) => error.message);
		expect(failure).toContain("no clipboard");
	}, 30_000);
});
