import { describe, expect, test } from "bun:test";
import { BUILT_IN_THEMES, DEFAULT_DARK_THEME } from "../src/shared/builtin-themes";
import { contrastRatio, formatColor } from "../src/shared/color";
import { LANDING_COLOR_DEFAULTS, LANDING_TONES, LANDING_TONE_COLOR, landingInkOn, landingPalette, landingToneStyle } from "../src/shared/landing-colors";
import { desktopStyles } from "./support/desktop-styles";

/** The colors of a branch's states in Landing (issue 1558), and the stylesheet's promises about them. */

describe("the colors of the states", () => {
	test("in every built-in theme the words read on the tile and on the panel", () => {
		const faint: string[] = [];
		for (const theme of BUILT_IN_THEMES) {
			const palette = landingPalette(theme);
			for (const tone of LANDING_TONES) {
				const { fill, on, word } = palette[tone];
				const tile = fill === "transparent" ? theme.ui.bgPane : fill;
				const pairs = [["tile", on, tile], ["pane", word, theme.ui.bgPane], ["main", word, theme.ui.bgMain]] as const;
				for (const [where, color, ground] of pairs) {
					const ratio = contrastRatio(color, ground);
					if (ratio < 4.5) faint.push(`${theme.id} ${tone} ${where} ${ratio.toFixed(2)}`);
				}
			}
		}
		expect(faint).toEqual([]);
	});

	test("the default fills, one a color shared by a group of tones", () => {
		const palette = landingPalette(DEFAULT_DARK_THEME);
		const fills = Object.fromEntries(Object.entries(LANDING_TONE_COLOR).map(([tone, key]) => [tone, [palette[tone as keyof typeof palette].fill, LANDING_COLOR_DEFAULTS[key]]]));
		for (const [shown, wanted] of Object.values(fills)) expect(shown).toBe(wanted!);
		expect([palette.testing.fill, palette.passes.fill, palette.breaks.fill, palette.aside.fill]).toEqual([palette.combining.fill, palette.landed.fill, palette.fails.fill, palette.refused.fill]);
		expect(new Set(Object.values(LANDING_COLOR_DEFAULTS)).size).toBe(Object.keys(LANDING_COLOR_DEFAULTS).length);
	});

	test("words on any fill read at 4.5 to 1", () => {
		const channel = [...Array.from({ length: 11 }, (_, at) => at * 24), 255, 128];
		const faint: string[] = [];
		for (const r of channel) for (const g of channel) for (const b of channel) {
			const fill = formatColor({ r, g, b, a: 1 });
			if (contrastRatio(landingInkOn(fill), fill) < 4.5) faint.push(fill);
		}
		expect(faint).toEqual([]);
	});

	test("a picked color is the fill, and the words beside it still read", () => {
		const palette = landingPalette(DEFAULT_DARK_THEME, { good: "#123456" });
		expect([palette.landed.fill, palette.ticked.fill, palette.passes.fill, palette.landed.on]).toEqual(["#123456", "#123456", "#123456", "#ffffff"]);
		expect(contrastRatio(palette.landed.word, DEFAULT_DARK_THEME.ui.bgPane)).toBeGreaterThanOrEqual(4.5);
		expect(palette.solved.fill).toBe(LANDING_COLOR_DEFAULTS.solved);
	});

	test("the words keep the theme's hue where it reads", () => {
		const palette = landingPalette(DEFAULT_DARK_THEME);
		expect(palette.combining.word).toBe(DEFAULT_DARK_THEME.ui.ahead);
		expect(palette.landed.word).toBe(DEFAULT_DARK_THEME.ui.untracked);
	});

	test("a tile takes its three colors as custom properties", () => {
		expect(landingToneStyle({ fill: "a", on: "b", word: "c" })).toEqual({ "--landing-fill": "a", "--landing-on": "b", "--landing-word": "c" });
	});
});

describe("the stylesheet of Cards", () => {
	const styles = desktopStyles().replace(/\/\*[\s\S]*?\*\//g, "");

	test("changes nothing softly, and turns no spinner, with reduced motion", () => {
		const still = [...styles.matchAll(/@media \(prefers-reduced-motion: reduce\) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)]
			.map(match => match[1]!).find(body => body.includes(".landing-tile"));
		expect(still).toMatch(/\.landing-tile\b[^{}]*\{[^}]*transition: none;/);
		expect(still).toMatch(/\.landing-flow \.status-glyph \{[^}]*animation: none;/);
	});

	test("its quiet words are never in the faintest color", () => {
		const faint = [...styles.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
			.filter(([, selector, body]) => /\.landing-(rail|board|tile|legend|line|panel|mark|state)(?![\w-])/.test(selector!) && body!.includes("--text-3"))
			.map(([, selector]) => selector!.trim());
		expect(faint).toEqual([]);
	});
});
