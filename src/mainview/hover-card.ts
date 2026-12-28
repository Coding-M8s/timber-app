/**
 * When the card of a row in the side panel shows and where it goes: a
 * commit's in the commit graph (issue 1214) and a chop's in the chops panel
 * (issue 1451). After a short rest on a row, until the pointer and the
 * keyboard have left it and the card, and beside the side panel, inside the
 * window. No React, so it is tested without a window. The rows' and the
 * card's handlers are in ./components/HoverCard.ts.
 */

import { placeMenu } from "./worktree-menu-format";

/** How long the pointer or the keyboard rests on a row before its card shows, in milliseconds. */
export const CARD_OPEN_DELAY = 350;
/** How long the card stays after the pointer left, so it can cross to it. */
export const CARD_CLOSE_DELAY = 200;

/** How long each step takes, in milliseconds. */
export interface HoverCardDelays {
	/** The pointer's rest on a row before its card shows. */
	pointer: number;
	/** The keyboard's rest on a row. */
	keys: number;
	/** The rest while a card shows, or just after one closed, when shorter: the next card follows quickly. */
	next: number;
	/** How long the card stays after it was left. */
	close: number;
}

/** The commit graph's: every card takes the same rest. */
export const COMMIT_CARD_DELAYS: HoverCardDelays = { pointer: CARD_OPEN_DELAY, keys: CARD_OPEN_DELAY, next: CARD_OPEN_DELAY, close: CARD_CLOSE_DELAY };
/** The chops panel's, as its approved mock. */
export const CHOP_CARD_DELAYS: HoverCardDelays = { pointer: CARD_OPEN_DELAY, keys: 120, next: 90, close: 220 };
/** How long after a card closed the next one still follows quickly. */
const JUST_CLOSED = 400;

/** What brought a row to rest, and so what a card or a rest belongs to. */
export type CardRestBy = "pointer" | "keys";

export interface HoverCardTiming {
	/** The pointer moved to a row, or the keyboard did. Its card shows after a rest. */
	rest(row: string, by: CardRestBy): void;
	/** Show a row's card now, as a click on it or Space does. */
	open(row: string, by: CardRestBy): void;
	/**
	 * The pointer or the keyboard (`by`) left the row or the card, which drops
	 * only what it asked for, so the pointer never closes the keyboard's card.
	 * Without `by`, as when the keyboard leaves the card, either goes.
	 */
	leave(by?: CardRestBy): void;
	/** The pointer is on the card. */
	hold(): void;
	/** The keyboard went into the card, or came out of it. While in it, nothing else moves or closes the card. */
	focusCard(inside: boolean): void;
	/** The rows scrolled: the card goes, and so does one the pointer asked for. One the keyboard asked for still comes, as moving to a row scrolls it into view. */
	scrolled(): void;
	/** Close now, and show none that was asked for. */
	dismiss(): void;
}

/** The card's timers. `show` is told which row's card to show, and who asked for it, or null. */
export function hoverCardTiming(show: (row: string | null, by: CardRestBy) => void, delays: HoverCardDelays = COMMIT_CARD_DELAYS): HoverCardTiming {
	let shown: string | null = null;
	/** Who asked for the card shown. The keyboard keeps it once it has asked. */
	let owner: CardRestBy = "pointer";
	let held = false;
	let opening: { timer: ReturnType<typeof setTimeout>; by: CardRestBy } | null = null;
	let closing: ReturnType<typeof setTimeout> | null = null;
	/** Since when no card shows, or null before the first one closed. */
	let closedAt: number | null = null;
	const keepClosed = () => {
		if (opening !== null) clearTimeout(opening.timer);
		opening = null;
	};
	const keepOpen = () => {
		if (closing !== null) clearTimeout(closing);
		closing = null;
	};
	const change = (row: string | null) => {
		keepOpen();
		if (row === shown) return;
		if (row === null) closedAt = performance.now();
		shown = row;
		show(row, owner);
	};
	const restFor = (by: CardRestBy) => {
		const quick = shown !== null || (closedAt !== null && performance.now() - closedAt < JUST_CLOSED);
		return quick ? Math.min(delays[by], delays.next) : delays[by];
	};
	const dismiss = () => {
		keepClosed();
		held = false;
		change(null);
	};
	return {
		rest(row, by) {
			if (held) return;
			keepOpen();
			keepClosed();
			if (row === shown) {
				if (by === "keys") owner = by;
				return;
			}
			opening = { by, timer: setTimeout(() => {
				opening = null;
				owner = by;
				change(row);
			}, restFor(by)) };
		},
		open(row, by) {
			keepClosed();
			owner = by;
			change(row);
		},
		leave(by) {
			if (by === undefined || opening?.by === by) keepClosed();
			if (held || shown === null || (by !== undefined && by !== owner)) return;
			// The keyboard gave it up: from here the pointer's leave closes it.
			owner = "pointer";
			keepOpen();
			closing = setTimeout(() => change(null), delays.close);
		},
		hold() {
			keepClosed();
			keepOpen();
		},
		focusCard(inside) {
			held = inside;
			if (!inside) return;
			keepClosed();
			keepOpen();
		},
		scrolled() {
			if (opening?.by === "pointer") keepClosed();
			change(null);
		},
		dismiss,
	};
}

/** The space between a row, or by default the side panel, and the card. */
const CARD_GAP = 4;

/** Where a card sits beside the panel: the space between them, and how far its top is above its row's. */
export interface CardOffset {
	gap: number;
	lift: number;
}

/** The commit graph's card sits level with its row. */
const COMMIT_CARD_OFFSET: CardOffset = { gap: CARD_GAP, lift: 0 };
/** The chops panel's, as its approved mock. */
export const CHOP_CARD_OFFSET: CardOffset = { gap: 6, lift: 8 };

interface Size {
	width: number;
	height: number;
}

/**
 * Where the card goes: beside the side panel, on the window's roomier side,
 * level with its row. With no room on either side, as in a narrow window, it
 * goes under the row, or over it. Always inside the window.
 */
export function placeHoverCard(row: { top: number; bottom: number }, panel: { left: number; right: number }, card: Size, window: Size, offset: CardOffset = COMMIT_CARD_OFFSET): { left: number; top: number } {
	const before = panel.left;
	const after = window.width - panel.right;
	if (Math.max(before, after) >= card.width + offset.gap) {
		const left = before >= after ? panel.left - offset.gap - card.width : panel.right + offset.gap;
		return placeMenu({ left, top: row.top - offset.lift }, card, window);
	}
	const under = row.bottom + CARD_GAP;
	const top = under + card.height <= window.height ? under : row.top - CARD_GAP - card.height;
	return placeMenu({ left: panel.left, top }, card, window);
}
