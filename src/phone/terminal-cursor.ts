import { leftShowing } from "./terminal-place";
import { GLIDE_MS, type TappedLink } from "./terminal-select";

/** A terminal that is typed into directly (issue 949): its cursor, drawn and kept in view sideways as it moves, and what a tap on it means. */

/** What of an xterm this needs. */
interface CursorTerminal {
	readonly cols: number;
	readonly buffer: { readonly active: { readonly cursorX: number } };
}

/** xterm's setting for a cursor drawn without the keyboard, which the page's own field has. */
export const cursorLook = (direct: boolean): { cursorInactiveStyle?: "block" } => direct ? { cursorInactiveStyle: "block" } : {};

/** xterm draws no cursor until it had the keyboard once, which here it never has, or a program left its other screen, which this says. */
export function wakeCursor(terminal: { write(data: string): void }, direct: boolean): void {
	if (direct) terminal.write("\x1b[?1047l");
}

export interface CursorWatch {
	/** Something was typed: keep the cursor in view from here on. */
	on(): void;
	/** The person scrolled: leave the pane where it is. */
	off(): void;
	/** Scroll the pane sideways to the cursor's cell, if it is watched and may be moved. */
	show(): void;
}

export function createCursorWatch(parts: { terminal: CursorTerminal; scroller: HTMLElement; screen: () => Element; mayMove: () => boolean; hush: () => void }): CursorWatch {
	const { terminal, scroller } = parts;
	let watching = false;
	return {
		on: () => void (watching = true),
		off: () => void (watching = false),
		show() {
			if (!watching || !parts.mayMove()) return;
			const screen = parts.screen().getBoundingClientRect();
			const cell = screen.width / terminal.cols;
			const start = screen.left - scroller.getBoundingClientRect().left + scroller.scrollLeft + terminal.buffer.active.cursorX * cell;
			const left = leftShowing(scroller, start, start + cell);
			if (Math.abs(left - scroller.scrollLeft) < 1) return;
			parts.hush();
			scroller.scrollLeft = left;
		},
	};
}

/** The link under a finger this long after the last scroll: none while the pane may still glide. */
export const linkAfter = (find: () => TappedLink | null, sinceScroll: number): TappedLink | null => sinceScroll < GLIDE_MS ? null : find();

/** What a quick tap does this long after the last scroll: a tap that stops a glide is part of the scroll, so it is taken and does nothing. */
export function tapAfter(onTap: (() => void) | undefined, sinceScroll: number): (() => void) | null {
	if (onTap === undefined) return null;
	return sinceScroll >= GLIDE_MS ? onTap : () => {};
}
