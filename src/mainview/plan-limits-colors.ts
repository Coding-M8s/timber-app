import { contrastRatio, formatColor, over, parseColor, readableShade } from "../shared/color";
import { type PlanLimitsColors, type PlanLimitsRange, planLimitsRange } from "../shared/plan-limits-colors";
import { type Theme, UI_COLOR_PROPERTIES, type UiColor } from "../shared/theme";
import type { AppState } from "./store/state";

export const PLAN_LIMITS_COLOR_LABELS = {
	low: "Below 50%",
	medium: "50% to below 80%",
	high: "80% to below 95%",
	critical: "95% and above",
} as const satisfies Record<PlanLimitsRange, string>;

export const PLAN_LIMITS_THEME_COLORS = {
	low: "untracked",
	medium: "ahead",
	high: "behind",
	critical: "error",
} as const satisfies Record<PlanLimitsRange, UiColor>;

export function currentPlanLimitsColors(state: Pick<AppState, "planLimitsColorsPending" | "preferences">): PlanLimitsColors {
	return state.planLimitsColorsPending ?? state.preferences.planLimitsColors;
}

/** What a number lies on: the popover's surface, with `compact` the title bar's and its hover's, or a surface named. */
function textSurfaces(ui: Theme["ui"], compact: boolean | string): string[] {
	if (typeof compact === "string") return [compact];
	if (!compact) return [ui.bgRaised];
	const base = parseColor(ui.bgApp);
	const hover = parseColor(ui.fillHover);
	return base && hover ? [ui.bgApp, formatColor(over(hover, base))] : [ui.bgApp];
}

export function planLimitsColor(percent: number, colors: PlanLimitsColors, theme: Theme, compact: boolean | string = false) {
	const range = planLimitsRange(percent);
	const token = PLAN_LIMITS_THEME_COLORS[range];
	const picked = colors[range];
	const { ui } = theme;
	const fill = picked ?? `var(${UI_COLOR_PROPERTIES[token]})`;
	const surfaces = textSurfaces(ui, compact);
	const readable = (color: string) => surfaces.every(surface => contrastRatio(color, surface) >= 4.5);
	if (readable(picked ?? ui[token])) return { fill, text: fill };
	// A custom color stays on the meter fill when the number needs the theme's text color.
	// A theme default keeps its hue when its token needs more contrast as text.
	return { fill, text: (picked === undefined ? readableShade(ui[token], ui.text, readable) : undefined) ?? "var(--text)" };
}
