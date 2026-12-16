import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { NOT_ON_WEBKIT_YET, WEBKIT_TESTS } from "./support/webkit-tests";

/** Every browser test is either run on WebKit too or listed with why not (issue 930). */
test("every browser test is in exactly one of WEBKIT_TESTS and NOT_ON_WEBKIT_YET, each of these with a reason", () => {
	const browserTests = readdirSync(import.meta.dir).filter(name => name.endsWith("-browser.test.ts")).map(name => `tests/${name}`).sort();
	const listed = [...WEBKIT_TESTS, ...Object.keys(NOT_ON_WEBKIT_YET)].sort();
	expect(listed).toEqual(browserTests);
	expect(new Set(listed).size).toBe(listed.length);
	for (const reason of Object.values(NOT_ON_WEBKIT_YET)) expect(reason.length).toBeGreaterThan(20);
});

test("the tests of the wheel and of the window that never scrolls run on WebKit", () => {
	for (const file of ["wheel-routing", "review-tab", "generate-box", "search-files", "workflows", "status-hook-dialog", "terminal-lent", "markdown-tables", "arena-dashboard", "issue-details"]) {
		expect(WEBKIT_TESTS).toContain(`tests/${file}-browser.test.ts`);
	}
});
