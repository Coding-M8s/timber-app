import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Phone in its groups (issue 597), over the mock engine: the
 * shared header with no Save, turning phones on, pairing, and revoking, and
 * a failure told once, in Connection, brought into view. Layout needs a real
 * browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const button = (text: string) => `[...${PANEL}.querySelectorAll("button")].find(button => (button.getAttribute("aria-label") ?? button.textContent.trim()) === ${JSON.stringify(text)})`;
const setting = (label: string) => `[...${PANEL}.querySelectorAll("label.check")].find(label => label.textContent === ${JSON.stringify(label)}).control`;
const TITLES = `[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`;
const CARDS = `[...${PANEL}.querySelectorAll('ul.settings-cards[aria-label="Paired phones"] > li.settings-card .settings-card-title')].map(title => title.textContent)`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Phone in its groups", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "phone" })`);
		await page.until(`${PANEL}?.querySelector(".settings-section-title")?.textContent === "Phone"`, "Phone showed");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("turning on keeps the groups and shows no code here, a phone that pairs gets a card, and nothing overflows in a wide window or a narrow one", async () => {
		expect(await page.evaluate<string[]>(TITLES)).toEqual(["Connection", "Connect a phone", "Paired phones", "Connect a computer", "Paired computers", "Problem reports", "Phone notifications", "What phones may do"]);
		expect(await page.evaluate<boolean>(`${button("Save")} == null && ${setting("Let phones edit files")}.disabled`)).toBe(true);
		await page.evaluate(`${setting("Let phones connect")}.click()`);
		await page.until(`${setting("Let phones edit files")}.disabled === false`, "the connection came on");
		expect(await page.evaluate<string[]>(TITLES)).toEqual(["Connection", "Connect a phone", "Paired phones", "Connect a computer", "Paired computers", "Problem reports", "Phone notifications", "What phones may do"]);
		expect(await page.evaluate<boolean>(`${PANEL}.querySelector(".phone-qr") == null`)).toBe(true);
		await page.evaluate(`${ENGINE}.setMockPhonePush(${ENGINE}.pairMockPhone("A phone with quite a long name of its own"), true); ${ENGINE}.pairMockPhone("Pixel")`);
		await page.until(`${CARDS}.length === 2 && ${button("Send test to A phone with quite a long name of its own")} != null`, "both phones got a card");
		for (const width of [360, 1280]) {
			await page.resize(width, 800);
			expect(await page.evaluate<number>(`(() => {
				const right = ${PANEL}.getBoundingClientRect().left + ${PANEL}.clientWidth;
				return [...${PANEL}.querySelectorAll(".settings-group, .settings-rows > *, .settings-card, .button")].filter(element => element.getBoundingClientRect().right > right + 0.5).length;
			})()`)).toBe(0);
		}
	}, 30_000);

	test("a computer gets its card under Paired computers, and Connect a computer opens its dialog (issue 1647)", async () => {
		await page.evaluate(`${ENGINE}.pairMockPhone("Work laptop", "computer")`);
		await page.until(`${PANEL}.querySelector('ul.settings-cards[aria-label="Paired computers"] .settings-card-title')?.textContent === "Work laptop"`, "the computer got a card");
		expect(await page.evaluate<string[]>(CARDS)).not.toContain("Work laptop");
		await page.evaluate(`${button("Connect a computer")}.click()`);
		await page.until(`document.querySelector("dialog.connect-phone-dialog[open] .dialog-title")?.textContent === "Connect a computer" && document.querySelector("dialog.connect-phone-dialog[open] .connect-computer .button.primary:not(:disabled)") != null`, "the dialog showed a link");
		await page.evaluate(`[...document.querySelectorAll("dialog.connect-phone-dialog[open] button")].find(each => each.textContent === "Close").click()`);
		await page.until(`${PANEL}?.querySelector(".settings-section-title")?.textContent === "Phone"`, "Phone came back");
		await page.evaluate(`${button("Revoke Work laptop")}.click()`);
		await page.until(`${button("Revoke Work laptop")} == null`, "the computer was revoked");
	}, 30_000);

	test("a failed Revoke is told once, in Connection, brought into view, and the window does not scroll; the next one works", async () => {
		await page.resize(1280, 500);
		await page.evaluate(`window.realRevoke = ${ENGINE}.revokePhone; ${ENGINE}.revokePhone = async () => { throw new Error("The disk is full."); }`);
		await page.evaluate(`${button("Revoke Pixel")}.scrollIntoView({ block: "start" }); ${button("Revoke Pixel")}.click()`);
		await page.until(`${PANEL}.querySelector('[role="alert"]') != null`, "the failure showed");
		expect(await page.evaluate<Record<string, unknown>>(`(() => {
			const errors = [...${PANEL}.querySelectorAll(".field-error")];
			const box = ${PANEL}.getBoundingClientRect();
			const at = errors[0].getBoundingClientRect();
			return {
				errors: errors.map(error => error.textContent),
				group: errors[0].closest('[role="group"]').querySelector(".settings-group-title").textContent,
				inView: at.top >= box.top - 1 && at.bottom <= box.bottom + 1,
				pageScroll: document.scrollingElement.scrollTop,
				pageHeight: document.scrollingElement.scrollHeight,
			};
		})()`)).toEqual({ errors: ["Could not revoke it: The disk is full."], group: "Connection", inView: true, pageScroll: 0, pageHeight: 500 });
		expect(await page.evaluate<number>(`${CARDS}.length`)).toBe(2);
		await page.evaluate(`${ENGINE}.revokePhone = window.realRevoke; ${button("Revoke Pixel")}.click()`);
		await page.until(`${CARDS}.length === 1`, "the card went");
		expect(await page.evaluate<boolean>(`${PANEL}.querySelector(".field-error") == null`)).toBe(true);
	}, 30_000);
});
