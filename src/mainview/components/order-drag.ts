import { type RefObject, useEffect, useRef, useState } from "react";
import { placeInOwnOrder } from "../../shared/own-order";
import { chopsDragScroll } from "../chops-panel-format";
import { type OrderDrag, orderDropPlace } from "../own-order-format";
import { type Press, type PressMove, draggingPress, pressBy } from "../repository-drag";

/** A press that may become a drag. `put` is true once Escape put the drag away: the pointer is still held then. */
type OrderPress<Id extends string> = Press & { id: Id; put: boolean };

/** What a drag keeps between draws: the press going on, where its pointer is, and whether a drag ended just now, so the click that follows does nothing. */
export interface OrderDragMemory<Id extends string> {
	press: OrderPress<Id> | null;
	y: number;
	ended: boolean;
}

/** What a drag asks of the list it is in. */
interface OrderDragHost<Id extends string> {
	/** Where this one would land for the pointer at `y`. */
	dropAt: (id: Id, y: number) => Id | null;
	/** Show the drag, or none. */
	show: (drag: OrderDrag<Id> | null) => void;
	drop: (drag: OrderDrag<Id>) => void;
}

/** Whether Escape puts a drag away now; the press stays until the pointer is let go. */
export function putOrderDragAway<Id extends string>(memory: OrderDragMemory<Id>): boolean {
	if (!memory.press?.dragging) return false;
	memory.press.put = true;
	return true;
}

/** The steps of a drag, from the pointer's events on what is dragged. */
export function orderDragSteps<Id extends string>(memory: OrderDragMemory<Id>, host: OrderDragHost<Id>) {
	const stop = () => {
		memory.press = null;
		host.show(null);
	};
	const letGo = (press: OrderPress<Id>, y: number) => {
		// The click that ends a drag comes right after the release, or not at all, so only that one is swallowed.
		memory.ended = true;
		setTimeout(() => {
			memory.ended = false;
		}, 0);
		if (!press.put) host.drop({ id: press.id, before: host.dropAt(press.id, y) });
	};
	return {
		onPointerDown: (id: Id, event: { button: number; pointerId: number; clientY: number }) => {
			if (event.button === 0) memory.press = { id, pointerId: event.pointerId, startY: event.clientY, dragging: false, put: false };
		},
		onPointerMove: (event: PressMove & { buttons: number }) => {
			// Let go where it was not heard, such as beside it before the drag began: the press is over.
			if (event.buttons === 0 && memory.press !== null) stop();
			const press = draggingPress(memory.press, event);
			if (press === null || press.put) return;
			memory.y = event.clientY;
			host.show({ id: press.id, before: host.dropAt(press.id, event.clientY) });
		},
		onPointerUp: (event: { pointerId: number; clientY: number }) => {
			const press = pressBy(memory.press, event.pointerId);
			if (press === null) return;
			stop();
			if (press.dragging) letGo(press, event.clientY);
		},
		onPointerCancel: stop,
	};
}

/** The list a drag moves things in. */
interface OrderDragList<Id extends string> {
	/** The ones drawn, top to bottom. */
	ids: readonly Id[];
	/** The box of one of them, or undefined while it is not drawn. */
	boxOf: (id: Id) => DOMRect | undefined;
	/** What scrolls when the list has no room for all of them, and so scrolls near its ends during a drag. */
	scroller?: () => HTMLElement | null;
	/** Gets the new order, only when a drop changed it. */
	onMoved: (id: Id, order: Id[]) => void;
}

/** Scroll a list a step for a pointer at `y` near or past its ends; whether it moved. */
export function scrollForPointer(list: Pick<HTMLElement, "getBoundingClientRect" | "scrollTop"> | null | undefined, y: number): boolean {
	if (!list) return false;
	const { top, bottom } = list.getBoundingClientRect();
	const before = list.scrollTop;
	const step = chopsDragScroll(y, top, bottom);
	if (step !== 0) list.scrollTop = before + step;
	return list.scrollTop !== before;
}

/** While one is dragged near an end of a list that scrolls, or past it, the list scrolls a little each frame, and where it would land follows. */
function useDragScroll(dragging: boolean, step: RefObject<() => void>) {
	useEffect(() => {
		if (!dragging) return;
		let frame = requestAnimationFrame(function next() {
			step.current();
			frame = requestAnimationFrame(next);
		});
		return () => cancelAnimationFrame(frame);
	}, [dragging, step]);
}

/**
 * Dragging one of a list to a new place, as on the rail (issue 832) and at
 * the foot of the Changes view (issue 1216). A press becomes a drag after a
 * few pixels, so a click stays a click, and the click that ends a drag does
 * nothing (`endsDrag`). Escape puts the drag away.
 */
export function useOrderDrag<Id extends string>({ ids, boxOf, scroller, onMoved }: OrderDragList<Id>) {
	const memory = useRef<OrderDragMemory<Id>>({ press: null, y: 0, ended: false });
	const [drag, show] = useState<OrderDrag<Id> | null>(null);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || !putOrderDragAway(memory.current)) return;
			event.preventDefault();
			event.stopPropagation();
			show(null);
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, []);

	const dropAt = (dragged: Id, y: number) => orderDropPlace(ids.filter(id => id !== dragged).flatMap(id => {
		const box = boxOf(id);
		return box === undefined ? [] : [{ id, middle: box.top + box.height / 2 }];
	}), y);
	const showDrag = (next: OrderDrag<Id> | null) => show(last => (last !== null && last.id === next?.id && last.before === next.before ? last : next));
	const on = orderDragSteps(memory.current, {
		dropAt,
		show: showDrag,
		drop: ({ id, before }) => {
			const moved = placeInOwnOrder(ids, id, before);
			if (moved !== null) onMoved(id, moved);
		},
	});

	const scrollStep = useRef(() => {});
	scrollStep.current = () => {
		if (drag !== null && scrollForPointer(scroller?.(), memory.current.y)) showDrag({ id: drag.id, before: dropAt(drag.id, memory.current.y) });
	};
	useDragScroll(drag !== null && scroller !== undefined, scrollStep);

	/** Whether a click is the one that ends a drag. */
	const endsDrag = () => memory.current.ended;
	return { drag, on, endsDrag };
}
