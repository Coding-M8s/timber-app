/**
 * When the commit graph's card shows and where it goes (issue 1214): after a
 * short rest on a row, until the pointer and the keyboard have left it and
 * the card, and beside the side panel, inside the window. No React, so it is
 * tested without a window.
 */

import { placeMenu } from "./worktree-menu-format";

/** How long the pointer or the keyboard rests on a row before its card shows, in milliseconds. */
export const CARD_OPEN_DELAY = 350;
/** How long the card stays after the pointer left, so it can cross to it. */
export const CARD_CLOSE_DELAY = 200;

/** What brought a row to rest, and so what a card or a rest belongs to. */
export type CardRestBy = "pointer" | "keys";

export interface CommitCardTiming {
	/** The pointer moved to a row, or the keyboard did. Its card shows after `CARD_OPEN_DELAY`. */
	rest(hash: string, by: CardRestBy): void;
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

/** The card's timers. `show` is told which commit's card to show, or null. */
export function commitCardTiming(show: (hash: string | null) => void): CommitCardTiming {
	let shown: string | null = null;
	/** Who asked for the card shown. The keyboard keeps it once it has asked. */
	let owner: CardRestBy = "pointer";
	let held = false;
	let opening: { timer: ReturnType<typeof setTimeout>; by: CardRestBy } | null = null;
	let closing: ReturnType<typeof setTimeout> | null = null;
	const keepClosed = () => {
		if (opening !== null) clearTimeout(opening.timer);
		opening = null;
	};
	const keepOpen = () => {
		if (closing !== null) clearTimeout(closing);
		closing = null;
	};
	const change = (hash: string | null) => {
		keepOpen();
		if (hash === shown) return;
		shown = hash;
		show(hash);
	};
	const dismiss = () => {
		keepClosed();
		held = false;
		change(null);
	};
	return {
		rest(hash, by) {
			if (held) return;
			keepOpen();
			keepClosed();
			if (hash === shown) {
				if (by === "keys") owner = by;
				return;
			}
			opening = { by, timer: setTimeout(() => {
				opening = null;
				owner = by;
				change(hash);
			}, CARD_OPEN_DELAY) };
		},
		leave(by) {
			if (by === undefined || opening?.by === by) keepClosed();
			if (held || shown === null || (by !== undefined && by !== owner)) return;
			// The keyboard gave it up: from here the pointer's leave closes it.
			owner = "pointer";
			keepOpen();
			closing = setTimeout(() => change(null), CARD_CLOSE_DELAY);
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

/** The space between the side panel, or the row, and the card. */
const CARD_GAP = 4;

interface Size {
	width: number;
	height: number;
}

/**
 * Where the card goes: beside the side panel, on the window's roomier side,
 * level with its row. With no room on either side, as in a narrow window, it
 * goes under the row, or over it. Always inside the window.
 */
export function placeCommitCard(row: { top: number; bottom: number }, panel: { left: number; right: number }, card: Size, window: Size): { left: number; top: number } {
	const before = panel.left;
	const after = window.width - panel.right;
	if (Math.max(before, after) >= card.width + CARD_GAP) {
		const left = before >= after ? panel.left - CARD_GAP - card.width : panel.right + CARD_GAP;
		return placeMenu({ left, top: row.top }, card, window);
	}
	const under = row.bottom + CARD_GAP;
	const top = under + card.height <= window.height ? under : row.top - CARD_GAP - card.height;
	return placeMenu({ left: panel.left, top }, card, window);
}
