import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserPath, openPhonePage } from "./support/browser";
import { closeOpenBrowsers } from "./support/open-browsers";
import { until, windows } from "./support/runtime";

/**
 * A test's browser leaves nothing behind: its profile, the folder Chrome
 * makes for itself in the temporary folder, and its processes are gone once
 * it is closed, by the test or, for one a test left open, after the file. The
 * Chrome that phone pages share (issue 1421) is closed after the file too,
 * not with each page.
 */

/** The test's temporary folder, named short: Chrome's socket in it must stay within 108 characters. */
let base: string;
let before: string | undefined;
beforeEach(() => {
	before = process.env.TMPDIR;
	base = realpathSync(mkdtempSync(join(tmpdir(), "tb-")));
	process.env.TMPDIR = base;
});
afterEach(async () => {
	// The next test must not use a Chrome whose profile is in the folder removed here.
	await closeOpenBrowsers();
	if (before === undefined) delete process.env.TMPDIR;
	else process.env.TMPDIR = before;
	rmSync(base, { recursive: true, force: true });
});

/** Whether any process still names the test's temporary folder, such as Chrome with its profile there. */
const running = () => Bun.spawnSync(["pgrep", "-f", base]).stdout.toString().trim() !== "";

describe.skipIf(browserPath === null || windows)("a test's browser leaves nothing behind", () => {
	test("once the test closes it", async () => {
		// A page with flags has a Chrome of its own.
		const page = await openPhonePage("about:blank", { flags: ["--mute-audio"] });
		expect(readdirSync(base).length).toBeGreaterThan(0);
		expect(running()).toBe(true);
		await page.close();
		expect(readdirSync(base)).toEqual([]);
		expect(await until(() => !running())).toBe(true);
	});

	test("once the file ends, for the shared one a page was closed in", async () => {
		const page = await openPhonePage("about:blank");
		await page.close();
		expect(running()).toBe(true);
		await closeOpenBrowsers();
		expect(readdirSync(base)).toEqual([]);
		expect(await until(() => !running())).toBe(true);
	});

	test("once the file ends, when the test left it open", async () => {
		await openPhonePage("about:blank");
		await closeOpenBrowsers();
		expect(readdirSync(base)).toEqual([]);
		expect(await until(() => !running())).toBe(true);
	});
});
