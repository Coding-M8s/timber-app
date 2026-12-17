import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { ConnectionLog, LogLine } from "./connection-log";

/** The connection log as the screens use it: its lines, oldest first, and the tap that opens it. */
export interface ConnectionLogView {
	lines: readonly LogLine[];
	open: () => void;
}

/**
 * How the connection label, which seven screens draw, opens the log without each passing a callback down. Null where
 * there is no log, as in a test of one screen: the label is then plain text.
 */
export const ConnectionLogContext = createContext<ConnectionLogView | null>(null);

export const useConnectionLogView = (): ConnectionLogView | null => useContext(ConnectionLogContext);

/**
 * Whether the log is open over `screen`, and its lines. It lies over the screen instead of replacing it, so what was
 * typed there stays. Any change of screen closes it: a pairing link or a tapped notification must not open under it.
 */
export function useConnectionLog(log: ConnectionLog, screen: object) {
	const lines = useSyncExternalStore(log.subscribe, log.lines);
	const [shown, setShown] = useState(false);
	useEffect(() => setShown(false), [screen]);
	const [open] = useState(() => () => {
		// The keyboard would lie over the log, and type into the screen behind it.
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		log.refresh();
		setShown(true);
	});
	return { lines, shown, open, close: () => setShown(false) };
}
