import type { AppState } from "./store/state";

/** Whether a dialog lies over the window: the store's, the question before quitting, or one a component opened itself. */
export function dialogOpen(state: Pick<AppState, "dialog" | "quitRequest">): boolean {
	return state.dialog !== null || state.quitRequest !== null || (typeof document !== "undefined" && document.querySelector("dialog[open]") !== null);
}
