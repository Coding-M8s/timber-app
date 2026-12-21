import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { watchFingers } from "./fingers";
import type { CardPlace } from "./orchestration-reads";
import { SIDEWAYS_QUERY } from "./sideways";
import { type PlacedRow, rowAtTop, shiftOfRow } from "./use-hold-place";

/**
 * Holds the first card in view on the Orchestration board (issue 1093): through a turn, when the board stops
 * scrolling down and scrolls along instead or the other way around, through an update that adds or removes cards
 * before it, and from the time a worker is opened until Back. A card is found by its key, which holds its group too,
 * so the view does not run after a worker that moved to another group. At its start the board stays at its start.
 * As in use-keep-place.ts, only the person's own scrolls change what is held, and nothing moves under a finger.
 */

const isSideways = () => matchMedia(SIDEWAYS_QUERY).matches;

/** The board as it is drawn, along the way it scrolls: how far it is scrolled, where its view starts, and where each card is. */
export interface BoardNow {
	sideways: boolean;
	scrolled: number;
	/** Inside the board's padding, which keeps a card clear of the notch. */
	start: number;
	cards: readonly PlacedRow[];
}

function boardNow(box: HTMLElement): BoardNow {
	const sideways = isSideways();
	const from = sideways ? "left" as const : "top" as const;
	const to = sideways ? "right" as const : "bottom" as const;
	const cards = [...box.querySelectorAll<HTMLElement>("[data-card]")].map(card => {
		const at = card.getBoundingClientRect();
		return { key: card.dataset.card!, top: at[from], bottom: at[to] };
	});
	const padding = getComputedStyle(box).getPropertyValue(`padding-${from}`);
	return { sideways, scrolled: sideways ? box.scrollLeft : box.scrollTop, start: box.getBoundingClientRect()[from] + Number.parseFloat(padding), cards };
}

/** What to hold now: the first card in view, or null at the very start. */
export function cardPlace({ sideways, scrolled, start, cards }: BoardNow): CardPlace | null {
	const held = scrolled <= 1 ? null : rowAtTop(start, cards);
	return held?.kind === "row" ? { ...held, sideways } : null;
}

/** How far to scroll the board to bring the held card back. Turned since, it goes to the start of the view. Null when the card is gone. */
export function shiftOfCard({ sideways, scrolled, start, cards }: BoardNow, place: CardPlace | null): number | null {
	if (place === null) return -scrolled;
	if (!cards.some(card => card.key === place.key)) return null;
	return shiftOfRow({ key: place.key, offset: place.sideways === sideways ? place.offset : 0 }, start, cards);
}

/** `layout` changes whenever a card was added, moved, or removed. */
export function useCardPlace(scroller: RefObject<HTMLElement | null>, place: { current: CardPlace | null }, layout: string): void {
	/** Put the held card back now, or once no finger is on the board. */
	const settle = useRef(() => {});
	useEffect(() => {
		const box = scroller.current;
		if (box === null) return;
		// The browser's own anchoring would move the board too, and not alike everywhere.
		box.style.setProperty("overflow-anchor", "none");
		let quiet = 0;
		let owed = false;
		const put = () => {
			owed = false;
			// Our own scroll, and the browser's clamp after a turn, send their events a frame later: they are not the person's.
			quiet += 1;
			requestAnimationFrame(() => requestAnimationFrame(() => void (quiet -= 1)));
			// A card that left its group is no longer held: the board stays at the pixel it was.
			const now = boardNow(box);
			const shift = shiftOfCard(now, place.current);
			if (shift === null) place.current = cardPlace(now);
			else box.scrollBy({ [now.sideways ? "left" : "top"]: shift, behavior: "instant" });
		};
		const scrolled = () => {
			if (quiet === 0) place.current = cardPlace(boardNow(box));
		};
		const fingers = watchFingers(box, () => {
			if (owed) put();
		});
		settle.current = () => {
			if (fingers.down()) owed = true;
			else put();
		};
		const observer = new ResizeObserver(() => settle.current());
		observer.observe(box);
		box.addEventListener("scroll", scrolled, { passive: true });
		return () => {
			settle.current = () => {};
			observer.disconnect();
			fingers.stop();
			box.removeEventListener("scroll", scrolled);
		};
	}, [scroller, place]);

	// After an update, before paint. The first draw is put in place by the observer.
	useLayoutEffect(() => settle.current(), [layout]);
}
