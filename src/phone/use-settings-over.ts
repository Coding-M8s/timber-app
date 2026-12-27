import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useBackCloses } from "./use-back-closes";

/** What a screen needs to open Settings over itself (issue 1192). */
export interface SettingsOpener {
	/** The phone's switch "Settings on every screen": whether headers have the gear. */
	everywhere: boolean;
	/** Open Settings over the screen. `gear` takes the focus again once it closes. */
	open: (gear?: HTMLElement) => void;
}

/** Null where there is nothing to open, as in a test of one screen. */
export const SettingsOpenerContext = createContext<SettingsOpener | null>(null);

export const useSettingsOpener = (): SettingsOpener | null => useContext(SettingsOpenerContext);

/**
 * Whether Settings (issue 1192), or the plan limits (issue 1193), lie over `screen`. They lie over the screen instead of
 * replacing it, so what was typed there, the place, and the open terminal stay. Any change of screen closes them: a
 * tapped notification must not open under one. The back gesture closes the one on top.
 */
export function useSettingsOver(screen: object) {
	const [over, setOver] = useState<object | null>(null);
	const shown = over === screen;
	const latest = useRef(screen);
	latest.current = screen;
	const from = useRef<HTMLElement | null>(null);
	const [open] = useState(() => (gear?: HTMLElement) => {
		from.current = gear ?? null;
		// The keyboard would lie over Settings, and type into the screen behind it.
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		setOver(latest.current);
	});
	const close = () => setOver(null);
	useBackCloses(shown, () => {
		close();
		return true;
	});
	// Back on the gear, and never in a field, which would raise the keyboard.
	useEffect(() => {
		if (shown) return;
		if (from.current?.isConnected === true) from.current.focus({ preventScroll: true });
		from.current = null;
	}, [shown]);
	return { shown, open, close };
}
