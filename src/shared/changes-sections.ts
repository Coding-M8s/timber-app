/**
 * The sections at the foot of the Changes view, top to bottom. The one list
 * the view, its menus, and the saved folds draw from (issue 1215).
 */
export const CHANGES_SECTION_ORDER = ["graph", "branches", "stashes", "remotes", "repository", "review"] as const;

export type ChangesSection = (typeof CHANGES_SECTION_ORDER)[number];
