import { type PointerEvent, useRef, useState } from "react";

/** A drag of a panel's edge: where it started and the width then. */
interface EdgeDragStart {
	x: number;
	width: number;
}

/** What an edge needs for a drag: the width it starts from, how to resize as the pointer moves, and how to save at the end. */
export interface EdgeDragOptions {
	startWidth: () => number;
	resize: (startWidth: number, moved: number) => void;
	save: () => void;
}

/**
 * Dragging a panel's edge, as the sidebar's and the side panel's are: the
 * left button takes the pointer, the width follows it on screen, and it is
 * saved once when the drag ends, never while it moves.
 */
export function useEdgeDrag({ startWidth, resize, save }: EdgeDragOptions) {
	const drag = useRef<EdgeDragStart | null>(null);
	const [dragging, setDragging] = useState(false);
	const startDrag = (event: PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0) return;
		// Keeps the drag from selecting text on the way.
		event.preventDefault();
		event.currentTarget.setPointerCapture(event.pointerId);
		drag.current = { x: event.clientX, width: startWidth() };
		setDragging(true);
	};
	const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
		const start = drag.current;
		if (start) resize(start.width, event.clientX - start.x);
	};
	const endDrag = () => {
		if (!drag.current) return;
		drag.current = null;
		setDragging(false);
		save();
	};
	return { dragging, startDrag, moveDrag, endDrag };
}
