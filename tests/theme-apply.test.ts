import { afterAll, describe, expect, test } from "bun:test";
import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME } from "../src/shared/builtin-themes";
import { THEME_STYLE_ID } from "../src/shared/theme";

/*
 * The page's theme as script sees it (src/mainview/theme-apply.ts), on a
 * stand-in page: the theme that shows, saved or previewed, and the word to
 * those that draw from its colors, such as a custom tag color's tint
 * (issue 531), when it changes, also when the system turns light.
 */

const head: { id: string; textContent: string }[] = [];
const page = {
	head: { appendChild: (element: { id: string; textContent: string }) => head.push(element) },
	getElementById: (id: string) => head.find(element => element.id === id) ?? null,
	createElement: () => ({ id: "", textContent: "" }),
};
let systemDark = true;
const systemListeners: (() => void)[] = [];
const media = {
	get matches() {
		return systemDark;
	},
	addEventListener: (_: string, listener: () => void) => systemListeners.push(listener),
};
const before = { document: globalThis.document, matchMedia: globalThis.matchMedia, HTMLStyleElement: globalThis.HTMLStyleElement };
Object.assign(globalThis, { document: page, matchMedia: () => media, HTMLStyleElement: Object });
const { applySavedTheme, currentAppearance, currentTheme, onThemeChange, previewTheme } = await import("../src/mainview/theme-apply");

afterAll(() => {
	Object.assign(globalThis, before);
});

describe("the theme that shows", () => {
	test("is the saved one, then the previewed one, and those that listen hear each change once", () => {
		let heard = 0;
		const stop = onThemeChange(() => heard++);
		applySavedTheme({ mode: "fixed", theme: DEFAULT_DARK_THEME.id });
		expect(currentTheme().id).toBe(DEFAULT_DARK_THEME.id);
		expect(head.filter(element => element.id === THEME_STYLE_ID)).toHaveLength(1);
		const heardAtDark = heard;

		previewTheme({ mode: "fixed", theme: DEFAULT_LIGHT_THEME.id });
		expect(currentTheme().id).toBe(DEFAULT_LIGHT_THEME.id);
		expect(currentAppearance()).toBe("light");
		expect(heard).toBe(heardAtDark + 1);
		// The same choice again changes nothing.
		previewTheme({ mode: "fixed", theme: DEFAULT_LIGHT_THEME.id });
		expect(heard).toBe(heardAtDark + 1);

		previewTheme(null);
		expect(currentTheme().id).toBe(DEFAULT_DARK_THEME.id);
		expect(heard).toBe(heardAtDark + 2);
		stop();
		previewTheme({ mode: "fixed", theme: DEFAULT_LIGHT_THEME.id });
		expect(heard).toBe(heardAtDark + 2);
		previewTheme(null);
	});

	test("follows the system when the choice does", () => {
		applySavedTheme({ mode: "system", light: DEFAULT_LIGHT_THEME.id, dark: DEFAULT_DARK_THEME.id });
		expect(currentTheme().id).toBe(DEFAULT_DARK_THEME.id);
		let heard = 0;
		const stop = onThemeChange(() => heard++);
		systemDark = false;
		for (const listener of systemListeners) listener();
		expect(currentTheme().id).toBe(DEFAULT_LIGHT_THEME.id);
		expect(heard).toBe(1);
		stop();
	});
});
