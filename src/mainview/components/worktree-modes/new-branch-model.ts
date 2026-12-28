import type { IssueTracker, NewWorktreeRequest, ReportedWorktree, WorktreeCommandResult } from "../../../shared/model";
import type { BaseRead } from "../../../shared/base-ref";
import { type BaseEntry, NO_BASE, baseArgument } from "../../../shared/rebase-command";
import { newWorktreeCommand, newWorktreeFrom } from "../../base-read-format";
import { reportedLabel } from "../../format";
import type { AppStore } from "../../store/store";
import { type ModeRun, setupCommand } from "./agent-choice";
import { type LinkedIssue, linkProblem, namedRequest } from "./issue-link";
import type { TrackerOptions } from "./tracker-choice";
import { workflowPart } from "./workflow-choice";

/**
 * The "New branch" mode without its markup: the fields, the command they
 * make, and what each outcome of `timber new` leads to. Plain functions and
 * one small holder of state, so all of it is tested without a window.
 * ./new-branch.tsx only draws this.
 *
 * `timber new` runs with `--no-setup`, so it answers once the worktree
 * exists. When Timber says it left setup scripts, the frame runs them in a
 * session in the new worktree, and nothing here waits for them.
 */

/** What the person typed, as typed. */
export interface NewBranchFields {
	name: string;
	/** The issue picked for the name, which the worktree is linked to whatever the rest of the name says, or null. See ./issue-link.ts. */
	link: LinkedIssue | null;
	/** "Start from": its text, and a picked local branch's full ref. Empty for Timber's configured base. */
	base: BaseEntry;
	/** The Workflow field as picked, or null for None. What it passes depends on the list (see ./workflow-choice.tsx). */
	workflow: string | null;
	/** The Tracker field as picked, or null for Default. What it passes depends on the trackers set up (see ./tracker-choice.tsx). */
	tracker: IssueTracker | null;
}

/** Where the mode is. */
export type NewBranchStep =
	/** Asking what to create. */
	| { kind: "form" }
	/**
	 * `timber new` created the worktree, but stopped before it was done, for
	 * example when it could not save the base. The mode now offers to run
	 * setup in that worktree, not to create anything. `workflow` is the one
	 * `timber new` ran with, or null: Timber does not remember it, so the
	 * setup session passes it again.
	 */
	| { kind: "setup"; worktree: ReportedWorktree; workflow: string | null };

export interface NewBranchState {
	fields: NewBranchFields;
	step: NewBranchStep;
	/** The trackers the repository has set up, for the Tracker field: undefined until read. */
	trackers: TrackerOptions;
}

/**
 * The request the fields make: the name without the spaces around it, and the
 * base as `baseArgument` gives it, where an empty one means none. `workflow` is the one the command
 * passes, or null for none. `tracker` is the one the name is read with, or
 * null for Timber's default: a name with the shape of its issue gets its
 * prefix, such as `jira:ENG-42`, and any other name passes unchanged. A name
 * linked to a picked issue is the branch (`--branch`), and the issue's whole
 * selector the name.
 */
export function newWorktreeRequest(repository: string, fields: Pick<NewBranchFields, "name" | "link" | "base">, workflow: string | null = null, tracker: IssueTracker | null = null): NewWorktreeRequest {
	return { repository, ...namedRequest(fields.name, fields.link, tracker), base: baseArgument(fields.base), ...workflowPart(workflow) };
}

/** False while there is no name, or a linked one lost its issue's ID. Timber judges everything else about it. */
export function canCreate(fields: NewBranchFields): boolean {
	return fields.name.trim() !== "" && linkProblem(fields.name, fields.link) === null;
}

/**
 * The command the mode runs next, as shown in the dialog's footer. It is
 * worded from the same request and the same argument builder the engine runs:
 * `timber new` from the form, after the fetch of a remote base, or the setup
 * session's command once the worktree exists. `base` is what the base field
 * names (see ../../base-read-format.ts). `workflow` and `tracker` are the ones `timber new` would
 * use from the form.
 */
export function shownCommand(repository: string, state: Pick<NewBranchState, "fields" | "step">, workflow: string | null = null, tracker: IssueTracker | null = null, base: BaseRead | null = null): string {
	const { step } = state;
	return step.kind === "form"
		? newWorktreeCommand(newWorktreeRequest(repository, state.fields, workflow, tracker), base)
		: setupCommand(step.worktree.path, step.workflow);
}

/**
 * What the mode does with how `timber new` ended. `run` is what starts in
 * the worktree when it worked; `kept` is set when the worktree exists but
 * Timber stopped before it was done.
 */
export function afterNew(result: WorktreeCommandResult): { run: ModeRun; kept: ReportedWorktree | null } {
	switch (result.outcome) {
		case "succeeded":
			return {
				// `timber new` that worked made the worktree. Its `created` is not needed: false does not prove nothing was made.
				run: { outcome: { ok: true, toast: `Created worktree ${reportedLabel(result.worktree)}` }, created: result.worktree, setup: result.setupSkipped ? result.worktree : null },
				kept: null,
			};
		case "cancelled":
			return {
				run: { outcome: { ok: false, failure: { command: null, diagnostic: "timber new was cancelled before anything was changed.", output: null } }, created: null, setup: null },
				kept: null,
			};
		case "failed":
			return { run: { outcome: { ok: false, failure: result.failure }, created: null, setup: null }, kept: result.created ? result.worktree : null };
	}
}

/** The words on the dialog for where the mode is. */
export function describeStep(step: NewBranchStep): { submitLabel: string; submitLabels: readonly string[]; runningLabel: string; failureTitle: string } {
	const submitLabels = ["Create worktree", "Run setup"];
	if (step.kind === "form") {
		return { submitLabel: "Create worktree", submitLabels, runningLabel: "Creating the worktree", failureTitle: "Could not create the worktree" };
	}
	return {
		submitLabel: "Run setup",
		submitLabels,
		runningLabel: "Starting setup",
		failureTitle: `Created ${reportedLabel(step.worktree)}, but Timber stopped before setup`,
	};
}

export interface NewBranchModel {
	getState(): NewBranchState;
	/** Hear about every change of state. Returns a function that stops listening. */
	subscribe(listener: () => void): () => void;
	/** Change fields. Ignored once the worktree exists. */
	edit(change: Partial<NewBranchFields>): void;
	/** Leave "Run setup" and show the form again. The worktree stays as it is. */
	backToForm(): void;
	/**
	 * Read the trackers the repository has set up, for the Tracker field.
	 * Only the latest read counts. Never throws.
	 */
	readTrackers(): Promise<void>;
	/**
	 * Run `timber new` from the form, with `workflow` when it is not null and
	 * the name read with `tracker` (see `newWorktreeRequest`), once per call and never again by itself. Once the worktree exists, ask for its setup session instead,
	 * which runs nothing here. Either way a run that worked reports the
	 * worktree as created, because this mode made it.
	 */
	/** `tag` is given to the worktree if Timber creates one (see `AppStore.newWorktree`). `base` is what the base field names: a remote one is fetched first. */
	run(workflow?: string | null, tracker?: IssueTracker | null, tag?: string, base?: BaseRead | null): Promise<ModeRun>;
}

type Actions = Pick<AppStore, "newWorktree" | "readIssueTrackers" | "fetchBaseBranch"> & Partial<Pick<AppStore, "keptIssueTrackers">>;

/** `repository` is the path of the primary checkout the worktree is created in. `workflow` is the Workflow field's first pick, as from a row of the Workflows view (issue 831). */
export function createNewBranchModel(store: Actions, repository: string, workflow: string | null = null): NewBranchModel {
	const listeners = new Set<() => void>();
	// The trackers read ahead for the repository, so the issue suggestions can show at once; `readTrackers` reads them again.
	let state: NewBranchState = { fields: { name: "", link: null, base: NO_BASE, workflow, tracker: null }, step: { kind: "form" }, trackers: store.keptIssueTrackers?.(repository) };
	let latestRead = 0;

	function update(change: Partial<NewBranchState>): void {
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
		backToForm() {
			if (state.step.kind !== "form") update({ step: { kind: "form" } });
		},
		async readTrackers() {
			const read = ++latestRead;
			const trackers = await store.readIssueTrackers(repository);
			if (read === latestRead) update({ trackers });
		},
		async run(workflow = null, tracker = null, tag, base = null) {
			const { step } = state;
			if (step.kind === "setup") {
				const label = reportedLabel(step.worktree);
				return { outcome: { ok: true, toast: `Opened ${label}` }, created: step.worktree, setup: step.worktree, workflow: step.workflow, startedToast: `Setup started in ${label}` };
			}
			const result = await newWorktreeFrom(store, newWorktreeRequest(repository, state.fields, workflow, tracker), base, request => store.newWorktree(request, tag));
			const { run, kept } = afterNew(result);
			if (kept) update({ step: { kind: "setup", worktree: kept, workflow } });
			return { ...run, workflow };
		},
	};
}
