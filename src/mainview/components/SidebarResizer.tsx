import type { KeyboardEvent } from "react";
import { MAX_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH } from "../../shared/layout";
import { sidebarWidthAfterDrag, sidebarWidthAfterKey } from "../shell";
import { useAppState, useStore } from "../store/react";
import { useEdgeDrag } from "./edge-drag";

/** The `id` of the sidebar, which the handle says it controls. */
export const SIDEBAR_ID = "sidebar";

/**
 * The sidebar's edge, between the sidebar and the workspace on whichever side
 * the sidebar is. Drag it, or focus it and use the arrow keys, Home, and End.
 * The width follows on screen at once and is saved when the drag ends or
 * the key is let go, never while it moves.
 */
export function SidebarResizer() {
	const store = useStore();
	const state = useAppState();
	const width = state.layout.sidebarWidth;
	const side = state.preferences.sidebarSide;
	const { dragging, startDrag, moveDrag, endDrag } = useEdgeDrag({
		startWidth: () => width,
		resize: (from, moved) => store.resizeSidebar(sidebarWidthAfterDrag(from, moved, side)),
		save: () => void store.saveLayout(),
	});
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		// From the store, not from the last render: keys can arrive faster than the window is drawn again.
		const current = store.getState();
		const next = sidebarWidthAfterKey(current.layout.sidebarWidth, event.key, current.preferences.sidebarSide);
		if (next === null) return;
		event.preventDefault();
		store.resizeSidebar(next);
	};

	return (
		<div
			className={dragging ? "resizer dragging" : "resizer"}
			role="separator"
			aria-orientation="vertical"
			aria-label="Sidebar width"
			aria-controls={SIDEBAR_ID}
			aria-valuemin={MIN_SIDEBAR_WIDTH}
			aria-valuemax={MAX_SIDEBAR_WIDTH}
			aria-valuenow={width}
			aria-valuetext={`${width} pixels`}
			title="Drag to resize the sidebar, or focus this and use the arrow keys"
			tabIndex={0}
			onPointerDown={startDrag}
			onPointerMove={moveDrag}
			onPointerUp={endDrag}
			onPointerCancel={endDrag}
			onLostPointerCapture={endDrag}
			onKeyDown={onKeyDown}
			// Saving is a no-op when the width did not change, so every key and every loss of focus may ask.
			onKeyUp={() => void store.saveLayout()}
			onBlur={() => void store.saveLayout()}
		/>
	);
}
