import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import type { Spot, SpotKeeper } from "./places";
import { type Places, shiftNow, topRow } from "./use-hold-place";

/** The row at the top of `box`, as a spot says it, if there is one. */
function rowNow(box: HTMLElement, places: Places): Pick<Spot, "row" | "offset"> {
	const held = topRow(box, box.getBoundingClientRect().top, places);
	return held?.kind === "row" ? { row: held.key, offset: held.offset } : {};
}

/** Where `box` is scrolled to now. Null at the very top. */
function spotNow(box: HTMLElement, places: Places | undefined): Spot | null {
	if (box.scrollTop <= 0) return null;
	return { top: box.scrollTop, ...(places === undefined ? {} : rowNow(box, places)) };
}

/** Scrolls to a spot: its pixels, then the row that was at the top, if it is still there, since rows may have come or gone. */
function putBack(box: HTMLElement, spot: Spot, places: Places | undefined): void {
	box.scrollTop = spot.top;
	if (places === undefined || spot.row === undefined || spot.offset === undefined) return;
	box.scrollTop += shiftNow(box, { kind: "row", key: spot.row, offset: spot.offset }, places);
}

/**
 * Puts a list or a pane back where it was left (issue 911), once, before it is painted, as soon as what it shows has
 * been read (`ready`), and keeps the place as it scrolls. A finger, a wheel, or a key before that means the person is
 * already somewhere, so nothing is moved. Call it before `useHoldPlace`, which then holds the place it was put at.
 * With `keeper` null nothing is put back or kept.
 */
export function useSpot(ref: RefObject<HTMLElement | null>, keeper: SpotKeeper | null, ready: boolean, places?: Places): void {
	const owed = useRef<{ spot: Spot | null } | null>(null);
	owed.current ??= { spot: keeper?.get() ?? null };
	const latest = useRef({ keeper, places });
	latest.current = { keeper, places };
	const attached = useRef<HTMLElement | null>(null);
	const detach = useRef<() => void>(() => undefined);

	useLayoutEffect(() => {
		const box = ref.current;
		const spot = owed.current?.spot ?? null;
		if (!ready || box === null || spot === null) return;
		owed.current = { spot: null };
		putBack(box, spot, places);
	});

	// After every render, since a screen may swap the element: a file is read, then shown.
	useEffect(() => {
		const box = ref.current;
		if (box === attached.current) return;
		detach.current();
		attached.current = box;
		if (box === null) return void (detach.current = () => undefined);
		const scrolled = () => {
			if (owed.current?.spot === null) latest.current.keeper?.set(spotNow(box, latest.current.places));
		};
		const taken = () => void (owed.current = { spot: null });
		const own = ["touchstart", "wheel", "keydown"] as const;
		box.addEventListener("scroll", scrolled, { passive: true });
		for (const event of own) box.addEventListener(event, taken, { passive: true });
		detach.current = () => {
			box.removeEventListener("scroll", scrolled);
			for (const event of own) box.removeEventListener(event, taken);
		};
	});
	useEffect(() => () => detach.current(), []);
}
