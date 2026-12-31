import type { Terminal } from "@xterm/xterm";
import { createEdgeScroll } from "./edge-scroll";
import { createHandles } from "./selection-handles";
import {
	type Cell,
	type Geometry,
	LONG_PRESS_MS,
	PRESS_SLOP,
	type Point,
	type TappedLink,
	cellAt,
	cellCentre,
	extendWord,
	isTap,
	linkOfLift,
	tapOfLift,
	selectArguments,
	swallowsLift,
	ordered,
	type HeldClick,
	actOnClick,
} from "./terminal-select";

/**
 * Selecting text in the phone's terminal with a finger (issue 810): a long
 * press selects the word under it, dragging on without lifting extends it,
 * and two handles move either end, into the scrollback above the screen too.
 * xterm's own selection holds the text; xterm has no touch handling of its
 * own. Nothing is typed: a recognized press swallows its touchend, so the
 * mouse events Chrome makes of a lift never reach xterm, which would clear
 * the selection and focus its text field.
 *
 * A mouse click does what a tap does (issue 1649), for the page shown in
 * another computer's window. A mouse drag stays xterm's own selection.
 */

/** What a screen does with a selection. */
export interface TerminalSelection {
	/** The selected text now, as xterm reads it. */
	text(): string;
	/** Clear the selection and stop selecting. */
	end(): void;
}

export interface SelectingOptions {
	terminal: Terminal;
	/** Runs once all that was written shows on `terminal`. */
	flush(done: () => void): void;
	/** The word at a cell of `terminal`'s buffer as the program's rows have it, or null (issue 1220). */
	wordAt(cell: Cell): { start: Cell; end: Cell } | null;
	/** The program's text between two cells of `terminal`'s buffer, both inside. */
	textBetween(start: Cell, end: Cell): string;
	/** The scrolling pane, which holds `host`. */
	pane: HTMLElement;
	/** Holds xterm and is `position: relative`, so the handles lie in it. */
	host: HTMLElement;
	/** A long press was recognized: hold output and keep the pane's place. */
	begin(): void;
	/** The selection is made and on screen. */
	started(selection: TerminalSelection): void;
	/** The link a finger goes down on, or null (issue 812). Not asked while text is selected. */
	linkAt(point: Point): TappedLink | null;
	/** A quick, still tap on that link. Called inside the touchend, so the browser lets the page open a tab. */
	openLink(link: TappedLink): void;
	/** What a quick, still tap here that is on no link does (issue 949). Asked as the finger goes down, and never while text is selected. */
	tapAt(point: Point): () => void;
	/** Selecting is over, whether it began or not: draw output again. */
	ended(): void;
}

export interface Selecting {
	/** Whether the finger that is down drags a selection: a press that was long enough, or a handle. */
	dragging(): boolean;
	dispose(): void;
}

/** A finger on the pane, until it lifts. */
interface Press {
	start: Point;
	at: number;
	/** Past the slop, or joined by a second finger: neither a long press nor a tap. */
	dead: boolean;
	/** The finger's latest point. */
	last: Point;
	/** The long press was recognized. */
	recognized: boolean;
	/** The link under it as it went down, so output that moves the text before the lift does not change what opens. */
	link: TappedLink | null;
	/** What the tap does when there is none. */
	tap: (() => void) | null;
	timer: ReturnType<typeof setTimeout> | null;
}

/** The ends of the selection on screen and the word a press began it on. */
interface Current {
	ends: [Cell, Cell];
	word: { start: Cell; end: Cell };
}

/** The finger that moves an end: where it is, how far from the cell's middle it took hold, and what a cell under it does. */
interface Drag {
	/** Where the drag began, for edge scrolling. */
	from: Point;
	point: Point;
	grab: Point;
	set(cell: Cell): void;
}

const pointOf = (touch: Touch): Point => ({ x: touch.clientX, y: touch.clientY });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function watchSelecting(options: SelectingOptions): Selecting {
	const { terminal, pane, host } = options;
	let press: Press | null = null;
	let current: Current | null = null;
	let drag: Drag | null = null;
	let begun = false;
	let gone = false;
	// Counts selections and ends, so a flush that was waited for is dropped when it was overtaken.
	let turn = 0;
	const listeners = new Set<() => void>();

	const screen = () => host.querySelector(".xterm-screen")!;
	function geometry(): Geometry {
		const box = screen().getBoundingClientRect();
		return { left: box.left, top: box.top, cellWidth: box.width / terminal.cols, cellHeight: box.height / terminal.rows, cols: terminal.cols, rows: terminal.rows, viewportY: terminal.buffer.active.viewportY };
	}

	function show(): void {
		if (current === null) return;
		const { cols } = terminal;
		const range = selectArguments(current.ends[0], current.ends[1], cols);
		terminal.select(range.column, range.row, range.length);
		const box = screen().getBoundingClientRect();
		const own = host.getBoundingClientRect();
		handles.show(current.ends, geometry(), { x: box.left - own.left, y: box.top - own.top });
	}

	/** A handle under the last row is out of the pane: scroll it into view, once, as the selection begins. */
	function reveal(): void {
		const bottom = pane.getBoundingClientRect().bottom;
		for (const low of handles.lowest()) if (low > bottom) pane.scrollTop += low - bottom;
	}

	function reach(): void {
		if (drag === null) return;
		const geo = geometry();
		drag.set(cellAt({ x: drag.point.x - drag.grab.x, y: drag.point.y - drag.grab.y }, geo));
		show();
	}

	const edge = createEdgeScroll({
		pane,
		terminal,
		step: () => screen().getBoundingClientRect().height / terminal.rows,
		moved: reach,
	});

	const handles = createHandles(host);

	/** Listen on a touch's own target until it ends: rows can be taken out of the page under a finger. */
	function track(target: EventTarget, move: (event: TouchEvent) => void, end: (event: TouchEvent) => void): void {
		const moved = (event: Event) => move(event as TouchEvent);
		const ended = (event: Event) => {
			stop();
			end(event as TouchEvent);
		};
		const stop = () => {
			target.removeEventListener("touchmove", moved);
			target.removeEventListener("touchend", ended);
			target.removeEventListener("touchcancel", ended);
			listeners.delete(stop);
		};
		target.addEventListener("touchmove", moved, { passive: false });
		target.addEventListener("touchend", ended, { passive: false });
		target.addEventListener("touchcancel", ended, { passive: false });
		listeners.add(stop);
	}

	function finish(): void {
		turn += 1;
		edge.stop();
		drag = null;
		current = null;
		handles.hide();
		terminal.clearSelection();
		if (begun) {
			begun = false;
			options.ended();
		}
	}

	function selectWord(at: Point): void {
		const word = options.wordAt(cellAt(at, geometry()));
		if (word === null) {
			if (current === null) finish();
			return;
		}
		current = { ends: [word.start, word.end], word };
		buzz();
		show();
		reveal();
		const pressStart = recognizedPress();
		if (pressStart !== null) drag = { from: pressStart, point: at, grab: { x: 0, y: 0 }, set: cell => void (current!.ends = extendWord(current!.word, cell)) };
		options.started({ text, end: finish });
	}

	function text(): string {
		if (current === null) return "";
		const { start, end } = ordered(current.ends[0], current.ends[1]);
		return options.textBetween(start, end);
	}

	/** Where the long press that is still down began, or null when no finger is on the pane. */
	const recognizedPress = (): Point | null => (press !== null && press.recognized ? press.start : null);

	function recognize(held: Press): void {
		held.recognized = true;
		held.timer = null;
		if (!begun) {
			begun = true;
			options.begin();
		}
		const mine = (turn += 1);
		// Whatever is still on its way is drawn first, so the word is read from what the screen shows.
		options.flush(() => {
			if (mine === turn && !gone) selectWord(held.last);
		});
	}

	function pressed(event: TouchEvent): void {
		const target = event.target;
		const touch = event.touches[0];
		if (!(target instanceof Node) || touch === undefined) return;
		const handle = handles.at(pointOf(touch));
		if (handle !== null) return grab(handle, event);
		startPress(target, pointOf(touch), event.touches.length);
	}

	/** What a tap here would do, as the finger goes down: nothing of the page's while text is selected. */
	function aimedAt(start: Point): Pick<Press, "link" | "tap"> {
		if (current !== null) return { link: null, tap: null };
		return { link: options.linkAt(start), tap: options.tapAt(start) };
	}

	function startPress(target: Node, start: Point, fingers: number): void {
		if (fingers > 1) return cancelPress();
		const held: Press = { start, last: start, at: Date.now(), dead: false, recognized: false, ...aimedAt(start), timer: null };
		press = held;
		held.timer = setTimeout(() => recognize(held), LONG_PRESS_MS);
		track(target, move => pressMoved(held, move), end => lift(held, end));
	}

	function pressMoved(held: Press, move: TouchEvent): void {
		if (move.touches.length > 1) return cancelPress();
		held.last = pointOf(move.touches[0]!);
		if (held.recognized) return follow(move, held.last);
		if (distance(held.last, held.start) > PRESS_SLOP) cancelPress();
	}

	function follow(event: TouchEvent, point: Point): void {
		if (event.cancelable) event.preventDefault();
		if (drag === null) return;
		drag.point = point;
		reach();
		edge.follow(drag.from, point);
	}

	function cancelPress(): void {
		if (press === null) return;
		press.dead = true;
		if (press.timer !== null) clearTimeout(press.timer);
		press.timer = null;
	}

	function lift(held: Press, event: TouchEvent): void {
		const tap = isTap(held, Date.now(), current !== null);
		const link = linkOfLift(held, Date.now(), current !== null, event);
		const plain = tapOfLift(held, Date.now(), current !== null, event);
		cancelPress();
		if (press === held) press = null;
		edge.stop();
		drag = null;
		if (swallowsLift(held, tap, event.cancelable)) event.preventDefault();
		if (tap) finish();
		openTapped(link, event);
		runTap(plain, event);
	}

	function runTap(tap: (() => void) | null, event: TouchEvent): void {
		if (tap === null) return;
		// No mouse events here either: xterm would take the keyboard from the page's field. A phone opens its keyboard only for a focus inside the touchend.
		event.preventDefault();
		tap();
	}

	function openTapped(link: TappedLink | null, event: TouchEvent): void {
		if (link === null) return;
		// No mouse events are made of this tap, so the field keeps its focus and the phone's keyboard stays as it is.
		event.preventDefault();
		options.openLink(link);
	}

	function grab(index: 0 | 1, event: TouchEvent): void {
		const touch = event.touches[0];
		if (current === null || touch === undefined || event.target === null) return;
		const centre = cellCentre(current.ends[index], geometry());
		const point = pointOf(touch);
		drag = {
			from: point,
			point,
			grab: { x: point.x - centre.x, y: point.y - centre.y },
			set: cell => void (current!.ends[index] = cell),
		};
		track(
			event.target,
			move => {
				const at = move.touches[0];
				if (at !== undefined) follow(move, pointOf(at));
			},
			end => {
				edge.stop();
				drag = null;
				// A still tap on a handle would otherwise make a mousedown, which clears xterm's selection.
				if (end.cancelable) end.preventDefault();
			},
		);
	}

	// A long press makes the browser's context menu on Android, which xterm would also hear.
	const menu = (event: Event) => {
		if (press === null && current === null) return;
		event.preventDefault();
		event.stopPropagation();
	};
	const refresh = () => show();
	const scrolled = terminal.onScroll(refresh);
	const resized = terminal.onResize(refresh);
	// Turning the phone changes the host's padding, and so where the screen is: the handles follow it.
	const observer = new ResizeObserver(refresh);
	observer.observe(pane);
	observer.observe(host);
	/** Where the left button of a mouse went down, and what was under it then. */
	let clicked: HeldClick | null = null;
	const mouseDown = (event: PointerEvent) => {
		const start = { x: event.clientX, y: event.clientY };
		clicked = event.pointerType === "mouse" && event.button === 0 && handles.at(start) === null ? { start, ...aimedAt(start) } : null;
	};
	// The click, not the pointerup, comes after xterm's own mouse events, which move the focus to xterm's textarea.
	const mouseClick = (event: MouseEvent) => {
		actOnClick(clicked, { x: event.clientX, y: event.clientY }, link => options.openLink(link));
		clicked = null;
	};

	pane.addEventListener("touchstart", pressed, { passive: true });
	pane.addEventListener("pointerdown", mouseDown);
	pane.addEventListener("click", mouseClick);
	pane.addEventListener("contextmenu", menu, true);

	return {
		dragging: () => drag !== null || recognizedPress() !== null,
		dispose() {
			gone = true;
			turn += 1;
			if (press?.timer != null) clearTimeout(press.timer);
			edge.stop();
			for (const stop of [...listeners]) stop();
			pane.removeEventListener("touchstart", pressed);
			pane.removeEventListener("pointerdown", mouseDown);
			pane.removeEventListener("click", mouseClick);
			pane.removeEventListener("contextmenu", menu, true);
			scrolled.dispose();
			resized.dispose();
			observer.disconnect();
			handles.remove();
		},
	};
}

/** A light buzz, where the browser has one. */
function buzz(): void {
	navigator.vibrate?.(10);
}
