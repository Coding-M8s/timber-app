import { type RefObject, useLayoutEffect, useState } from "react";

/*
 * How many accounts the plan limits button shows whole (issue 1177). The
 * rest are counted, as "+2". The widths come from a copy of the button that
 * is laid out but never seen (`limits-sizer` in PlanLimits.tsx), so they do
 * not depend on what the button shows now.
 */

export interface GlanceWidths {
	/** The room the button may take. */
	room: number;
	/** The button with every account. */
	whole: number;
	/** How far each account reaches, from where the first one starts. */
	ends: readonly number[];
	/** What the button takes around its accounts once some are counted: its edges, a gap, and the count, without and with the warning. */
	count: { plain: number; warning: number };
	/** Which accounts are nearly used up: counted, one gives the count its warning. */
	warned: readonly boolean[];
}

/** Boxes laid out to fit exactly can measure a hair apart when the zoom is not whole. */
const HAIR = 0.1;

/** The width of the count of these accounts. */
const countOf = (count: GlanceWidths["count"], warned: readonly boolean[]): number => warned.some(Boolean) ? count.warning : count.plain;

/** How many accounts, from the first, fit whole beside the count of the rest: all of them with no count, or 0 when only the count fits. */
export function glancesThatFit({ room, whole, ends, count, warned }: GlanceWidths): number {
	// The button never gets narrower than its count, so what is no wider than that is shown whole.
	if (whole <= Math.max(room, countOf(count, warned)) + HAIR) return ends.length;
	for (let shown = ends.length - 1; shown > 0; shown -= 1) {
		if (ends[shown - 1]! + countOf(count, warned.slice(shown)) <= room + HAIR) return shown;
	}
	return 0;
}

export interface FittedGlances {
	shown: number;
	/** The narrowest the readout may get, so that its count is never cut. Undefined while every account shows. */
	minWidth: number | undefined;
}

const EVERY: FittedGlances = { shown: Number.POSITIVE_INFINITY, minWidth: undefined };

function measure(anchor: HTMLElement, sizer: HTMLElement, warned: readonly boolean[]): FittedGlances {
	const [every, plain, warning] = [...sizer.children].map(row => row.getBoundingClientRect().width);
	const boxes = [...sizer.children[0]!.children].map(glance => glance.getBoundingClientRect());
	const count = { plain: plain!, warning: warning! };
	const shown = glancesThatFit({ room: anchor.getBoundingClientRect().width, whole: every!, ends: boxes.map(box => box.right - boxes[0]!.left), count, warned });
	return shown === boxes.length ? EVERY : { shown, minWidth: Math.ceil(countOf(count, warned.slice(shown))) };
}

/**
 * What fits in `anchor`, measured before each draw that changes `content`
 * (the readings in words) and whenever the room or the copy in `sizer`
 * changes size. Everything, until measured.
 */
export function useFittedGlances(anchor: RefObject<HTMLElement | null>, sizer: RefObject<HTMLElement | null>, content: string, warned: readonly boolean[]): FittedGlances {
	const [fitted, setFitted] = useState(EVERY);
	useLayoutEffect(() => {
		const room = anchor.current;
		const copy = sizer.current;
		if (room === null || copy === null) return;
		const fit = () => {
			const next = measure(room, copy, warned);
			setFitted(now => now.shown === next.shown && now.minWidth === next.minWidth ? now : next);
		};
		fit();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(fit);
		for (const element of [room, ...copy.children]) observer.observe(element);
		return () => observer.disconnect();
		// `content` says every reading in words, the warnings among them, so `warned` changes only with it.
	}, [anchor, sizer, content]);
	return fitted;
}
