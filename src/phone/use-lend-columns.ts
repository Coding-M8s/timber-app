import { useEffect } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import type { TerminalDrawing } from "./screens/TerminalView";

/** How long a width stays still before it is asked for: a turn fires several resizes. */
export const LEND_DEBOUNCE_MS = 150;

/**
 * While `wanted` (turned sideways, and the session followed and taking input; issue 862), asks the desktop for
 * the columns that fit the pane, and asks again when the width changes and when the page comes back to the front.
 * Gives them back with null when no longer wanted, on unmount, and when the page goes to the background.
 * `answered` is the subscribe's answer: a reconnect or a new subscribe drops the lend on the desktop, so every
 * answer asks again. Upright from the start it never asks, and never gives back what it never lent.
 */
export function useLendColumns(engine: PhoneEngine, id: string, drawing: TerminalDrawing | null, wanted: boolean, answered: unknown): void {
	useEffect(() => {
		if (!wanted || drawing === null) return;
		let lent: number | null = null;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const ask = () => {
			if (document.visibilityState === "hidden") return;
			const cols = drawing.fittingColumns();
			if (cols === null || cols === lent) return;
			lent = cols;
			engine.widenTerminal(id, cols);
		};
		const giveBack = () => {
			clearTimeout(timer);
			if (lent === null) return;
			lent = null;
			engine.widenTerminal(id, null);
		};
		const shown = () => {
			if (document.visibilityState === "hidden") giveBack();
			else ask();
		};
		const askSoon = () => {
			clearTimeout(timer);
			timer = setTimeout(ask, LEND_DEBOUNCE_MS);
		};
		ask();
		// Once more when the turn has settled: the notch's inset may come after the width, and it changes what fits but not the pane.
		askSoon();
		const stopWidth = drawing.onPaneWidth(askSoon);
		document.addEventListener("visibilitychange", shown);
		addEventListener("pagehide", giveBack);
		return () => {
			stopWidth();
			document.removeEventListener("visibilitychange", shown);
			removeEventListener("pagehide", giveBack);
			giveBack();
		};
	}, [engine, id, drawing, wanted, answered]);
}
