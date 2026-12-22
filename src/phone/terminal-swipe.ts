import { type Axis, type Sample, glideStep, glides, liftSpeed, recentSamples, swipeAxis } from "./swipe";
import type { Scroller } from "./terminal-scroll";
import type { Point } from "./terminal-select";

/**
 * Hears one finger that swipes over the phone's terminal, and the glide after it (issue 1160). The browser scrolls nothing
 * there itself: it would only slide xterm's screen about in its pane, and never reach the history. A tap and a
 * long press are ./terminal-selecting.ts's and two fingers ./terminal-pinch.ts's; each of them ends a swipe.
 */

export interface SwipeOptions {
	pane: HTMLElement;
	scroller: Pick<Scroller, "begin" | "by">;
	/** The page is zoomed, as from another screen: the finger is the browser's, to move about the page. */
	zoomed(): boolean;
	/** The finger drags a selection: it is not a swipe. */
	dragging(): boolean;
	/** The finger lifted, and the glide it left is over. */
	ended(): void;
}

export interface Swipe {
	/** Whether a finger swipes or its glide still goes: nothing else moves the view meanwhile. */
	active(): boolean;
	/** Ends a glide where it is. */
	stop(): void;
	dispose(): void;
}

interface Swiping {
	id: number;
	from: Point;
	last: Point;
	axis: Axis | null;
	samples: Sample[];
	/** Pixels to go at the next frame. */
	owed: number;
	/** Pixels a millisecond, and when the last frame was, once it glides. */
	glide: { speed: number; at: number } | null;
}

/** A frame that comes later than this, in milliseconds, does not make the glide jump. */
const LONGEST_FRAME = 50;

const pointOf = (touch: Touch): Point => ({ x: touch.clientX, y: touch.clientY });

export function watchSwipe({ pane, scroller, zoomed, dragging, ended }: SwipeOptions): Swipe {
	let swiping: Swiping | null = null;
	let frame = 0;
	let forget = () => {};

	function started(event: TouchEvent): void {
		stop();
		const touch = event.touches[0];
		if (event.touches.length !== 1 || touch === undefined || event.target === null || zoomed()) return;
		const from = pointOf(touch);
		swiping = { id: touch.identifier, from, last: from, axis: null, samples: [], owed: 0, glide: null };
		scroller.begin();
		listen(event.target);
	}

	/** On the finger's own target: xterm draws its rows again under it, and a target taken out of the page tells only its own listeners. */
	function listen(target: EventTarget): void {
		const move = (event: Event) => moved(event as TouchEvent);
		const lift = (event: Event) => lifted(event.type === "touchend");
		target.addEventListener("touchmove", move, { passive: false });
		target.addEventListener("touchend", lift);
		target.addEventListener("touchcancel", lift);
		forget = () => {
			forget = () => {};
			target.removeEventListener("touchmove", move);
			target.removeEventListener("touchend", lift);
			target.removeEventListener("touchcancel", lift);
		};
	}

	function moved(event: TouchEvent): void {
		if (swiping === null) return;
		const touch = Array.from(event.touches).find(each => each.identifier === swiping?.id);
		// One the browser does not let go of is its own scroll.
		if (touch === undefined || !event.cancelable || dragging()) return stop();
		if (follow(swiping, pointOf(touch))) event.preventDefault();
	}

	/** Whether the finger swipes. */
	function follow(now: Swiping, point: Point): boolean {
		if (now.axis === null) {
			now.axis = swipeAxis(now.from, point);
			// Counted from here, so the text does not jump by what the slop swallowed.
			now.last = point;
		}
		if (now.axis === null) return false;
		now.owed += now.last[now.axis] - point[now.axis];
		now.last = point;
		const at = performance.now();
		now.samples = [...recentSamples(now.samples, at), { at, moved: -point[now.axis] }];
		schedule();
		return true;
	}

	function schedule(): void {
		if (frame === 0) frame = requestAnimationFrame(draw);
	}

	/** One move a frame, however many the finger made. */
	function draw(): void {
		cancelAnimationFrame(frame);
		frame = 0;
		if (swiping === null || swiping.axis === null) return;
		const by = swiping.owed + glided(swiping);
		swiping.owed = 0;
		const went = by === 0 || scroller.by(swiping.axis, by, swiping.last);
		if (swiping.glide === null) return;
		if (went && glides(swiping.glide.speed)) schedule();
		else stop();
	}

	/** How far the glide goes for this frame. */
	function glided({ glide }: Swiping): number {
		if (glide === null) return 0;
		const now = performance.now();
		const step = glideStep(glide.speed, Math.min(LONGEST_FRAME, Math.max(0, now - glide.at)));
		glide.speed = step.speed;
		glide.at = now;
		return step.by;
	}

	/** The finger is off: the text glides on, unless the browser took the touch away, as for its own swipe from the edge. */
	function lifted(glide: boolean): void {
		forget();
		if (swiping === null) return;
		draw();
		const at = performance.now();
		const speed = glide ? liftSpeed(swiping.samples, at) : 0;
		if (swiping.axis === null || !glides(speed)) return stop();
		swiping.glide = { speed, at };
		schedule();
	}

	function stop(): void {
		forget();
		cancelAnimationFrame(frame);
		frame = 0;
		const was = swiping;
		swiping = null;
		if (was !== null && was.axis !== null) ended();
	}

	pane.addEventListener("touchstart", started, { passive: true });
	return {
		active: () => swiping !== null && swiping.axis !== null,
		stop,
		dispose() {
			pane.removeEventListener("touchstart", started);
			swiping = null;
			stop();
		},
	};
}
