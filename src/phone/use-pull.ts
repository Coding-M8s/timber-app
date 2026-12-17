import { type RefObject, type TouchEvent, useRef, useState } from "react";
import { pullStart } from "./phone-format";

/** How far a pull from the top must go to read a list again. */
export const PULL_TO_REFRESH = 70;

/**
 * Pull down from the top of a scroller to read its list again. The scroller
 * keeps the browser's own pull (overscroll-behavior). Answers how far the
 * pull is and the touch handlers for the scroller.
 */
export function usePull(scroller: RefObject<HTMLElement | null>, onRefresh: () => void) {
	const start = useRef<number | null>(null);
	const [pull, setPull] = useState(0);
	const end = () => {
		if (start.current !== null && pull >= PULL_TO_REFRESH) onRefresh();
		start.current = null;
		setPull(0);
	};
	return {
		pull,
		/** Forget the pull under way: a press and hold took the touch, so the rest of it must not pull the list (issue 912). */
		cancel() {
			start.current = null;
			setPull(0);
		},
		touch: {
			onTouchStart(event: TouchEvent) {
				start.current = pullStart(scroller.current?.scrollTop, event.touches[0]?.clientY);
			},
			onTouchMove(event: TouchEvent) {
				if (start.current === null) return;
				setPull(Math.max(0, (event.touches[0]?.clientY ?? start.current) - start.current));
			},
			onTouchEnd: end,
			onTouchCancel: end,
		},
	};
}
