import { type CSSProperties, useMemo } from "react";
import { type LandingColors, type LandingTone, type LandingToneColors, landingPalette, landingToneStyle } from "../../shared/landing-colors";
import type { AppState } from "../store/state";
import { useAppState } from "../store/react";
import { useShownTheme } from "../tag-style";

export type LandingPalette = Record<LandingTone, LandingToneColors>;

/** The colors as picked, saved or still being saved. */
export const currentLandingColors = (state: Pick<AppState, "landingColorsPending" | "preferences">): LandingColors =>
	state.landingColorsPending ?? state.preferences.landingColors;

/** The colors of the states, of the theme shown and what the person picked. The tiles, the rows, the legend and the steps read it. */
export function useLandingPalette(): LandingPalette {
	const theme = useShownTheme();
	const colors = currentLandingColors(useAppState());
	return useMemo(() => landingPalette(theme, colors), [theme, colors]);
}

export const toneStyle = (palette: LandingPalette, tone: LandingTone) => landingToneStyle(palette[tone]) as CSSProperties;
