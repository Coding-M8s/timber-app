import type { SidePanelView } from "../shared/layout";
import { placeSidePanelView, stepSidePanelView } from "../shared/side-panel-order";
import { SIDE_PANEL_VIEW_LABELS } from "./side-panel-format";

/**
 * Moving the rail's buttons into the person's own order (issue 832): where a
 * dragged button lands, the line that shows it, and the menu's entries.
 * Pure, so it can be tested without a window.
 */

/** The setting's label in Settings, Layout, and what its search finds. */
export const SIDE_PANEL_ORDER_LABEL = "Side panel order";
export const RESET_SIDE_PANEL_ORDER_LABEL = "Reset to default";

/** A rail button being dragged, and the one it would land before, or null for the end. */
export interface RailDrag {
	view: SidePanelView;
	before: SidePanelView | null;
}

/** Where a dragged button lands for a pointer at `y`: before the first button whose middle is below it, or null for the end. `slots` never include the dragged button. */
export function railDropPlace(slots: readonly { view: SidePanelView; middle: number }[], y: number): SidePanelView | null {
	return slots.find(slot => y < slot.middle)?.view ?? null;
}

/** The button the line is drawn at, and on which side, or null when a drop would change nothing. */
function railDropMark(views: readonly SidePanelView[], drag: RailDrag | null): { view: SidePanelView; edge: "before" | "after" } | null {
	if (drag === null || placeSidePanelView(views, drag.view, drag.before) === null) return null;
	return drag.before === null ? { view: views.at(-1)!, edge: "after" } : { view: drag.before, edge: "before" };
}

/** A rail button's classes: the one dragged is faded, and the line where it would land is drawn before or after another. */
export function railButtonClass(views: readonly SidePanelView[], view: SidePanelView, drag: RailDrag | null): string {
	const mark = railDropMark(views, drag);
	return ["side-panel-rail-button", drag?.view === view ? "dragging" : "", mark?.view === view ? `drop-${mark.edge}` : ""].filter(Boolean).join(" ");
}

/** The menu's Move up and Move down for one button, each only where there is a place to go, with the order it makes. */
export function railMoveItems(views: readonly SidePanelView[], view: SidePanelView): { label: string; views: SidePanelView[] }[] {
	const steps = [{ label: "Move up", step: -1 }, { label: "Move down", step: 1 }] as const;
	return steps.flatMap(({ label, step }) => {
		const moved = stepSidePanelView(views, view, step);
		return moved === null ? [] : [{ label, views: moved }];
	});
}

/** What a screen reader hears once a view has moved, such as "Files moved, 2 of 5". */
export function describeRailMove(views: readonly SidePanelView[], view: SidePanelView): string {
	return `${SIDE_PANEL_VIEW_LABELS[view]} moved, ${views.indexOf(view) + 1} of ${views.length}`;
}
