import { useCallback, useRef, useState } from "react";
import { useBackCloses } from "./use-back-closes";

/**
 * Which of a group of sheets is open, the first of them or one chosen from it, which replaces it in place: one at a
 * time, never one over another (issues 807, 950). One history entry serves them all, so the phone's back gesture
 * closes whichever is open, unless an action runs in it (`running`). `beforeOpen` runs as `open` opens the first.
 */
export function useSheets<Sheet extends string>(first: Sheet, beforeOpen?: () => void) {
	const [sheet, setSheet] = useState<Sheet | null>(null);
	const running = useRef(false);
	useBackCloses(sheet !== null, () => {
		if (running.current) return false;
		setSheet(null);
		return true;
	});
	const open = useCallback(() => {
		beforeOpen?.();
		setSheet(first);
	}, [first, beforeOpen]);
	const close = useCallback(() => {
		running.current = false;
		setSheet(null);
	}, []);
	return { sheet, open, close, choose: setSheet, running };
}
