// What a chip in a pane's strip does with keys and the middle button, shared by the sessions' chips (TerminalPanel.tsx)
// and the file and diff tabs' chips (DocTabs.tsx).
import type { KeyboardEvent, MouseEvent } from "react";
import type { AppStore } from "../store/store";
import { chipAfterKey, chipButtonCommand, chipCommand, sessionChipId } from "../terminal-format";

/** What a key on a chip does: an arrow, Home, or End shows another chip and gives it the keyboard; Delete closes it. */
export function onChipKey(event: KeyboardEvent<HTMLButtonElement>, store: AppStore, id: string, ids: readonly string[], close: () => void): void {
	const next = chipAfterKey(ids, id, event.key);
	if (next !== null) {
		event.preventDefault();
		store.showSession(next);
		document.getElementById(sessionChipId(next))?.focus();
		return;
	}
	if (chipCommand(event.key) !== "close") return;
	event.preventDefault();
	close();
}

/** A middle click closes the chip, as for tabs in a browser. Its press must not start autoscroll or paste the primary selection on Linux. */
export function middleClickCloses(close: () => void) {
	return {
		onMouseDown: (event: MouseEvent<HTMLElement>) => {
			if (chipButtonCommand(event.button) !== null) event.preventDefault();
		},
		onAuxClick: (event: MouseEvent<HTMLElement>) => {
			if (chipButtonCommand(event.button) !== "close") return;
			event.preventDefault();
			close();
		},
	};
}
