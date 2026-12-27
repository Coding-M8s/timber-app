import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { ANSWER_NEW_MILLISECONDS } from "../../../shared/answer-question";

/** Where something is on the page, and since when it has been there. */
export interface Spot {
	place: string;
	since: number;
}

/** The same spot while the box has not moved or changed its size, by a whole pixel. */
export function spotted(before: Spot | null, box: Pick<DOMRect, "x" | "y" | "width" | "height">, now: number): Spot {
	const place = [box.x, box.y, box.width, box.height].map(Math.round).join(" ");
	return before?.place === place ? before : { place, since: now };
}

/** Whether it has been there as long as a new question takes no press. */
export const heldStill = (spot: Spot | null, now: number) => spot !== null && now - spot.since >= ANSWER_NEW_MILLISECONDS;

/** How often a card looks where its buttons are. */
const LOOK_MILLISECONDS = 100;

/**
 * Whether the element has kept its place long enough to take a press, asked
 * at the press. Several cards show buttons at once, and a card that was
 * answered leaves its group, so another card's buttons can slide under the
 * pointer: a second click, or one already on its way, must not answer that
 * one. Whatever moves a card counts, a scroll too.
 */
export function useStill(element: RefObject<HTMLElement | null>, showing: boolean): () => boolean {
	const spot = useRef<Spot | null>(null);
	const look = useCallback(() => {
		const box = element.current?.getBoundingClientRect();
		spot.current = box === undefined ? null : spotted(spot.current, box, performance.now());
	}, [element]);
	useEffect(() => {
		if (!showing) return;
		look();
		const timer = setInterval(look, LOOK_MILLISECONDS);
		return () => {
			clearInterval(timer);
			spot.current = null;
		};
	}, [showing, look]);
	return useCallback(() => {
		look();
		return heldStill(spot.current, performance.now());
	}, [look]);
}

/** A press of one of the element's controls, which sends its words only once the element has kept its place. */
export function useStillPress(element: RefObject<HTMLElement | null>, send: (text: string) => unknown): (text: string) => void {
	const still = useStill(element, true);
	return text => {
		if (still()) void send(text);
	};
}

/**
 * A card part's presses that are answered: one at a time, only once the
 * part's controls have kept their place (see `useStill`), with why the last
 * one was refused.
 */
export function useCardPress() {
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const controls = useRef<HTMLDivElement>(null);
	const still = useStill(controls, true);
	const press = async (send: () => Promise<{ outcome: "done" } | { outcome: "refused"; message: string }>) => {
		if (busy || !still()) return;
		setBusy(true);
		setFailure(null);
		const answer = await send();
		setBusy(false);
		if (answer.outcome === "refused") setFailure(answer.message);
	};
	return { busy, failure, controls, press };
}
