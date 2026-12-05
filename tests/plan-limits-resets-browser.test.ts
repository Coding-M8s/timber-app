import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Using one of Codex's free resets from the plan limits readout, in a real
 * browser over the mock engine, whose Codex has two: the button asks first,
 * Cancel sends nothing, and Use reset uses one, says so, and shows one
 * fewer. Clicks inside the readout leave it open. A section's own Refresh
 * (issue 677) asks for its account alone. The words and the store
 * are tested without a window in ./plan-limits.test.tsx. Skipped where no
 * browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const CODEX = `[...document.querySelectorAll(".limits-agent")].find(section => section.getAttribute("aria-label") === "Codex")`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("using a Codex reset from the readout, in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);
	afterAll(async () => {
		await page?.close();
	});
	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}.getState().agentUsage !== null && document.querySelector(".limits-button") !== null`, "the readout's button showed");
		await page.click(".limits-button");
		await page.until(`${CODEX}?.querySelector(".limits-reset-use") != null`, "Codex's resets showed");
	}, 30_000);

	test("the button asks first, with Cancel focused; Cancel sends nothing and gives the button back", async () => {
		expect(await page.evaluate<string>(`${CODEX}.querySelector(".limits-resets-count").textContent`)).toStartWith("2 resets available · next expires ");
		await page.click(".limits-reset-use");
		await page.until(`${CODEX}.querySelector(".limits-reset-confirm") !== null`, "the confirmation showed");
		expect(await page.accessibleName(".limits-reset-confirm")).toBe("Use a Codex reset");
		expect(await page.evaluate<string>(`${CODEX}.querySelector(".limits-reset-question").textContent`)).toBe('Use one of your 2 Codex resets, "Full reset (Weekly + 5 hr)"? It resets the limits now and cannot be undone.');
		expect(await page.evaluate<string>("document.activeElement.textContent")).toBe("Cancel");
		await page.click(".limits-reset-actions .text-button");
		await page.until(`${CODEX}.querySelector(".limits-reset-confirm") === null && ${CODEX}.querySelector(".limits-reset-use") !== null`, "the button came back");
		expect(await page.evaluate<number>(`${ENGINE}.resetAttempts().length`)).toBe(0);
		expect(await page.evaluate<boolean>(`document.querySelector(".limits-popover") !== null`)).toBe(true);
	});

	test("a section's own Refresh asks for its account alone, beside its heading, and the others keep their time", async () => {
		const refresh = `${CODEX}.querySelector(".limits-agent-refresh")`;
		expect(await page.evaluate<string>(`${refresh}.getAttribute("aria-label")`)).toBe("Refresh Codex");
		expect(await page.evaluate<boolean>(`${CODEX}.querySelector("h3").textContent.includes("Refresh")`)).toBe(false);
		// Its own size, not the larger icon button's.
		expect(await page.evaluate<number[]>(`(() => { const box = ${refresh}.getBoundingClientRect(); return [box.width, box.height]; })()`)).toEqual([22, 22]);
		const before = await page.evaluate<string[]>(`${ENGINE}.freshUsageNames()`);
		await page.evaluate(`${refresh}.click()`);
		await page.until(`${ENGINE}.freshUsageNames().length === ${before.length + 1} && !${STORE}.getState().agentUsageLoading`, "the section was read again");
		expect((await page.evaluate<string[]>(`${ENGINE}.freshUsageNames()`)).at(-1)).toBe("Codex");
		expect(await page.evaluate<boolean>(`document.querySelector(".limits-popover") !== null`)).toBe(true);
	});

	test("Use reset uses one, says so, and shows one fewer, with the readout still open", async () => {
		await page.click(".limits-reset-use");
		await page.until(`${CODEX}.querySelector(".limits-reset-confirm-use") !== null`, "the confirmation showed");
		await page.click(".limits-reset-confirm-use");
		await page.until(`${CODEX}.querySelector(".limits-reset-outcome").textContent === "Limits reset."`, "the outcome showed");
		await page.until(`${CODEX}.querySelector(".limits-resets-count").textContent.startsWith("1 reset available")`, "one fewer showed");
		expect(await page.evaluate<number>(`${ENGINE}.resetAttempts().length`)).toBe(1);
		expect(await page.evaluate<boolean>(`document.querySelector(".limits-popover") !== null`)).toBe(true);
		// The row of the count and the button fits the readout.
		expect(await page.evaluate<boolean>(`(() => { const row = ${CODEX}.querySelector(".limits-resets-row"); return row.scrollWidth <= row.clientWidth; })()`)).toBe(true);
	});
});
