import type { SidePanelView } from "../shared/layout";
import { type OrderDrag, describeOrderMove, orderDropEdge } from "./own-order-format";
import { SIDE_PANEL_VIEW_LABELS } from "./side-panel-format";

/**
 * The words and marks of the rail's own order (issue 832). Its rules are
 * those of every such order (./own-order-format.ts). Pure, so it can be
 * tested without a window.
 */

/** The setting's label in Settings, Layout, and what its search finds. */
export const SIDE_PANEL_ORDER_LABEL = "Side panel order";
export const RESET_SIDE_PANEL_ORDER_LABEL = "Reset to default";

/** A rail button's classes: the one dragged is faded, and the line where it would land is drawn before or after another. */
export function railButtonClass(views: readonly SidePanelView[], view: SidePanelView, drag: OrderDrag<SidePanelView> | null): string {
	const edge = orderDropEdge(views, view, drag);
	return ["side-panel-rail-button", drag?.id === view ? "dragging" : "", edge === null ? "" : `drop-${edge}`].filter(Boolean).join(" ");
}

/** What a screen reader hears once a view has moved, such as "Files moved, 2 of 5". */
export function describeRailMove(views: readonly SidePanelView[], view: SidePanelView): string {
	return describeOrderMove(views, view, SIDE_PANEL_VIEW_LABELS[view]);
}
