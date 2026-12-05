import { describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath } from "./support/browser";
import { ENGINE, WATCH, openQuietChanges } from "./support/changes-quiet";

/**
 * The Changes list in a real browser for 30 seconds of an agent writing a
 * file every second: the list is never dimmed, no spinner shows, and the new
 * files show. A file of its own, since the wait alone takes 30 seconds (issue
 * 584); the shorter cases are in ./changes-quiet-browser.test.ts. Skipped
 * where no browser is installed.
 */

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the Changes list while the file watch reports changes for 30 seconds", () => {
	let page: BrowserPage;
	let repositoryPath = "";
	openQuietChanges(opened => (page = opened), path => (repositoryPath = path));

	test("for 30 seconds of an agent writing a file every second, the list never dims and no spinner shows", async () => {
		await page.evaluate(`${WATCH}`);
		await page.evaluate(`${ENGINE}.announceChangesEvery(${JSON.stringify(repositoryPath)}, 1000, true)`);
		await page.evaluate(`new Promise(done => setTimeout(done, 30_000))`);
		await page.evaluate(`${ENGINE}.announceChangesEvery(${JSON.stringify(repositoryPath)}, null)`);
		expect(await page.evaluate<{ dimmed: boolean; spinner: boolean; lowest: number }>(`window.__seen`)).toEqual({ dimmed: false, spinner: false, lowest: 1 });
		// A file the agent added shows within a few seconds: about thirty were added.
		expect(await page.evaluate<number>(`document.querySelectorAll(".change-file").length`)).toBeGreaterThanOrEqual(30);
	}, 60_000);
});
