import { type RefObject, useEffect, useRef } from "react";
import { watchFingers } from "./fingers";
import { type Remembered, remember, restoreBy } from "../shared/keep-place";

/** A row this tall or less is what the place is kept by; a taller block is looked into, for the first row inside it. */
const ROW_HEIGHT = 120;

/** How long after a turn a later change still belongs to it: the notch's inset and the browser's bars may settle after the width. */
const TURN_MS = 400;

/** The first element that reaches into the view of `list`: its rows, found by going into whatever is taller than a row. */
function firstInView(list: HTMLElement): { row: Element; top: number } | null {
	const edge = list.getBoundingClientRect().top;
	let parent: Element = list;
	let found: { row: Element; top: number } | null = null;
	for (;;) {
		const next = Array.from(parent.children).find(child => {
			const box = child.getBoundingClientRect();
			return box.height > 0 && box.bottom > edge + 1;
		});
		if (next === undefined) return found;
		const box = next.getBoundingClientRect();
		found = { row: next, top: box.top };
		if (box.height <= ROW_HEIGHT) return found;
		parent = next;
	}
}

/**
 * Keeps the place in a list through a turn (issue 862, see src/shared/keep-place.ts): after each scroll of the person's own the
 * row at the top of the view is remembered, and when the list's WIDTH changes it is put back at the same offset. Not
 * on a change of height only, which the keyboard makes. The browser's own clamp after a size change and our own
 * scrolling send scroll events a frame later; they are not the person's, so they never replace what is remembered
 * (a list that was short while upright still returns to the same row when it is long again). Nothing moves while a
 * finger is down; the place is put back once it lifts.
 */
export function useKeepPlace(ref: RefObject<HTMLElement | null>): void {
	const attached = useRef<HTMLElement | null>(null);
	const detach = useRef<() => void>(() => undefined);
	// Runs after every render, and attaches only when the list's element is a new one: a screen may swap it (Diff reads, then shows).
	useEffect(() => {
		const list = ref.current;
		if (list === attached.current) return;
		detach.current();
		attached.current = list;
		detach.current = list === null ? () => undefined : keep(list);
	});
	useEffect(() => () => detach.current(), []);
}

function keep(list: HTMLElement): () => void {
	let place: Remembered<Element> = { kind: "top" };
	let width = list.clientWidth;
	let quiet = 0;
	let owed = false;
	let turnedAt = Number.NEGATIVE_INFINITY;
	const hush = () => {
		quiet += 1;
		requestAnimationFrame(() => requestAnimationFrame(() => void (quiet -= 1)));
	};
	const put = () => {
		owed = false;
		const edge = list.getBoundingClientRect().top;
		const row = place.kind === "row" && place.row.isConnected ? place.row.getBoundingClientRect().top : null;
		const by = restoreBy(place, list.scrollTop, row, edge);
		if (by === null) return;
		hush();
		list.scrollTop += by;
	};
	const scrolled = () => {
		if (quiet > 0) return;
		const first = firstInView(list);
		place = remember(list.scrollTop, first === null ? null : { row: first.row, top: first.top }, list.getBoundingClientRect().top);
	};
	const fingers = watchFingers(list, () => {
		if (owed) put();
	});
	const observer = new ResizeObserver(() => {
		// A clamp after any size change is no scroll of the person's.
		hush();
		if (list.clientWidth !== width) turnedAt = performance.now();
		width = list.clientWidth;
		if (performance.now() - turnedAt > TURN_MS) return;
		if (fingers.down()) owed = true;
		else put();
	});
	observer.observe(list);
	list.addEventListener("scroll", scrolled, { passive: true });
	// A list put back at a place before this (issue 911) is at that place, not at the top.
	scrolled();
	return () => {
		observer.disconnect();
		list.removeEventListener("scroll", scrolled);
		fingers.stop();
	};
}
