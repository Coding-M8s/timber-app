import { useEffect, useState } from "react";
import { keyboardInset, viewportReader, watchKeyboard } from "./keyboard";
import { isOwnApp } from "./own-app";

/** The keyboard's inset as it changes (see `keyboardInset`). */
export function useKeyboardInset(): number {
	const [inset, setInset] = useState(0);
	useEffect(() => {
		const viewport = window.visualViewport;
		if (!viewport) return;
		const read = viewportReader(window, viewport, isOwnApp());
		const changed = () => {
			const reading = read();
			setInset(previous => keyboardInset(reading, previous));
		};
		return watchKeyboard(viewport, document, isOwnApp(), changed);
	}, []);
	return inset;
}
