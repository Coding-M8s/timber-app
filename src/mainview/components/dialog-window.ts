import type { PointerEvent } from "react";
import { type Frame, sameFrame } from "../../shared/dialog-frames";
import { clickedTitle, type Delta, type Edge, edgeAt, frameToKeep, keptInside, leastSize, movedFrame, placeFrame, readFrame, type Rect, resizedFrame, type Size, tallest } from "./dialog-frame";

/**
 * Moving and resizing a dialog with the pointer (issue 837). The dialog
 * hands its pointer events to these functions, through `useDialogDismiss`,
 * and they write the dialog's place and size straight on its element, so a
 * drag never draws the dialog's React tree again. The rules are in
 * dialog-frame.ts. Where a dialog is left is remembered by its kind (issue
 * 838): a drag that ends is handed to the dialog's `FrameMemory`, and the
 * next opening starts from what that has.
 */

/** What remembers one kind of dialog's frame between openings and runs. */
export interface FrameMemory {
	/** Whether dialogs are remembered at all, as Settings says. Off, nothing opens anywhere but at its default, and a double-click resets nothing. */
	on(): boolean;
	/** The frame to open at, or null for the default. */
	remembered(): Frame | null;
	/** Remember where the dialog was left, or null once it is back at its default. */
	keep(frame: Frame | null): void;
}

/** A press that began a move or a resize, until the pointer is let go. */
interface Drag {
	pointer: number;
	/** The edge or corner taken, or null for a move by the title. */
	edge: Edge | null;
	x: number;
	y: number;
	/** Where the dialog was, and its frame, when the press began. */
	box: Rect;
	frame: Frame;
}

const drags = new WeakMap<HTMLDialogElement, Drag>();
/** The size each dialog first had, before it was touched. */
const opened = new WeakMap<HTMLDialogElement, Size>();
/** The dialogs that have been placed, so a smaller window can keep each inside it. */
const placed = new Set<HTMLDialogElement>();
/** What remembers each dialog's frame. */
const memories = new WeakMap<HTMLDialogElement, FrameMemory>();
/** The dialogs opened at a remembered frame and not touched since, each with that frame and what follows its content. */
const restored = new Map<HTMLDialogElement, { frame: Frame; content: ResizeObserver }>();
/** The frame each dialog was last given, by its opening or by a drag, whatever a small window has made of it since. */
const given = new WeakMap<HTMLDialogElement, Frame>();
/** The dialogs whose last press was a click on their title area. */
const clicked = new WeakSet<HTMLDialogElement>();

/** What a press moves a dialog by: its header, its title, a Settings section's head. */
const TITLE_AREA = ".dialog-head, .dialog-title, .settings-section-head";
/** What stays a control to press, in a title area. */
const CONTROLS = "button, a, input, select, textarea, label, summary";

/** The app window's size. */
function windowSize(): Size {
	return { width: window.innerWidth, height: window.innerHeight };
}

/** Whether the event is about this dialog itself, not about one shown over it, whose events reach this one through React. */
function aboutItself(event: PointerEvent<HTMLDialogElement>): boolean {
	return (event.target as Element).closest("dialog") === event.currentTarget;
}

/** Whether a press on `target` is on its dialog's title area, and not on a control in it. */
export function onTitle(target: Element): boolean {
	return target.closest(TITLE_AREA) !== null && target.closest(CONTROLS) === null;
}

/** Pickers, such as the command palette and Quick open, are not windows and keep their place. */
function fixed(element: HTMLDialogElement): boolean {
	return element.classList.contains("palette");
}

/** The least size of a dialog now: its stylesheet's `--least-width` and `--least-height`, within what it opened at and the window. */
function leastOf(element: HTMLDialogElement, view: Size): Size {
	const style = getComputedStyle(element);
	const declared = { width: Number.parseFloat(style.getPropertyValue("--least-width")) || 0, height: Number.parseFloat(style.getPropertyValue("--least-height")) || 0 };
	return leastSize(declared, opened.get(element) ?? view, view);
}

/** Show the dialog at a frame, growing no taller than `most` by itself, and have a changed window keep it inside. */
function show(element: HTMLDialogElement, frame: Frame, most: number): void {
	placeFrame(element, frame, windowSize(), most);
	// Dialogs that closed since are let go of.
	for (const other of placed) if (!other.isConnected) placed.delete(other);
	placed.add(element);
	window.addEventListener("resize", onWindowResize);
}

/**
 * Once a dialog is where it was put, cap how far it grows, so more content
 * scrolls under its footer. Not one that a press left where it was, nor one
 * with a height set by hand, which does not grow.
 */
function settle(element: HTMLDialogElement): void {
	if (!placed.has(element) || element.dataset.sized !== undefined) return;
	const view = windowSize();
	const box = element.getBoundingClientRect();
	element.style.maxHeight = `${Math.ceil(tallest(box.top, box.bottom, view, leastOf(element, view).height))}px`;
}

/** Whether the pointer is over a dialog that is a window: on the dialog itself and not on one shown over it. */
function pressable(event: PointerEvent<HTMLDialogElement>): boolean {
	return !fixed(event.currentTarget) && aboutItself(event);
}

/**
 * A press on the dialog begins a move, on its title area, or a resize, on an
 * edge or corner. Answers whether it did, so the press is not also a click
 * on the backdrop.
 */
export function pressDialog(event: PointerEvent<HTMLDialogElement>): boolean {
	clicked.delete(event.currentTarget);
	const grab = event.button === 0 && pressable(event) ? grabbed(event) : null;
	if (grab === null) return false;
	begin(event, grab.edge);
	return true;
}

/** What a press takes: an edge or corner, or null in the edge for the title area; null when it takes nothing. */
function grabbed(event: PointerEvent<HTMLDialogElement>): { edge: Edge | null } | null {
	const edge = edgeAt(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
	return edge !== null || onTitle(event.target as Element) ? { edge } : null;
}

/** Start the drag: the dialog keeps the pointer until it is let go, and the press selects nothing. */
function begin(event: PointerEvent<HTMLDialogElement>, edge: Edge | null): void {
	const element = event.currentTarget;
	letGo(element);
	element.setPointerCapture(event.pointerId);
	event.preventDefault();
	const box = element.getBoundingClientRect();
	if (!opened.has(element)) opened.set(element, box);
	drags.set(element, { pointer: event.pointerId, edge, x: event.clientX, y: event.clientY, box, frame: readFrame(element) });
	if (edge !== null) element.dataset.edge = edge;
}

/** A pointer move: the drag goes on, or without one the cursor takes the shape of the edge under it. */
export function moveOnDialog(event: PointerEvent<HTMLDialogElement>): void {
	const drag = drags.get(event.currentTarget);
	if (drag === undefined) hoverDialog(event);
	else if (event.pointerId === drag.pointer) dragDialog(event, drag);
}

/** A move with the button down goes on with the drag, and without it ends it, as when the button was let go outside the window. */
function dragDialog(event: PointerEvent<HTMLDialogElement>, drag: Drag): void {
	const element = event.currentTarget;
	if (event.buttons === 0) return endDrag(element);
	const delta = { dx: event.clientX - drag.x, dy: event.clientY - drag.y };
	const view = windowSize();
	// A move keeps the height it began with; a narrower or wider dialog may grow as far as it could before.
	if (drag.edge === null) show(element, movedFrame(drag.frame, drag.box, delta, view, drag.y - drag.box.top), drag.box.height);
	else resizeTo(element, drag.edge, drag, delta, view);
}

/** Show the dialog with the edge or corner that is dragged moved by `delta`. */
function resizeTo(element: HTMLDialogElement, edge: Edge, { frame, box }: Drag, delta: Delta, view: Size): void {
	const least = leastOf(element, view);
	show(element, resizedFrame(frame, box, edge, delta, { view, least }), tallest(box.top, box.bottom, view, least.height));
}

/** The edge or corner under the pointer, for a dialog that can be resized. None while a button is held, as when selecting text. */
function edgeUnder(event: PointerEvent<HTMLDialogElement>): Edge | null {
	return event.buttons === 0 && pressable(event) ? edgeAt(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect()) : null;
}

/** Without a drag, `data-edge` names the edge the pointer is on, for the cursor of that edge. */
function hoverDialog(event: PointerEvent<HTMLDialogElement>): void {
	const element = event.currentTarget;
	const edge = edgeUnder(event);
	if ((element.dataset.edge ?? null) === edge) return;
	if (edge === null) delete element.dataset.edge;
	else element.dataset.edge = edge;
}

/** The pointer was let go, or lost: the drag ends where it is, and that is remembered. */
export function endDrag(element: HTMLDialogElement): void {
	const drag = drags.get(element);
	if (drag === undefined) return;
	drags.delete(element);
	delete element.dataset.edge;
	settle(element);
	// One that closed under the pointer has no place to read.
	if (element.open) remember(element, drag);
}

/** Remember where a drag left the dialog. A press that moved nothing changes nothing, such as a place a small window could not show. */
function remember(element: HTMLDialogElement, { edge, box, frame }: Drag): void {
	const left = readFrame(element);
	if (clickedTitle(edge, box, left)) clicked.add(element);
	if (sameFrame(left, frame)) return;
	const kept = frameToKeep(left, given.get(element) ?? null, edge, windowSize());
	given.set(element, kept);
	memories.get(element)?.keep(kept);
}

/**
 * A double-click on the title area puts the dialog back at its default size,
 * centered, and forgets where it was left. The press took the pointer, so
 * the event may name the dialog itself: what counts is what its last press
 * was. A click and then a quick drag is a double-click to the browser, not here.
 */
export function resetDialog(element: HTMLDialogElement): void {
	const memory = memories.get(element);
	if (!clicked.has(element) || memory?.on() !== true) return;
	unplace(element);
	memory.keep(null);
}

/** Put a dialog back where its stylesheet has it, as one nobody touched. */
function unplace(element: HTMLDialogElement): void {
	letGo(element);
	placeFrame(element, null, windowSize());
	placed.delete(element);
	given.delete(element);
}

/** Stop following a restored dialog's content: from here on it is where a person has it. */
function letGo(element: HTMLDialogElement): void {
	restored.get(element)?.content.disconnect();
	restored.delete(element);
}

/**
 * Put a dialog that just opened where its kind was left, pulled back whole
 * inside the window. Content that is read later, as Clean up merged's, makes
 * it taller: until it is touched it is pulled back again each time.
 */
function restore(element: HTMLDialogElement, frame: Frame): void {
	// The size it has by itself, which its least size goes by. With none of its own remembered, the first press measures it.
	if (frame.width !== null || frame.height !== null) opened.set(element, element.getBoundingClientRect());
	const view = windowSize();
	show(element, frame, view.height);
	const content = new ResizeObserver(() => refit(element, windowSize()));
	restored.set(element, { frame, content });
	given.set(element, frame);
	refit(element, view);
	content.observe(element);
}

/** What to open the dialog at: nothing while it is closed, or already placed, as one that was put aside and shown again. */
function frameToOpenAt(element: HTMLDialogElement): Frame | null {
	return element.open && !placed.has(element) ? memories.get(element)?.remembered() ?? null : null;
}

/**
 * Have a dialog open where its kind was left, and remember where it is left
 * from now on, until the answer is called. The dialog opens in effects of
 * its own, before or after this, so its `open` attribute is watched: that is
 * answered before the page is drawn, so it never shows at its default first.
 */
export function rememberDialog(element: HTMLDialogElement, memory: FrameMemory): () => void {
	memories.set(element, memory);
	const onOpen = () => {
		const frame = frameToOpenAt(element);
		if (frame !== null) restore(element, frame);
	};
	const opening = new MutationObserver(onOpen);
	opening.observe(element, { attributeFilter: ["open"] });
	onOpen();
	return () => {
		opening.disconnect();
		// React's strict mode runs this and then the effect again on the same element, which opens it at its frame once more.
		if (restored.has(element)) unplace(element);
		memories.delete(element);
	};
}

/** The window changed size, or a restored dialog did: one that is closed goes back to its default place, and one that is open is kept inside. */
function refit(element: HTMLDialogElement, view: Size): void {
	if (!element.isConnected || !element.open) return unplace(element);
	const least = leastOf(element, view);
	const box = element.getBoundingClientRect();
	const from = restored.get(element);
	// Only its place follows its size, never the other way round, so this ends.
	if (from !== undefined) return placeFrame(element, keptInside(from.frame, box, view, least), view);
	const frame = keptInside(readFrame(element), box, view, least);
	// The box is whole inside from its top on, so it may grow to the window's bottom and no further.
	placeFrame(element, frame, view, tallest(frame.top, frame.top, view, least.height));
	settle(element);
}

function onWindowResize(): void {
	const view = windowSize();
	for (const element of [...placed]) refit(element, view);
}
