import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Pull and push in two groups (issues 600 and 1457): Confirmation,
 * with Ask before pulling and Ask before pushing, then Skip for these
 * repositories, a card per repository with a switch for each, disabled and
 * dimmed while its Ask is off. Layout
 * needs a real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const ASK = `${PANEL}.querySelector('.settings-rows input[role="switch"]')`;
const ASK_PUSH = `${PANEL}.querySelectorAll('.settings-rows input[role="switch"]')[1]`;
const CARDS = `[...${PANEL}.querySelectorAll(".pull-cards > li.settings-card")]`;
/** Each card has Pull's switch, then Push's. */
const SWITCHES = `[...${PANEL}.querySelectorAll('.pull-cards input[role="switch"]')]`;
const CARD_SWITCHES = `${SWITCHES}.filter((_, index) => index % 2 === 0)`;
const PUSH_SWITCHES = `${SWITCHES}.filter((_, index) => index % 2 === 1)`;
const SAVE = `[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save")`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Pull and push in its groups", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const open = async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "pull" })`);
		await page.until(`${ASK} != null`, "Pull showed");
	};

	test("shows Confirmation, then a card per repository under Skip for these repositories, inside the panel in a wide window and a narrow one", async () => {
		await open();
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`)).toEqual(["Confirmation", "Skip for these repositories"]);
		expect(await page.accessibleName(`.settings-panel:not([hidden]) .settings-rows input[role="switch"]`)).toBe("Ask before pulling");
		// A repository's name and path are part of each of its switches' names, since two can share a name.
		expect(await page.accessibleName(`.settings-panel:not([hidden]) .pull-cards li:first-child label:last-child input`)).toBe("Push timber /work/timber");
		const repositories = await page.evaluate<number>(`${STORE}.getState().repositories.length`);
		expect(repositories).toBeGreaterThan(1);
		expect(await page.evaluate<number>(`${CARDS}.length`)).toBe(repositories);
		const place = `(() => {
			const groups = [...${PANEL}.querySelectorAll(".settings-group")].map(group => group.getBoundingClientRect());
			const panel = ${PANEL}.getBoundingClientRect();
			return {
				inOrder: groups[1].top >= groups[0].bottom,
				// The switch sits after the text, so a path too wide would spill out on the left.
				fits: ${CARDS}.every(card => {
					const box = card.getBoundingClientRect();
					const path = card.querySelector(".check-hint").getBoundingClientRect();
					return box.left >= panel.left && box.right <= panel.right && path.left >= box.left && path.right <= box.right;
				}),
			};
		})()`;
		expect(await page.evaluate<Record<string, boolean>>(place)).toEqual({ inOrder: true, fits: true });
		await page.resize(360, 800);
		expect(await page.evaluate<Record<string, boolean>>(place)).toEqual({ inOrder: true, fits: true });
		// A long path, with no space or hyphen to break at, wraps inside its card. Set in the page only, read before anything renders again.
		await page.evaluate(`${CARDS}[0].querySelector(".check-hint").textContent = "/home/someone/" + "averylongfoldername".repeat(8) + "/repository"`);
		expect(await page.evaluate<Record<string, boolean>>(place)).toEqual({ inOrder: true, fits: true });
		await page.resize(1280, 800);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("disables and dims Pull's switches, and not Push's, while Ask before pulling is off, and enables them again when it is on", async () => {
		await open();
		expect(await page.evaluate<boolean>(`${ASK}.checked && ${CARD_SWITCHES}.every(input => !input.disabled)`)).toBe(true);
		expect(await page.evaluate<string[]>(`[...new Set(${CARDS}.map(card => getComputedStyle(card.querySelector("label .check-text")).opacity))]`)).toEqual(["1"]);
		await page.click(`.settings-panel:not([hidden]) .settings-rows input[role="switch"]`);
		await page.until(`!${ASK}.checked && ${CARD_SWITCHES}.every(input => input.disabled)`, "the cards were disabled");
		expect(await page.evaluate<boolean>(`${PUSH_SWITCHES}.every(input => !input.disabled)`)).toBe(true);
		expect(await page.evaluate<string[]>(`[...new Set(${CARDS}.map(card => getComputedStyle(card.querySelector("label .check-text")).opacity))]`)).toEqual(["0.55"]);
		expect(await page.evaluate<string>(`${PANEL}.querySelectorAll(".settings-group-text")[1].textContent`)).toBe("Ask before pulling is off, so Pull asks in no repository. Its switches take effect when it is on again.");
		await page.click(`.settings-panel:not([hidden]) .settings-rows input[role="switch"]`);
		await page.until(`${ASK}.checked && ${CARD_SWITCHES}.every(input => !input.disabled)`, "the cards were enabled");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Save with Ask before pulling off saves it off and keeps the repositories turned on", async () => {
		await open();
		await page.click(`.settings-panel:not([hidden]) .pull-cards input[role="switch"]`);
		await page.until(`${CARD_SWITCHES}[0].checked`, "the first repository was turned on");
		await page.click(`.settings-panel:not([hidden]) .settings-rows input[role="switch"]`);
		await page.until(`${CARD_SWITCHES}[0].disabled`, "the cards were disabled");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.pull.ask === false`, "the save reached the preferences");
		const first = await page.evaluate<string>(`${STORE}.getState().repositories[0].path`);
		expect(await page.evaluate<{ ask: boolean; skip: string[] }>(`${STORE}.getState().preferences.pull`)).toEqual({ ask: false, skip: [first] });
		expect(await page.evaluate<boolean>(`${CARD_SWITCHES}[0].checked && ${CARD_SWITCHES}[0].disabled`)).toBe(true);
		// Put it back for the tests after this one.
		await page.click(`.settings-panel:not([hidden]) .settings-rows input[role="switch"]`);
		await page.until(`!${CARD_SWITCHES}[0].disabled`, "the cards were enabled");
		await page.click(`.settings-panel:not([hidden]) .pull-cards input[role="switch"]`);
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.pull.ask === true && ${STORE}.getState().preferences.pull.skip.length === 0`, "the save put it back");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("a repository's Push switch and Ask before pushing are saved without touching Pull's", async () => {
		await open();
		const pull = await page.evaluate<unknown>(`${STORE}.getState().preferences.pull`);
		await page.evaluate(`${PUSH_SWITCHES}[0].click()`);
		await page.until(`${PUSH_SWITCHES}[0].checked`, "the first repository's Push was turned on");
		await page.evaluate(`${ASK_PUSH}.click()`);
		await page.until(`${PUSH_SWITCHES}.every(input => input.disabled) && ${CARD_SWITCHES}.every(input => !input.disabled)`, "only Push's switches were disabled");
		await page.evaluate(`${SAVE}.click()`);
		await page.until(`${STORE}.getState().preferences.push.ask === false`, "the save reached the preferences");
		const first = await page.evaluate<string>(`${STORE}.getState().repositories[0].path`);
		expect(await page.evaluate<unknown>(`${STORE}.getState().preferences.push`)).toEqual({ ask: false, skip: [first] });
		expect(await page.evaluate<unknown>(`${STORE}.getState().preferences.pull`)).toEqual(pull);
		await page.evaluate(`${STORE}.savePreferences({ push: { ask: true, skip: [] } })`);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);
});
