import { useEffect, useState } from "react";
import { keyboardInset, watchViewport } from "./keyboard";

/** The keyboard's inset as it changes (see `keyboardInset`). */
export function useKeyboardInset(): number {
	const [inset, setInset] = useState(0);
	useEffect(() => {
		const viewport = window.visualViewport;
		if (!viewport) return;
		const changed = () => setInset(previous => keyboardInset({ innerHeight: window.innerHeight, height: viewport.height, offsetTop: viewport.offsetTop, scale: viewport.scale }, previous));
		return watchViewport(viewport, changed);
	}, []);
	return inset;
}
