import { type FocusEvent, type PointerEvent, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { type CardOffset, type CardRestBy, type HoverCardDelays, hoverCardTiming, placeHoverCard } from "../hover-card";
import { ROUNDING_PIXELS } from "../wheel-routing";

/**
 * The card beside a row of the side panel, as the commit graph's rows
 * (CommitCard.tsx, issue 1214) and the chops panel's (ChopCard.tsx, issue
 * 1451) have it: what the rows and the card do with the pointer and the
 * keyboard, and the popover it shows in. When it opens and where it goes is
 * in ../hover-card.ts.
 */

/** Marks a card, which is the next sibling of its row. */
const CARD = "[data-hover-card]";

/** What a list's rows and its one card share. */
export interface HoverCardParts {
	/** The row whose card shows, or null. */
	shown: string | null;
	/** Who asked for the card that shows. */
	by: CardRestBy;
	/** An id in the card that describes its row, such as its message. */
	describedBy: string;
	/** What a row does with the pointer and the keyboard. */
	row(key: string): {
		onPointerMove: (event: PointerEvent) => void;
		onPointerLeave: (event: PointerEvent) => void;
		onFocus: (event: FocusEvent<HTMLElement>) => void;
		onBlur: (event: FocusEvent<HTMLElement>) => void;
	};
	card: {
		onPointerEnter: () => void;
		onPointerLeave: () => void;
		onFocus: () => void;
		onBlur: (event: FocusEvent<HTMLElement>) => void;
	};
	/** Show a row's card after a rest, as for a row picked by the keys of a search box that keeps the keyboard. */
	rest(key: string): void;
	/** Show a row's card now. */
	open(key: string, by: CardRestBy): void;
	/** Close the card now, as a click on a commit's row does. */
	close(): void;
	/** Give a row or its control the keyboard without showing its card, as after a move. */
	focusQuietly(element: HTMLElement): void;
}

const cardOf = (target: EventTarget | null): Element | null => target instanceof Element ? target.closest(CARD) : null;

/** Whether a row that took the keyboard got it from the keys. From another row it is the arrow keys, which WebKit does not always call visible focus; a click closes what it asked for. */
function focusedByKeys(event: FocusEvent<HTMLElement>, rows: string): boolean {
	return (event.relatedTarget instanceof Element && event.relatedTarget.matches(rows)) || event.target.matches(":focus-visible");
}

/** Gives the keyboard back to the row of the card that has it. Answers whether a card had it. */
function leaveCard(): boolean {
	const card = cardOf(document.activeElement);
	if (card === null) return false;
	// The row is the card's neighbor. `preventScroll`, so closing for a scroll does not scroll back.
	(card.previousElementSibling as HTMLElement | null)?.focus({ preventScroll: true });
	return true;
}

/** Whether an Escape is for a search box with something in it: it clears the box, and the card goes with it. */
function clearsSearch(target: EventTarget | null): boolean {
	return target instanceof HTMLInputElement && target.type === "search" && target.value !== "";
}

/** Whether an Escape pressed there only closes the card, and is kept from the side panel. */
function onlyClosesCard(target: EventTarget | null): boolean {
	return target instanceof Element && target.closest(`#${CHOPS_PANEL_ID}`) !== null && !clearsSearch(target);
}

/**
 * While a card shows: Escape closes it, as do a resize of the window and the
 * window losing the focus. Escape is kept from the side panel, which would
 * hide with it, only when pressed in the panel, so a terminal or a dialog
 * still gets its Escape, and not from a search box it clears.
 */
function useCardClosing(open: boolean, close: () => void): void {
	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			if (onlyClosesCard(event.target)) {
				event.preventDefault();
				event.stopPropagation();
			}
			close();
		};
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("resize", close);
		window.addEventListener("blur", close);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("resize", close);
			window.removeEventListener("blur", close);
		};
	}, [open, close]);
}

/**
 * A list's one card: which row it is of, and what opens and closes it.
 * Off (`enabled`), there is none. `rows` matches its rows. It closes when
 * what is listed changes (`key`). `scrolled` is for the list's own scrolling.
 */
export function useHoverCard({ enabled = true, key, rows, delays }: { enabled?: boolean; key: string; rows: string; delays?: HoverCardDelays }): { parts: HoverCardParts | null; scrolled: () => void } {
	const [{ shown, by }, setShown] = useState<{ shown: string | null; by: CardRestBy }>({ shown: null, by: "pointer" });
	const [timing] = useState(() => hoverCardTiming((shown, by) => setShown({ shown, by }), delays));
	const [close] = useState(() => () => {
		leaveCard();
		timing.dismiss();
	});
	const describedBy = useId();
	// The row the pointer is on, and where it was last: rows that scroll or move under a resting pointer are not hovered.
	const hovered = useRef<string | null>(null);
	const pointer = useRef("");
	const quiet = useRef(false);
	const where = (event: PointerEvent) => `${event.clientX},${event.clientY}`;
	const listed = useRef(`${enabled}\n${key}`);
	useEffect(() => {
		// Compared, not closed in a cleanup: React's strict mode runs that right after the first draw, over the card of a row that took the keyboard then.
		if (listed.current === `${enabled}\n${key}`) return;
		listed.current = `${enabled}\n${key}`;
		close();
	}, [close, enabled, key]);
	useCardClosing(shown !== null, close);
	const scrolled = () => {
		// Another row may be under the pointer now, so its next move is a new rest.
		hovered.current = null;
		if (leaveCard()) timing.dismiss();
		else timing.scrolled();
	};
	if (!enabled) return { parts: null, scrolled };
	const parts: HoverCardParts = {
		shown,
		by,
		describedBy,
		row: key => ({
			onPointerMove: event => {
				const at = where(event);
				if (at === pointer.current) return;
				pointer.current = at;
				if (hovered.current === key) return;
				hovered.current = key;
				timing.rest(key, "pointer");
			},
			onPointerLeave: event => {
				hovered.current = null;
				// A real leave forgets the place, so the next move counts, wherever it is: the next row's comes at this same place.
				if (where(event) !== pointer.current) pointer.current = "";
				timing.leave("pointer");
			},
			onFocus: event => {
				// Between a row and its own buttons the keyboard stays on the row.
				if (!quiet.current && !event.currentTarget.contains(event.relatedTarget) && focusedByKeys(event, rows)) timing.rest(key, "keys");
			},
			onBlur: event => {
				if (cardOf(event.relatedTarget) === null && !event.currentTarget.contains(event.relatedTarget)) timing.leave("keys");
			},
		}),
		card: {
			onPointerEnter: () => timing.hold(),
			onPointerLeave: () => timing.leave("pointer"),
			onFocus: () => timing.focusCard(true),
			onBlur: event => {
				if (cardOf(event.relatedTarget) !== null) return;
				timing.focusCard(false);
				// Back on its row, the row's own focus keeps it.
				if (event.relatedTarget !== event.currentTarget.previousElementSibling) timing.leave();
			},
		},
		rest: key => timing.rest(key, "keys"),
		open: timing.open,
		close,
		focusQuietly: element => {
			quiet.current = true;
			element.focus();
			quiet.current = false;
		},
	};
	return { parts, scrolled };
}

/** Whether a box scrolls up and down, counted as the wheel's router does, so no wheel is left between the two. */
function boxScrolls(box: Element): boolean {
	const { overflowY } = getComputedStyle(box);
	return (overflowY === "auto" || overflowY === "scroll") && box.scrollHeight > box.clientHeight + ROUNDING_PIXELS;
}

/** The elements from `target` up to the card. */
function upToCard(card: HTMLElement, target: EventTarget | null): Element[] {
	const path: Element[] = [];
	for (let at = target instanceof Element ? target : null; at !== null && card.contains(at); at = at.parentElement) path.push(at);
	return path;
}

/**
 * Shows the card as a popover, so no panel clips it, beside the side panel,
 * and places it again when `content` changes, as that changes its height.
 */
export function useCardPopover(element: RefObject<HTMLElement | null>, content: unknown, offset?: CardOffset): void {
	useLayoutEffect(() => {
		const card = element.current!;
		card.showPopover?.();
		// A wheel over a part of the card with nothing to scroll must not scroll the rows under it, which would close it.
		const onWheel = (event: WheelEvent) => {
			if (!upToCard(card, event.target).some(boxScrolls)) event.preventDefault();
		};
		card.addEventListener("wheel", onWheel, { passive: false });
		return () => {
			card.removeEventListener("wheel", onWheel);
			card.hidePopover?.();
		};
	}, [element]);
	useLayoutEffect(() => {
		const card = element.current!;
		const row = card.previousElementSibling!.getBoundingClientRect();
		const panel = card.closest(`#${CHOPS_PANEL_ID}`)?.getBoundingClientRect() ?? row;
		const size = card.getBoundingClientRect();
		const at = placeHoverCard(row, panel, size, { width: window.innerWidth, height: window.innerHeight }, offset);
		card.style.left = `${at.left}px`;
		card.style.top = `${at.top}px`;
	}, [element, content, offset]);
}
