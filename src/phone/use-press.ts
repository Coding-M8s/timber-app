import { type RefObject, useEffect, useRef } from "react";
import { PRESS_CLICK_MS, PRESS_MS, type PressTarget, movedTooFar, pressTarget, startsPress } from "./press";

/** How long a press that opened a sheet counts, so the browser's own long press (a context menu) does not open it twice. */
const OPENED_MS = 1000;

/**
 * A press and hold on a row or header of a list (issue 912), as one set of listeners on the list, not one on every row:
 * a finger held still for PRESS_MS, a context menu (Android's own long press, a mouse's right button, TalkBack, the
 * keyboard's menu key). The release of a press that fired makes a click, which would open the worktree or press a
 * button of the sheet: that click, and no other, is swallowed. A scroll, a second finger, and a finger that moved ends
 * the wait. `onPress` is told the part of the list pressed; a press on a button inside a row is a press on the row.
 */
export function usePress(list: RefObject<HTMLElement | null>, onPress: (target: PressTarget) => void): void {
	const latest = useRef(onPress);
	latest.current = onPress;
	useEffect(() => {
		const element = list.current;
		if (element === null) return;
		let waiting: { pointer: number; at: { x: number; y: number }; target: PressTarget; timer: ReturnType<typeof setTimeout> } | null = null;
		let openedAt = Number.NEGATIVE_INFINITY;
		let swallowing: (() => void) | null = null;

		const stopWaiting = () => {
			if (waiting !== null) clearTimeout(waiting.timer);
			waiting = null;
		};
		// The click that the release of this press makes goes nowhere, until the next press starts or a moment after the release.
		const swallowClick = () => {
			swallowing?.();
			const swallow = (event: Event) => {
				// A click from the keyboard has no press under it.
				if (event instanceof MouseEvent && event.detail === 0) return;
				event.stopImmediatePropagation();
				event.preventDefault();
				done();
			};
			let late: ReturnType<typeof setTimeout> | null = null;
			const released = () => {
				late = setTimeout(done, PRESS_CLICK_MS);
			};
			function done() {
				document.removeEventListener("click", swallow, true);
				document.removeEventListener("pointerdown", done, true);
				document.removeEventListener("pointerup", released, true);
				if (late !== null) clearTimeout(late);
				swallowing = null;
			}
			document.addEventListener("click", swallow, true);
			document.addEventListener("pointerdown", done, true);
			document.addEventListener("pointerup", released, true);
			swallowing = done;
		};
		const open = (target: PressTarget) => {
			openedAt = performance.now();
			swallowClick();
			latest.current(target);
		};

		// The part of the list an event is on, if any.
		const targetOf = (event: Event) => pressTarget(event.target instanceof Element ? event.target : null);
		const anotherPointer = (event: PointerEvent) => waiting !== null && event.pointerId !== waiting.pointer;
		const down = (event: PointerEvent) => {
			// A second finger is a gesture of its own, such as a pinch.
			if (anotherPointer(event)) {
				stopWaiting();
				return;
			}
			const target = startsPress(event) ? targetOf(event) : null;
			if (target === null) return;
			stopWaiting();
			const pointer = event.pointerId;
			waiting = {
				pointer, at: { x: event.clientX, y: event.clientY }, target,
				timer: setTimeout(() => {
					waiting = null;
					open(target);
				}, PRESS_MS),
			};
		};
		const move = (event: PointerEvent) => {
			if (waiting !== null && event.pointerId === waiting.pointer && movedTooFar(waiting.at, { x: event.clientX, y: event.clientY })) stopWaiting();
		};
		const end = (event: PointerEvent) => {
			if (waiting !== null && event.pointerId === waiting.pointer) stopWaiting();
		};
		const menu = (event: MouseEvent) => {
			const target = targetOf(event);
			if (target === null) return;
			// No browser menu over a row. One that came with a press that already opened the sheet opens nothing more.
			event.preventDefault();
			if (performance.now() - openedAt < OPENED_MS) return;
			stopWaiting();
			open(target);
		};

		const touched = (event: TouchEvent) => {
			if (event.touches.length > 1) stopWaiting();
		};

		element.addEventListener("pointerdown", down);
		element.addEventListener("touchstart", touched, { passive: true });
		element.addEventListener("pointermove", move);
		element.addEventListener("pointerup", end);
		element.addEventListener("pointercancel", end);
		element.addEventListener("scroll", stopWaiting);
		element.addEventListener("contextmenu", menu);
		return () => {
			stopWaiting();
			swallowing?.();
			element.removeEventListener("pointerdown", down);
			element.removeEventListener("touchstart", touched);
			element.removeEventListener("pointermove", move);
			element.removeEventListener("pointerup", end);
			element.removeEventListener("pointercancel", end);
			element.removeEventListener("scroll", stopWaiting);
			element.removeEventListener("contextmenu", menu);
		};
	}, [list]);
}
