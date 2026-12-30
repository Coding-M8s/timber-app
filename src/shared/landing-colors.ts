/*
 * The colors of the states of a branch in Mass-merge (issue 1558), which the
 * code calls landing. A tile's fill is a solid color, the same in every
 * theme, one a group of tones, and a person can pick another for each. The
 * words on it turn dark or light by themselves; the words beside it, on the
 * panel, keep the theme's hue or the picked one. Pure: the window and the
 * phone read it.
 */
import { contrastRatio, formatColor, over, parseColor, readColor, readableShade } from "./color";
import type { Theme } from "./theme";

/** Every tone a branch can show, in the order the legend counts them. */
export const LANDING_TONES = ["waiting", "ticked", "meets", "unticked", "cannot", "combining", "landed", "solved", "testing", "passes", "fails", "left", "refused", "breaks", "needs", "aside"] as const;
export type LandingTone = typeof LANDING_TONES[number];

export interface LandingToneColors {
	/** The tile's flat background. */
	fill: string;
	/** The words and the mark on it. */
	on: string;
	/** Words and marks beside it, on the panel. */
	word: string;
}

/** What a phone is told of Mass-merge (issue 1549): whether it is on at the desktop, and the colors picked there. */
export interface LandingLook {
	shown: boolean;
	colors: LandingColors;
}

export const LANDING_INK = "#0e0e10";

type Bare = "waiting" | "unticked" | "left" | "cannot";
type Solid = Exclude<LandingTone, Bare>;

/** The colors a person can pick, each for a group of tones. */
export const LANDING_COLOR_KEYS = ["good", "solved", "working", "meets", "fails", "refused", "needs"] as const;
export type LandingColorKey = typeof LANDING_COLOR_KEYS[number];
/** What the person picked. A key left out is the default. */
export type LandingColors = Partial<Record<LandingColorKey, string>>;
export const LANDING_COLOR_DEFAULTS: Readonly<Record<LandingColorKey, string>> = {
	good: "#73c991", solved: "#45c9b0", working: "#6ea8fe", meets: "#d7af00", fails: "#eb4a4a", refused: "#ff8162", needs: "#f5aaa0",
};
export const LANDING_TONE_COLOR: Readonly<Record<Solid, LandingColorKey>> = {
	ticked: "good", landed: "good", passes: "good", solved: "solved", combining: "working", testing: "working",
	meets: "meets", fails: "fails", breaks: "fails", refused: "refused", aside: "refused", needs: "needs",
};

/** The picked colors of a saved value, without what is not an opaque color. Undefined when it is no set of colors. */
export function readLandingColors(value: unknown): LandingColors | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const saved = value as Partial<Record<string, unknown>>;
	return Object.fromEntries(LANDING_COLOR_KEYS.flatMap(key => {
		const color = readColor(saved[key]);
		return color === undefined || !color.startsWith("#") ? [] : [[key, color]];
	}));
}

/** The words on a fill: the usual dark, else black or white, one of which always reads at 4.5 to 1. */
export function landingInkOn(fill: string): string {
	if (contrastRatio(LANDING_INK, fill) >= 4.5) return LANDING_INK;
	return contrastRatio("#000000", fill) >= contrastRatio("#ffffff", fill) ? "#000000" : "#ffffff";
}

/** The theme's own hue for a tone's words, where it has one and no color is picked. */
const HUES: Partial<Record<Solid, keyof Theme["ui"]>> = { combining: "ahead", testing: "ahead", ticked: "untracked", landed: "untracked", passes: "untracked" };

/** 4.5 to 1 is what small words need (WCAG 2). */
const reads = (color: string, surface: string) => contrastRatio(color, surface) >= 4.5;

/** A waiting tile: the theme's text laid faintly on the panel. */
function waitingFill({ text, bgPane }: Theme["ui"]): string {
	const ink = parseColor(text);
	const ground = parseColor(bgPane);
	return ink && ground ? formatColor(over({ ...ink, a: 0.2 }, ground)) : bgPane;
}

export function landingPalette({ ui }: Pick<Theme, "ui">, colors: LandingColors = {}): Record<LandingTone, LandingToneColors> {
	const readable = (color: string) => reads(color, ui.bgPane) && reads(color, ui.bgMain);
	const word = (start: string) => readable(start) ? start : readableShade(start, ui.text, readable) ?? ui.text;
	const hollow = { fill: "transparent", on: reads(ui.text2, ui.bgPane) ? ui.text2 : ui.text, word: word(ui.text2) };
	const bare: Record<Bare, LandingToneColors> = {
		waiting: { fill: waitingFill(ui), on: ui.text, word: word(ui.text2) },
		unticked: hollow, left: hollow, cannot: hollow,
	};
	const solid = Object.fromEntries(Object.entries(LANDING_TONE_COLOR).map(([tone, key]) => {
		const picked = colors[key];
		const fill = picked ?? LANDING_COLOR_DEFAULTS[key];
		const hue = HUES[tone as Solid];
		return [tone, { fill, on: landingInkOn(fill), word: word(picked ?? (hue === undefined ? fill : ui[hue])) }];
	})) as Record<Solid, LandingToneColors>;
	return { ...bare, ...solid };
}

/** The three custom properties a tile, a legend entry or a rail step takes. */
export const landingToneStyle = ({ fill, on, word }: LandingToneColors): Record<"--landing-fill" | "--landing-on" | "--landing-word", string> =>
	({ "--landing-fill": fill, "--landing-on": on, "--landing-word": word });
