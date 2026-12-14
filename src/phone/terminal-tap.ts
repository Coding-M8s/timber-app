import type { Terminal } from "@xterm/xterm";
import { watchWebLinks } from "../mainview/terminal-web-links";
import { type Point, type Sides, type TappedLink, linkNear, shownPart } from "./terminal-select";

/**
 * Which web link a finger is on in the phone's terminal (issue 812). xterm
 * finds links only under a mouse, and has no other way to ask for the ones
 * programs mark (OSC 8). So the point is shown to xterm as a mouse that comes
 * and goes at once, and xterm says what it was over. The events do not bubble:
 * xterm's selection, its text field, and its mouse reports never hear them.
 */
export interface LinkFinder {
	/** The link at a point of the page, or near it, or null. */
	at(point: Point): TappedLink | null;
}

export function createLinkFinder(terminal: Terminal, pane: HTMLElement, host: HTMLElement): LinkFinder {
	let over: TappedLink | null = null;
	watchWebLinks(terminal, {
		// The tap opens the link itself. The mouse events a browser makes of a tap must not open it again.
		activate: () => {},
		hover: (address, shown) => void (over = { address, shown }),
		leave: () => void (over = null),
	});
	const show = (screen: Element, type: string, point: Point) => screen.dispatchEvent(new MouseEvent(type, { clientX: point.x, clientY: point.y }));

	function exactly(screen: Element, box: Sides, point: Point): TappedLink | null {
		const row = (box.bottom - box.top) / terminal.rows;
		// xterm keeps its last answer for a row, and gives none again for the same cell: another row first makes it look afresh.
		show(screen, "mousemove", { x: point.x, y: point.y - row < box.top ? point.y + row : point.y - row });
		over = null;
		show(screen, "mousemove", point);
		const found = over;
		show(screen, "mouseleave", point);
		return found;
	}

	return {
		at(point) {
			const screen = host.querySelector(".xterm-screen");
			if (screen === null) return null;
			const box = screen.getBoundingClientRect();
			return linkNear(point, shownPart(box, pane.getBoundingClientRect()), at => exactly(screen, box, at));
		},
	};
}
