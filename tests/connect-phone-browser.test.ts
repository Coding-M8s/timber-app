import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readOffer } from "../src/shared/phone/offer";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Connect a phone (issue 1224) in the real app over the mock engine: it turns
 * the connection on, shows the code and the steps, lets a phone in only on
 * Allow, ends the code when closed, and scrolls inside itself while the window
 * does not. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const DIALOG = "document.querySelector('dialog.connect-phone-dialog[open]')";
const button = (label: string) => `[...${DIALOG}.querySelectorAll("button")].find(each => each.getAttribute("aria-label") === ${JSON.stringify(label)} || each.textContent === ${JSON.stringify(label)})`;
const ALLOW = button("Allow iPhone showing 004 815");

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("Connect a phone in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("turns the connection on, lets a phone in on Allow, and returns to Settings when closed", async () => {
		await page.resize(900, 560);
		await page.evaluate(`${STORE}.openDialog({ kind: "connect-phone", back: "settings" })`);
		await page.until(`${DIALOG} && ${DIALOG}.querySelector('[aria-label="QR code to connect a phone"]') !== null`, "the code showed");
		expect(await page.evaluate<boolean>(`${ENGINE}.phoneBridgeStatus().then(status => status.enabled)`)).toBe(true);

		await page.evaluate(`[...${DIALOG}.querySelectorAll(".connect-kind input")][0].click()`);
		await page.until(`${DIALOG}.querySelector(".connect-list .phone-drawing") !== null`, "the iPhone steps showed");
		await page.evaluate(`${DIALOG}.querySelectorAll(".connect-more summary")[1].click()`);
		await page.until(`${DIALOG}.querySelector(".connect-away li") !== null`, "Tailscale was checked");

		// The window never scrolls: the dialog does.
		const sizes = await page.evaluate<{ page: number; window: number; dialog: number; content: number }>(`({ page: document.documentElement.scrollHeight, window: innerHeight, dialog: ${DIALOG}.clientHeight, content: ${DIALOG}.scrollHeight })`);
		expect(sizes.page).toBe(sizes.window);
		expect(sizes.content).toBeGreaterThan(sizes.dialog);

		// Scrolled down to the steps, the person still sees a phone that asks.
		await page.evaluate(`${DIALOG}.scrollTop = 100000`);
		await page.evaluate(`${ENGINE}.askMockPhone("iPhone", "004815")`);
		await page.until(`${ALLOW} !== undefined`, "the ask showed");
		await page.until(`(() => { const allow = ${ALLOW}.getBoundingClientRect(), dialog = ${DIALOG}.getBoundingClientRect(), foot = ${DIALOG}.querySelector(".dialog-foot").getBoundingClientRect(); return allow.top >= dialog.top && allow.bottom <= foot.top; })()`, "Allow came into view");
		// Allow arms a moment after its row shows, and the keyboard is not on it.
		expect(await page.evaluate<boolean>(`${ALLOW}.disabled`)).toBe(true);
		expect(await page.evaluate<boolean>(`document.activeElement === ${ALLOW}`)).toBe(false);
		expect(await page.evaluate<number>(`${ENGINE}.listPhones().then(phones => phones.length)`)).toBe(0);
		await page.until(`!${ALLOW}.disabled`, "Allow armed");
		await page.evaluate(`${ALLOW}.click()`);
		await page.until(`${DIALOG}.querySelector(".connect-done")?.textContent === "iPhone is connected."`, "the phone was connected");

		await page.evaluate(`${button("Close")}.click()`);
		await page.until(`!${DIALOG} && ${STORE}.getState().dialog?.kind === "settings"`, "Settings came back");
		// The code ended with the dialog, so nothing can ask.
		await page.evaluate(`${ENGINE}.askMockPhone("iPhone", "111111")`);
		await page.evaluate(`${STORE}.openDialog({ kind: "connect-phone" })`);
		await page.until(`${DIALOG} && ${DIALOG}.querySelector(".phone-qr") !== null`, "the dialog opened again");
		expect(await page.evaluate<number>(`${DIALOG}.querySelectorAll(".connect-ask").length`)).toBe(0);
	}, 60_000);

	test("copies a computer's link, and says only a computer is connected (issue 1647)", async () => {
		await page.reload();
		await page.evaluate(`${STORE}.openDialog({ kind: "connect-phone", device: "computer" })`);
		await page.until(`${DIALOG}?.querySelector(".connect-computer .button.primary:not(:disabled)") != null`, "the link was made");
		await page.evaluate(`${button("Copy link")}.click()`);
		const said = `${DIALOG}.querySelector(".connect-computer [role=status]")?.textContent`;
		await page.until(`${said} === "Link copied."`, "the dialog said so");
		const link = await page.evaluate<string>(`${ENGINE}.readClipboard()`);
		const read = readOffer(link);
		expect(read.ok && read.offer.device).toBe("computer");

		// An iPhone's home-screen app pairing meanwhile is no computer: nothing is said, and the copied link stays.
		await page.evaluate(`${ENGINE}.pairMockPhone("iPhone app")`);
		await page.evaluate(`${ENGINE}.pairMockPhone("Work laptop", "computer")`);
		await page.until(`${DIALOG}.querySelector(".connect-done") !== null`, "a computer was connected");
		expect(await page.evaluate<string[]>(`[...${DIALOG}.querySelectorAll(".connect-done")].map(each => each.textContent)`)).toEqual(["Work laptop is connected."]);
	}, 60_000);

	test("keeps the copied link when only a phone pairs (issue 1647)", async () => {
		await page.reload();
		await page.evaluate(`${STORE}.openDialog({ kind: "connect-phone", device: "computer" })`);
		await page.until(`${DIALOG}?.querySelector(".connect-computer .button.primary:not(:disabled)") != null`, "the link was made");
		await page.evaluate(`${button("Copy link")}.click()`);
		await page.until(`${DIALOG}.querySelector(".connect-computer [role=status]") !== null`, "it was copied");
		await page.evaluate(`${ENGINE}.pairMockPhone("iPhone app")`);
		// A new link would take the "Link copied." with it.
		await Bun.sleep(200);
		expect(await page.evaluate<string>(`${DIALOG}.querySelector(".connect-computer [role=status]")?.textContent`)).toBe("Link copied.");
		expect(await page.evaluate<number>(`${DIALOG}.querySelectorAll(".connect-done").length`)).toBe(0);
	}, 60_000);
});
