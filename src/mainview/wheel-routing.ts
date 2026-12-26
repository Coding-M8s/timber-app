/**
 * The mouse wheel always scrolls the right panel (issue 889). The window
 * picks the panel for every wheel event itself, instead of leaving it to the
 * browser engine, which can keep a wheel tied to the panel it scrolled last:
 * in WebKitGTK a wheel still turning when Settings opened went on scrolling
 * the sidebar behind the dialog. See docs/decision-wheel-routing.md.
 *
 * 1. The panel under the pointer scrolls, if it can scroll.
 * 2. If nothing under the pointer can scroll, the panel in focus scrolls.
 * 3. While a dialog is open, only the dialog can scroll.
 * 4. A panel at its end keeps the wheel: it never passes it on to another.
 *
 * Where the engine would scroll the same panel, it is left to: in WebKitGTK
 * a panel a script scrolled can stay drawn at its old place while the
 * pointer acts on the new one, a row or more off (issue 902). That holds in
 * an open dialog too (issue 1153), except for a wheel already turning when
 * the dialog opened, which the engine may still tie to a panel behind it.
 */

export type Axis = "x" | "y";

/** The part of an element this needs, so it can be tested without a window. */
export interface WheelBox {
	readonly parentElement: WheelBox | null;
	readonly scrollTop: number;
	readonly scrollLeft: number;
	readonly scrollHeight: number;
	readonly scrollWidth: number;
	readonly clientHeight: number;
	readonly clientWidth: number;
	matches(selectors: string): boolean;
	getBoundingClientRect(): { left: number; top: number; right: number; bottom: number };
}

/** What the window holds that the choice reads. */
export interface WheelScene<Box extends WheelBox> {
	/** The open modal dialog on top, or null when none is open. */
	dialog: Box | null;
	/** What has the keyboard, or null when nothing in the page does. */
	focused: Box | null;
	/**
	 * The panel each axis of the wheel scrolled a moment ago, while the same
	 * turn of the wheel goes on: kept, so content moving under a pointer that
	 * stands still does not hand the wheel to a list or box inside it.
	 */
	latched: { x: Box | null; y: Box | null };
	/** The element's computed `overflow-x` or `overflow-y`. */
	overflow(box: Box, axis: Axis): string;
	/** The dialog, or else the first element inside it in page order, that `scrolls` says can scroll. */
	firstIn(dialog: Box, scrolls: (box: Box) => boolean): Box | null;
}

/** The part of a wheel event this needs. */
export interface WheelTurn<Box extends WheelBox> {
	target: Box | null;
	clientX: number;
	clientY: number;
	deltaX: number;
	deltaY: number;
	deltaMode: number;
	shiftKey: boolean;
}

/** One panel to scroll, by this many pixels. */
export interface WheelScroll<Box extends WheelBox> {
	panel: Box;
	left: number;
	top: number;
}

/**
 * What draws and scrolls its own content and so takes the wheel itself, as a
 * terminal does: xterm scrolls its scrollback, or hands the wheel to the
 * program that reads the mouse, and cancels the event when it did. A wheel it
 * left alone, at the end of the scrollback, stops here and moves nothing.
 */
const OWN_WHEEL = ".xterm";

/** Pixels for one line, when the wheel counts in lines, as Chromium scrolls one. */
const LINE_PIXELS = 40;

const SCROLLING = new Set(["auto", "scroll"]);

/** A field whose number the engine's own wheel changes while it has the keyboard. */
const NUMBER_FIELD = "input[type=number]";

/**
 * How much more than it shows a box must hold to count as scrolling: at a
 * zoom that is not whole, a box that fits can measure a pixel taller than it
 * shows, and would otherwise keep the wheel from the panel around it.
 */
export const ROUNDING_PIXELS = 1;

/** Whether the box scrolls in the axis and has more than it shows. */
function scrolls<Box extends WheelBox>(scene: WheelScene<Box>, box: Box, axis: Axis): boolean {
	if (!SCROLLING.has(scene.overflow(box, axis))) return false;
	return axis === "y" ? box.scrollHeight > box.clientHeight + ROUNDING_PIXELS : box.scrollWidth > box.clientWidth + ROUNDING_PIXELS;
}

/**
 * The panel that takes the wheel in `axis`, from `start` outward up to
 * `scope` (the open dialog, or the whole page when `scope` is null): the
 * nearest one that can scroll, even at its end. "held" when a part that
 * takes the wheel itself comes first, and null when nothing on the way can
 * scroll.
 */
function panelFrom<Box extends WheelBox>(scene: WheelScene<Box>, start: Box, scope: Box | null, axis: Axis): Box | "held" | null {
	for (let box: Box | null = start; box !== null; box = box.parentElement as Box | null) {
		if (box.matches(OWN_WHEEL)) return "held";
		if (scrolls(scene, box, axis)) return box;
		if (box === scope) return null;
	}
	return null;
}

/** Whether `box` is `scope` or inside it. */
function within(box: WheelBox, scope: WheelBox): boolean {
	for (let at: WheelBox | null = box; at !== null; at = at.parentElement) if (at === scope) return true;
	return false;
}

/** Whether the point is inside the box. */
function inside(box: WheelBox, x: number, y: number): boolean {
	const rect = box.getBoundingClientRect();
	return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
}

/**
 * Where the wheel is aimed: the element under the pointer, unless a dialog is
 * open and the pointer is not over it. The dimmed window around a dialog is
 * the dialog's own backdrop, so the event names the dialog; the pointer's
 * place tells the two apart. An element outside the open dialog is never
 * aimed at, whatever the engine names.
 */
function aimed<Box extends WheelBox>(turn: WheelTurn<Box>, dialog: Box | null): Box | null {
	const target = turn.target;
	if (target === null || dialog === null) return target;
	if (!within(target, dialog)) return null;
	return target === dialog && !inside(dialog, turn.clientX, turn.clientY) ? null : target;
}

/** The pixels the wheel asks for in each axis. A vertical wheel with Shift held scrolls sideways, as browsers do. */
function asked<Box extends WheelBox>(turn: WheelTurn<Box>): { x: number; y: number } {
	if (turn.shiftKey && turn.deltaX === 0) return { x: turn.deltaY, y: 0 };
	return { x: turn.deltaX, y: turn.deltaY };
}

/** The delta in pixels, for a wheel that counts in pixels, lines, or pages of the panel (`page` pixels long). */
function pixels(delta: number, deltaMode: number, page: number): number {
	if (deltaMode === 1) return delta * LINE_PIXELS;
	if (deltaMode === 2) return delta * page;
	return delta;
}

/** Whether anything under `start`, inside the open dialog when one is open, takes the wheel on the other axis. */
function hasOtherPanel<Box extends WheelBox>(scene: WheelScene<Box>, start: Box | null, axis: Axis): boolean {
	return start !== null && panelFrom(scene, start, scene.dialog, axis === "y" ? "x" : "y") !== null;
}

/**
 * The panel that takes the wheel in one axis, or null for none: the one the
 * same turn scrolled a moment ago, if it is still in the dialog that is open;
 * else the panel under the pointer; else, only when nothing under the pointer
 * can scroll in either direction, the panel in focus; else, in a dialog, its
 * first panel that can scroll, so the dimmed window around it always scrolls
 * the dialog.
 */
function panelFor<Box extends WheelBox>(scene: WheelScene<Box>, start: Box | null, axis: Axis): Box | null {
	const { dialog } = scene;
	const inScope = (box: Box | null): box is Box => box !== null && (dialog === null || within(box, dialog));
	const latched = scene.latched[axis];
	if (inScope(latched)) return latched;
	const walk = (from: Box | null) => (from === null ? null : panelFrom(scene, from, dialog, axis));
	const underOther = hasOtherPanel(scene, start, axis);
	const found = walk(start) ?? (underOther ? null : walk(inScope(scene.focused) ? scene.focused : null));
	if (found !== null) return found === "held" ? null : found;
	return dialog === null || underOther ? null : scene.firstIn(dialog, box => scrolls(scene, box, axis));
}

/** Whether the panel has more to show past where it is, in the axis and the direction of `delta`. */
function canMove(box: WheelBox, axis: Axis, delta: number): boolean {
	const at = axis === "y" ? box.scrollTop : box.scrollLeft;
	if (delta < 0) return at > 0;
	return axis === "y" ? at + box.clientHeight + ROUNDING_PIXELS < box.scrollHeight : at + box.clientWidth + ROUNDING_PIXELS < box.scrollWidth;
}

/**
 * Whether the engine scrolls this wheel event itself, as the window would
 * (issues 902, 948, 1153): it is not aimed at the dimmed window around an
 * open dialog or outside that dialog, not at a number field with the
 * keyboard, at least one direction moves a panel under the pointer, and in
 * each direction the wheel asks for, either neither side has a scrolling
 * panel or the panel the window picks is the nearest one under the pointer
 * that can scroll and has more to show that way. Elsewhere the engine might
 * pick another panel, pass the wheel on at a panel's end, or scroll behind a
 * dialog, so the window handles the event.
 */
export function engineScrolls<Box extends WheelBox>(turn: WheelTurn<Box>, scene: WheelScene<Box>): boolean {
	const target = aimed(turn, scene.dialog);
	if (target === null || (target === scene.focused && target.matches(NUMBER_FIELD))) return false;
	const delta = asked(turn);
	let moves = false;
	for (const axis of ["y", "x"] as const) {
		if (delta[axis] === 0) continue;
		const panel = panelFor(scene, target, axis);
		const under = panelFrom(scene, target, null, axis);
		if (panel === null && under === null) continue;
		if (panel === null || panel !== under || !canMove(panel, axis, delta[axis])) return false;
		moves = true;
	}
	return moves;
}

/** Add a scroll of `by` pixels in the axis, to the panel's entry when it has one. */
function addScroll<Box extends WheelBox>(scrolled: WheelScroll<Box>[], panel: Box, axis: Axis, by: number): void {
	const entry = scrolled.find(candidate => candidate.panel === panel);
	if (entry === undefined) scrolled.push({ panel, left: axis === "x" ? by : 0, top: axis === "y" ? by : 0 });
	else if (axis === "x") entry.left = by;
	else entry.top = by;
}

/**
 * The panels one wheel event scrolls, and by how much: at most one for each
 * axis. Nothing when no panel should move, as over a terminal at the end of
 * its scrollback.
 */
export function wheelScrolls<Box extends WheelBox>(turn: WheelTurn<Box>, scene: WheelScene<Box>): WheelScroll<Box>[] {
	const delta = asked(turn);
	const start = aimed(turn, scene.dialog);
	const scrolled: WheelScroll<Box>[] = [];
	for (const axis of ["y", "x"] as const) {
		const panel = delta[axis] === 0 ? null : panelFor(scene, start, axis);
		if (panel !== null) addScroll(scrolled, panel, axis, pixels(delta[axis], turn.deltaMode, axis === "y" ? panel.clientHeight : panel.clientWidth));
	}
	return scrolled;
}

/** The open modal dialog on top: the one that holds the keyboard, else the last open one in page order. */
function topDialog(document: Document): HTMLDialogElement | null {
	const modal = (element: Element | null) => {
		try {
			return element?.closest<HTMLDialogElement>("dialog:modal") ?? null;
		} catch {
			// An engine without :modal: any open dialog counts.
			return element?.closest<HTMLDialogElement>("dialog[open]") ?? null;
		}
	};
	const holding = modal(document.activeElement);
	if (holding !== null) return holding;
	let open: NodeListOf<HTMLDialogElement>;
	try {
		open = document.querySelectorAll<HTMLDialogElement>("dialog:modal");
	} catch {
		open = document.querySelectorAll<HTMLDialogElement>("dialog[open]");
	}
	return open.length > 0 ? open[open.length - 1]! : null;
}

/** How long after a wheel event the next one still belongs to the same turn of the wheel, in milliseconds. */
const TURN_MILLISECONDS = 200;

/**
 * How long after a wheel event a dialog opening may still find the engine
 * tying the wheel to a panel behind it, in milliseconds. Longer than a turn:
 * issue 889 saw it 450 ms after a dialog opened, and not after 600.
 */
const ENGINE_TIE_MILLISECONDS = 600;

/** The panels the last turn of the wheel scrolled, while it goes on. */
export interface Latch<Box> {
	x: Box | null;
	y: Box | null;
	/** The dialog that was open: another one opening, or it closing, ends the turn. */
	dialog: Box | null;
	/** When the last wheel event came, in the event's own milliseconds. */
	at: number;
	/** Where the pointer was. A move elsewhere ends the turn; an engine that says the pointer moved as content scrolled under it does not. */
	pointer: { x: number; y: number };
	/** A dialog opened while the wheel was turning, so the window keeps the wheel. */
	crossed: boolean;
}

/** The latch's panels, while the turn goes on and nothing changed under it; none otherwise. */
export function heldPanels<Box extends { readonly isConnected: boolean }>(latch: Latch<Box> | null, dialog: Box | null, now: number): { x: Box | null; y: Box | null } {
	if (latch === null || latch.dialog !== dialog || now - latch.at > TURN_MILLISECONDS) return { x: null, y: null };
	const kept = (panel: Box | null) => (panel?.isConnected ? panel : null);
	return { x: kept(latch.x), y: kept(latch.y) };
}

/**
 * Whether the open dialog came up while the wheel was turning. The engine may
 * then still tie the wheel to a panel behind it, so it is not left an event
 * until the wheel pauses or the pointer moves. A dialog closing hides what was
 * in it, so there is nothing behind to guard.
 */
export function crossedDialog(latch: Latch<unknown> | null, dialog: unknown, now: number): boolean {
	if (dialog === null || latch === null || now - latch.at > ENGINE_TIE_MILLISECONDS) return false;
	return latch.crossed || latch.dialog !== dialog;
}

/** Whether a pointer move to this point ends the turn of the wheel. */
export function moveEndsTurn(latch: Latch<unknown> | null, at: { x: number; y: number }): boolean {
	return latch !== null && (latch.pointer.x !== at.x || latch.pointer.y !== at.y);
}

/** The panels this wheel event scrolled, kept for the rest of its turn. */
function latchOf(scrolls: WheelScroll<Element>[], dialog: Element | null, event: WheelEvent, crossed: boolean): Latch<Element> {
	const panel = (moved: (entry: WheelScroll<Element>) => boolean) => scrolls.find(moved)?.panel ?? null;
	return { x: panel(entry => entry.left !== 0), y: panel(entry => entry.top !== 0), dialog, at: event.timeStamp, pointer: { x: event.clientX, y: event.clientY }, crossed };
}

/** One axis's pixels to scroll, clearing any leftover subpixel fraction when that axis is at its end. */
function axisStep(panel: Element, axis: Axis, delta: number, rest: number): { move: number; rest: number } {
	if (delta === 0) return { move: 0, rest };
	if (!canMove(panel, axis, delta)) return { move: 0, rest: 0 };
	return { move: delta + rest, rest: 0 };
}

/** Subpixel fraction kept for the next event when an axis moved nothing for less than a pixel. */
function keptRest(step: { move: number; rest: number }, moved: number): number {
	if (step.move === 0) return step.rest;
	return Math.abs(step.move) < 1 && moved === 0 ? step.move : 0;
}

/**
 * Scroll the panel by the wheel's pixels, skipping any axis already at its end
 * so momentum past a boundary does not call `scrollBy` (issue 948). An engine
 * that keeps whole pixels moves nothing for less than one, as a touchpad
 * sends; such a part is kept for the next event, so slow touchpad strokes add
 * up.
 */
function scrollPanel(panel: Element, left: number, top: number, rests: WeakMap<Element, { left: number; top: number }>): void {
	const rest = rests.get(panel) ?? { left: 0, top: 0 };
	const x = axisStep(panel, "x", left, rest.left);
	const y = axisStep(panel, "y", top, rest.top);
	if (x.move === 0 && y.move === 0) {
		if (x.rest !== rest.left || y.rest !== rest.top) rests.set(panel, { left: x.rest, top: y.rest });
		return;
	}
	const before = { left: panel.scrollLeft, top: panel.scrollTop };
	panel.scrollBy({ left: x.move, top: y.move, behavior: "instant" });
	rests.set(panel, { left: keptRest(x, panel.scrollLeft - before.left), top: keptRest(y, panel.scrollTop - before.top) });
}

/** The first element inside the dialog, in page order, that can scroll. */
function firstIn(dialog: Element, scrolls: (box: Element) => boolean): Element | null {
	if (scrolls(dialog)) return dialog;
	for (const box of dialog.querySelectorAll("*")) if (scrolls(box)) return box;
	return null;
}

/** The window as the choice reads it. */
function liveScene(window: Window, dialog: Element | null, latched: { x: Element | null; y: Element | null }): WheelScene<Element> {
	const focused = window.document.activeElement;
	return {
		dialog,
		focused: focused === window.document.body ? null : focused,
		latched,
		overflow: (box, axis) => {
			const style = window.getComputedStyle(box);
			return axis === "y" ? style.overflowY : style.overflowX;
		},
		firstIn,
	};
}

/**
 * Route every wheel event in the window to the panel it should scroll, and
 * cancel the engine's own scrolling. Left alone: an event a part already
 * cancelled (a terminal that scrolled, or a program that reads the mouse),
 * one with Ctrl held (a pinch, or zoom), and one the engine says cannot be
 * cancelled, which it scrolls itself. A turn of the wheel keeps the panels it
 * started on until it pauses, the pointer moves elsewhere, or a dialog opens
 * or closes, and one a dialog opened under stays the window's. Answers a
 * function that stops it.
 */
export function routeWheels(window: Window): () => void {
	const document = window.document;
	let latch: Latch<Element> | null = null;
	const rests = new WeakMap<Element, { left: number; top: number }>();
	const onWheel = (event: WheelEvent) => {
		if (event.defaultPrevented || event.ctrlKey || !event.cancelable) return;
		const dialog = topDialog(document);
		const target = isElement(event.target) ? event.target : null;
		const turn = { ...wheelTurnOf(event), target };
		const scene = liveScene(window, dialog, heldPanels(latch, dialog, event.timeStamp));
		const scrolls = wheelScrolls<Element>(turn, scene);
		const crossed = crossedDialog(latch, dialog, event.timeStamp);
		latch = latchOf(scrolls, dialog, event, crossed);
		if (!crossed && engineScrolls(turn, scene)) return;
		event.preventDefault();
		for (const { panel, left, top } of scrolls) scrollPanel(panel, left, top, rests);
	};
	const onMove = (event: MouseEvent) => {
		if (moveEndsTurn(latch, { x: event.clientX, y: event.clientY })) latch = null;
	};
	window.addEventListener("wheel", onWheel, { passive: false });
	window.addEventListener("mousemove", onMove, { passive: true });
	return () => {
		window.removeEventListener("wheel", onWheel);
		window.removeEventListener("mousemove", onMove);
	};
}

/** Whether the event's target is an element, not the window or the document. Read by its shape, so it can be tested without a window. */
function isElement(target: EventTarget | null): target is Element {
	return target !== null && "parentElement" in target && "matches" in target;
}

function wheelTurnOf(event: WheelEvent): Omit<WheelTurn<Element>, "target"> {
	const { clientX, clientY, deltaX, deltaY, deltaMode, shiftKey } = event;
	return { clientX, clientY, deltaX, deltaY, deltaMode, shiftKey };
}
