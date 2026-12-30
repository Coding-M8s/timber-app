import { type CSSProperties, createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { type LandingColors, type LandingTone, type LandingToneColors, landingPalette, landingToneStyle } from "../../shared/landing-colors";
import type { AppState } from "../store/state";
import { useStoreIfAny } from "../store/react";
import { useShownTheme } from "../tag-style";

export type LandingPalette = Record<LandingTone, LandingToneColors>;

/** The colors as picked, saved or still being saved. */
export const currentLandingColors = (state: Pick<AppState, "landingColorsPending" | "preferences">): LandingColors =>
	state.landingColorsPending ?? state.preferences.landingColors;

/** A palette handed down where there is no store, as on the phone (issue 1549). */
export const LandingPaletteContext = createContext<LandingPalette | null>(null);

const NONE_PICKED: LandingColors = {};
const noChanges = () => () => undefined;

/** The colors of the states, of the theme shown and what the person picked. The tiles, the rows, the legend and the steps read it. */
export function useLandingPalette(): LandingPalette {
	const given = useContext(LandingPaletteContext);
	const store = useStoreIfAny();
	const theme = useShownTheme();
	const picked = () => store === null ? NONE_PICKED : currentLandingColors(store.getState());
	const colors = useSyncExternalStore(store?.subscribe ?? noChanges, picked, picked);
	const own = useMemo(() => landingPalette(theme, colors), [theme, colors]);
	return given ?? own;
}

export const toneStyle = (palette: LandingPalette, tone: LandingTone) => landingToneStyle(palette[tone]) as CSSProperties;
