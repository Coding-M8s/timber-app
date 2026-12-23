import { useEffect, useRef, useState } from "react";

/**
 * The keyboard of a field that lists things under it in the page's flow, as
 * the arena's Model field and Start from do: the list shows while the field
 * has it.
 */

/** Whether a mouse button or finger is down anywhere, kept while `listening`. */
function usePressed(listening: boolean): { readonly current: boolean } {
	const pressed = useRef(false);
	useEffect(() => {
		if (!listening) return;
		const down = () => void (pressed.current = true);
		const up = () => void (pressed.current = false);
		const events = [["pointerdown", down], ["pointerup", up], ["pointercancel", up]] as const;
		for (const [name, listener] of events) window.addEventListener(name, listener, true);
		return () => {
			pressed.current = false;
			for (const [name, listener] of events) window.removeEventListener(name, listener, true);
		};
	}, [listening]);
	return pressed;
}

/**
 * Whether the field has the keyboard, for what its input's focus and blur
 * say. A press elsewhere blurs the field before the press ends: closing the
 * list then would move what is below it and lose the click there, so a blur
 * during a press counts once the press ends, and not at all when the field has
 * the keyboard again by then, as after a press on its own label. A `disabled`
 * field does not have it, whether or not the browser said so. `onClose` runs
 * each time the field loses it.
 */
export function useListFocus(disabled: boolean, onClose: () => void): { focused: boolean; onFocus: () => void; onBlur: () => void } {
	const [focused, setFocused] = useState(false);
	const pressed = usePressed(focused);
	// Gives up a close that waits for a press to end.
	const waiting = useRef<(() => void) | null>(null);
	const stopWaiting = () => {
		waiting.current?.();
		waiting.current = null;
	};
	const close = () => {
		stopWaiting();
		setFocused(false);
		onClose();
	};
	useEffect(() => () => waiting.current?.(), []);
	useEffect(() => {
		if (disabled) close();
		// Only when it turns disabled: `close` is a new function each time and uses only state setters.
	}, [disabled]);

	return {
		focused: focused && !disabled,
		onFocus: () => {
			stopWaiting();
			setFocused(true);
		},
		onBlur: () => {
			if (!pressed.current) return close();
			const listening = new AbortController();
			let timer: ReturnType<typeof setTimeout> | undefined;
			const ended = () => {
				listening.abort();
				timer = setTimeout(close);
			};
			for (const name of ["pointerup", "pointercancel"] as const) window.addEventListener(name, ended, { capture: true, signal: listening.signal });
			waiting.current = () => {
				listening.abort();
				clearTimeout(timer);
			};
		},
	};
}
