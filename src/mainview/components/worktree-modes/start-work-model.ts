import { reportedLabel } from "../../format";
import { assigneeRefusal } from "../../../shared/worktree-commands";
import type { SuggestedIssue } from "../../../shared/issue-search";
import type { ReportedWorktree } from "../../../shared/model";
import type { BaseRead } from "../../../shared/base-ref";
import { NO_BASE } from "../../../shared/rebase-command";
import { newWorktreeCommand, newWorktreeFrom } from "../../base-read-format";
import { START_ANYWAY_LABEL, START_WORK_LABEL, type StartWorkFields, type StartWorkQuestion, describeAssigneeRefusal, describeAssignment, initialQuestion, startWorkRequest, startWorkSubmitLabel } from "../../start-work-format";
import type { AppStore } from "../../store/store";
import { type ModeRun, setupCommand } from "./agent-choice";
import { afterNew } from "./new-branch-model";

/**
 * The one mode of the Start work dialog without its markup: `timber new`
 * for an issue from the board, with the issue's whole selector as the name.
 * Plain functions and one small holder of state, so all of it is tested
 * without a window. ../StartWorkDialog.tsx only draws this.
 *
 * What the person must agree to (a closed issue) or choose (replacing
 * whoever else has it) is part of the form from the start, so the footer
 * shows the exact command, `-c` and `--reassign` included, before anything
 * runs. When Timber refuses because someone else has the issue after all,
 * nothing was created or assigned, the failure names them, and the form
 * asks whether to replace them before Start work runs again.
 */

/** Where the mode is. */
export type StartWorkStep =
	| { kind: "form" }
	/**
	 * `timber new` created the worktree but stopped before setup, as in the
	 * New branch mode. `assigned` is false when Timber stopped before it
	 * wrote the assignee, which nothing in the app does later.
	 */
	| { kind: "setup"; worktree: ReportedWorktree; workflow: string | null; assigned: boolean };

export interface StartWorkState {
	fields: StartWorkFields;
	question: StartWorkQuestion;
	step: StartWorkStep;
}

/** The command the mode runs next, as the footer shows it, from the same request and argument builder the engine runs. */
export function startWorkCommand(repository: string, selector: string, state: StartWorkState, workflow: string | null, base: BaseRead | null = null): string {
	const { step } = state;
	return step.kind === "form"
		? newWorktreeCommand(startWorkRequest(repository, selector, state.fields, state.question, workflow), base)
		: setupCommand(step.worktree.path, step.workflow);
}

/** The words on the dialog for where the mode is. */
export function describeStartWorkStep(state: StartWorkState): { submitLabel: string; submitLabels: readonly string[]; runningLabel: string; failureTitle: string } {
	const { step } = state;
	const submitLabels = [startWorkSubmitLabel(state.question), START_WORK_LABEL, START_ANYWAY_LABEL, "Run setup"];
	if (step.kind === "form") return { submitLabel: submitLabels[0]!, submitLabels, runningLabel: "Creating the worktree", failureTitle: "Could not start work" };
	return { submitLabel: "Run setup", submitLabels, runningLabel: "Starting setup", failureTitle: `Created ${reportedLabel(step.worktree)}, but Timber stopped before setup` };
}

/**
 * The run with Timber's words replaced when Timber refused because someone
 * else has the issue: nothing was created or assigned, and Timber's words
 * offer `--reassign`, which the app never runs. Any other run as it is.
 */
function withAssigneeRefusal(run: ModeRun, assignees: string[] | null, issue: SuggestedIssue): ModeRun {
	if (assignees === null || run.outcome.ok) return run;
	return { ...run, outcome: { ok: false, failure: { ...run.outcome.failure, diagnostic: describeAssigneeRefusal(assignees, issue.tracker, issue.key) } } };
}

export interface StartWorkModel {
	getState(): StartWorkState;
	subscribe(listener: () => void): () => void;
	/** Change fields. Ignored once the worktree exists. */
	edit(change: Partial<StartWorkFields>): void;
	/** Tick or untick replacing whoever else has the issue. Ignored once the worktree exists. */
	setReassign(reassign: boolean): void;
	/** Run `timber new` from the form once, or ask for the setup session once the worktree exists. */
	/** `tag` is given to the worktree if Timber creates one. */
	run(workflow?: string | null, tag?: string, base?: BaseRead | null): Promise<ModeRun>;
}

/**
 * `repository` is the path of the primary checkout; `selector` is the
 * issue's whole selector (see `startWorkChoice`). `stay`, asked as each run
 * starts, is whether the worktree opens in the background with the issues
 * board left open (`StayOption`, issue 701): true while "Show the new
 * worktree after Start work" is off.
 */
export function createStartWorkModel(store: Pick<AppStore, "newWorktree" | "fetchBaseBranch">, repository: string, issue: SuggestedIssue, selector: string, stay: () => boolean = () => false): StartWorkModel {
	const listeners = new Set<() => void>();
	let state: StartWorkState = { fields: { branch: "", base: NO_BASE, workflow: null }, question: initialQuestion(issue), step: { kind: "form" } };

	function update(change: Partial<StartWorkState>): void {
		state = { ...state, ...change };
		for (const listener of [...listeners]) listener();
	}

	return {
		getState: () => state,
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		edit(change) {
			if (state.step.kind === "form") update({ fields: { ...state.fields, ...change } });
		},
		setReassign(reassign) {
			if (state.step.kind === "form" && state.question.others !== null) update({ question: { ...state.question, reassign } });
		},
		async run(workflow = null, tag, base = null) {
			const { step } = state;
			// Decided once, as the run starts, so the command and the sessions after it agree.
			const background = { stay: stay() };
			if (step.kind === "setup") {
				const label = reportedLabel(step.worktree);
				return { outcome: { ok: true, toast: `Opened ${label}` }, created: step.worktree, setup: step.worktree, workflow: step.workflow, startedToast: `Setup started in ${label}`, ...background };
			}
			const request = startWorkRequest(repository, selector, state.fields, state.question, workflow);
			const result = await newWorktreeFrom(store, request, base, chosen => store.newWorktree(chosen, tag, background));
			const { run: ran, kept } = afterNew(result);
			const refused = assigneeRefusal(result);
			const run = withAssigneeRefusal(ran, refused, issue);
			// Someone took the issue since the board read it: ask whether to replace them, unticked.
			if (refused !== null) update({ question: { ...state.question, others: refused, reassign: false } });
			if (kept) {
				// Only a write Timber says it made, or found unneeded, counts: not attempted, failed, or unsaid is not assigned.
				const written = result.outcome === "failed" ? result.assignment?.result : undefined;
				const assigned = written === "assigned" || written === "reassigned" || written === "already-mine";
				update({ step: { kind: "setup", worktree: kept, workflow, assigned } });
			}
			if (result.outcome === "succeeded" && run.outcome.ok) {
				const about = describeAssignment(result.assignment, issue.tracker, issue.key, state.question);
				return { ...run, outcome: { ok: true, toast: `${run.outcome.toast}. ${about.text}`, ...(about.problem ? { problem: true } : {}) }, workflow, ...background };
			}
			return { ...run, workflow, ...background };
		},
	};
}
