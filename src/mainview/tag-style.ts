import { type CSSProperties, useSyncExternalStore } from "react";
import { TAG_TINT_PROPERTY, type Theme, customTagTintStrength } from "../shared/theme";
import { type TagColor, isCustomTagColor, tagColorVariable } from "../shared/worktree-tags";
import { currentTheme, onThemeChange } from "./theme-apply";

/**
 * How a tagged row or a colored header is drawn (issues 409 and 531): its
 * color as --tag, and for a custom color its own --tag-tint, the strongest
 * at which the words on it stay clear in this theme. A theme's tag color
 * takes the theme's tint from the stylesheet.
 */
export function tagStyle(color: TagColor, theme: Pick<Theme, "ui">): CSSProperties {
	const style: Record<string, string> = { "--tag": tagColorVariable(color) };
	if (isCustomTagColor(color)) style[TAG_TINT_PROPERTY] = `${Math.round(customTagTintStrength(theme.ui, color) * 100)}%`;
	return style as CSSProperties;
}

/** The theme that shows, so a component draws again when it changes. */
export const useShownTheme = (): Theme => useSyncExternalStore(onThemeChange, currentTheme, currentTheme);

/** `tagStyle` in the theme that shows, drawn again when it changes; undefined for no color. */
export function useTagStyle(color: TagColor | null): CSSProperties | undefined {
	const theme = useShownTheme();
	return color === null ? undefined : tagStyle(color, theme);
}
