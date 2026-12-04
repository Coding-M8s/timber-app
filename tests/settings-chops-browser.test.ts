import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Chops in its three groups (issue 595): Behaviour, Your chops,
 * and From the repository, with the person's chops and the repository's
 * each drawn as the shared card, and Add a chop giving the keyboard to the
 * new card's name. Layout and drawn borders need a real browser, so this is
 * skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const CARDS = (label: string) => `${PANEL}.querySelector('ul.settings-cards[aria-label="${label}"]')`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Chops in groups", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.evaluate(`${STORE}.savePreferences({ chops: [{ name: "Hello", kind: "command", text: "pwd", description: "", agent: null, repository: null, sound: null }] })`);
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("shows Behaviour, Your chops, then From the repository, top to bottom", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "chops" })`);
		await page.until(`${CARDS("Chops from the repository")} != null`, "Chops showed the repository's chops");
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`)).toEqual(["Behaviour", "Your chops", "From the repository"]);
		expect(await page.evaluate<boolean>(`[...${PANEL}.querySelectorAll(".settings-group")].map(group => group.getBoundingClientRect().top).every((top, index, tops) => index === 0 || top > tops[index - 1])`)).toBe(true);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("draws the person's chops and the repository's as the same card", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "chops" })`);
		await page.until(`${CARDS("Chops from the repository")} != null`, "Chops showed the repository's chops");
		const look = (label: string) => page.evaluate<{ count: number; borders: string[]; radii: string[] }>(`(() => {
			const cards = [...${CARDS(label)}.querySelectorAll(":scope > li.settings-card")];
			return { count: cards.length, borders: [...new Set(cards.map(card => getComputedStyle(card).borderTopWidth))], radii: [...new Set(cards.map(card => getComputedStyle(card).borderTopLeftRadius))] };
		})()`);
		const yours = await look("Your chops");
		const theirs = await look("Chops from the repository");
		expect(yours.count).toBe(1);
		expect(theirs.count).toBeGreaterThan(0);
		expect(yours.borders).toEqual(["1px"]);
		expect(theirs.borders).toEqual(yours.borders);
		expect(theirs.radii).toEqual(yours.radii);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Add a chop gives the keyboard to the new card's name", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "chops" })`);
		await page.until(`${CARDS("Your chops")} != null`, "Chops showed");
		await page.evaluate(`[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Add a chop").click()`);
		await page.until(`${CARDS("Your chops")}.children.length === 2`, "a card was added");
		expect(await page.evaluate<boolean>(`document.activeElement === ${CARDS("Your chops")}.lastElementChild.querySelector(".chop-name input")`)).toBe(true);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
