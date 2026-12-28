/**
 * The sections at the foot of the Changes view that a person can hide
 * (issues 1110 and 1215): what each is called, the preference that keeps the
 * choice, and the list the view's ⋯ menu and the headings' menu draw. Their
 * order is the person's own (`shownSectionOrder`, issue 1216). Pure, so it is tested without a window.
 */
import type { ChangesSection } from "../shared/changes-sections";
import { GRAPH_TITLE } from "./commit-graph-format";
import { describeNoteCount } from "./review-format";
import { type AppState, shownSectionOrder } from "./store/state";

export const REVIEW_TITLE = "Review";

interface ChangesSectionText {
	/** The section's heading, and its entry in the menus. */
	title: string;
	preference: "changesGraph" | "changesBranches" | "changesStashes" | "changesRemotes" | "changesRepository" | "changesReview";
}

export const CHANGES_SECTIONS: Readonly<Record<ChangesSection, ChangesSectionText>> = {
	graph: { title: GRAPH_TITLE, preference: "changesGraph" },
	branches: { title: "Branches", preference: "changesBranches" },
	stashes: { title: "Stashes", preference: "changesStashes" },
	remotes: { title: "Remotes", preference: "changesRemotes" },
	repository: { title: "Repository", preference: "changesRepository" },
	review: { title: REVIEW_TITLE, preference: "changesReview" },
};

type SectionsState = Pick<AppState, "preferences" | "preferencesAtStart">;
type OrderState = Pick<AppState, "preferences" | "changesSectionOrderAim">;

/** Whether the Changes view shows a section. None before the saved preferences were read, so a hidden section never reads Git as the app starts. */
export function changesSectionShown(state: SectionsState, section: ChangesSection): boolean {
	return state.preferencesAtStart !== null && state.preferences[CHANGES_SECTIONS[section].preference];
}

/** The sections the view shows, top to bottom. */
export function shownChangesSections(state: SectionsState & OrderState): ChangesSection[] {
	return shownSectionOrder(state).filter(section => changesSectionShown(state, section));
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

/** The list in the Changes view's ⋯ menu and in the menu of each heading, in the view's order. A hidden Review says how many notes it holds. */
export function changesSectionEntries(state: SectionsState & OrderState, notes: number): ChangesSectionEntry[] {
	return shownSectionOrder(state).map(id => {
		const checked = changesSectionShown(state, id);
		const entry = { id, label: CHANGES_SECTIONS[id].title, checked };
		return id === "review" && !checked && notes > 0 ? { ...entry, count: { count: notes, spoken: describeNoteCount(notes) } } : entry;
	});
}
