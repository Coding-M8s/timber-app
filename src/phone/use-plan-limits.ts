import { createContext, useContext } from "react";
import type { PlanLimitsColors } from "../shared/plan-limits-colors";
import type { Theme } from "../shared/theme";
import type { PlanAccount } from "../shared/plan-limits-shown";

/** What a header needs to draw the plan limits' button and open them (issue 1193). */
export interface PlanLimitsOpener {
	/** The accounts, or null while no button shows: the phone's switch is off, or there is nothing to show. */
	accounts: readonly PlanAccount[] | null;
	colors: PlanLimitsColors;
	/** The theme the phone shows. */
	theme: Theme;
	/** Open all the limits over the screen. `button` takes the focus again once they close. */
	open: (button?: HTMLElement) => void;
}

/** Null where there is nothing to open, as in a test of one screen. */
export const PlanLimitsContext = createContext<PlanLimitsOpener | null>(null);

export const usePlanLimits = (): PlanLimitsOpener | null => useContext(PlanLimitsContext);
