import { messageOf } from "../shared/error-message";
import type { Settings } from "../shared/settings";
import { type SidebarState, sameSidebarState, sidebarStateOf } from "../shared/sidebar-state";

export interface SidebarChangesOptions {
	/** Whether TIMBER_APP_REPOS names the list, so the settings file does not decide what the sidebar shows. */
	overridden(): boolean;
	tellWindow(state: SidebarState): void;
	tellPhones(state: SidebarState): void;
}

/**
 * What to do after the settings were saved (issue 867): when what the sidebar
 * draws differs before and after, the window and the phones are told the new
 * state at once. Saves of anything else, such as the layout, tell nobody.
 * One side failing never keeps the other from hearing.
 */
export function createSidebarChanges({ overridden, tellWindow, tellPhones }: SidebarChangesOptions): (before: Settings, after: Settings) => void {
	return (before, after) => {
		if (overridden()) return;
		const state = sidebarStateOf(after);
		if (sameSidebarState(sidebarStateOf(before), state)) return;
		for (const tell of [tellWindow, tellPhones]) {
			try {
				tell(state);
			} catch (error) {
				console.warn(`Could not pass a change of the sidebar on: ${messageOf(error)}`);
			}
		}
	};
}
