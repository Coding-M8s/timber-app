import { useEffect, useState } from "react";
import { keyboardInset, viewportReader, watchViewport } from "./keyboard";

/** The keyboard's inset as it changes (see `keyboardInset`). */
export function useKeyboardInset(): number {
	const [inset, setInset] = useState(0);
	useEffect(() => {
		const viewport = window.visualViewport;
		if (!viewport) return;
		const read = viewportReader(window, viewport);
		const changed = () => {
			const reading = read();
			setInset(previous => keyboardInset(reading, previous));
		};
		return watchViewport(viewport, changed);
	}, []);
	return inset;
}
