import { dialogOpen } from "./dialog-open";
import { takesPaletteKey } from "./palette";
import type { AppState } from "./store/state";
import { zoomKey } from "./zoom-keys";

/**
 * Which keys this computer's shortcuts get while the window shows another computer (issue 1649). The others would act
 * on work that is not on screen.
 */

/** A key that moves among buttons or presses one, with nothing held but Shift. */
function movesAmongControls({ key, ctrlKey, metaKey, altKey }: KeyboardEvent): boolean {
	return !ctrlKey && !metaKey && !altKey && (key === "Tab" || key === "Enter" || key === " " || key === "Escape" || key.startsWith("Arrow"));
}

/**
 * Whether this key is kept from the window's shortcuts. The palette's and the zoom's are not, nor those that move among
 * buttons and press them, and a dialog or the palette hears every key.
 */
export function keptWhileAway(event: KeyboardEvent, state: AppState, mac: boolean): boolean {
	if (state.computer === null || dialogOpen(state)) return false;
	return !takesPaletteKey(event, state, mac) && zoomKey(event, mac) === null && !movesAmongControls(event);
}
