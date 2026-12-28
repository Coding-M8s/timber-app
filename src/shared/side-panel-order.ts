import { SIDE_PANEL_RAIL_ORDER } from "./layout";
import { ownOrder } from "./own-order";

/**
 * The person's order of the side panel's views, top to bottom on its rail
 * (issue 832), kept as the `sidePanelOrder` preference. An empty list is
 * the app's own order (`SIDE_PANEL_RAIL_ORDER`).
 */
export const SIDE_PANEL_ORDER = ownOrder(SIDE_PANEL_RAIL_ORDER);
