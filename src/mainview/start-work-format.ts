import type { Blocker, SuggestedIssue } from "../shared/issue-search";
import { issueLinkSelector } from "../shared/issue-trackers";
import type { Assignment, IssueTracker, NewWorktreeRequest, WorktreeCommandResult } from "../shared/model";
import { displayText } from "../shared/timber-record";
import { githubLink, sameRepository } from "./check-out-format";
import { TRACKER_NAMES, issueKeyLabel } from "./issue-format";

/**
 * Start work on the issues board: which cards offer it, the `timber new`
 * request it makes, what must be asked before it runs, and the words for
 * how it went. Pure.
 *
 * Start work runs `timber new <tracker>:<key>` with the whole selector that
 * `issueLinkSelector` makes, never a bare key, which Timber would read with
 * its default tracker. So the worktree is always linked to the issue, also
 * with a branch name the person typed (`--branch`). It passes `--assign`,
 * so the issue is assigned to the person who started it, and `-c` once they
 * agreed to start work on a closed issue. On an issue someone else has, it
 * asks first: ticking "Assign to me, replacing ..." passes `--reassign`;
 * left unticked, nothing is assigned and they keep the issue, so the
 * person can help on it without taking it.
 *
 * The app never predicts the branch Timber generates: that is Timber's to
 * decide (Timber's ide-contract), so an empty Branch field means Timber's
 * name.
 */

export const START_WORK_LABEL = "Start work";
export const OPEN_WORKTREE_LABEL = "Open worktree";
/** The word on a card that an open issue or the `blocked` label blocks. */
export const BLOCKED_MARK = "Blocked";

/** Why a card offers no runnable Start work, said on its button. */
export const START_ELSEWHERE_REFUSAL = "This issue is in another GitHub repository, so work on it cannot start here.";
export const START_KEY_REFUSAL = "Timber cannot be given this issue's key exactly, so work on it cannot start here.";

/** What Start work offers for a card without a worktree: the selector `timber new` gets, or why it cannot start here. */
export type StartWorkChoice = { ok: true; selector: string } | { ok: false; reason: string };

/**
 * What Start work offers for a card, or null for a card with a worktree
 * here, which offers Open worktree instead. A GitHub issue of another
 * repository, which a project's sprint can hold, is refused: `github:<n>`
 * names issue n of this repository. `githubRepository` is this
 * repository's github.com "owner/name", or null.
 */
export function startWorkChoice(issue: SuggestedIssue, githubRepository: string | null): StartWorkChoice | null {
	if (issue.worktree !== null) return null;
	const selector = issueLinkSelector(issue.tracker, issue.key);
	if (selector === null) return { ok: false, reason: START_KEY_REFUSAL };
	if (issue.tracker === "github") {
		const link = githubLink(issue.url);
		const here = link !== null && link.kind === "issues" && githubRepository !== null && sameRepository(link.repository, githubRepository);
		if (!here) return { ok: false, reason: START_ELSEWHERE_REFUSAL };
	}
	// After the refusals above, which last: a block is lifted in the tracker, and then work can start.
	const block = describeBlock(issue);
	if (block !== null) return { ok: false, reason: block.reason };
	return { ok: true, selector };
}

/**
 * The assignee of an issue Timber says is someone else's, or null when it is
 * unassigned, the person's, or nobody can tell (`assignedToMe` null). Start
 * work asks before replacing the one this names; when nobody can tell,
 * Timber refuses `--assign` if someone else has it by now
 * (`assigneeRefusal`), and the dialog asks then. The New worktree dialog's
 * issue suggestions, which are yours or unassigned, leave these out.
 */
export function otherAssignee(issue: Pick<SuggestedIssue, "assignedToMe" | "assignee">): string | null {
	return issue.assignedToMe === false ? issue.assignee : null;
}

/** How many blockers a card names before "and N more". GitHub allows 50. */
const BLOCKERS_NAMED = 5;

/**
 * A blocker's key as the card names it: `#12`, or `owner/name#12` for a
 * GitHub blocker in another repository than the issue's, which its url
 * tells.
 */
export function blockerLabel(issue: Pick<SuggestedIssue, "tracker" | "url">, blocker: Blocker): string {
	const key = displayText(blocker.key, 40);
	if (issue.tracker !== "github") return key;
	const own = githubLink(issue.url);
	const theirs = githubLink(blocker.url);
	if (own === null || theirs === null || sameRepository(own.repository, theirs.repository)) return `#${key}`;
	return `${displayText(theirs.repository, 100)}#${key}`;
}

/**
 * What a blocked card says, or null when it is not blocked or nobody can
 * tell (`blocked` null, also from a Timber older than the field). `mark` is
 * the Blocked mark's hover; `reason` is Start work's. Only `blocked` decides;
 * `blockedBy` gives the words. With the links read and no open blocker,
 * only the `blocked` label blocks it. With the links unknown (`blockedBy`
 * null) it is the label when Timber could not read them, but blockers when
 * this app could not, so the words name both.
 */
export function describeBlock(issue: Pick<SuggestedIssue, "tracker" | "url" | "blocked" | "blockedBy">): { mark: string; reason: string } | null {
	if (issue.blocked !== true) return null;
	const blockers = issue.blockedBy;
	if (blockers === null) {
		const mark = `Blocked in ${TRACKER_NAMES[issue.tracker]}`;
		return { mark, reason: `${mark}. Remove the blocked label or finish its blockers to start work.` };
	}
	if (blockers.length === 0) return { mark: "Labeled blocked", reason: "Labeled blocked. Remove the label to start work." };
	const named = blockers.slice(0, BLOCKERS_NAMED).map(blocker => blockerLabel(issue, blocker)).join(", ");
	const more = blockers.length > BLOCKERS_NAMED ? ` and ${blockers.length - BLOCKERS_NAMED} more` : "";
	const mark = `Blocked by ${named}${more}`;
	return { mark, reason: `${mark}. Finish ${blockers.length === 1 ? "it" : "those"} first.` };
}

/**
 * The ID a branch for the issue must start with, followed by `-`:
 * `GH-<n>` for GitHub, the key in capitals for Jira and Linear. Only for the
 * Branch field's hint: Timber checks the name itself, with the key the
 * tracker answers, for example a moved Linear issue's new key.
 */
export function branchPrefix(tracker: IssueTracker, key: string): string {
	return tracker === "github" ? `GH-${key}-` : `${key.toUpperCase()}-`;
}

/**
 * What the person must agree to, or choose, before Start work runs:
 * `closed` is the closed or done status's name (`-c`), or null; `others`
 * names whoever else has the issue, or is null when nobody else does, and
 * then `reassign` is whether to replace them (`--reassign`) or leave the
 * assignee alone (no assign option).
 */
export interface StartWorkQuestion {
	closed: string | null;
	others: string[] | null;
	reassign: boolean;
}

/** What to ask from the card alone, as the dialog opens. Replacing someone is never ticked for the person. */
export function initialQuestion(issue: SuggestedIssue): StartWorkQuestion {
	const other = otherAssignee(issue);
	return { closed: issue.status.category === "closed" ? issue.status.name : null, others: other === null ? null : [other], reassign: false };
}

/** The assign option a question gives: `--assign` when nobody else has the issue, `--reassign` when they chose to replace them, else none. */
export function assignOption(question: StartWorkQuestion): NewWorktreeRequest["assign"] {
	if (question.others === null) return "assign";
	return question.reassign ? "reassign" : undefined;
}

/** The checkbox that replaces whoever else has the issue, and what leaving it unticked does. Null when nobody else has it. */
export function describeReassign(question: StartWorkQuestion, tracker: IssueTracker, key: string): { label: string; hint: string } | null {
	if (question.others === null) return null;
	const names = joinNames(question.others.map(name => displayText(name, 100)));
	const label = issueKeyLabel(tracker, key);
	return {
		label: `Assign to me, replacing ${names}`,
		hint: question.reassign
			? `${label} becomes yours in ${TRACKER_NAMES[tracker]} (--reassign).`
			: `${names} keeps ${label}, and the worktree is created without assigning it.`,
	};
}

/**
 * The assignees of a run Timber refused because someone else has the issue,
 * or null when the failure is any other. Timber's record says
 * `not-attempted` and names them in `previous`. It says the same when a
 * later step failed before the write, so this counts only a run that
 * created nothing and whose assignees, as Timber read them, are all others:
 * an issue that is the person's names the signed-in account. The card's
 * `assignedToMe` is not asked, since the board may have read it before
 * someone else took the issue.
 */
export function assigneeRefusal(result: WorktreeCommandResult): string[] | null {
	if (result.outcome !== "failed" || result.created) return null;
	const assignment = result.assignment;
	if (assignment === undefined || assignment.result !== "not-attempted") return null;
	const me = assignment.me.toLowerCase();
	const others = assignment.previous.filter(name => name.toLowerCase() !== me);
	return others.length > 0 && others.length === assignment.previous.length ? others : null;
}

/**
 * The failure the dialog shows in place of Timber's words when Timber refused
 * because someone else has the issue, which the board could not tell: the
 * dialog now asks whether to replace them.
 */
export function describeAssigneeRefusal(names: readonly string[], tracker: IssueTracker, key: string): string {
	return `${issueKeyLabel(tracker, key)} is assigned to ${joinNames(names)} in ${TRACKER_NAMES[tracker]}. Nothing was created or assigned. Choose whether to replace them, then start work again.`;
}

/** What the person typed in the Start work dialog, as typed. */
export interface StartWorkFields {
	/** Empty for the branch Timber generates. */
	branch: string;
	/** "Start from". Empty for Timber's configured base. */
	base: string;
	/** The Workflow field as picked, or null for None. */
	workflow: string | null;
}

/**
 * The `timber new` request: the issue's whole selector as the name, so the
 * link is never lost, the branch and base without the spaces around them
 * (empty means Timber's), the assign option the question gives
 * (`assignOption`), and `-c` for a closed issue.
 */
export function startWorkRequest(repository: string, selector: string, fields: Omit<StartWorkFields, "workflow">, question: StartWorkQuestion, workflow: string | null): NewWorktreeRequest {
	const branch = fields.branch.trim();
	const base = fields.base.trim();
	const assign = assignOption(question);
	return {
		repository,
		name: selector,
		base: base === "" ? null : base,
		...(workflow === null ? {} : { workflow }),
		...(branch === "" ? {} : { branch }),
		...(question.closed === null ? {} : { allowClosed: true as const }),
		...(assign === undefined ? {} : { assign }),
	};
}

const joinNames = (names: readonly string[]) =>
	names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The question as the dialog words it, one sentence per thing to agree to, or none. */
export function describeQuestion(question: StartWorkQuestion, tracker: IssueTracker, key: string): string[] {
	const label = issueKeyLabel(tracker, key);
	const lines: string[] = [];
	if (question.closed !== null) {
		lines.push(`${label} is ${displayText(question.closed, 40)} in ${TRACKER_NAMES[tracker]}. Start work anyway creates its worktree (-c) and does not reopen it.`);
	}
	return lines;
}

/** The submit label for a closed issue. */
export const START_ANYWAY_LABEL = "Start work anyway";

/** The submit button's words for a question. */
export function startWorkSubmitLabel(question: StartWorkQuestion): string {
	if (question.closed !== null) return START_ANYWAY_LABEL;
	return START_WORK_LABEL;
}

/**
 * What the toast adds about the assignee once the worktree exists, and
 * whether it is a problem: a write that failed keeps the worktree, and the
 * toast says so.
 */
export function describeAssignment(assignment: Assignment | undefined, tracker: IssueTracker, key: string, question?: StartWorkQuestion): { text: string; problem: boolean } {
	const label = issueKeyLabel(tracker, key);
	if (question !== undefined && assignOption(question) === undefined) return { text: `${joinNames(question.others ?? [])} keeps ${label}.`, problem: false };
	if (assignment === undefined) return { text: `Timber did not say whether ${label} was assigned to you.`, problem: true };
	const { me, previous } = assignment;
	switch (assignment.result) {
		case "assigned":
			return { text: `Assigned ${label} to ${me}.`, problem: false };
		case "reassigned":
			return { text: previous.length > 0 ? `Assigned ${label} to ${me}, replacing ${joinNames(previous)}.` : `Assigned ${label} to ${me}.`, problem: false };
		case "already-mine":
			return { text: `${label} was already assigned to you.`, problem: false };
		case "failed":
			return { text: assignment.diagnostic === null ? `Could not assign ${label} to you.` : `Could not assign ${label} to you: ${assignment.diagnostic}`, problem: true };
		case "not-attempted":
			return { text: `${label} was not assigned to you.`, problem: true };
	}
}
