import { FORWARD_ONLY_MESSAGE, type MoveSupportResult, UNSUPPORTED_MOVES_MESSAGE, moveCommand } from "../shared/issue-moves";
import type { SuggestedIssue } from "../shared/issue-search";
import type { AllowedStatus, IssueStatusesResult } from "../shared/issue-statuses";
import type { IssueStatusCategory } from "../shared/issues";
import type { IssueTracker } from "../shared/model";
import { TRACKING_SETTINGS_PLACE } from "./issue-board-format";
import { issueKeyLabel } from "./issue-format";

/**
 * Where an issue on the board can move (issue 631), in words and commands.
 * Pure. Each status a card can go to is a target: its name, the column it
 * falls in, and the exact command a drop on it runs, shown before the drop
 * on the column and in the Move to menu. Timber's answer stays the
 * authority: a target here is only what the board offers.
 */

/** One status an issue can move to. `blocked` says why it cannot now, or is null. */
export interface MoveTarget {
	status: AllowedStatus;
	command: string;
	blocked: string | null;
}

/** What the board offers one issue: nothing yet while it reads, why nothing, or the statuses it can go to. */
export type MoveChoices =
	| { kind: "reading"; text: string }
	| { kind: "none"; text: string }
	| { kind: "targets"; targets: MoveTarget[] };

/** What the choices are worked out from. */
export interface MoveInputs {
	tracker: IssueTracker;
	/** Which moves the Timber found makes, once read. */
	support: MoveSupportResult | undefined;
	/** The GitHub Project set for the repository, `owner/number`, or null. */
	githubProject: string | null;
	/** The statuses the Board has columns for: a GitHub Project's Status options, or the statuses of a Jira or Linear board. */
	statuses: readonly AllowedStatus[] | null;
	/**
	 * The statuses Timber said this issue can move to, as read for it, or
	 * `reading`. On Jira a found read leaves out the statuses its workflow
	 * offers no way to; on GitHub it stands in for the Project's options
	 * when the Board did not read them. A read that failed limits nothing.
	 */
	allowed: IssueStatusesResult | "reading" | undefined;
	/** The repository GitHub numbers are looked up in, as `owner/name`. */
	githubRepository: string | null;
}

export const MOVE_TO_LABEL = "Move to";

const RANK: Record<IssueStatusCategory, number> = { "open": 0, "in-progress": 1, "closed": 2 };

/** The words for an issue as the board names it, such as `#12` or `ENG-4`. */
const named = (issue: Pick<SuggestedIssue, "tracker" | "key">) => issueKeyLabel(issue.tracker, issue.key);

/** Why a GitHub board cannot move issues without a Project. */
export const GITHUB_NEEDS_PROJECT = `Timber moves a GitHub issue through a Project's Status field. Set the Project in ${TRACKING_SETTINGS_PLACE} to move issues here.`;

/** The status an issue is in, as its moves compare it: a Project Status on GitHub, else the tracker's. */
export function currentStatus(issue: Pick<SuggestedIssue, "tracker" | "projectStatus" | "status">): string | null {
	return issue.tracker === "github" ? issue.projectStatus : issue.status.name;
}

/**
 * Why a move cannot be made with a Timber that moves only forward, or null.
 * Jira and Linear go by status category; GitHub only by whether the issue is
 * closed, since a Project's Status options have no order Timber keeps.
 */
function forwardOnlyBlock(issue: Pick<SuggestedIssue, "tracker" | "status">, target: AllowedStatus): string | null {
	const backward = issue.tracker === "github" ? issue.status.category === "closed" : RANK[target.category] < RANK[issue.status.category];
	return backward ? FORWARD_ONLY_MESSAGE : null;
}

/** The statuses an issue can be offered, before the Timber found has its say, or why there are none yet. */
function statusesFor(issue: SuggestedIssue, inputs: MoveInputs): readonly AllowedStatus[] | { kind: "reading" | "none"; text: string } {
	if (inputs.tracker === "github") {
		if (inputs.githubProject === null || inputs.githubRepository === null) return { kind: "none", text: GITHUB_NEEDS_PROJECT };
		const prefix = `https://github.com/${inputs.githubRepository}/issues/`.toLowerCase();
		if (!issue.url.toLowerCase().startsWith(prefix)) return { kind: "none", text: `Timber moves only issues of ${inputs.githubRepository}, and ${named(issue)} is of another repository on the Project.` };
	}
	// The Board's columns, else the statuses as read for this issue.
	if (inputs.statuses !== null && inputs.statuses.length > 0) return inputs.statuses;
	const { allowed } = inputs;
	if (allowed === undefined || allowed === "reading") return { kind: "reading", text: `Reading where ${named(issue)} can move...` };
	if (allowed.ok && allowed.outcome === "found") return allowed.statuses;
	const why = allowed.ok ? allowed.diagnostic : allowed.message;
	return { kind: "none", text: `Timber could not read where ${named(issue)} can move. ${why}`.trim() };
}

const TRACKER_NAMES: Record<IssueTracker, string> = { github: "GitHub", jira: "Jira", linear: "Linear" };

/** Why the tracker offers no move to `target`, when the statuses read for the issue leave it out, or null. */
function workflowBlock(issue: SuggestedIssue, target: AllowedStatus, allowed: MoveInputs["allowed"]): string | null {
	if (issue.tracker === "github" || typeof allowed !== "object" || !allowed.ok || allowed.outcome !== "found") return null;
	const reachable = allowed.statuses.some(status => status.name.toLowerCase() === target.name.toLowerCase());
	return reachable ? null : `${TRACKER_NAMES[issue.tracker]} offers no move from ${issue.status.name} to ${target.name} for ${named(issue)}.`;
}

/**
 * What the board offers one issue: every status it can move to but the one
 * it is in, each with its command, or why there is none. A status the
 * Timber found cannot reach (a move back, for one that moves only forward)
 * or the tracker offers no move to is offered disabled, with the reason.
 */
export function moveChoices(issue: SuggestedIssue, inputs: MoveInputs): MoveChoices {
	const { support } = inputs;
	if (support === undefined) return { kind: "reading", text: "Reading which moves this Timber makes..." };
	if (!support.ok) return { kind: "none", text: support.message };
	if (support.support === "unsupported") return { kind: "none", text: UNSUPPORTED_MOVES_MESSAGE };
	const statuses = statusesFor(issue, inputs);
	if (!Array.isArray(statuses)) return statuses as { kind: "reading" | "none"; text: string };
	const now = currentStatus(issue)?.toLowerCase() ?? null;
	const targets = (statuses as readonly AllowedStatus[]).filter(status => status.name.toLowerCase() !== now).map((status): MoveTarget => ({
		status,
		command: moveCommand(inputs.tracker, issue.key, status.name, support.support),
		blocked: (support.support === "forward-only" ? forwardOnlyBlock(issue, status) : null) ?? workflowBlock(issue, status, inputs.allowed),
	}));
	return targets.length === 0 ? { kind: "none", text: `${named(issue)} has nowhere else to move.` } : { kind: "targets", targets };
}

/** The target a column stands for: the status of its name, as every column of a Board that moves issues is one status. Null for any other, such as No status. */
export function targetIn(column: { label: string }, targets: readonly MoveTarget[]): MoveTarget | null {
	return targets.find(target => target.status.name.toLowerCase() === column.label.toLowerCase()) ?? null;
}

/** What a column says while a card is dragged over it and it takes no drop. */
export function describeNoDrop(issue: Pick<SuggestedIssue, "tracker" | "key">, column: string, here: boolean): string {
	return here ? `${named(issue)} is here.` : `${named(issue)} cannot move to ${column}.`;
}

/** The line after a move that went through. */
export function describeMoved(issue: Pick<SuggestedIssue, "tracker" | "key">, status: string): string {
	return `Moved ${named(issue)} to ${status}.`;
}

/** The Move to button's name for a screen reader, with the issue and where it is now. */
export function describeMoveButton(issue: Pick<SuggestedIssue, "tracker" | "key" | "projectStatus" | "status">): string {
	const now = currentStatus(issue);
	return now === null || now === "" ? `${MOVE_TO_LABEL}: ${named(issue)}` : `${MOVE_TO_LABEL}: ${named(issue)}, now ${now}`;
}

/** An issue as the board shows it while its move runs: already in the status it goes to. */
export function asMoving(issue: SuggestedIssue, target: AllowedStatus): SuggestedIssue {
	return issue.tracker === "github" ? { ...issue, projectStatus: target.name } : { ...issue, status: { name: target.name, category: target.category } };
}
