import { useEffect, useRef, useState } from "react";
import type { SidePanelView } from "../../shared/layout";
import { placeSidePanelView } from "../../shared/side-panel-order";
import { type RailDrag, railDropPlace } from "../rail-order";
import { type Press, type PressMove, draggingPress, pressBy } from "../repository-drag";

/** A press on a rail button that may become a drag. `put` is true once Escape put the drag away: the button is still held then. */
type RailPress = Press & { view: SidePanelView; put: boolean };

/** What a drag keeps between draws: the press going on, and whether a drag ended just now, so the click that follows does nothing. */
interface RailDragMemory {
	press: RailPress | null;
	ended: boolean;
}

/** What a drag asks of the rail. */
interface RailDragHost {
	/** Where this view would land for the pointer at `y`. */
	dropAt: (view: SidePanelView, y: number) => SidePanelView | null;
	/** Show the drag, or none. */
	show: (drag: RailDrag | null) => void;
	drop: (drag: RailDrag) => void;
}

/** Whether Escape puts a drag away now; the press stays until the button is let go. */
export function putRailDragAway(memory: RailDragMemory): boolean {
	if (!memory.press?.dragging) return false;
	memory.press.put = true;
	return true;
}

/** The steps of a drag, from the pointer's events on a rail button. */
export function railDragSteps(memory: RailDragMemory, host: RailDragHost) {
	const stop = () => {
		memory.press = null;
		host.show(null);
	};
	const letGo = (press: RailPress, y: number) => {
		// The click that ends a drag comes right after the release, or not at all, so only that one is swallowed.
		memory.ended = true;
		setTimeout(() => {
			memory.ended = false;
		}, 0);
		if (!press.put) host.drop({ view: press.view, before: host.dropAt(press.view, y) });
	};
	return {
		onPointerDown: (view: SidePanelView, event: { button: number; pointerId: number; clientY: number }) => {
			if (event.button === 0) memory.press = { view, pointerId: event.pointerId, startY: event.clientY, dragging: false, put: false };
		},
		onPointerMove: (event: PressMove & { buttons: number }) => {
			// Let go where the button did not hear it, such as beside it before the drag began: the press is over.
			if (event.buttons === 0 && memory.press !== null) stop();
			const press = draggingPress(memory.press, event);
			if (press !== null && !press.put) host.show({ view: press.view, before: host.dropAt(press.view, event.clientY) });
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

/** The rail's buttons but this view's, with their middles, top to bottom as drawn. */
function slotsBeside(rail: HTMLElement | null, view: SidePanelView) {
	const buttons = [...rail?.querySelectorAll<HTMLElement>("[data-rail-view]") ?? []];
	return buttons.filter(button => button.dataset.railView !== view).map(button => {
		const box = button.getBoundingClientRect();
		return { view: button.dataset.railView as SidePanelView, middle: box.top + box.height / 2 };
	});
}

/**
 * Dragging a rail button to a new place (issue 832). A press becomes a drag
 * after a few pixels, so a click still shows or hides a view, and the click
 * that ends a drag does nothing. Escape puts the drag away. `onMoved` gets
 * the new order, only when a drop changed it.
 */
export function useRailDrag(rail: { current: HTMLElement | null }, views: readonly SidePanelView[], onMoved: (view: SidePanelView, views: SidePanelView[]) => void) {
	const memory = useRef<RailDragMemory>({ press: null, ended: false });
	const [drag, show] = useState<RailDrag | null>(null);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || !putRailDragAway(memory.current)) return;
			event.preventDefault();
			event.stopPropagation();
			show(null);
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, []);

	const on = railDragSteps(memory.current, {
		dropAt: (view, y) => railDropPlace(slotsBeside(rail.current, view), y),
		show: next => show(last => last !== null && last.view === next?.view && last.before === next.before ? last : next),
		drop: ({ view, before }) => {
			const moved = placeSidePanelView(views, view, before);
			if (moved !== null) onMoved(view, moved);
		},
	});
	/** What a click does, unless it is the one that ends a drag. */
	const unlessDragged = (act: () => void) => {
		if (!memory.current.ended) act();
	};
	return { drag, on, unlessDragged };
}
