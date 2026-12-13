import { type Cell, type Geometry, type Point, before, handlePoint, pointInBox } from "./terminal-select";

/**
 * The two handles of a selection in the phone's terminal (issue 810): real
 * elements inside the terminal's host and outside xterm, each a 44px hit
 * area with a small knob. `data-handle` says which end of the text the
 * handle is on now, "start" or "end", whichever way they were dragged.
 */

/** The side of a handle's hit area, in pixels. */
export const HANDLE_SIZE = 44;
/** How far the hit area reaches up over the row's bottom, so the knob sits just under the text. */
const REACH = 6;

export interface Handles {
	/** Put the handles at the two ends, or hide the one whose row is out of view. */
	show(ends: readonly [Cell, Cell], geometry: Geometry, screen: Point): void;
	/**
	 * The handle under a point of the page, if one is shown. Found by where it is, not by the touch's target: a touch
	 * near xterm's own hidden text field, which follows the cursor, is aimed at the field, not at what lies over it.
	 */
	at(point: Point): 0 | 1 | null;
	/** The page's pixel row of the bottom of each handle shown. */
	lowest(): number[];
	/** Hide both, as when nothing is selected. */
	hide(): void;
	remove(): void;
}

export function createHandles(host: HTMLElement): Handles {
	const make = (): HTMLElement => {
		const element = document.createElement("div");
		element.className = "select-handle";
		element.setAttribute("aria-hidden", "true");
		element.hidden = true;
		const knob = document.createElement("span");
		knob.className = "select-knob";
		element.append(knob);
		host.append(element);
		return element;
	};
	const made = [make(), make()] as const;

	return {
		show(ends, geometry, screen) {
			const crossed = before(ends[1], ends[0]);
			ends.forEach((cell, index) => {
				const which = (index === 0) !== crossed ? "start" : "end";
				const point = handlePoint(cell, which, geometry);
				const element = made[index]!;
				element.hidden = point === null;
				element.dataset.handle = which;
				if (point === null) return;
				element.style.left = `${screen.x + point.x - HANDLE_SIZE / 2}px`;
				element.style.top = `${screen.y + point.y - REACH}px`;
			});
		},
		at(point) {
			const found = made.findIndex(element => !element.hidden && pointInBox(point, element.getBoundingClientRect()));
			return found === 0 || found === 1 ? found : null;
		},
		lowest: () => made.filter(element => !element.hidden).map(element => element.getBoundingClientRect().bottom),
		hide() {
			for (const element of made) element.hidden = true;
		},
		remove() {
			for (const element of made) element.remove();
		},
	};
}
