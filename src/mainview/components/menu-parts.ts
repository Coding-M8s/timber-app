import { type RefObject, useEffect } from "react";
import { sessionMenuMoved } from "./terminal-panel-parts";

/** What the menus share: which entry has the keyboard, and how one that stays where it opened closes by itself. */

/** Closes an open menu or list on a press outside it and its button. */
export function useCloseOnPressAway(open: boolean, menu: RefObject<HTMLDivElement | null>, button: RefObject<HTMLButtonElement | null>, setOpen: (open: boolean) => void) {
	useEffect(() => {
		if (!open) return;
		const away = (event: PointerEvent) => {
			const target = event.target as Node | null;
			if (target && !menu.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
		};
		document.addEventListener("pointerdown", away);
		return () => document.removeEventListener("pointerdown", away);
	}, [open]);
}

/** The "+" menu closes on a press outside it and "+", and when nothing can start. The title bar's working agents menu closes the same way. */
export function useSessionMenuClosing(open: boolean, disabled: boolean, menu: RefObject<HTMLDivElement | null>, button: RefObject<HTMLButtonElement | null>, setOpen: (open: boolean) => void) {
	useCloseOnPressAway(open, menu, button, setOpen);
	useEffect(() => {
		if (disabled) setOpen(false);
	}, [disabled]);
}

/**
 * The "+" menu stays where it opened, so it closes when "+" moves: something
 * that holds "+" scrolls, such as the chips, or the window changes size.
 * Another scroll, such as a terminal's output or the menu's own list, leaves it open.
 */
export function useClosesWhenMoved(open: boolean, button: RefObject<HTMLButtonElement | null>, setOpen: (open: boolean) => void) {
	useEffect(() => {
		if (!open) return;
		const moved = (event: Event) => {
			if (sessionMenuMoved(event.type, event.target instanceof Node ? event.target : null, button.current)) setOpen(false);
		};
		document.addEventListener("scroll", moved, true);
		window.addEventListener("resize", moved);
		return () => {
			document.removeEventListener("scroll", moved, true);
			window.removeEventListener("resize", moved);
		};
	}, [open]);
}

/** The position of the focused entry among the `entries` of the "+" menu, or the first when none has the keyboard. */
export function focusedItem(entries: number, itemId: (index: number) => string): number {
	const ids = Array.from({ length: entries }, (_, index) => itemId(index));
	return Math.max(0, ids.indexOf(document.activeElement?.id ?? ""));
}
