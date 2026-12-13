/**
 * Whether a finger is on `element`, and a call when the last one lifts (issue 862). A touch ends on the element it
 * started on, and one taken out of the page meanwhile, as a row xterm draws again is, no longer passes its events up
 * to `element`. So the end is heard on the touch's own target.
 */
export function watchFingers(element: HTMLElement, lifted: () => void): { down(): boolean; stop(): void } {
	let down = false;
	const ended = (event: TouchEvent) => {
		// Another finger is still on the same target, as in a pinch: its end is heard there too.
		if (event.targetTouches.length === 0) {
			event.target?.removeEventListener("touchend", ended as EventListener);
			event.target?.removeEventListener("touchcancel", ended as EventListener);
		}
		down = event.touches.length > 0;
		if (!down) lifted();
	};
	const started = (event: TouchEvent) => {
		down = true;
		event.target?.addEventListener("touchend", ended as EventListener, { passive: true });
		event.target?.addEventListener("touchcancel", ended as EventListener, { passive: true });
	};
	element.addEventListener("touchstart", started, { passive: true });
	return { down: () => down, stop: () => element.removeEventListener("touchstart", started) };
}
