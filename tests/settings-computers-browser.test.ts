import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Computers (issue 1648), over the mock engine: adding two computers,
 * which can be reached, renaming and removing one, and the layout in a wide and
 * a narrow window. Layout needs a real browser, so this is skipped where none
 * is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const button = (text: string) => `[...${PANEL}.querySelectorAll("button")].find(button => (button.getAttribute("aria-label") ?? button.textContent.trim()) === ${JSON.stringify(text)})`;
const CARDS = `[...${PANEL}.querySelectorAll("li.settings-card")]`;
const NAMES = `${CARDS}.map(card => card.querySelector(".settings-card-title")?.textContent)`;
const STATUS = `${CARDS}.map(card => card.querySelector('[role="status"]')?.textContent)`;
const LINK = `${PANEL}.querySelector("input.mono")`;
/** Type into a field React holds. */
const type = (field: string, text: string) => `(() => {
	const input = ${field};
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${text});
	input.dispatchEvent(new Event("input", { bubbles: true }));
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Computers", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const add = async (name: string, cards: number) => {
		await page.evaluate(type(LINK, `${ENGINE}.makeMockComputerLink(${JSON.stringify(name)})`));
		await page.until(`${button("Add")}?.disabled === false`, "Add can be pressed");
		await page.evaluate(`${button("Add")}.click()`);
		await page.until(`${CARDS}.length === ${cards} && ${LINK}.value === ""`, `${name} got a card`);
	};

	test("adds two, says which is off each time the section is shown, renames and removes, and nothing overflows", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "computers" })`);
		await page.until(`${PANEL}?.querySelector(".settings-section-title")?.textContent === "Computers"`, "Computers showed");
		await add("laptop", 1);
		await add("a-computer-with-a-long-name-here", 2);
		await page.until(`${STATUS}.every(text => text?.startsWith("Reachable at"))`, "both are reachable");

		await page.evaluate(`${STORE}.closeDialog(); ${ENGINE}.setMockComputerOff("laptop", true)`);
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "computers" })`);
		await page.until(`${CARDS}.length === 2 && ${STATUS}[0] === "Not reachable"`, "the one that is off says so");

		await page.evaluate(`${ENGINE}.setMockComputerOff("laptop", false); ${button("Check laptop again")}.click()`);
		await page.until(`${STATUS}[0]?.startsWith("Reachable at")`, "it is back");

		await page.evaluate(`${button("Rename laptop")}.click()`);
		await page.until(`${PANEL}.querySelector('[aria-label="Name of laptop"]') != null`, "the name is a field");
		await page.evaluate(type(`${PANEL}.querySelector('[aria-label="Name of laptop"]')`, `"Old laptop"`));
		await page.evaluate(`${button("Save")}.click()`);
		await page.until(`${NAMES}[0] === "Old laptop"`, "renamed");
		await page.until(`document.activeElement?.getAttribute("aria-label") === "Rename Old laptop"`, "Rename has the keyboard again");

		for (const width of [360, 1280]) {
			await page.resize(width, 800);
			expect(await page.evaluate<number>(`(() => {
				const right = ${PANEL}.getBoundingClientRect().left + ${PANEL}.clientWidth;
				return [...${PANEL}.querySelectorAll(".settings-group, .settings-rows > *, .settings-card, .button, .field-input")].filter(element => element.getBoundingClientRect().right > right + 0.5).length;
			})()`)).toBe(0);
		}
		expect(await page.evaluate<boolean>(`document.documentElement.scrollHeight <= window.innerHeight`)).toBe(true);

		await page.evaluate(`${button("Remove Old laptop")}.click()`);
		await page.until(`${CARDS}.length === 1`, "removed");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("says why an Add failed and keeps the link, and offers Unlock keys while they are locked", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "computers" })`);
		await page.until(`${LINK} != null && ${CARDS}.length === 1`, "Computers showed");
		await page.evaluate(type(LINK, `"not a link"`));
		await page.until(`${button("Add")}?.disabled === false`, "Add can be pressed");
		await page.evaluate(`${button("Add")}.click()`);
		await page.until(`${PANEL}.querySelector('.field-error[role="alert"]')?.textContent.startsWith("Paste the whole link")`, "the reason showed");
		expect(await page.evaluate<string>(`${LINK}.value`)).toBe("not a link");
		await page.evaluate(`${STORE}.closeDialog(); ${ENGINE}.setKeyPlaces({ computers: "unreadable" })`);
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "computers" })`);
		await page.until(`${button("Unlock keys")} != null && ${CARDS}.length === 0`, "the keys are locked");
		expect(await page.evaluate<boolean>(`${PANEL}.textContent.includes("which did not give them")`)).toBe(true);
		await page.evaluate(`${button("Unlock keys")}.click()`);
		await page.until(`${button("Unlock keys")} == null && ${CARDS}.length === 1`, "the list is back");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
