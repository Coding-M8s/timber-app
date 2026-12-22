import type { Terminal } from "@xterm/xterm";
import { goToLine } from "./terminal-scroll";
import { type Point, pushDirection } from "./terminal-select";

/**
 * Scrolling while a finger that drags a selection rests near an edge of the
 * Terminal pane (issue 810). Up, the pane scrolls first, then xterm's
 * scrollback; down, the scrollback first, then the pane (xterm never scrolls
 * itself under a finger). Sideways only the pane scrolls.
 */

/** Milliseconds between steps. */
const STEP_MS = 50;

export interface EdgeScroll {
	/** The finger, which began its drag at `from`, is at `point` now. */
	follow(from: Point, point: Point): void;
	stop(): void;
}

export function createEdgeScroll(options: { pane: HTMLElement; terminal: Terminal; step(): number; moved(): void }): EdgeScroll {
	const { pane, terminal } = options;
	let finger: { from: Point; point: Point } | null = null;
	let timer: ReturnType<typeof setInterval> | null = null;

	const direction = () => {
		if (finger === null) return { x: 0, y: 0 } as const;
		const box = pane.getBoundingClientRect();
		return pushDirection(finger.from, finger.point, { left: box.left, top: box.top, right: box.right, bottom: box.bottom });
	};

	function up(step: number): void {
		if (pane.scrollTop > 0) pane.scrollTop = Math.max(0, pane.scrollTop - step);
		else goToLine(terminal, Math.max(0, terminal.buffer.active.viewportY - 1));
	}

	function down(step: number): void {
		const buffer = terminal.buffer.active;
		if (buffer.viewportY < buffer.baseY) goToLine(terminal, buffer.viewportY + 1);
		else pane.scrollTop += step;
	}

	function tick(): void {
		const way = direction();
		if (way.x === 0 && way.y === 0) return stop();
		push(way, options.step());
		options.moved();
	}

	function push(way: { x: number; y: number }, step: number): void {
		if (way.y < 0) up(step);
		if (way.y > 0) down(step);
		pane.scrollLeft += way.x * step;
	}

	function stop(): void {
		if (timer !== null) clearInterval(timer);
		timer = null;
	}

	return {
		follow(from, point) {
			finger = { from, point };
			const way = direction();
			if ((way.x !== 0 || way.y !== 0) && timer === null) timer = setInterval(tick, STEP_MS);
		},
		stop() {
			finger = null;
			stop();
		},
	};
}
