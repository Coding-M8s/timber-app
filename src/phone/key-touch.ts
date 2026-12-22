import { type KeyBox, keyBefore } from "./key-row";
import { edgeSpeed, edgeStep } from "./move-drag";
import { PRESS_MS, movedTooFar, startsPress } from "./press";
import { swallowClick } from "./press-touch";
import { FOOT_KEYS, type FootKey } from "./terminal-keys";

/**
 * The page's side of arranging the Terminal's key row (issue 1158): a hold on the row that starts it, and then the drag
 * of a key. Plain code, with no React, so the components that use it stay thin. Where a dragged key goes is decided in
 * ./key-row.ts.
 */

/** How long a finger rests on a key before it lifts it, in milliseconds: short, but a quick swipe still scrolls the row. */
export const LIFT_MS = 150;
/** How close to an end of the row, in pixels, a dragged key scrolls it. Less than the Workspace list's: between Add and the edge a small phone has only some 190px. */
const EDGE_ZONE = 28;

const elementOf = (event: Event): Element | null => event.target instanceof Element ? event.target : null;
const pointOf = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });
const noMenu = (event: Event) => event.preventDefault();

/** One finger from its press to its end, heard on the whole page: what it is on may be drawn again meanwhile. Answers what stops hearing it. */
function followPointer(pointer: number, hear: { moved(event: PointerEvent): void; ended(released: boolean): void }): () => void {
	const mine = (act: (event: PointerEvent) => void) => (event: PointerEvent) => {
		if (event.pointerId === pointer) act(event);
	};
	const moved = mine(event => hear.moved(event));
	const released = mine(() => hear.ended(true));
	const cancelled = mine(() => hear.ended(false));
	document.addEventListener("pointermove", moved, true);
	document.addEventListener("pointerup", released, true);
	document.addEventListener("pointercancel", cancelled, true);
	return () => {
		document.removeEventListener("pointermove", moved, true);
		document.removeEventListener("pointerup", released, true);
		document.removeEventListener("pointercancel", cancelled, true);
	};
}

/** Where the row was when a key of it was held: how far it was scrolled, and where in it the key ends. */
export interface HeldAt {
	scrolled: number;
	right: number;
}

/** The keyboard button may be beside the row: then it is the row's last key, and the row starts at its end. */
export const AT_THE_END: HeldAt = { scrolled: Number.MAX_SAFE_INTEGER, right: 0 };
export const AT_THE_START: HeldAt = { scrolled: 0, right: 0 };

function placeOf(key: Element): HeldAt {
	const row = key.closest(".key-row");
	if (row === null) return AT_THE_END;
	return { scrolled: row.scrollLeft, right: key.getBoundingClientRect().right - row.getBoundingClientRect().left + row.scrollLeft };
}

/** How far a row now `width` wide scrolls for this: as it was, but so that the key that was held is in sight, since Add and Done take room from the row. */
export const scrollFor = ({ scrolled, right }: HeldAt, width: number): number => Math.max(scrolled, right + 8 - width);

/** Hears a press and hold on any key of the bar that is on. Answers what ends it. */
export function createKeyHold(bar: HTMLElement, held: (at: HeldAt) => void): () => void {
	let stop = () => {};
	const down = (event: PointerEvent) => {
		// A second finger is no hold.
		stop();
		const key = elementOf(event)?.closest("button") ?? null;
		if (key === null || key.disabled || !startsPress(event)) return;
		const from = pointOf(event);
		const timer = window.setTimeout(() => {
			stop();
			// The release is no tap on the key.
			swallowClick();
			held(placeOf(key));
		}, PRESS_MS);
		const unfollow = followPointer(event.pointerId, {
			moved: move => {
				if (movedTooFar(from, pointOf(move))) stop();
			},
			ended: () => stop(),
		});
		stop = () => {
			window.clearTimeout(timer);
			unfollow();
		};
	};
	bar.addEventListener("pointerdown", down);
	bar.addEventListener("contextmenu", noMenu);
	return () => {
		stop();
		bar.removeEventListener("pointerdown", down);
		bar.removeEventListener("contextmenu", noMenu);
	};
}

export interface KeyDragEnv {
	/** The part that scrolls. Each key in it has `data-tile` with its name. */
	row: HTMLElement;
	/** What is dragged now, and which key it would go before (null for the end), or null once it is let go. */
	onDrag(drag: { key: FootKey; before: FootKey | null } | null): void;
	/** Let go in a place: put it there. */
	onDrop(key: FootKey, before: FootKey | null): void;
}

export interface KeyDrag {
	/** The row was drawn again: put the lifted key back under the finger. */
	place(): void;
	detach(): void;
}

/** A key under a finger. `grab` is how far right of the key's left edge the finger holds it. */
interface Lifted {
	key: FootKey;
	tile: HTMLElement;
	grab: number;
	/** Undefined until the finger moved: only then does the row scroll, and the key go anywhere. */
	before: FootKey | null | undefined;
}

const keyOf = (tile: HTMLElement): FootKey | undefined => FOOT_KEYS.find(key => key === tile.dataset.tile);

/** The key a finger went down on, or null: a finger on a minus takes the key away, however long it rests. */
function pressedTile(event: Event): { key: FootKey; tile: HTMLElement } | null {
	const element = elementOf(event);
	const tile = element?.closest(".key-minus") == null ? element?.closest<HTMLElement>("[data-tile]") : null;
	const key = tile == null ? undefined : keyOf(tile);
	return tile == null || key === undefined ? null : { key, tile };
}

/** The keys' boxes in the row, left to right as drawn. */
const boxesIn = (row: HTMLElement): KeyBox[] => [...row.querySelectorAll<HTMLElement>("[data-tile]")]
	.flatMap(tile => {
		const key = keyOf(tile);
		return key === undefined ? [] : [{ key, left: tile.offsetLeft, width: tile.offsetWidth }];
	})
	.sort((one, other) => one.left - other.left);

/** Lets a finger drag the row's keys, after a short rest on one. */
export function createKeyDrag({ row, onDrag, onDrop }: KeyDragEnv): KeyDrag {
	let lifted: Lifted | null = null;
	let x = 0;
	let frame = 0;
	let stop = () => {};

	/** Where the finger is in the row, scrolled past or not. */
	const inRow = () => x - row.getBoundingClientRect().left + row.scrollLeft;

	const place = () => {
		if (lifted !== null) lifted.tile.style.translate = `${inRow() - lifted.grab - lifted.tile.offsetLeft}px`;
	};

	const follow = () => {
		if (lifted === null) return;
		const before = keyBefore(boxesIn(row), lifted.key, inRow());
		if (before !== lifted.before) {
			lifted.before = before;
			onDrag({ key: lifted.key, before });
		}
		place();
	};

	/** Scrolls the row while a dragged key is near an end of it. */
	const scroll = (previous: number | null) => (time: number) => {
		const { left, right } = row.getBoundingClientRect();
		const speed = lifted?.before === undefined ? 0 : edgeSpeed(x, left, right, EDGE_ZONE);
		if (speed !== 0 && previous !== null) {
			row.scrollLeft += edgeStep(speed, time - previous);
			follow();
		}
		frame = requestAnimationFrame(scroll(time));
	};

	const lift = (key: FootKey, tile: HTMLElement) => {
		lifted = { key, tile, grab: inRow() - tile.offsetLeft, before: undefined };
		onDrag({ key, before: boxesIn(row).find(box => box.left > tile.offsetLeft)?.key ?? null });
		frame = requestAnimationFrame(scroll(null));
	};

	/** The finger is gone. A key that was dragged goes where it is, unless the drag was broken off. */
	const end = (released: boolean) => {
		stop();
		stop = () => {};
		cancelAnimationFrame(frame);
		if (lifted === null) return;
		const { key, tile, before } = lifted;
		lifted = null;
		tile.style.translate = "";
		onDrag(null);
		if (released && before !== undefined) onDrop(key, before);
	};

	const down = (event: PointerEvent) => {
		// A second finger breaks the drag off.
		end(false);
		const pressed = pressedTile(event);
		if (pressed === null || !startsPress(event)) return;
		const from = pointOf(event);
		x = from.x;
		const timer = window.setTimeout(() => lift(pressed.key, pressed.tile), LIFT_MS);
		const unfollow = followPointer(event.pointerId, {
			moved: move => {
				x = move.clientX;
				if (lifted !== null) follow();
				else if (movedTooFar(from, pointOf(move))) end(false);
			},
			ended: end,
		});
		stop = () => {
			window.clearTimeout(timer);
			unfollow();
		};
	};

	/** Keeps the row still under a lifted key. A move the browser may not be stopped from breaks the drag off: it is scrolling already. */
	const block = (event: TouchEvent) => {
		if (lifted === null) return;
		if (event.cancelable) event.preventDefault();
		else end(false);
	};
	const hidden = () => {
		if (document.hidden) end(false);
	};

	row.addEventListener("pointerdown", down);
	// On the row from the start: Safari on iPhone settles at the touch's start whether its moves can be stopped.
	row.addEventListener("touchmove", block, { passive: false });
	row.addEventListener("contextmenu", noMenu);
	document.addEventListener("visibilitychange", hidden);
	return {
		place,
		detach() {
			end(false);
			row.removeEventListener("pointerdown", down);
			row.removeEventListener("touchmove", block);
			row.removeEventListener("contextmenu", noMenu);
			document.removeEventListener("visibilitychange", hidden);
		},
	};
}

/**
 * Hears a finger that goes down outside the key bar and its sheet, on its way down, so what it is on still gets it, and
 * the focus that goes there, as with a keyboard's Tab: what types into the terminal must never have it meanwhile.
 * Answers what ends it.
 */
export function onOutside(act: () => void): () => void {
	const heard = (event: Event) => {
		if (elementOf(event)?.closest(".key-bar, [data-sheet]") == null) act();
	};
	const kinds = ["pointerdown", "focusin"] as const;
	for (const kind of kinds) document.addEventListener(kind, heard, true);
	return () => {
		for (const kind of kinds) document.removeEventListener(kind, heard, true);
	};
}
