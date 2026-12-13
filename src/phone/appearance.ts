import { DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME } from "../shared/builtin-themes";
import { type Appearance, type Theme, type ThemeChoice, type UiColor, UI_COLOR_PROPERTIES, resolveTheme, themeStyleSheet } from "../shared/theme";

/**
 * How the phone page looks: Timber Light or Timber Dark, chosen by the
 * phone's own light or dark setting, or fixed by the sun button in the
 * Workspace header (issue 457). Only the two built-in themes: the desktop's
 * custom themes are not used on the phone. Kept pure so it is tested
 * without a page.
 */

export const PHONE_APPEARANCES = ["system", "light", "dark"] as const;
export type PhoneAppearance = typeof PHONE_APPEARANCES[number];

/** A saved choice, or System when there is none or it cannot be read. */
export function readAppearance(value: unknown): PhoneAppearance {
	return PHONE_APPEARANCES.includes(value as PhoneAppearance) ? value as PhoneAppearance : "system";
}

/** What one tap of the sun button changes to: System, then Light, then Dark, then System again. */
export function nextAppearance(appearance: PhoneAppearance): PhoneAppearance {
	return PHONE_APPEARANCES[(PHONE_APPEARANCES.indexOf(appearance) + 1) % PHONE_APPEARANCES.length]!;
}

const NAMES: Record<PhoneAppearance, string> = { system: "System", light: "Light", dark: "Dark" };

/** The sun button's label, which names the current choice. */
export const appearanceLabel = (appearance: PhoneAppearance): string => `Theme: ${NAMES[appearance]}`;

/** The desktop's theme choice that shows the same thing. */
export function appearanceThemeChoice(appearance: PhoneAppearance): ThemeChoice {
	if (appearance === "system") return { mode: "system", light: DEFAULT_LIGHT_THEME.id, dark: DEFAULT_DARK_THEME.id };
	return { mode: "fixed", theme: appearance === "light" ? DEFAULT_LIGHT_THEME.id : DEFAULT_DARK_THEME.id };
}

const BUILT_IN = [DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME] as const;

/** The theme a choice shows, given whether the phone is set to dark. */
export const appearanceTheme = (appearance: PhoneAppearance, systemDark: boolean): Theme =>
	resolveTheme(appearanceThemeChoice(appearance), systemDark, BUILT_IN);

/**
 * What the header, the tabs, and the rows are drawn on, as
 * `--surface`: the screen's own `bgApp` in a dark theme, and white
 * `bgRaised` over it in a light one, as in the mock. The main button's
 * label is drawn in it too.
 */
export const SURFACE: Record<Appearance, UiColor> = { dark: "bgApp", light: "bgRaised" };

export const phoneSurface = (theme: Theme): UiColor => SURFACE[theme.appearance];

const surfaceRule = (theme: Theme) => `:root { --surface: var(${UI_COLOR_PROPERTIES[phoneSurface(theme)]}); }`;

/**
 * The page's stylesheet for a choice: the desktop's own (`themeStyleSheet`),
 * plus `--surface`. System is a media query, so the page changes the moment
 * the phone does, with no script.
 */
export function phoneThemeStyleSheet(appearance: PhoneAppearance): string {
	const sheet = themeStyleSheet(appearanceThemeChoice(appearance), BUILT_IN);
	if (appearance !== "system") return `${sheet}\n${surfaceRule(appearanceTheme(appearance, true))}`;
	return `${sheet}\n${surfaceRule(DEFAULT_LIGHT_THEME)}\n@media (prefers-color-scheme: dark) { ${surfaceRule(DEFAULT_DARK_THEME)} }`;
}

/**
 * The browser's color for the status bar: the header's surface on a screen
 * with a header, and bgApp on Welcome and Confirm, which have none.
 */
export function themeColor(appearance: PhoneAppearance, systemDark: boolean, header = true): string {
	const theme = appearanceTheme(appearance, systemDark);
	return theme.ui[header ? phoneSurface(theme) : "bgApp"];
}

/**
 * The colors of the Terminal screen's xterm (issue 450): the theme's own terminal colors, on `bgPane` as the
 * screen draws its pane. Theme data, never a color written out, so it follows Timber Light and Timber Dark. The
 * phone's xterm never has focus, so it always draws the inactive selection: it gets the active color (issue 810).
 */
export function phoneTerminalColors(theme: Theme): Theme["terminal"] {
	return { ...theme.terminal, background: theme.ui.bgPane, selectionInactiveBackground: theme.terminal.selectionBackground };
}
