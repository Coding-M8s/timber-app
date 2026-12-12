import { SIDE_PANEL_RAIL_ORDER, type SidePanelView } from "./layout";

/**
 * The person's order of the side panel's views, top to bottom on its rail
 * (issue 832), kept as the `sidePanelOrder` preference. An empty list is
 * the app's own order (`SIDE_PANEL_RAIL_ORDER`). Pure, so the rules can be
 * tested without a window.
 */

const isView = (value: unknown): value is SidePanelView => (SIDE_PANEL_RAIL_ORDER as readonly unknown[]).includes(value);

/** The order from a save, or undefined when it is not a list of views the app knows, each once. */
export function readSidePanelOrder(value: unknown): SidePanelView[] | undefined {
	return Array.isArray(value) && value.every(isView) && new Set(value).size === value.length ? [...value] : undefined;
}

/** What can be read of an order in a settings file that `readSidePanelOrder` refused: each view the app knows, once, such as without one of a later version. */
export function salvageSidePanelOrder(value: unknown): SidePanelView[] | undefined {
	return Array.isArray(value) ? [...new Set(value.filter(isView))] : undefined;
}

export function sameSidePanelOrder(one: readonly SidePanelView[], other: readonly SidePanelView[]): boolean {
	return one.length === other.length && one.every((view, index) => view === other[index]);
}

/** Every view in the saved order. One it does not name, such as one added since, goes at the end. */
export function fullSidePanelOrder(saved: readonly SidePanelView[]): SidePanelView[] {
	return [...new Set([...saved, ...SIDE_PANEL_RAIL_ORDER])];
}

/** The views with `view` moved before another, or to the end for null. Null when it would stay where it is. */
export function placeSidePanelView(views: readonly SidePanelView[], view: SidePanelView, before: SidePanelView | null): SidePanelView[] | null {
	if (!views.includes(view) || before === view) return null;
	const others = views.filter(other => other !== view);
	const at = before === null ? others.length : others.indexOf(before);
	const moved = others.toSpliced(at, 0, view);
	return sameSidePanelOrder(moved, views) ? null : moved;
}

/** The views with `view` one place up (-1) or down (1). Null when there is no place to go. */
export function stepSidePanelView(views: readonly SidePanelView[], view: SidePanelView, step: -1 | 1): SidePanelView[] | null {
	const from = views.indexOf(view);
	const to = from + step;
	if (from < 0 || to < 0 || to >= views.length) return null;
	return views.toSpliced(from, 1).toSpliced(to, 0, view);
}

/** The full order once the views shown are in the order `shown`. A view not shown, such as Chops while chops are off, keeps its place. */
export function reorderShownViews(order: readonly SidePanelView[], shown: readonly SidePanelView[]): SidePanelView[] {
	const next = [...shown];
	return order.map(view => shown.includes(view) ? next.shift()! : view);
}
