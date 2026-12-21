import { useEffect, useState } from "react";
import { NO_KEYBOARD, type VisiblePart, viewportReader, visiblePart, watchViewport } from "./keyboard";

/** The part of the screen the keyboard leaves, as it changes (see `visiblePart`), or null while it is closed or `on` is false. */
export function useVisiblePart(on: boolean): VisiblePart | null {
	const [state, setState] = useState(NO_KEYBOARD);
	useEffect(() => {
		const viewport = window.visualViewport;
		if (!on || !viewport) return;
		const read = viewportReader(window, viewport);
		const changed = () => {
			const reading = read();
			setState(before => visiblePart(reading, before));
		};
		return watchViewport(viewport, changed);
	}, [on]);
	return on ? state.part : null;
}
