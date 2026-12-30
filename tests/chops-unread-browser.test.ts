import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { CHOPS_NOT_READ_YET } from "../src/mainview/chop-format";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";
import { NAME_FIELD, SET_VALUE, STORE, TEXT_FIELD } from "./support/chops-panel";

/**
 * Chops before the first read of the saved settings answers (issue 1585): the
 * window holds the defaults then, so nothing may write the saved chops or file
 * chop sounds. The panel and Settings, Chops say why, and both take changes
 * once the read answers, without being opened again. Skipped where no browser
 * is installed.
 */

const PANEL = `document.getElementById("chops-panel")`;
const SETTINGS = `document.querySelector(".settings-panel:not([hidden])")`;
const NEW_CHOP = `${PANEL}.querySelector('[aria-label="New chop"]')`;
const SOUND = `${PANEL}.querySelector(".chop-editor select")`;
const SETTINGS_FIELDS = `${SETTINGS}.querySelector("fieldset.dialog-fields")`;
const BUTTON_NAMED = (name: string) => `[...${SETTINGS}.querySelectorAll("button")].find(button => button.textContent === ${JSON.stringify(name)})`;
const PICK = (value: string) => `(() => { const select = ${SOUND}; select.value = ${JSON.stringify(value)}; select.dispatchEvent(new Event("change", { bubbles: true })); })()`;

interface Saved {
	chops: { name: string }[];
	fileChopSounds: Record<string, { name: string; sound: { name: string } }[]>;
}

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("chops before the saved settings are read", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage("held-preferences-page.tsx");
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees[1].id)`);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const saved = () => page.evaluate<Saved>(`window.timberTestSaved().then(({ chops, fileChopSounds }) => ({ chops, fileChopSounds }))`);
	const writes = () => page.evaluate<string[]>(`window.timberTestWritten.flatMap(change => Object.keys(change)).filter(key => key === "chops" || key === "fileChopSounds")`);

	/** Open a row's menu and answer each entry with whether it is off. */
	async function menuOf(name: string) {
		await page.click(`#chops-panel [aria-label="Actions for ${name}"]`);
		await page.until(`document.querySelector('[role="menu"]')?.contains(document.activeElement) === true`, "the menu opened");
		return page.evaluate<[string, boolean][]>(`[...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map(item => [item.querySelector("span").textContent, item.getAttribute("aria-disabled") === "true"])`);
	}

	test("nothing is saved and each place says why, then each takes changes once the settings are read", async () => {
		await page.press("K", "ctrlShift");
		await page.until(`${PANEL}?.querySelector('[aria-label="Actions for Hello"]') != null`, "the panel listed the chops");

		// The panel: no new chop, and a chop of the person's own cannot be changed or deleted.
		expect(await page.evaluate<[string | null, string]>(`[${NEW_CHOP}.getAttribute("aria-disabled"), ${NEW_CHOP}.title]`)).toEqual(["true", CHOPS_NOT_READ_YET]);
		await page.evaluate(`${NEW_CHOP}.click()`);
		expect(await page.evaluate<boolean>(`${PANEL}.querySelector(".chop-editor") === null`)).toBe(true);
		const own = await menuOf("Hello");
		expect(own.filter(([, off]) => !off).map(([label]) => label)).toEqual(["Copy command"]);
		await page.press("Escape");

		// A file chop's view opens, with its sound off.
		await menuOf("Dev server");
		await page.press("End");
		await page.press("Enter");
		await page.until(`${PANEL}.querySelector(".chop-editor") !== null`, "the chop was shown");
		await page.evaluate(`${PANEL}.querySelector(".chop-form-more").open = true`);
		expect(await page.evaluate<boolean>(`${SOUND}.disabled`)).toBe(true);
		expect(await page.evaluate<string[]>(`[...${PANEL}.querySelectorAll(".field-error")].map(line => line.textContent)`)).toEqual([CHOPS_NOT_READ_YET]);
		await page.evaluate(PICK("bundled:knock"));

		// Settings, Chops.
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "chops" })`);
		await page.until(`${SETTINGS}?.querySelector('[role="status"].dialog-note') != null`, "Chops said why it is off");
		expect(await page.evaluate<string>(`${SETTINGS}.querySelector('[role="status"].dialog-note').textContent`)).toBe(CHOPS_NOT_READ_YET);
		expect(await page.evaluate<boolean>(`${SETTINGS_FIELDS}.disabled`)).toBe(true);
		expect(await page.evaluate<boolean>(`${SETTINGS}.textContent.includes("You have no chops of your own.")`)).toBe(false);
		await page.evaluate(`${BUTTON_NAMED("Add a chop")}.click()`);
		await page.evaluate(`${SETTINGS}.querySelector("form").requestSubmit()`);

		expect(await writes()).toEqual([]);
		const before = await saved();
		expect(before.chops.map(chop => chop.name)).toEqual(["Hello"]);
		expect(before.fileChopSounds["/work/timber"]).toEqual([{ name: "Dev server", sound: { kind: "bundled", name: "ping" } } as Saved["fileChopSounds"][string][number]]);

		// The read answers, with both still open.
		await page.evaluate(`window.timberTestRelease()`);
		await page.until(`${SETTINGS_FIELDS}.disabled === false && ${SETTINGS}.querySelector(".chop-name input")?.value === "Hello"`, "Settings showed the saved chops, to edit");
		expect(await page.evaluate<boolean>(`${SETTINGS}.querySelector('[role="status"].dialog-note') === null`)).toBe(true);
		await page.evaluate(`${BUTTON_NAMED("Add a chop")}.click()`);
		await page.until(`${SETTINGS}.querySelectorAll(".chop-name input").length === 2`, "a row was added");
		await page.until(`document.activeElement?.closest(".chop-name") !== null`, "the new row took the keyboard");
		await page.type("Lint");
		await page.evaluate(SET_VALUE(".settings-panel:not([hidden]) li:last-child textarea", "bun run lint"));
		await page.until(`${BUTTON_NAMED("Save")}.getAttribute("aria-disabled") === "false"`, "Save was on");
		await page.evaluate(`${BUTTON_NAMED("Save")}.click()`);
		await page.until(`${STORE}.getState().preferences.chops.length === 2`, "the new chop was saved");
		await page.evaluate(`${STORE}.closeDialog()`);

		await page.until(`${SOUND}?.disabled === false`, "the sound can be picked");
		await page.evaluate(PICK("bundled:knock"));
		await page.until(`${STORE}.getState().preferences.fileChopSounds["/work/timber"]?.[0]?.sound.name === "knock"`, "the sound was saved");
		await page.evaluate(`[...${PANEL}.querySelectorAll(".chop-editor button")].find(button => button.textContent === "Close").click()`);
		await page.until(`${NEW_CHOP}?.getAttribute("aria-disabled") === "false"`, "New chop was on");
		await page.evaluate(`${NEW_CHOP}.click()`);
		await page.until(`document.querySelector(${JSON.stringify(NAME_FIELD)}) !== null`, "the form opened");
		await page.evaluate(SET_VALUE(NAME_FIELD, "Test"));
		await page.evaluate(SET_VALUE(TEXT_FIELD, "bun test"));
		await page.evaluate(`${PANEL}.querySelector('.chop-editor button[type="submit"]').click()`);
		await page.until(`${STORE}.getState().preferences.chops.length === 3`, "the form saved");
		expect((await saved()).chops.map(chop => chop.name)).toEqual(["Hello", "Lint", "Test"]);
	}, 60_000);
});
