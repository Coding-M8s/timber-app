import type { BranchSuggestion, IssueTracker } from "../shared/model";
import { type LinkedIssue, linkProblem, namedRequest } from "../mainview/components/worktree-modes/issue-link";
import type { WorkflowStart } from "../mainview/workflow-start-format";
import { type NewWorktreeInput, type StartChoice, hasName, newWorktreeCommand, openBranchCommand } from "./action-plan";
import type { StartFrom } from "./start-from";

/**
 * What the New worktree screen sends and shows for the mode chosen (issue
 * 821): the target of Create, its command, and the button's words. Pure.
 */

/** What was typed or picked in each mode. Each is kept when the mode changes. */
export interface Picks {
	from: StartFrom;
	name: string;
	/** The issue picked for the name, which the worktree is linked to, or null (issue 1469). */
	link: LinkedIssue | null;
	/** The tracker the Tracker field prefixes an issue-shaped name for, or null for Default (see `chosenTracker`). */
	tracker: IssueTracker | null;
	/** Start from, as typed: empty for Timber's configured base (issue 820). */
	base: string;
	/** The listed branch the field names, or null. */
	branch: BranchSuggestion | null;
}

/** What Create sends: the name for `timber new`, with the branch to make (`issueBranch`) when the name is linked to an issue and a base when Start from holds one, or a listed branch for `timber open`. Null while nothing is picked. */
export interface NewTarget {
	name: string;
	issueBranch?: string;
	base?: string;
	branch?: string;
}

/** The name `timber new` gets: as typed without the spaces around it, prefixed for the tracker chosen, or the linked issue's selector, as the desktop does. */
export const sentName = (picks: Picks): string => namedRequest(picks.name, picks.link, picks.tracker).name;

/** The branch a linked name asks for, as a part of the target, or nothing. */
function issueBranchOf(picks: Picks): { issueBranch?: string } {
	const { branch } = namedRequest(picks.name, picks.link, picks.tracker);
	return branch === undefined ? {} : { issueBranch: branch };
}

/** The target of the mode chosen, or null while there is none: no name, a linked name without its issue's ID, or no branch listed. */
export function targetOf(picks: Picks): NewTarget | null {
	if (picks.from === "name") {
		if (!hasName(picks.name) || linkProblem(picks.name, picks.link) !== null) return null;
		return { name: sentName(picks), ...issueBranchOf(picks), ...(picks.base.trim() === "" ? {} : { base: picks.base.trim() }) };
	}
	return picks.branch === null ? null : { name: "", branch: picks.branch.selector };
}

/** What the runner is asked for: the target, with the tag, the start, and whether to run setup. While nothing is picked, an empty name. */
export function newWorktreeInput(repository: string, target: NewTarget | null, choices: { tag: string; start: StartChoice | WorkflowStart; setup: boolean; workflow?: string | undefined }): NewWorktreeInput {
	const { workflow, ...rest } = choices;
	return { repository, name: target?.name ?? "", ...(target?.issueBranch === undefined ? {} : { issueBranch: target.issueBranch }), ...(target?.base === undefined ? {} : { base: target.base }), ...(target?.branch === undefined ? {} : { branch: target.branch }), ...(workflow === undefined ? {} : { workflow }), ...rest };
}

/** The command the target runs, as the desktop shows it, or null while there is no branch. A name shows its command even while empty. */
export function targetCommand(repository: string, picks: Picks, workflow?: string): string | null {
	if (picks.from === "branch") return picks.branch === null ? null : openBranchCommand(repository, picks.branch.selector, workflow);
	return newWorktreeCommand(repository, sentName(picks), workflow, picks.base, issueBranchOf(picks).issueBranch);
}

/** The Create button's words: Open worktree for a branch, as on the desktop. */
export const createLabel = (from: StartFrom): string => from === "branch" ? "Open worktree" : "Create worktree";
