import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME } from "../src/shared/builtin-themes";
import { customTagTintStrength } from "../src/shared/theme";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The color picker of tags and headers (issue 531), in a real browser over
 * the mock engine: Custom in Settings, Tags, the square, the hex field, and
 * Escape, a tag saved in a custom color drawn on its rows with a tint for
 * the theme that shows, and a header's color dialog from Custom... The
 * colors, their reading, and the contrast are tested without a window in
 * color-picker.test.ts, worktree-tags.test.ts, and theme.test.ts. Skipped
 * where no browser is installed.
 */

const STORE = "window.timberTestStore";
const SETTINGS = "dialog.settings-dialog[open]";
const WORK_ROW = `${SETTINGS} .tag-cards > li:first-child`;
const HEX = `${WORK_ROW} .color-picker-hex input`;
const SQUARE = `${WORK_ROW} .color-picker-square`;
const HEADER_DIALOG = "dialog.header-color-dialog[open]";
/** The style a row in the Work tag is drawn with. */
const WORK_STYLE = `(() => {
	const row = document.querySelector('.row-item[data-tag="work"]');
	return row === null ? null : { tag: row.style.getPropertyValue("--tag"), tint: row.style.getPropertyValue("--tag-tint") };
})()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the tag color picker in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.resize(1280, 900);
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
	}, 30_000);

	const openTags = async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "tags" })`);
		await page.until(`document.querySelector(${JSON.stringify(WORK_ROW)}) !== null`, "Settings opened at Tags");
	};

	test("Custom opens the picker under the tag, the square and the hex field pick a color, Escape puts it away, and Save draws the rows in it", async () => {
		await openTags();
		await page.click(`${WORK_ROW} .tag-color-custom`);
		await page.until(`document.querySelector(${JSON.stringify(SQUARE)}) !== null`, "the picker opened");
		expect(await page.evaluate<string | null>(`document.querySelector("${WORK_ROW} .tag-color-custom").getAttribute("aria-pressed")`)).toBe("true");
		// In Work's card the picker takes a line of its own under the name, and the note that Work is the default comes after it (issue 590).
		const layout = await page.evaluate<{ name: number; panel: number; panelEnd: number; note: number; inCard: boolean }>(`(() => {
			const card = document.querySelector(${JSON.stringify(WORK_ROW)});
			const panel = card.querySelector(".tag-color-panel").getBoundingClientRect();
			const note = [...card.querySelectorAll(".field-hint")].find(hint => hint.textContent.startsWith("Work is the default tag"));
			return { name: card.querySelector(".tag-name").getBoundingClientRect().bottom, panel: panel.top, panelEnd: panel.bottom, note: note.getBoundingClientRect().top, inCard: note.closest(".settings-card") === card };
		})()`);
		expect(layout.inCard).toBe(true);
		expect(layout.panel).toBeGreaterThanOrEqual(layout.name);
		expect(layout.note).toBeGreaterThanOrEqual(layout.panelEnd);

		// A press near the square's top right corner, inside its rounding: nearly full saturation and brightness.
		await page.middle(SQUARE);
		const box = await page.evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector(${JSON.stringify(SQUARE)}).getBoundingClientRect(); return { x: box.right - 3, y: box.top + 3 }; })()`);
		await page.clickAt(box);
		const picked = await page.evaluate<string>(`document.querySelector(${JSON.stringify(HEX)}).value`);
		// The hue stays the picker's first color's, a green, now nearly at its fullest.
		expect(picked).toMatch(/^#0[0-9a-f]f[0-9a-f]{3}$/);
		expect(await page.evaluate<boolean>(`document.activeElement === document.querySelector(${JSON.stringify(SQUARE)})`)).toBe(true);
		// The arrows move it too.
		const brightness = async () => Number(/brightness (\d+)%/.exec(await page.evaluate<string>(`document.querySelector(${JSON.stringify(SQUARE)}).getAttribute("aria-valuetext")`))![1]);
		const before = await brightness();
		await page.press("ArrowDown");
		expect(await brightness()).toBe(before - 1);
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(HEX)}).value`)).not.toBe(picked);

		// A color typed in the hex field.
		await page.click(HEX);
		await page.evaluate(`document.querySelector(${JSON.stringify(HEX)}).select()`);
		await page.type("#FF8800");
		expect(await page.evaluate<string>(`document.querySelector("${WORK_ROW} .tag-color-custom").style.getPropertyValue("--custom-swatch")`)).toBe("#ff8800");

		// Escape puts the picker away, gives the keyboard back to Custom, and Settings stays.
		await page.press("Escape");
		await page.until(`document.querySelector(${JSON.stringify(SQUARE)}) === null`, "Escape closed the picker");
		expect(await page.evaluate<boolean>(`document.activeElement === document.querySelector("${WORK_ROW} .tag-color-custom")`)).toBe(true);
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(SETTINGS)}) !== null`)).toBe(true);

		await page.click(`${SETTINGS} form:has(.tag-cards) button[type=submit].primary`);
		await page.until(`${STORE}.getState().preferences.tags[0].color === "#ff8800"`, "the custom color was saved");
		await page.press("Escape");
		await page.until(`document.querySelector(${JSON.stringify(SETTINGS)}) === null`, "Settings closed");

		// The rows draw in it, with the tint of the theme that shows, and a theme change redraws the tint.
		await page.until(`(${WORK_STYLE})?.tag === "#ff8800"`, "a Work row was drawn in the custom color");
		expect(await page.evaluate<{ tint: string }>(WORK_STYLE)).toMatchObject({ tint: `${Math.round(customTagTintStrength(DEFAULT_DARK_THEME.ui, "#ff8800") * 100)}%` });
		await page.evaluate(`${STORE}.savePreferences({ theme: { mode: "fixed", theme: "${DEFAULT_LIGHT_THEME.id}" } })`);
		const light = `${Math.round(customTagTintStrength(DEFAULT_LIGHT_THEME.ui, "#ff8800") * 100)}%`;
		await page.until(`(${WORK_STYLE})?.tint === ${JSON.stringify(light)}`, "the tint followed the light theme");
		expect(await page.evaluate<{ tag: string }>(WORK_STYLE)).toMatchObject({ tag: "#ff8800" });
	}, 60_000);

	test("Add tag, above the cards, gives the keyboard to the new tag's name in the last card (issue 590)", async () => {
		await openTags();
		const cards = `${SETTINGS} .tag-cards > li`;
		const before = await page.evaluate<number>(`document.querySelectorAll(${JSON.stringify(cards)}).length`);
		await page.click(`${SETTINGS} .tag-actions button`);
		await page.until(`document.querySelectorAll(${JSON.stringify(cards)}).length === ${before + 1}`, "a card was added");
		await page.until(`document.activeElement === document.querySelector("${cards}:last-child .tag-name")`, "the new tag's name took the keyboard");
	}, 30_000);

	test("Custom... in a group's Color menu opens the same picker with the keyboard in its square, and Save colors the header", async () => {
		const path = await page.evaluate<string>(`${STORE}.getState().repositories[0].path`);
		expect(await page.evaluate<boolean>(`${STORE}.createGroup("Clients", ${JSON.stringify(path)})`)).toBe(true);
		const group = await page.evaluate<string>(`${STORE}.getState().repositoryGroups.groups[0].id`);
		await page.until(`document.querySelector('[aria-label="More for group Clients"]') !== null`, "the group showed");
		// The group's own menu: More, then Color, then Custom...
		await page.click('[aria-label="More for group Clients"]');
		await page.until(`document.querySelector('.worktree-menu[role="menu"]') !== null`, "the group's menu opened");
		const entry = (label: string) => `[...document.querySelectorAll(".worktree-menu-item")].find(item => item.querySelector(".session-menu-label")?.textContent === ${JSON.stringify(label)})`;
		const at = async (label: string) => page.evaluate<{ x: number; y: number }>(`(() => { const box = ${entry(label)}.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
		await page.clickAt(await at("Color"));
		await page.until(`${entry("Custom...")} !== undefined`, "the Color menu opened");
		await page.clickAt(await at("Custom..."));
		await page.until(`document.querySelector("${HEADER_DIALOG} .color-picker-square") !== null`, "the color dialog opened with the picker");
		expect(await page.evaluate<string>(`JSON.stringify(${STORE}.getState().dialog)`)).toBe(JSON.stringify({ kind: "header-color", target: { kind: "group", id: group } }));
		await page.until(`document.activeElement === document.querySelector("${HEADER_DIALOG} .color-picker-square")`, "the square took the keyboard");

		await page.click(`${HEADER_DIALOG} .color-picker-hex input`);
		await page.evaluate(`document.querySelector("${HEADER_DIALOG} .color-picker-hex input").select()`);
		await page.type("#3366ff");
		await page.click(`${HEADER_DIALOG} button[type=submit]`);
		await page.until(`document.querySelector(${JSON.stringify(HEADER_DIALOG)}) === null`, "Save closed the dialog");
		expect(await page.evaluate<string>(`${STORE}.getState().sidebarTags.groups[${JSON.stringify(group)}]`)).toBe("#3366ff");
		await page.until(`document.querySelector(".repository-group-head.colored")?.style.getPropertyValue("--tag") === "#3366ff"`, "the group's header was drawn in the color");
	}, 60_000);
});
