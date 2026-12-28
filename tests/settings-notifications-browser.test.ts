import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { NOTIFICATIONS_TEXT } from "../src/mainview/components/settings/NotificationsSection";
import { defaultStateSounds } from "../src/shared/sound-setting";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Settings, Notifications in groups (issue 598): Desktop notifications,
 * Orchestration (issue 1514), then Per state with the sound rules above the grid. The header links to
 * Agents for status hooks, and turning the switch off says in the grid why
 * sounds still play, after the rows, so none of them moves. Layout, clicks,
 * and focus need a real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const PANEL = `document.querySelector(".settings-panel:not([hidden])")`;
const TITLE = `${PANEL}?.querySelector(".settings-section-title")?.textContent`;
const SWITCH = `${PANEL}.querySelector('input[role="switch"]')`;
const GRID = `${PANEL}.querySelector("fieldset.alert-states")`;
/** Where each state's name, Notify box, sound, and buttons sit, and how wide each is. */
const PLACES = `[...${GRID}.querySelectorAll(".alert-state-name, .alert-state input, .alert-state select, .alert-state button")].map(part => { const box = part.getBoundingClientRect(); return [box.left, box.top, box.width]; })`;

describe.skipIf(browserPath === null || process.platform === "win32")("Settings, Notifications in groups", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("shows Desktop notifications, Orchestration, then Per state with its sound rules above the grid", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "notifications" })`);
		await page.until(`${TITLE} === "Notifications"`, "Notifications showed");
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelectorAll(".settings-group-title")].map(title => title.textContent)`)).toEqual(["Desktop notifications", "Orchestration", "Per state"]);
		expect(await page.evaluate<boolean>(`(() => {
			const [first, , second] = [...${PANEL}.querySelectorAll(".settings-group")];
			return first.getBoundingClientRect().bottom <= second.getBoundingClientRect().top && first.contains(${SWITCH}) && second.contains(${GRID});
		})()`)).toBe(true);
		expect(await page.evaluate<boolean>(`(() => {
			const rules = [...${PANEL}.querySelectorAll(".settings-group-text")].find(text => text.textContent === ${JSON.stringify(NOTIFICATIONS_TEXT.soundRules)});
			return rules !== undefined && rules.getBoundingClientRect().bottom <= ${GRID}.getBoundingClientRect().top;
		})()`)).toBe(true);
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("Mute workers' notifications is on by default and saves off", async () => {
		const MUTE = `[...${PANEL}.querySelectorAll(".check")].find(label => label.textContent === "Mute workers' notifications")?.querySelector("input")`;
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "notifications" })`);
		await page.until(`${TITLE} === "Notifications"`, "Notifications showed");
		expect(await page.evaluate<boolean>(`${MUTE}.checked`)).toBe(true);
		await page.evaluate(`${MUTE}.click()`);
		await page.evaluate(`[...${PANEL}.querySelectorAll("button")].find(button => button.textContent === "Save").click()`);
		await page.until(`${STORE}.getState().preferences.muteWorkerNotifications === false`, "the switch was saved off");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("the Agents link shows Agents and gives the focus to its entry in the list", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "notifications" })`);
		await page.until(`${TITLE} === "Notifications"`, "Notifications showed");
		await page.evaluate(`${PANEL}.querySelector('.settings-section-head [aria-label="Status hooks"] button').click()`);
		await page.until(`${TITLE} === "Agents"`, "Agents showed");
		expect(await page.evaluate<string>(`document.activeElement.textContent`)).toBe("Agents");
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("aria-current")`)).toBe("page");
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 30_000);

	test("turning notifications off says why sounds still play, after the rows, moving none of them, and the grid fits at every width", async () => {
		// A file of the person's own on Crashed, so its row shows Choose file too, the widest a row gets.
		const sounds = { ...defaultStateSounds(), crashed: { kind: "custom", path: "/home/me/sounds/crash.wav" } };
		await page.evaluate(`${STORE}.savePreferences({ sounds: ${JSON.stringify(sounds)} })`);
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "notifications" })`);
		await page.until(`${TITLE} === "Notifications"`, "Notifications showed");
		await page.until(`${GRID}.querySelector('[aria-label="Choose file: Crashed"]') != null`, "Choose file showed");
		for (const width of [1100, 800, 740, 600, 360]) {
			await page.resize(width, 800);
			await page.until(`${SWITCH}.checked`, "notifications were on");
			const before = await page.evaluate<number[][]>(PLACES);
			await page.evaluate(`${SWITCH}.click()`);
			await page.until(`${GRID}.querySelector(".alert-states-note") != null`, "the note showed");
			expect(await page.evaluate<number[][]>(PLACES)).toEqual(before);
			expect(await page.evaluate<boolean>(`${GRID}.querySelector(".alert-states-note").getBoundingClientRect().top >= ${GRID}.querySelector('[aria-label="Choose file: Crashed"]').getBoundingClientRect().bottom`)).toBe(true);
			expect(await page.evaluate<boolean>(`${PANEL}.scrollWidth <= ${PANEL}.clientWidth && ${GRID}.getBoundingClientRect().right <= ${GRID}.parentElement.getBoundingClientRect().right`)).toBe(true);
			expect(await page.evaluate<boolean>(`[...${GRID}.querySelectorAll('input[type="checkbox"]')].every(box => box.disabled) && [...${GRID}.querySelectorAll("select")].every(select => !select.disabled)`)).toBe(true);
			// The switch is described by the note too, so it says why the boxes went quiet.
			expect(await page.evaluate<boolean>(`${SWITCH}.getAttribute("aria-describedby").split(" ").includes(${GRID}.querySelector(".alert-states-note").id)`)).toBe(true);
			await page.evaluate(`${SWITCH}.click()`);
			await page.until(`${GRID}.querySelector(".alert-states-note") == null`, "the note went with the switch on again");
		}
		await page.evaluate(`${STORE}.closeDialog()`);
	}, 60_000);
});
