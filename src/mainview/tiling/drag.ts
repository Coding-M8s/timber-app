// Dragging a tab by pointer events.
import type { PointerEvent as ReactPointerEvent } from "react";
import { useSyncExternalStore } from "react";
import { stripInsertion, zoneAt, type Zone } from "./layout";
import { applyDrop, dropWouldChange } from "./layout-state";

type Box = { left: number; top: number; width: number; height: number };
/** Where a drop would land: between tabs of a strip, or on a zone of a pane body. */
export type DragTarget = { kind: "strip"; group: string; index: number; bar: Box } | { kind: "pane"; group: string; zone: Zone; rect: Box };
export interface DragState {
	session: string;
	label: string;
	x: number;
	y: number;
	started: boolean;
	target: DragTarget | null;
}

const THRESHOLD = 10;
let drag: DragState | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));
const set = (next: DragState | null) => {
	drag = next;
	listeners.forEach(listener => listener());
};
export const useDrag = (): DragState | null => useSyncExternalStore(subscribe, () => drag, () => null);

const boxOf = (r: DOMRect): Box => ({ left: r.left, top: r.top, width: r.width, height: r.height });

/** A tab strip under a point: the insertion index from the tabs' midpoints, and the mark. */
function stripTarget(strip: HTMLElement, x: number, y: number): DragTarget {
	const box = strip.getBoundingClientRect();
	// The tabs may wrap onto several lines: the index and the mark follow the line under the pointer.
	const { index, bar } = stripInsertion([...strip.querySelectorAll<HTMLElement>("[data-chip]")].map(t => boxOf(t.getBoundingClientRect())), x, y);
	return { kind: "strip", group: strip.dataset.strip!, index, bar: bar ?? { left: box.left - 1, top: box.top, width: 2, height: box.height } };
}

/** A pane body under a point: the zone of it, or null for a pane with no size. */
function paneTarget(pane: HTMLElement, x: number, y: number): DragTarget | null {
	const box = pane.getBoundingClientRect();
	if (box.width <= 0 || box.height <= 0) return null;
	return { kind: "pane", group: pane.dataset.pane!, zone: zoneAt((x - box.left) / box.width, (y - box.top) / box.height), rect: boxOf(box) };
}

/** What is under a point: a tab strip, a pane body (its zone), or nothing. */
export function targetAt(x: number, y: number): DragTarget | null {
	const under = document.elementFromPoint(x, y);
	const strip = under?.closest<HTMLElement>("[data-strip]");
	if (strip) return stripTarget(strip, x, y);
	const pane = under?.closest<HTMLElement>("[data-pane]");
	return pane ? paneTarget(pane, x, y) : null;
}

/** The click that follows a drag must not reach the tab. */
function swallowNextClick(): void {
	const swallow = (c: Event) => c.stopPropagation();
	window.addEventListener("click", swallow, { capture: true, once: true });
	setTimeout(() => window.removeEventListener("click", swallow, true), 100);
}

/** The target of a drag of `session`, or null where the drop would change nothing: no mark shows there and the release does nothing. */
const liveTarget = (session: string, x: number, y: number): DragTarget | null => {
	const target = targetAt(x, y);
	return target && dropWouldChange(session, target) ? target : null;
};

/**
 * Press on a tab: a drag once the pointer moved a few pixels. Without that, `onTap` runs on pointer up, so a press
 * that became a drag never activates. Escape cancels, and a drop anywhere that is not a strip or pane does nothing.
 */
export function beginDrag(event: ReactPointerEvent, session: string, label: string, onTap?: () => void): void {
	if (event.button !== 0 || drag !== null) return;
	const startX = event.clientX;
	const startY = event.clientY;
	let started = false;
	let cancelled = false;

	const move = (e: PointerEvent) => {
		if (cancelled) return;
		if (!started && Math.hypot(e.clientX - startX, e.clientY - startY) < THRESHOLD) return;
		started = true;
		document.body.style.userSelect = "none";
		set({ session, label, x: e.clientX, y: e.clientY, started: true, target: liveTarget(session, e.clientX, e.clientY) });
	};
	const finish = () => {
		document.removeEventListener("pointermove", move, true);
		document.removeEventListener("pointerup", up, true);
		document.removeEventListener("pointercancel", cancel, true);
		document.removeEventListener("keydown", key, true);
		document.body.style.userSelect = "";
		set(null);
	};
	const up = (e: PointerEvent) => {
		const wasStarted = started;
		const target = wasStarted && !cancelled ? liveTarget(session, e.clientX, e.clientY) : null;
		finish();
		if (wasStarted) swallowNextClick();
		if (cancelled) return;
		if (wasStarted) applyDrop(session, target);
		else onTap?.();
	};
	const cancel = () => {
		cancelled = true;
		finish();
	};
	const key = (e: KeyboardEvent) => {
		if (e.key !== "Escape") return;
		e.preventDefault();
		e.stopPropagation();
		// Keep listening until the button is let go, so the click is still swallowed; nothing drops.
		cancelled = true;
		set(null);
	};
	document.addEventListener("pointermove", move, true);
	document.addEventListener("pointerup", up, true);
	document.addEventListener("pointercancel", cancel, true);
	document.addEventListener("keydown", key, true);
}
