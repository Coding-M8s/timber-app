/**
 * The sections at the foot of the Changes view that a person can hide
 * (issue 1110): what each is called, the preference that keeps the choice,
 * and the list both menus draw. Pure, so it is tested without a window. A
 * section kept later, such as a trial one, is one more row here with its
 * preference.
 */
import { GRAPH_TITLE } from "./commit-graph-format";
import { describeNoteCount } from "./review-format";
import type { AppState } from "./store/state";

export type ChangesSection = "graph" | "review";

export const REVIEW_TITLE = "Review";

interface ChangesSectionText {
	/** The section's heading, and its entry in the menus. */
	title: string;
	preference: "changesGraph" | "changesReview";
	/** Its switch in Settings, Layout, Changes. */
	label: string;
	hint: string;
	/** Other words the Settings search finds the switch by. */
	keywords: readonly string[];
}

export const CHANGES_SECTIONS: Readonly<Record<ChangesSection, ChangesSectionText>> = {
	graph: {
		title: GRAPH_TITLE,
		preference: "changesGraph",
		label: "Show Graph",
		hint: "The worktree's commits, under the changed files. Hidden, it reads nothing from Git. Also in the Changes view's ⋯ menu. Applied at once.",
		keywords: ["commit graph", "history"],
	},
	review: {
		title: REVIEW_TITLE,
		preference: "changesReview",
		label: "Show Review",
		hint: "Your review notes and Send review, under the changed files. Hiding it deletes no notes. Also in the Changes view's ⋯ menu. Applied at once.",
		keywords: ["review notes", "send review"],
	},
};

/** The sections, top to bottom as the Changes view shows them. */
export const CHANGES_SECTION_ORDER = Object.keys(CHANGES_SECTIONS) as ChangesSection[];

type SectionsState = Pick<AppState, "preferences" | "preferencesAtStart">;

/** Whether the Changes view shows a section. None before the saved preferences were read, so a hidden Graph never reads Git as the app starts. */
export function changesSectionShown(state: SectionsState, section: ChangesSection): boolean {
	return state.preferencesAtStart !== null && state.preferences[CHANGES_SECTIONS[section].preference];
}

/** A number at the end of a menu entry, and its words for a screen reader. */
export interface MenuCount {
	count: number;
	spoken: string;
}

export interface ChangesSectionEntry {
	id: ChangesSection;
	label: string;
	checked: boolean;
	count?: MenuCount;
}

/** The list in the Changes view's ⋯ menu and in the menu of either heading. A hidden Review says how many notes it holds. */
export function changesSectionEntries(state: SectionsState, notes: number): ChangesSectionEntry[] {
	return CHANGES_SECTION_ORDER.map(id => {
		const checked = changesSectionShown(state, id);
		const entry = { id, label: CHANGES_SECTIONS[id].title, checked };
		return id === "review" && !checked && notes > 0 ? { ...entry, count: { count: notes, spoken: describeNoteCount(notes) } } : entry;
	});
}
