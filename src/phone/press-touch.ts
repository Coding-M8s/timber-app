import { type DragEvent, type DragStep, type DragState, IDLE, type Landing, dragStep, edgeSpeed, edgeStep, landingAt } from "./move-drag";
import { boxesOf, moreOf } from "./move-held";
import { type Movable, type MoveCall, type ShownList, callFor, canMove, structureKey } from "./moves";
import { PRESS_CLICK_MS, PRESS_MS, type PressTarget, dragsWhole, movableOf, pressTarget, startsPress } from "./press";

/**
 * The page's side of a press and hold on the Workspace list (issues 912 and 913), as one set of listeners on the list,
 * not one on every row: the hold's timer, the frames that scroll the list at an edge, the browser's own menu, and the
 * click that must not follow a hold. What the press comes to, a drag or the sheet, is decided by `dragStep`
 * (./move-drag.ts), which never touches the page. Plain code, with no React, so the hook that uses it stays thin.
 *
 * The press is followed by its pointer events, which a mouse and a pen send too. The touch events are only for what
 * pointer events cannot do: keeping the list from scrolling under a lifted thing, and hearing a second finger.
 */

/** How long the phone buzzes at a lift, in milliseconds. */
const LIFT_BUZZ = 30;

/** How long after a sheet opened the browser's own menu for the same press does not open it again. */
const OPENED_MS = 1000;

/** What the press reads from the screen, and tells it. */
export interface PressTouchEnv {
	scroller: HTMLElement;
	/** The list and connection as drawn now, and whether a move already runs, which turns drags off. */
	read(): { list: ShownList | null; connected: boolean; busy: boolean };
	vibrate(milliseconds: number): void;
	/** Stop a pull to refresh the touch may have started: the rest of it must not pull the list. */
	cancelPull(): void;
	/** Make the move. Settles when the engine answered. */
	run(call: MoveCall, movable: Movable): Promise<unknown>;
	/** Open the sheet of what was held. `opener` is where the focus goes back to, for a sheet that a key or a screen reader asked for: what had it, or the thing's More button. */
	onOpen(target: PressTarget, opener: HTMLElement | null): void;
	/** A sentence for a drag that ended with a reason. */
	onNote(text: string): void;
	onChange(state: DragState): void;
}

/** The finger, pen, or mouse button that is down, from its press to its end, whatever the press has come to. */
interface Held {
	pointer: number;
	type: string;
	/** Whether the press was on the row or header itself, not on a button inside it. */
	whole: boolean;
	timer: number;
	y: number;
}

export interface PressTouch {
	/** The list's structure now: a change ends a drag that was not dropped yet. */
	structure(key: string | null): void;
	connection(connected: boolean): void;
	detach(): void;
}

const pointOf = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });

/** The click that the release of a hold makes goes nowhere, until the next press starts or a moment after the release. Answers what stops waiting for it. */
export function swallowClick(): () => void {
	let late: number | null = null;
	const swallow = (event: Event) => {
		// A click from the keyboard has no press under it.
		if (event instanceof MouseEvent && event.detail === 0) return;
		event.stopImmediatePropagation();
		event.preventDefault();
		done();
	};
	const released = () => {
		late = window.setTimeout(done, PRESS_CLICK_MS);
	};
	function done() {
		document.removeEventListener("click", swallow, true);
		document.removeEventListener("pointerdown", done, true);
		document.removeEventListener("pointerup", released, true);
		if (late !== null) window.clearTimeout(late);
	}
	document.addEventListener("click", swallow, true);
	document.addEventListener("pointerdown", done, true);
	document.addEventListener("pointerup", released, true);
	return done;
}

/** What has the focus inside the list, for the focus to go back to. */
function focusedIn(scroller: HTMLElement): HTMLElement | null {
	const focused = document.activeElement;
	return focused instanceof HTMLElement && scroller.contains(focused) ? focused : null;
}

/** Starts following presses on the scroller. */
export function createPressTouch(env: PressTouchEnv): PressTouch {
	const { scroller } = env;
	let state: DragState = IDLE;
	let held: Held | null = null;
	let frame = 0;
	let openedAt = Number.NEGATIVE_INFINITY;
	let unswallow = () => {};

	const keyNow = () => {
		const { list } = env.read();
		return list === null ? "" : structureKey(list);
	};

	/** Where the lifted thing would land with the finger where it is, or null while nothing is lifted. */
	const landingNow = (): Landing | null => {
		const { list } = env.read();
		if (list === null || state.phase !== "lifted" || held === null) return null;
		return landingAt(list, state.movable, held.y, boxesOf(scroller));
	};

	/** What the hold lifts: the thing itself, or null when it cannot be dragged now, so its sheet opens instead. A mouse does not drag. */
	const draggable = (target: PressTarget): Movable | null => {
		const { list, connected, busy } = env.read();
		const movable = movableOf(target);
		const may = held !== null && held.whole && held.type !== "mouse" && connected && !busy;
		return may && list !== null && canMove(list, movable) ? movable : null;
	};

	/** Scrolls the list while a dragged thing is near an edge. One only lifted, near an edge or not, stays where it is. */
	const follow = (previous: number | null) => (time: number) => {
		if (state.phase !== "lifted" || held === null) return;
		const box = scroller.getBoundingClientRect();
		const speed = state.moved ? edgeSpeed(held.y, box.top, box.bottom) : 0;
		if (speed !== 0 && previous !== null) scroller.scrollTop += edgeStep(speed, time - previous);
		frame = requestAnimationFrame(follow(time));
	};

	const open = (target: PressTarget, opener: HTMLElement | null) => {
		openedAt = performance.now();
		env.onOpen(target, opener);
	};

	/** Does what a step asks: lift the thing, make the move and hear when it was answered, or open the sheet. */
	const act = (effect: DragStep["effect"]) => {
		if (effect?.kind === "lift") {
			env.vibrate(LIFT_BUZZ);
			frame = requestAnimationFrame(follow(null));
		}
		if (effect?.kind === "run") void Promise.resolve(env.run(effect.call, effect.movable)).catch(() => undefined).finally(() => feed({ kind: "answered" }));
		if (effect?.kind === "open") open(effect.target, null);
	};

	const feed = (event: DragEvent) => {
		const step = dragStep(state, event);
		const changed = step.state !== state;
		state = step.state;
		if (changed) env.onChange(state);
		if (step.note !== null) env.onNote(step.note);
		act(step.effect);
		if (state.phase !== "lifted") cancelAnimationFrame(frame);
		if (state.phase !== "pressed" && held !== null) window.clearTimeout(held.timer);
	};

	/** The hold is over. It is no tap any more: the click that may follow it opens nothing, and the touch pulls nothing. */
	const timeUp = () => {
		if (state.phase !== "pressed") return;
		unswallow();
		unswallow = swallowClick();
		env.cancelPull();
		feed({ kind: "timer", movable: draggable(state.target), key: keyNow() });
	};

	const moved = (event: PointerEvent) => {
		if (held === null || event.pointerId !== held.pointer) return;
		held.y = event.clientY;
		feed({ kind: "move", at: pointOf(event), landing: landingNow() });
	};

	/** The finger is gone: nothing of it is heard any more. */
	const letGo = () => {
		if (held !== null) window.clearTimeout(held.timer);
		held = null;
		document.removeEventListener("pointermove", moved, true);
		document.removeEventListener("pointerup", released, true);
		document.removeEventListener("pointercancel", cancelled, true);
	};

	function released(event: PointerEvent) {
		if (event.pointerId !== held?.pointer) return;
		const { list } = env.read();
		const place = state.phase === "lifted" ? state.landing.place : null;
		const call = list !== null && state.phase === "lifted" && place !== null ? callFor(list, state.movable, place) : null;
		letGo();
		feed({ kind: "release", key: keyNow(), call });
	}

	function cancelled(event: PointerEvent) {
		if (event.pointerId !== held?.pointer) return;
		letGo();
		feed({ kind: "cancelled" });
	}

	const down = (event: PointerEvent) => {
		// A second finger is a gesture of its own, such as a pinch. A first one while another is still held has replaced it.
		if (held !== null && event.pointerId !== held.pointer && !event.isPrimary) return feed({ kind: "second-finger" });
		const element = event.target instanceof Element ? event.target : null;
		const target = startsPress(event) ? pressTarget(element) : null;
		if (element === null || target === null) return;
		letGo();
		held = { pointer: event.pointerId, type: event.pointerType, whole: dragsWhole(element), y: event.clientY, timer: window.setTimeout(timeUp, PRESS_MS) };
		// On the page, not the list: a finger that leaves the list, or whose row is drawn again, is still heard.
		document.addEventListener("pointermove", moved, true);
		document.addEventListener("pointerup", released, true);
		document.addEventListener("pointercancel", cancelled, true);
		feed({ kind: "press", target, at: pointOf(event) });
	};

	/** The browser's own menu: Android's for a long press, a mouse's right button, TalkBack, the keyboard's menu key. Never shown over a row. */
	const menu = (event: MouseEvent) => {
		const target = pressTarget(event.target instanceof Element ? event.target : null);
		if (target === null) return;
		event.preventDefault();
		// With a finger down it comes with a hold that this already follows: a drag may be about to start, so it opens nothing.
		if (held !== null && held.type !== "mouse") return feed({ kind: "menu-asked" });
		if (performance.now() - openedAt < OPENED_MS) return;
		feed({ kind: "lost-touch" });
		unswallow();
		unswallow = swallowClick();
		env.cancelPull();
		open(target, focusedIn(scroller) ?? moreOf(scroller, movableOf(target)));
	};

	/** Keeps the list still under a lifted thing. A move the browser may not be stopped from ends the drag: it is scrolling the list already. */
	const block = (event: TouchEvent) => {
		if (state.phase !== "lifted") return;
		if (event.cancelable) event.preventDefault();
		else feed({ kind: "lost-touch" });
	};
	const touched = (event: TouchEvent) => {
		if (event.touches.length > 1) return feed({ kind: "second-finger" });
		// On the touch's own target too, which still has its moves once it is out of the page.
		const { target } = event;
		const ended = () => {
			target?.removeEventListener("touchmove", block as EventListener);
			target?.removeEventListener("touchend", ended);
			target?.removeEventListener("touchcancel", ended);
		};
		target?.addEventListener("touchmove", block as EventListener, { passive: false });
		target?.addEventListener("touchend", ended);
		target?.addEventListener("touchcancel", ended);
	};
	const scrolled = () => feed({ kind: "scrolled", landing: landingNow() });
	const hidden = () => {
		if (document.hidden) feed({ kind: "lost-touch" });
	};

	scroller.addEventListener("pointerdown", down);
	scroller.addEventListener("touchstart", touched, { passive: true });
	// On the list from the start, not added at a press: Safari on iPhone settles at the touch's start whether its moves can be stopped.
	scroller.addEventListener("touchmove", block, { passive: false });
	scroller.addEventListener("scroll", scrolled, { passive: true });
	scroller.addEventListener("contextmenu", menu);
	document.addEventListener("visibilitychange", hidden);

	return {
		structure: key => feed({ kind: "structure", key: key ?? "" }),
		connection: connected => feed({ kind: "connection", connected }),
		detach() {
			letGo();
			cancelAnimationFrame(frame);
			unswallow();
			state = IDLE;
			scroller.removeEventListener("pointerdown", down);
			scroller.removeEventListener("touchstart", touched);
			scroller.removeEventListener("touchmove", block);
			scroller.removeEventListener("scroll", scrolled);
			scroller.removeEventListener("contextmenu", menu);
			document.removeEventListener("visibilitychange", hidden);
		},
	};
}
