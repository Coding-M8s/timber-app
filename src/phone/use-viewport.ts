import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";

/** How much of a scrolling pane is on screen: where it is scrolled to, and how tall it is. */
export interface Viewport {
	top: number;
	height: number;
}

/**
 * Where a scrolling pane is and how tall it shows, for drawing only what is near the screen (the File screen's lines
 * and the Files tree's rows). It measures before the first paint and when the pane is resized, and `onScroll` keeps it
 * as the pane scrolls. `measure` reads the pane now, for a place that was just set in code. `quantum` is a size in
 * pixels: a scroll that stays in the same stretches of that size, at both edges of the view, does not draw again. A
 * pane that is replaced by another element (a new `key`) is told by `again`.
 */
export function useViewport(pane: RefObject<HTMLDivElement | null>, quantum = 1, again: unknown = null) {
	const [view, setView] = useState<Viewport>({ top: 0, height: 800 });
	const step = useRef(quantum);
	step.current = quantum;
	const take = useCallback((element: HTMLDivElement) => setView(before => {
		const q = step.current;
		const same = before.height === element.clientHeight && Math.floor(before.top / q) === Math.floor(element.scrollTop / q) && Math.floor((before.top + before.height) / q) === Math.floor((element.scrollTop + element.clientHeight) / q);
		return same ? before : { top: element.scrollTop, height: element.clientHeight };
	}), []);
	const measure = useCallback(() => {
		if (pane.current !== null) take(pane.current);
	}, [pane, take]);
	useLayoutEffect(() => {
		const element = pane.current;
		if (element === null) return;
		measure();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [pane, measure, again]);
	return { view, onScroll: take, measure };
}
