import { parseColor } from "../shared/color";
import { type Theme, customStripeClear, customTagTintStrength, tagTintStrength } from "../shared/theme";
import { type CustomTagColor, isCustomTagColor } from "../shared/worktree-tags";

/**
 * The color picker of tags and headers (issue 531) without React: a color as
 * hue, saturation, and brightness, the picker's square and hue strip, what
 * the hex field takes, and the notes on how the color shows in the built-in
 * themes. Everything here is pure.
 */

/** Hue from 0 to 360, saturation and brightness from 0 to 1. */
export interface Hsv {
	h: number;
	s: number;
	v: number;
}

/** The color a custom choice starts from before one is picked. */
export const DEFAULT_CUSTOM_COLOR: CustomTagColor = "#00ee55";

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function hsvToHex({ h, s, v }: Hsv): CustomTagColor {
	const hue = ((h % 360) + 360) % 360;
	const channel = (n: number) => {
		const k = (n + hue / 60) % 6;
		const value = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
		return Math.round(clamp(value, 0, 1) * 255).toString(16).padStart(2, "0");
	};
	return `#${channel(5)}${channel(3)}${channel(1)}`;
}

/** A color as hue, saturation, and brightness. A gray has no hue of its own, so it keeps `hue`. */
export function hexToHsv(hex: string, hue = 0): Hsv {
	const color = parseColor(hex) ?? { r: 0, g: 0, b: 0, a: 1 };
	const [r, g, b] = [color.r / 255, color.g / 255, color.b / 255];
	const max = Math.max(r, g, b);
	const delta = max - Math.min(r, g, b);
	let h = hue;
	if (delta > 0) {
		if (max === r) h = 60 * (((g - b) / delta) % 6);
		else if (max === g) h = 60 * ((b - r) / delta + 2);
		else h = 60 * ((r - g) / delta + 4);
		h = (h + 360) % 360;
	}
	return { h, s: max === 0 ? 0 : delta / max, v: max };
}

/** A color typed in the hex field, with or without its #, in three or six digits, as lowercase #rrggbb; null when it is not one. */
export function readHexInput(text: string): CustomTagColor | null {
	const digits = text.trim().replace(/^#/, "").toLowerCase();
	if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/.test(digits)) return null;
	const color = `#${digits.length === 3 ? [...digits].map(digit => digit + digit).join("") : digits}`;
	return isCustomTagColor(color) ? color : null;
}

/** Saturation and brightness at a point of the square: saturation grows to the right, brightness to the top. */
export function pointToSv(x: number, y: number, box: { left: number; top: number; width: number; height: number }): Pick<Hsv, "s" | "v"> {
	return {
		s: box.width > 0 ? clamp((x - box.left) / box.width, 0, 1) : 0,
		v: box.height > 0 ? clamp(1 - (y - box.top) / box.height, 0, 1) : 0,
	};
}

/**
 * The square moved by a key: the left and right arrows change saturation,
 * up and down brightness, by 1%, or 10% with Shift; Home and End go to the
 * ends of saturation. Null for any other key.
 */
export function stepSv(hsv: Hsv, key: string, shift: boolean): Hsv | null {
	const step = shift ? 0.1 : 0.01;
	const round = (value: number) => Math.round(clamp(value, 0, 1) * 100) / 100;
	switch (key) {
		case "ArrowLeft": return { ...hsv, s: round(hsv.s - step) };
		case "ArrowRight": return { ...hsv, s: round(hsv.s + step) };
		case "ArrowUp": return { ...hsv, v: round(hsv.v + step) };
		case "ArrowDown": return { ...hsv, v: round(hsv.v - step) };
		case "Home": return { ...hsv, s: 0 };
		case "End": return { ...hsv, s: 1 };
		default: return null;
	}
}

/**
 * What the square and the strip are painted with. They show every color
 * there is, not the theme's, so they are given here and not in the
 * stylesheet, which holds only the theme's colors.
 */
export const squareBackground = (hue: number) => `linear-gradient(to top, #000000, transparent), linear-gradient(to right, #ffffff, transparent), hsl(${Math.round(hue)} 100% 50%)`;
export const HUE_STRIP_BACKGROUND = "linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)";
/** The swatch of Custom before a color of one's own is picked: every hue. */
export const ANY_COLOR_SWATCH = "conic-gradient(#ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)";

/** What assistive technology says of the square. */
export const describeSv = ({ s, v }: Hsv) => `Saturation ${Math.round(s * 100)}%, brightness ${Math.round(v * 100)}%`;

/** The words of the picker's parts. */
export const COLOR_PICKER_SQUARE_LABEL = "Saturation and brightness";
export const COLOR_PICKER_HUE_LABEL = "Hue";
export const COLOR_PICKER_HEX_LABEL = "Hex";
export const CUSTOM_COLOR_LABEL = "Custom";

const list = (names: readonly string[]) => names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/**
 * What the picker says of a custom color in the themes: where its stripe is
 * faint on the sidebar, and where its tint is lighter than the theme's own
 * so the words on it stay clear. Empty when neither is so anywhere.
 */
export function customColorNotes(color: string, themes: readonly Theme[]): string[] {
	if (!isCustomTagColor(color)) return [];
	const faint = themes.filter(theme => !customStripeClear(theme.ui, color)).map(theme => theme.name);
	const lighter = themes.filter(theme => customTagTintStrength(theme.ui, color) < tagTintStrength(theme.ui)).map(theme => theme.name);
	return [
		...(faint.length > 0 ? [`The stripe is faint on the sidebar in ${list(faint)}.`] : []),
		...(lighter.length > 0 ? [`The tint is lighter in ${list(lighter)}, so the words on it stay clear.`] : []),
	];
}
