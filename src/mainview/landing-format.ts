/*
 * The words of the Landing screen (issue 1538), and which worktrees of a
 * repository can land. Pure: List, Cards, Settings and the tests read it.
 */
import type { LandingPhase } from "../shared/landing";
import type { Repository, Worktree } from "../shared/model";
import { type PullRequestList, pullRequestOf } from "../shared/pull-requests";
import type { TerminalSession } from "../shared/terminal";
import { describePullRequestMarkers } from "./pull-request-format";
import { isWorkingAgent } from "./working-agents";

export const LANDING_LABEL = "Landing";

/** The branches the app lands on, which are never landed themselves. */
export const LANDING_BRANCH_PREFIX = "landing/";

const count = (number: number, one: string, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;
export const describeBranches = (number: number) => count(number, "branch", "branches");
export const describeConflicts = (number: number) => count(number, "conflict");

export const describePairs = (number: number) => number === 0 ? "no conflicts" : number === 1 ? "1 pair conflicts" : `${number} pairs conflict`;

export const LANDING_TEXT = {
	rowTitle: "Merge finished worktrees into one tested branch, and open one pull request when you approve it",
	viewLabel: "View the branches as",
	list: "List",
	cards: "Cards",
	stop: "Stop",
	continue: "Continue",
	again: "Again",
	forget: "Forget",
	review: "Review\u2026",
	back: "Back to review",
	open: "Open",
	finished: "Finished worktrees",
	cannot: "Cannot land",
	picked: "Picked",
	inOrder: "In this order",
	landed: "Landed",
	setAside: "Set aside",
	steps: "Steps",
	output: "What the last failed check printed",
	plannedOrder: "Planned order",
	conflictsTitle: "Conflicts Git cannot merge by itself",
	planning: "Working out the order and the conflicts",
	plan: "Plan",
	checkLabel: "Check command",
	checkHint: "Runs in the landing worktree on the combined branches. Kept in Settings.",
	noCheck: "With no check command nothing is tested, and the landing cannot be approved.",
	commandLabel: "Command that will run",
	emptyTitle: "No finished worktrees",
	emptyText: "A linked worktree on a branch of its own can land here. Make one, finish its work, and open its pull request.",
	nothingPicked: "Tick the branches to land.",
	unread: "The pull requests could not be read yet, so nothing is ticked for you.",
	reading: "Reading the landing",
	resolved: "Resolved conflicts",
	noneResolved: "Git merged every branch by itself: there is no conflict to read.",
	readingMerge: "Reading both sides",
	noMergeText: "This file is binary or too large to show.",
	removedSide: "Nothing changed on this side that can be shown.",
	stack: "Tested stack",
	pullRequest: "Pull request",
	openPullRequest: "Open pull request",
	title: "Title",
	description: "Description",
	opening: "Opening",
	newLanding: "New landing",
	mainUnchanged: "Main is not changed. The pull request is merged like any other, by you.",
	notApprovable: "Nothing was tested, so this landing cannot be approved. Forget it and land again with a check.",
	keeps: "Forget drops this record. The landing worktree and its branch stay, and Done removes them.",
	lineHint: "Point at a square to read its branch, or move over the squares with the arrow keys.",
	legendLabel: "What the squares mean",
	cardsLabel: "Steps, a square for each branch",
	notTested: "No check was given, so nothing was tested. Nothing was pushed.",
} as const;

/** Settings, Orchestration: the Landing group. */
export const LANDING_SETTINGS_TEXT = {
	group: "Landing",
	description: "Merges finished worktrees into one tested branch and opens one pull request when you approve. It never merges to main.",
	label: "Show Landing",
	hint: "Adds a Landing row under Issues in each repository.",
	viewHint: "Cards shows each step with a square for each branch. The switch on the Landing screen changes the same choice. Off while Show Landing is off.",
	checkHint: "Runs on the combined branches before you are asked to approve. Without one, nothing is tested and a landing cannot be approved.",
} as const;

export const describeSettingsSuggestion = (command: string) => `Use ${command}, from this repository`;
export const describeLandButton = (number: number) => `Land ${describeBranches(number)}`;
export const describeApproveButton = (number: number) => `Approve ${describeBranches(number)}`;
export const describePullRequestOpen = (number: number) => `Pull request #${number} is open.`;
export const describeSeen = (phase: LandingPhase) => phase === "ready" ? "is ready for your approval" : "failed";

/** The toast for a landing that wants the person while another screen shows. */
export const describeLandingNotice = (repository: string, phase: "ready" | "failed", message: string): string =>
	`${LANDING_LABEL} of ${repository} ${describeSeen(phase)}. ${message}`;

/** One line of the pick list: a finished worktree, or one that cannot land. */
export interface PickRow {
	branch: string;
	worktree: Worktree;
	/** The pull request's title, or "". */
	title: string;
	/** Its number and flags, as its row in the sidebar words them, or "". */
	words: string;
	/** Ticked unless the person says otherwise: an open pull request that is ready. */
	ready: boolean;
}

export interface PickChoices {
	finished: PickRow[];
	cannot: (PickRow & { reason: string })[];
}

export interface PickSources {
	pullRequests: PullRequestList | undefined;
	sessionsOf: (worktree: Worktree) => readonly TerminalSession[];
}

/** The branches that are main here: the primary checkout's and the fallback base's. */
function mainBranches(repository: Repository): Set<string> {
	const primary = repository.worktrees.find(worktree => worktree.primary)?.branch;
	const fallback = repository.fallbackBase?.replace(/^refs\/(heads\/|remotes\/[^/]+\/)/, "");
	return new Set([primary, fallback].filter((name): name is string => typeof name === "string"));
}

/** Why a finished worktree cannot land as it is, or null. */
function whyCannot(worktree: Worktree, sources: PickSources, state: string | null): string | null {
	if (worktree.detached || worktree.branch === null) return "Its HEAD is detached";
	const operation = worktree.conflicts?.operation;
	if (operation) return `A ${operation} is in progress in it`;
	if (worktree.changes.kind === "known" && worktree.changes.modified.length + worktree.changes.untracked.length > 0) return "It has uncommitted changes";
	if (state === "merged") return "Its pull request is merged already";
	if (state === "closed") return "Its pull request is closed";
	return sources.sessionsOf(worktree).some(isWorkingAgent) ? "An agent is still working in it" : null;
}

function pickRow(worktree: Worktree, sources: PickSources): PickRow & { state: string | null } {
	const entry = pullRequestOf(sources.pullRequests, worktree.path);
	const pull = entry?.outcome === "found" ? entry.pullRequest : null;
	const host = sources.pullRequests?.ok ? sources.pullRequests.host : undefined;
	return {
		branch: worktree.branch ?? worktree.path,
		worktree,
		title: pull?.title ?? "",
		words: describePullRequestMarkers(entry, host).map(marker => marker.text).join(" \u00b7 "),
		ready: pull !== null && pull.state === "open" && pull.checks.summary !== "failing" && pull.checks.summary !== "pending" && pull.review !== "changes-requested",
		state: pull?.state ?? null,
	};
}

/** The linked worktrees of a repository that could land, and those that cannot, with why. */
export function pickChoices(repository: Repository, sources: PickSources): PickChoices {
	const main = mainBranches(repository);
	const choices: PickChoices = { finished: [], cannot: [] };
	for (const worktree of repository.worktrees) {
		const { branch } = worktree;
		if (worktree.primary || (branch !== null && (main.has(branch) || branch.startsWith(LANDING_BRANCH_PREFIX)))) continue;
		const { state, ...row } = pickRow(worktree, sources);
		const reason = whyCannot(worktree, sources, state);
		if (reason === null) choices.finished.push(row);
		else choices.cannot.push({ ...row, ready: false, reason });
	}
	return choices;
}

/** The ticked branches: the ready ones, as the person then ticked or unticked them. */
export const tickedBranches = (finished: readonly PickRow[], chosen: Readonly<Record<string, boolean>>): string[] =>
	finished.filter(row => chosen[row.branch] ?? row.ready).map(row => row.branch);

export function describePickSummary(ticked: number, choices: PickChoices): string {
	const total = choices.finished.length + choices.cannot.length;
	const cannot = choices.cannot.length === 0 ? "" : `, ${choices.cannot.length} cannot land`;
	return `${ticked} of ${total} picked${cannot}`;
}

/** A ref as the screen names it: "origin/main", or "main". */
export const shortRef = (ref: string) => ref.replace(/^refs\/(heads|remotes)\//, "");
export const shortLandingCommit = (commit: string) => commit.slice(0, 10);

export const describeBase = (main: { ref: string; commit: string }) =>
	`On top of ${shortRef(main.ref)} at ${shortLandingCommit(main.commit)}. Main is not changed: you approve one pull request at the end.`;

export function describeOrderNote(conflicting: number, total: number): string {
	return conflicting === 0 ? "no conflicts" : `the fewest conflicts: ${conflicting} of ${describeBranches(total)} meet one`;
}
