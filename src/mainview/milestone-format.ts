import type { IssueMilestoneField } from "../shared/issue-milestone";
import { NO_MILESTONE } from "../shared/issue-milestones";
import type { FilterRef } from "../shared/board-filters";
import type { MilestoneChoice } from "./store/issue-board";
import { quotedNames } from "./issue-board-format";

/** The words of the issues board's Milestone filter and column (issue 636). */
export const MILESTONE_TEXT = {
	label: "Milestone",
	all: "All milestones",
	none: "No milestone",
	reading: "Reading milestones",
	notRead: "Milestones could not be read",
	/** The select's only option when the Timber found cannot list milestones: what it needs, as the board says for `__app-issues`. */
	unsupported: "Milestones need a Timber built from main",
	notSetUp: "No milestones set up",
} as const;

/** The value of All milestones in the select: no `--milestone`. */
export const ALL_MILESTONES = "";

/** A milestone in the select: its name and, when the tracker counted them, its open issues. */
export function describeMilestoneChoice(choice: MilestoneChoice): string {
	return choice.openIssues === null ? choice.name : `${choice.name} (${choice.openIssues} open)`;
}

/** The hint under the pickers when the picked milestone is no longer open. */
export function describeGoneMilestone(name: string): string {
	return `${quotedNames([name])} is no longer an open milestone, so the board shows all milestones.`;
}

/** The hint under the pickers when the milestones could not be read, with Timber's reason. */
export function describeMilestonesNotRead(reason: string): string {
	return `Timber could not read the milestones. ${reason}`.trim();
}

/** An issue's milestone as its card and the List show it: its name, No milestone, or nothing when this Timber does not say. */
export function describeIssueMilestone(milestone: IssueMilestoneField): string {
	if (milestone === null) return "";
	return milestone === NO_MILESTONE ? MILESTONE_TEXT.none : milestone.name;
}

/** What the board says when the list narrowed to a milestone holds no issue. */
export function emptyInMilestone(milestone: FilterRef): { title: string; text: string } {
	const title = milestone.id === NO_MILESTONE ? "No issues without a milestone" : `No issues in ${milestone.name}`;
	return { title, text: "Pick another milestone, or All milestones, to see more." };
}
