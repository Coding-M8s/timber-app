import { isZoomed } from "./keyboard";
import { PINCH_SLOP, apart, pinchSize, pinchedSize } from "./pinch";
import type { Anchor, TextSizing } from "./terminal-sizing";
import type { TextSizeChoice } from "./text-size";

/**
 * Hears two fingers on the phone's terminal and draws its text bigger or smaller under them (issue 954). Only there
 * with the phone's switch on: without it nothing listens, and a pinch is the browser's. The browser's own zoom is kept
 * off the terminal, except while the page is zoomed already, as from another screen: then two fingers are left to the
 * browser, so the page can be zoomed back out. One finger scrolls, selects and taps as before.
 */

export interface PinchOptions {
	pane: HTMLElement;
	/** The page's visible part, or null where the browser does not say. */
	viewport: VisualViewport | null;
	sizing: Pick<TextSizing, "apply" | "anchor" | "size">;
	/** The size chosen before the pinch, drawn again when the pinch changed nothing. */
	choice(): TextSizeChoice;
	/** Text is being selected: two fingers do nothing. */
	selecting(): boolean;
	/** The pinch ended at this size, in whole pixels. */
	chosen(px: number): void;
}

export interface Pinch {
	/** Whether the size on screen is the fingers' and not the choice. */
	active(): boolean;
	dispose(): void;
}

export const NO_PINCH: Pinch = { active: () => false, dispose: () => undefined };

/** Two fingers that are down: how far apart they began, and once that changed enough, what the size counts from. */
interface Held {
	/** The two touches it follows, by their identifiers: a third finger changes nothing. */
	pair: readonly [number, number];
	size: number;
	from: number;
	anchor: Anchor | null;
	shown: number;
}

/** The pinch of a terminal whose sizes go to `chosen`, or none at all without one, as with the switch off. */
export const pinchFor = (chosen: PinchOptions["chosen"] | undefined, options: Omit<PinchOptions, "chosen">): Pinch => chosen === undefined ? NO_PINCH : watchPinch({ ...options, chosen });

const BLOCKING = { passive: false } as const;

function watchPinch({ pane, viewport, sizing, choice, selecting, chosen }: PinchOptions): Pinch {
	let held: Held | null = null;
	// From the second finger until the last one lifts: a finger that stays does not scroll the pane.
	let taken = false;
	let next: number | null = null;
	let frame = 0;
	const targets = new Set<EventTarget>();
	const zoomed = () => isZoomed(viewport?.scale ?? 1);

	const block = (event: Event) => {
		if (event.cancelable) event.preventDefault();
	};

	function started(event: TouchEvent): void {
		// A first finger: whatever was missed of the ones before it is over.
		if (event.touches.length < 2) return letGo();
		// A finger that joins may be the last to lift.
		if (taken) hear(event);
		if (!mayBegin(event)) return;
		event.preventDefault();
		if (!selecting()) begin(event);
	}

	const mayBegin = (event: TouchEvent) => event.cancelable && held === null && !zoomed();

	function begin(event: TouchEvent): void {
		const [one, two] = [event.touches[0]!, event.touches[1]!];
		taken = true;
		held = { pair: [one.identifier, two.identifier], size: sizing.size(), from: apart(one, two), anchor: null, shown: sizing.size() };
		hear(event);
	}

	/** On each finger's own target too: xterm draws its rows again at a new size, and a target taken out of the page tells only its own listeners. */
	function hear(event: TouchEvent): void {
		for (const touch of event.touches) listen(touch.target);
	}

	function letGo(): void {
		if (held !== null) finish();
		taken = false;
		for (const target of [...targets]) forget(target);
	}

	/** How far apart the pinch's own two fingers are, or null once one of them lifted. */
	function spread({ pair }: Held, event: TouchEvent): number | null {
		const [one, two] = pair.map(id => Array.from(event.touches).find(touch => touch.identifier === id));
		return one === undefined || two === undefined ? null : apart(one, two);
	}

	// Not `moved` itself: a finger may be on the pane, whose own listener stays.
	const movedOnTarget = (event: Event) => moved(event as TouchEvent);

	function listen(target: EventTarget): void {
		if (targets.has(target)) return;
		targets.add(target);
		target.addEventListener("touchmove", movedOnTarget, BLOCKING);
		target.addEventListener("touchend", ended as EventListener, BLOCKING);
		target.addEventListener("touchcancel", ended as EventListener, BLOCKING);
	}

	function forget(target: EventTarget): void {
		targets.delete(target);
		target.removeEventListener("touchmove", movedOnTarget);
		target.removeEventListener("touchend", ended as EventListener);
		target.removeEventListener("touchcancel", ended as EventListener);
	}

	function moved(event: TouchEvent): void {
		// One the browser does not let go of is its own scroll, which a new size would fight.
		if (!taken || !event.cancelable) return;
		event.preventDefault();
		const distance = held === null ? null : spread(held, event);
		if (held !== null && distance !== null) follow(held, distance);
	}

	function follow(now: Held, distance: number): void {
		if (now.anchor === null) {
			if (Math.abs(distance - now.from) < PINCH_SLOP) return;
			// Counted from here, so the text does not jump by what the slop swallowed.
			now.from = distance;
			// Now, not when the second finger landed: a fit may have gone again since, as in a turn.
			now.size = now.shown = sizing.size();
			now.anchor = sizing.anchor();
		}
		next = pinchSize(now.size, now.from, distance);
		if (frame === 0) frame = requestAnimationFrame(draw);
	}

	/** One size a frame, however many moves came. */
	function draw(): void {
		cancelAnimationFrame(frame);
		frame = 0;
		if (held === null || held.anchor === null || next === null || next === held.shown) return;
		held.shown = next;
		sizing.apply({ kind: "size", px: next }, held.anchor);
	}

	function ended(event: TouchEvent): void {
		if (!taken) return;
		block(event);
		if (held !== null && spread(held, event) === null) finish();
		if (event.touches.length === 0) letGo();
	}

	function finish(): void {
		draw();
		const done = held;
		const px = done === null ? null : pinchedSize(done.size, done.shown);
		if (done !== null && done.anchor !== null) sizing.apply(px === null ? choice() : { kind: "size", px }, done.anchor);
		held = null;
		next = null;
		if (px !== null) chosen(px);
	}

	/** Two fingers are the page's while it is zoomed, else ours; one finger scrolls either way. */
	const share = () => {
		pane.style.touchAction = zoomed() ? "" : "pan-x pan-y";
	};
	// Safari's own event for two fingers, beside the touches.
	const gesture = (event: Event) => {
		if (!zoomed()) block(event);
	};

	share();
	viewport?.addEventListener("resize", share);
	pane.addEventListener("touchstart", started, BLOCKING);
	// On the pane from the start: Safari on iPhone settles as a touch begins whether its moves can be stopped.
	pane.addEventListener("touchmove", moved, BLOCKING);
	pane.addEventListener("gesturestart", gesture, BLOCKING);

	return {
		active: () => held !== null && held.anchor !== null,
		dispose() {
			cancelAnimationFrame(frame);
			held = null;
			viewport?.removeEventListener("resize", share);
			pane.removeEventListener("touchstart", started);
			pane.removeEventListener("touchmove", moved);
			pane.removeEventListener("gesturestart", gesture);
			for (const target of [...targets]) forget(target);
			pane.style.touchAction = "";
		},
	};
}
