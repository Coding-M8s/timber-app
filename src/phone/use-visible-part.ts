import { useEffect, useState } from "react";
import { NO_KEYBOARD, type VisiblePart, visiblePart, watchViewport } from "./keyboard";

/** The part of the screen the keyboard leaves, as it changes (see `visiblePart`), or null while it is closed or `on` is false. */
export function useVisiblePart(on: boolean): VisiblePart | null {
	const [state, setState] = useState(NO_KEYBOARD);
	useEffect(() => {
		const viewport = window.visualViewport;
		if (!on || !viewport) return;
		const changed = () => setState(before => visiblePart({ innerWidth: window.innerWidth, innerHeight: window.innerHeight, height: viewport.height, offsetTop: viewport.offsetTop, scale: viewport.scale }, before));
		return watchViewport(viewport, changed);
	}, [on]);
	return on ? state.part : null;
}
