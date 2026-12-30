// The landing engine (issue 1537): what lands finished branches as one tested stack, and the shapes its parts share. Pure.
import type { FileDiff } from "./file-changes";
import { prResultArguments } from "./timber-pr";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "./timber-result";
import { newWorktreeArguments } from "./worktree-commands";

/** One conflicted file, as a merge is handed it. null: there is no file on that side. */
export interface MergeInput {
	path: string;
	base: string | null;
	ours: string | null;
	theirs: string | null;
}

/** The merged file (null: it is removed) and the rules that decided it, or why the merge would not decide. */
export type MergeAnswer = { ok: true; text: string | null; rules: string[] } | { ok: false; reason: string };

/** A merge of one file. It is pure, and refuses instead of throwing. */
export type MergeFile = (input: MergeInput) => MergeAnswer;

/** A merge of one file that may run elsewhere, as the app's does: a large file takes a second. */
export type MergeFileAside = (input: MergeInput, signal: AbortSignal) => MergeAnswer | Promise<MergeAnswer>;

/** A branch chosen to land, at the commit the person saw. */
export interface LandingBranch {
	name: string;
	head: string;
}

/** Two branches, or a branch and main, that Git cannot merge by itself, and the files. */
export interface LandingConflict {
	/** The branch. */
	branch: string;
	/** The other branch; null for main. */
	with: string | null;
	files: string[];
}

/** Why a branch does not land. Each names what a person needs to act on it. */
export type SetAsideReason =
	/** The merge would not decide a file. */
	| { kind: "refused"; file: string; why: string }
	/** The check fails with this branch alone on main. */
	| { kind: "breaks-alone" }
	/** The check passes with this branch alone, and fails once these land too. */
	| { kind: "breaks-together"; with: string[] }
	/** It is built on a branch that was set aside. */
	| { kind: "needs"; branch: string }
	/** Its worktree has uncommitted changes. Nothing in it was touched. */
	| { kind: "uncommitted"; worktree: string }
	/** It changes nothing that is not on main or in the mass-merge already. */
	| { kind: "nothing-to-land" }
	/** Git could not read it as a branch to merge. */
	| { kind: "unreadable"; why: string };

export interface SetAside {
	branch: string;
	reason: SetAsideReason;
}

/** A conflicted file the merge decided, with the rules that did. */
export interface MergedFile {
	path: string;
	rules: string[];
	/** Git's objects with the texts, which `readLandingMerge` reads. Null: there is no file on that side, or the merge removed it. */
	objects: { base: string | null; ours: string | null; theirs: string | null; result: string | null };
}

/** A branch that is in the landing, as one commit. */
export interface LandedBranch {
	branch: string;
	/** Its commit on the landing branch. */
	commit: string;
	/** The conflicted files the merge decided, with its rules; empty when Git merged it alone. */
	merged: MergedFile[];
}

/** What a landing works on at this moment, for the screen. */
export type LandingNow =
	/** This branch is being put on the landing. */
	| { kind: "combining"; branch: string }
	/** The check runs on main with these branches (none: main alone). `passed` is null until it has answered. */
	| { kind: "testing"; branches: string[]; passed: boolean | null };

/** One line of what a landing did, for the screen and the terminal. Newest last. */
export interface LandingStep {
	at: string;
	text: string;
	/** The command that is about to run, shown before it does. */
	command?: string;
	/** Milliseconds until the next step began. Absent while it is the step that runs. */
	took?: number;
}

export type LandingPhase =
	/** Checking the branches, and working out conflicts and the order. */
	| "planning"
	/** Timber makes the landing worktree, and its setup scripts run. */
	| "creating"
	| "combining"
	| "checking"
	/** The check failed twice: looking for the branch that breaks it. */
	| "searching"
	/** The check passed on `commit`: waiting for the person. */
	| "ready"
	/** The person approved: Timber opens the pull request. */
	| "opening"
	| "opened"
	/** The person stopped it, or the app closed on it. `continue` goes on from what was done. */
	| "stopped"
	/** It cannot go on: `message` says why. */
	| "failed";

/** Where a repository's landing stands. The whole state, as the event carries it. */
export interface Landing {
	id: string;
	repository: string;
	/** The branch, and the worktree once Timber made it. */
	branch: string;
	worktree: string | null;
	/** What it lands on: the ref, and the commit it was at. */
	main: { ref: string; commit: string };
	check: string;
	phase: LandingPhase;
	/** What it is doing now, or why it stopped or failed, in a sentence. */
	message: string;
	/** The branches in the order they land. */
	order: string[];
	/** The branch or the combination it is at. Null while nothing is combined or tested. */
	now: LandingNow | null;
	/** The branches on the landing so far: each is added as it is combined. */
	landed: LandedBranch[];
	setAside: SetAside[];
	/** The commit the check passed on; what `approveLanding` must be given. Null until then. */
	commit: string | null;
	/** The end of what the last failed check printed. Private: shown, never logged. */
	output: string | null;
	pullRequest: { number: number; url: string } | null;
	steps: LandingStep[];
	/** Milliseconds the steps that ended took together. */
	ran: number;
}

const STEP_LIMIT = 500;

const RESTING: ReadonlySet<LandingPhase> = new Set<LandingPhase>(["ready", "opened", "stopped", "failed"]);

/** Whether nothing runs in this phase until the person acts. */
export const landingRests = (phase: LandingPhase): boolean => RESTING.has(phase);

/**
 * Adds a step, ending the one before it, and keeps the newest. With `rests`, nothing runs after it. With
 * `counted` false, the time since the step before is unknown, as when the app was closed, and counts as none.
 */
export function addLandingStep(landing: Pick<Landing, "steps" | "ran">, step: LandingStep, { rests = false, counted = true } = {}): void {
	const last = landing.steps.at(-1);
	if (last !== undefined && last.took === undefined) {
		last.took = counted ? Math.max(0, Date.parse(step.at) - Date.parse(last.at)) : 0;
		landing.ran += last.took;
	}
	landing.steps.push(rests ? { ...step, took: 0 } : step);
	landing.steps.splice(0, landing.steps.length - STEP_LIMIT);
}

export interface LandingPlanRequest {
	repository: string;
	branches: string[];
}

/** What a landing would do, worked out without changing a file, the index, or a ref. */
export interface LandingPlan {
	branches: LandingBranch[];
	main: { ref: string; commit: string };
	conflicts: LandingConflict[];
	order: string[];
	/** Branches that cannot take part as they are. */
	setAside: SetAside[];
	/** The name for the landing branch. */
	branch: string;
	/** The command that makes the landing worktree. */
	command: string;
}

export type LandingPlanAnswer = { outcome: "planned"; plan: LandingPlan } | { outcome: "failed"; message: string };

/** Start what a plan showed: refused when main or a branch moved since. */
export interface LandingStartRequest {
	repository: string;
	branches: LandingBranch[];
	main: { ref: string; commit: string };
	branch: string;
	/** The check: a command line for the person's shell, run in the landing worktree. */
	check: string;
	/** The command the plan showed. */
	command: string;
}

export interface LandingChangeRequest {
	repository: string;
	/** The landing the person sees. */
	id: string;
	/**
	 * `stop` ends what runs and keeps what was done. `continue` goes on from there. `again` lands the same branches
	 * anew, as they and main are now, on a new landing branch. `forget` drops the record; the worktree stays, for
	 * Timber's Done.
	 */
	action: "stop" | "continue" | "again" | "forget";
}

export interface LandingApproveRequest {
	repository: string;
	id: string;
	/** The exact commit the person saw. */
	commit: string;
	title: string;
	body: string;
	/** The command shown (`landingPullRequestCommand`). */
	command: string;
}

/**
 * `moved`: main or a branch is not where it was when the check passed. Nothing was opened, and `again` checks anew.
 */
export type LandingAnswer = { outcome: "done"; landing: Landing | null } | { outcome: "refused"; message: string } | { outcome: "moved"; message: string; moved: string[] };

/** One conflicted file of a landed branch, to read both sides and the result of. */
export interface LandingMergeRequest {
	repository: string;
	id: string;
	branch: string;
	path: string;
}

/** One side of a conflict, or its result: what it changed since the base both sides started from. */
export interface LandingMergeSide {
	diff: FileDiff;
	added: number;
	removed: number;
	/** The whole text, to show unchanged lines from. Null: there is no file, or it is too large to show. */
	text: string | null;
}

export type LandingMergeAnswer =
	| {
		outcome: "read";
		/** The landed branches that had changed the file before this one; empty when main had. */
		oursFrom: string[];
		ours: LandingMergeSide;
		theirs: LandingMergeSide;
		result: LandingMergeSide;
	}
	| { outcome: "failed"; message: string };

const REMOTES = "refs/remotes/";
const HEADS = "refs/heads/";

/** Main as `timber pr --base` takes it: `origin/main`, or `main` for a branch of this repository. */
export function landingPullRequestBase(mainRef: string): string {
	if (mainRef.startsWith(REMOTES)) return mainRef.slice(REMOTES.length);
	return mainRef.startsWith(HEADS) ? mainRef.slice(HEADS.length) : mainRef;
}

/** The new landing branch: `landing/<date>`, with a number when the name is taken. */
export function landingBranchName(date: Date, taken: (name: string) => boolean): string {
	const two = (value: number) => String(value).padStart(2, "0");
	const stem = `landing/${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
	let name = stem;
	for (let number = 2; taken(name); number++) name = `${stem}-${number}`;
	return name;
}

/** The command that makes the landing worktree: `name` is the new branch, from main. */
export function landingWorktreeCommand(repository: string, name: string, mainRef: string): string {
	return describeTimberCommand(newWorktreeArguments({ repository, name, base: mainRef }, RESULT_FILE_PLACEHOLDER));
}

/** The request `approveLanding` makes of Timber, and `landingPullRequestCommand` words. */
export function landingPullRequestArguments(landing: Pick<Landing, "worktree" | "main">, title: string, body: string) {
	return { worktree: landing.worktree ?? "", title, body, base: landingPullRequestBase(landing.main.ref), draft: false, reviewers: [] as string[] };
}

/** The command approval shows, worded from the arguments that run. */
export function landingPullRequestCommand(landing: Pick<Landing, "worktree" | "main">, title: string, body: string): string {
	return describeTimberCommand(prResultArguments(landingPullRequestArguments(landing, title, body), RESULT_FILE_PLACEHOLDER));
}

/** Why a branch was set aside, in words. No folder of this computer is named: a pull request's text is public. */
export function describeSetAside(reason: SetAsideReason): string {
	switch (reason.kind) {
		case "refused":
			return `The merge would not decide ${reason.file}: ${reason.why}`;
		case "breaks-alone":
			return "The check fails with this branch alone on main";
		case "breaks-together":
			return `The check passes with this branch alone, and fails once it is merged with ${reason.with.join(", ")}`;
		case "needs":
			return `It is built on ${reason.branch}, which was set aside`;
		case "uncommitted":
			return "Its worktree has uncommitted changes. Nothing in it was touched";
		case "nothing-to-land":
			return "It changes nothing that is not on main or in the mass-merge already";
		case "unreadable":
			return reason.why;
	}
}

/** The rules are sentences: their own periods go where the text goes on after them. */
const decided = ({ merged }: LandedBranch): string =>
	merged.length === 0 ? "" : ` (the merge decided ${merged.map(file => `${file.path}: ${file.rules.map(rule => rule.replace(/\.+$/, "")).join(", ")}`).join("; ")})`;

/** The pull request a landing starts with: what landed, what was set aside and why, and what tested it. */
export function landingPullRequestText(landing: Pick<Landing, "landed" | "setAside" | "check" | "commit">): { title: string; body: string } {
	const { landed, setAside, check, commit } = landing;
	const title = landed.length === 1 ? `Mass-merge ${landed[0]!.branch}` : `Mass-merge ${landed.length} finished branches`;
	const parts = [`Merged, in this order:\n\n${landed.map(branch => `- ${branch.branch}${decided(branch)}`).join("\n")}`];
	if (setAside.length > 0) parts.push(`Set aside:\n\n${setAside.map(({ branch, reason }) => `- ${branch}: ${describeSetAside(reason)}`).join("\n")}`);
	parts.push(check === "" ? "No check was run: nothing here was tested." : `\`${check}\` passed on ${commit ?? "the combination"}.`);
	return { title, body: parts.join("\n\n") };
}
