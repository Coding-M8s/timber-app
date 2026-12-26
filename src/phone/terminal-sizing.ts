import type { Terminal } from "@xterm/xterm";
import { type Place, scaledScroll } from "./terminal-place";
import { STANDARD_SIZE, type TextSizeChoice, fitSize, nextFit, stepDown } from "./text-size";

/**
 * Puts the Terminal screen's text size (issue 811) on xterm and keeps the pane's place through it. The decisions
 * are in text-size.ts and terminal-place.ts; this is the part that touches the page. Changing the text size never
 * changes the pseudo terminal's columns or rows: only the font xterm draws them in.
 */

/** How many times a fit measures again after setting a size: xterm rounds what it draws, so the maths alone can miss. */
const FIT_ROUNDS = 4;
/** The last resort, in steps of a tenth of a pixel, when the rounds left a column or two to scroll. */
const FIT_NUDGES = 12;

export interface SizingParts {
	terminal: Terminal;
	scroller: HTMLElement;
	host: HTMLElement;
	rowHeight(): number;
	place: { get(): Place; set(place: Place): void };
	/** Marks the scrolls we make as not the person's. */
	hush(): void;
	/** Puts the pane where its place belongs. */
	settle(): void;
	/** Told the size xterm shows after every change. */
	report(px: number): void;
}

/** Where the pane is scrolled sideways, and how wide the screen it scrolls over is. */
export interface Anchor {
	left: number;
	width: number;
}

export interface TextSizing {
	/** Shows `choice`: a size as it is, or the size that fits. The sideways place is kept from `from`, now unless given: a pinch counts every step from where it began, so small steps add up. */
	apply(choice: TextSizeChoice, from?: Anchor): void;
	/** The sideways place now. */
	anchor(): Anchor;
	/** Fits again after the columns or the pane's width changed, while the mode is fit. */
	refit(): void;
	/**
	 * A cell's width at exactly 12px, whatever size is shown, or null while xterm has drawn none. Sets the size away
	 * and to 12 so that xterm measures again with the font it has now, which a font that loaded late changes; the
	 * caller applies the choice after. It is all one task, so nothing is painted at 12px.
	 */
	standardCell(): number | null;
	/** Whether the pane still scrolls sideways. */
	overflows(): boolean;
	/** The width of xterm's screen now, and the size it is drawn at. */
	screenWidth(): number;
	size(): number;
}

export function createTextSizing(parts: SizingParts): TextSizing {
	const { terminal, scroller, host, rowHeight, place, hush, settle, report } = parts;
	// 0 once xterm has gone: the screen may ask for columns in the render that draws the terminal anew for a switch (issue 1192), and gets none.
	const screenWidth = () => host.querySelector(".xterm-screen")?.getBoundingClientRect().width ?? 0;
	const size = () => terminal.options.fontSize ?? 0;
	const padding = (side: "Left" | "Right") => Number.parseFloat(getComputedStyle(host)[`padding${side}`]) || 0;
	const overflows = () => scroller.scrollWidth > scroller.clientWidth;

	/** The biggest size, up to 24, at which every column shows: set, measured, and set again from the fresh measurement. */
	function fit() {
		const available = scroller.clientWidth - padding("Left") - padding("Right");
		// Nothing is drawn or there is no room yet: leave the size alone.
		if (fitSize({ available, screenWidth: screenWidth(), size: size() }) === null) return;
		for (let round = 0; round < FIT_ROUNDS; round += 1) {
			const next = nextFit({ available, screenWidth: screenWidth(), size: size(), overflows: overflows() });
			if (next === null) break;
			terminal.options.fontSize = next;
		}
		nudge();
	}

	function nudge() {
		for (let step = 0; step < FIT_NUDGES && overflows() && size() > 1; step += 1) terminal.options.fontSize = stepDown(size());
	}

	const anchor = (): Anchor => ({ left: scroller.scrollLeft, width: screenWidth() });

	function apply(choice: TextSizeChoice, from = anchor()) {
		// What the browser clamps or moves when the size changes is not the person's scroll.
		hush();
		const row = rowHeight();
		if (choice.kind === "size") terminal.options.fontSize = choice.px;
		else fit();
		const held = place.get();
		// A person who scrolled up keeps about the same rows on top; one who follows is put at the last lines by settle.
		if (!held.following) place.set({ following: false, top: scaledScroll(held.top, row, rowHeight()) });
		const left = scaledScroll(from.left, from.width, screenWidth());
		if (Math.abs(left - scroller.scrollLeft) >= 1) scroller.scrollLeft = left;
		settle();
		report(size());
	}

	function standardCell() {
		terminal.options.fontSize = STANDARD_SIZE + 0.01;
		terminal.options.fontSize = STANDARD_SIZE;
		const width = screenWidth();
		return width > 0 && terminal.cols > 0 ? width / terminal.cols : null;
	}

	return { apply, anchor, refit: () => apply({ kind: "fit" }), standardCell, overflows, screenWidth, size };
}
