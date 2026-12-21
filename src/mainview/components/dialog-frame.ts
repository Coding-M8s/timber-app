/**
 * Where a dialog sits and how big it is once a person has moved or resized
 * it (issue 837), as plain numbers and rules with no window. A dialog nobody
 * touched has no frame: the stylesheet centers it at its own size.
 */
import type { Frame } from "../../shared/dialog-frames";

/** A box on the page, as `getBoundingClientRect()` gives it. */
export interface Rect {
	left: number;
	top: number;
	right: number;
	bottom: number;
	width: number;
	height: number;
}

/** The app window's size. */
export interface Size {
	width: number;
	height: number;
}

/** An edge or a corner to drag, by compass point. */
export type Edge = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

/**
 * How far outside the box a press still takes the edge, and how far inside.
 * Inside is small, so a scroll bar and the buttons at the edge still work.
 */
const OUTSIDE = 6;
const INSIDE = 2;
/** How far from a corner, along a side, still takes the corner. */
const CORNER = 14;
/** How much of the window stays under the point a dialog is moved by, so that point can always be taken again. */
const GRIP_ROOM = 20;
/** How far past the window an edge at its side can be by rounding, which is not hanging out of it. */
const ROUNDING = 1;
/** What a dialog at its own height leaves of the window's, as `.dialog`'s `max-height` in Dialogs.css does. */
const HEIGHT_MARGIN = 48;

type Side = "low" | "high";

function clamp(value: number, least: number, most: number): number {
	return Math.min(Math.max(value, least), most);
}

/** Which side of `low..high` the point is on the edge of, or null. */
function bandAt(point: number, low: number, high: number): Side | null {
	if (point >= low - OUTSIDE && point <= low + INSIDE) return "low";
	if (point >= high - INSIDE && point <= high + OUTSIDE) return "high";
	return null;
}

/** Which end of `low..high` the point is within a corner's reach of, or null. */
function cornerAt(point: number, low: number, high: number): Side | null {
	if (point <= low + CORNER) return "low";
	return point >= high - CORNER ? "high" : null;
}

/** Whether the point is along `low..high`, the box's side with the edge's outside band added. */
function along(point: number, low: number, high: number): boolean {
	return point >= low - OUTSIDE && point <= high + OUTSIDE;
}

/** Which edge or corner of the box a press at this point takes, or null. */
export function edgeAt(x: number, y: number, box: Rect): Edge | null {
	const column = along(y, box.top, box.bottom) ? bandAt(x, box.left, box.right) : null;
	const row = along(x, box.left, box.right) ? bandAt(y, box.top, box.bottom) : null;
	if (column === null && row === null) return null;
	const horizontal = column ?? cornerAt(x, box.left, box.right);
	const vertical = row ?? cornerAt(y, box.top, box.bottom);
	const north = vertical === null ? "" : vertical === "low" ? "n" : "s";
	const west = horizontal === null ? "" : horizontal === "low" ? "w" : "e";
	return `${north}${west}` as Edge;
}

/** How far a drag has gone since the press. */
export interface Delta {
	dx: number;
	dy: number;
}

/** What a resize keeps to: the window and the dialog's least size. */
export interface Bounds {
	view: Size;
	least: Size;
}

/**
 * The frame after the box is dragged by its title area, taken `grip` below
 * the box's top. The box stays inside the window sideways, its top never
 * goes above the window, and the point it was taken by stays in the window,
 * so wherever a dialog has its title area it can be taken there again.
 */
export function movedFrame(frame: Frame, box: Rect, delta: Delta, view: Size, grip: number): Frame {
	return {
		...frame,
		left: clamp(box.left + delta.dx, 0, Math.max(0, view.width - box.width)),
		top: clamp(box.top + delta.dy, 0, Math.max(0, Math.floor(view.height - grip - GRIP_ROOM))),
	};
}

/**
 * One axis of a resize: the edge on `side` moves by `delta`, the other stays
 * put, and the size stays between `least` and `limit`, inside `0..limit`.
 * While the high edge hangs past the limit the low one only moves away from
 * it, so what is at the top, as the title, never follows it out.
 */
function resizedSpan(low: number, high: number, delta: number, side: Side | null, bounds: { least: number; limit: number }): [number, number] {
	if (side === "low") return [clamp(low + delta, Math.max(0, high - bounds.limit), high > bounds.limit + ROUNDING ? low : high - bounds.least), high];
	if (side === "high") return [low, clamp(high + delta, low + bounds.least, Math.min(Math.max(bounds.limit, high), low + bounds.limit))];
	return [low, high];
}

/** The sides an edge takes on each axis. */
function sidesOf(edge: Edge): { x: Side | null; y: Side | null } {
	const x = edge.includes("w") ? "low" : edge.includes("e") ? "high" : null;
	const y = edge.includes("n") ? "low" : edge.includes("s") ? "high" : null;
	return { x, y };
}

/**
 * The frame after an edge or corner is dragged: the opposite edge stays put,
 * the size stays between `least` and the window's, and a side nobody dragged
 * keeps what it had.
 */
export function resizedFrame(frame: Frame, box: Rect, edge: Edge, delta: Delta, { view, least }: Bounds): Frame {
	const sides = sidesOf(edge);
	const [left, right] = resizedSpan(box.left, box.right, delta.dx, sides.x, { least: least.width, limit: view.width });
	const [top, bottom] = resizedSpan(box.top, box.bottom, delta.dy, sides.y, { least: least.height, limit: view.height });
	return {
		left,
		top,
		width: sides.x === null ? frame.width : right - left,
		height: sides.y === null ? frame.height : bottom - top,
	};
}

/**
 * The least size a dialog can be shrunk to: what its stylesheet declares,
 * but never more than the size it opened at, nor than the window.
 */
export function leastSize(declared: Size, opened: Size, view: Size): Size {
	return {
		width: Math.min(declared.width, opened.width, view.width),
		height: Math.min(declared.height, opened.height, view.height),
	};
}

/** The most height a dialog takes by itself, when nobody set one by hand. */
function ownHeight(view: Size): number {
	return view.height - HEIGHT_MARGIN;
}

/**
 * The frame after the window's size changes: a size set by hand is cut to the
 * window, and back up to the least size once there is room again, then the
 * whole box is pulled back inside.
 */
export function keptInside(frame: Frame, box: Rect, view: Size, least: Size): Frame {
	const width = frame.width === null ? null : clamp(frame.width, least.width, view.width);
	const height = frame.height === null ? null : clamp(frame.height, least.height, view.height);
	return {
		left: clamp(frame.left, 0, Math.max(0, view.width - (width ?? box.width))),
		top: clamp(frame.top, 0, Math.max(0, view.height - (height ?? Math.min(box.height, ownHeight(view))))),
		width,
		height,
	};
}

/** How far a press on the title may move the dialog and still be a click. */
const CLICK_SLACK = 3;

/** Whether a press that ended was a click on the title area: not on an edge, and the dialog is where it was, or nearly. */
export function clickedTitle(edge: Edge | null, before: Rect, after: Frame): boolean {
	return edge === null && Math.abs(after.left - before.left) <= CLICK_SLACK && Math.abs(after.top - before.top) <= CLICK_SLACK;
}

/** A size to remember: the one it has now, or while the window cuts it and the drag left that side alone, the one it was given. */
function sizeToKeep(shown: number | null, given: number | null, limit: number, side: Side | null): number | null {
	return side === null && given !== null && given > limit ? given : shown;
}

/**
 * What to remember of a dialog that was let go of at `left` (issue 838).
 * `given` is the frame it was last given, by its opening or by a drag, or
 * null: moving a dialog the window is too small for does not make the cut
 * size its own.
 */
export function frameToKeep(left: Frame, given: Frame | null, edge: Edge | null, view: Size): Frame {
	if (given === null) return left;
	const sides = edge === null ? { x: null, y: null } : sidesOf(edge);
	return { ...left, width: sizeToKeep(left.width, given.width, view.width, sides.x), height: sizeToKeep(left.height, given.height, view.height, sides.y) };
}

/**
 * The tallest a dialog that was only moved may grow with its content: to the
 * window's bottom when its own is inside, so more content scrolls under the
 * footer, and never past what a dialog takes by itself. One whose lower part
 * a person left hanging grows no more.
 */
export function tallest(top: number, bottom: number, view: Size, least: number): number {
	return Math.min(ownHeight(view), bottom <= view.height + ROUNDING ? Math.max(least, view.height - top) : bottom - top);
}

/** The inline style a placed dialog has, and what clears it. */
const CLEARED = { left: "", top: "", right: "", bottom: "", margin: "", width: "", height: "", maxWidth: "", maxHeight: "" };
type Inline = typeof CLEARED;

/** What `placeFrame` writes to: an element's style and dataset. */
export interface Placed {
	style: Inline;
	dataset: DOMStringMap;
}

const px = (value: number): string => `${Math.round(value)}px`;
const sizeOf = (value: number | null): string => (value === null ? "" : px(value));

/** The pixels of an inline size, or null when the stylesheet decides it. */
function inlinePixels(value: string): number | null {
	return value.endsWith("px") ? Number.parseFloat(value) : null;
}

/** The frame a dialog has now: where its box is, and the size set on it by hand, if any. It is what is remembered of a dialog (issue 838). */
export function readFrame(element: Pick<HTMLElement, "style" | "getBoundingClientRect">): Frame {
	const box = element.getBoundingClientRect();
	return { left: box.left, top: box.top, width: inlinePixels(element.style.width), height: inlinePixels(element.style.height) };
}

/** The inline style that puts a dialog at a frame: free of the stylesheet's centering, inside the window. */
function styleOf(frame: Frame, view: Size, most: number): Inline {
	return {
		left: px(frame.left),
		top: px(frame.top),
		right: "auto",
		bottom: "auto",
		margin: "0",
		width: sizeOf(frame.width),
		height: sizeOf(frame.height),
		maxWidth: px(view.width),
		maxHeight: `${Math.ceil(frame.height === null ? most : view.height)}px`,
	};
}

/**
 * Put a dialog at a frame, or with null back where its stylesheet puts it:
 * centered at its own size. `data-sized` marks a height set by hand, which
 * the stylesheet answers by letting the dialog's body use it. `most` is how
 * tall it may grow while nobody has set its height.
 */
export function placeFrame(element: Placed, frame: Frame | null, view: Size, most: number = ownHeight(view)): void {
	Object.assign(element.style, frame === null ? CLEARED : styleOf(frame, view, most));
	if (frame?.height == null) delete element.dataset.sized;
	else element.dataset.sized = "";
}
