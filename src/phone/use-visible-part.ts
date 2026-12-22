import { useEffect, useState } from "react";
import { afterTimeout } from "../shared/speech-service";
import { NO_KEYBOARD, type VisiblePart, leftMoved, viewportReader, visiblePart, watchKeyboard, watchPage } from "./keyboard";
import { isOwnApp } from "./own-app";

/** The part of the page the Terminal screen fills, as it changes (see `visiblePart`). */
export function useVisiblePart(): VisiblePart {
	const [part, setPart] = useState(NO_KEYBOARD.part);
	useEffect(() => {
		const viewport = window.visualViewport;
		if (!viewport) return;
		const read = viewportReader(window, viewport, isOwnApp());
		let state = NO_KEYBOARD;
		const changed = () => {
			state = visiblePart(read(), state);
			setPart(state.part);
		};
		// As often as the page is read, since iOS may move it again after the keyboard went.
		const settled = () => {
			changed();
			if (leftMoved(window, viewport, state.part)) window.scrollTo(0, 0);
		};
		const stops = [watchKeyboard(viewport, document, isOwnApp(), changed), watchPage(window, settled, afterTimeout)];
		return () => stops.forEach(stop => stop());
	}, []);
	// The keyboard closed, or the screen went with it open: an iPhone may leave the page scrolled, under the next screen too.
	useEffect(() => part.open ? () => window.scrollTo(0, 0) : undefined, [part.open]);
	return part;
}
