import { ownOrder } from "./own-order";

/**
 * The sections at the foot of the Changes view, in the app's own order, top
 * to bottom. The one list the view, its menus, and the saved folds draw from
 * (issue 1215).
 */
export const CHANGES_SECTION_ORDER = ["graph", "branches", "stashes", "remotes", "repository", "review"] as const;

export type ChangesSection = (typeof CHANGES_SECTION_ORDER)[number];

/** The rules of the person's own order of them (issue 1216), kept as the `changesSectionOrder` preference. */
export const OWN_SECTION_ORDER = ownOrder<ChangesSection>(CHANGES_SECTION_ORDER);
