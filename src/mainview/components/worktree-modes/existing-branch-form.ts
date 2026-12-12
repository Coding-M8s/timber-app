import type { BranchSuggestion, OpenWorktreeRequest, ReportedWorktree } from "../../../shared/model";
import { baseLeftOutNote, setupOwed } from "../../../shared/worktree-commands";
import { reportedLabel } from "./new-branch-model";
import type { AppStore } from "../../store/store";
import type { Submission } from "../../store/submission";
import type { ModeRun } from "./agent-choice";
import { workflowPart } from "./workflow-choice";

/** A worktree that a failed run left behind or found, and whether that run created it. */
export interface KeptWorktree {
	worktree: ReportedWorktree;
	created: boolean;
	/**
	 * The workflow the failed run passed, or null. Timber does not remember
	 * it, so running setup again passes it again, even when the list has
	 * changed since.
	 */
	workflow: string | null;
}

export interface ExistingBranchFormState {
	/** What to open, as typed or picked. Timber alone decides what it means. */
	selector: string;
	/** The Base field as typed. Empty for the base Timber saves by default. */
	base: string;
	/** The Workflow field as picked, or null for None. What it passes depends on the list (see ./workflow-choice.tsx). */
	workflow: string | null;
	/** The branches to pick from. Undefined while they are read, null when they could not be read. */
	branches: readonly BranchSuggestion[] | null | undefined;
	/** Set after a run that failed although Timber reported a worktree, until the person edits a field. */
	kept: KeptWorktree | null;
}

/**
 * The fields of the "Existing branch" mode and what running them does, kept
 * apart from React so it can be tested without a window (see
 * ./existing-branch.tsx for the hook and the fields themselves).
 */
export interface ExistingBranchForm {
	getState(): ExistingBranchFormState;
	/** Hear about every change of state. Returns a function that stops listening. */
	subscribe(listener: () => void): () => void;
	setSelector(selector: string): void;
	setBase(base: string): void;
	setWorkflow(workflow: string | null): void;
	/** Read the branches to pick from. Only the latest read counts. */
	readBranches(): Promise<void>;
	/**
	 * Run `timber open --no-setup` with the fields as they are now. Runs
	 * once: a failure is shown, never tried again (the main process alone
	 * runs it once more without `--base` for a Timber that has no
	 * `open --base`; see `baseLeftOut`). A run that worked reports
	 * the worktree as created when Timber made it, or when it opens again a
	 * worktree an earlier run of this form made. A worktree that was already
	 * there is never reported as created. Setup is asked for only when the
	 * worktree is new (`setupOwed`): Timber left setup scripts in one it
	 * created, or the run finishes a creation of this form. `workflow` is the
	 * one the command passes, or null for none, and the setup session passes
	 * it again. A failure that kept a worktree keeps the workflow with it (see
	 * `KeptWorktree`).
	 */
	/** `tag` is given to the worktree only if Timber creates one: one that was there keeps its own. */
	run(workflow?: string | null, tag?: string): Promise<ModeRun>;
}

/** Whether two reports name the same worktree: by identity, or by the registered path. */
function sameReported(one: ReportedWorktree, other: ReportedWorktree): boolean {
	return one.id === other.id || one.path === other.path;
}

/**
 * The request the fields make: the selector and the base without the spaces
 * around them, and otherwise exactly as given. An empty base passes none, so
 * Timber saves its default. A kept worktree is there already, and Timber
 * refuses a base for it, so none is passed then. The dialog words its command
 * from this, and `run` sends this. `workflow` is the one the command passes,
 * or null for none.
 */
export function openRequest(repository: string, state: Pick<ExistingBranchFormState, "selector" | "base" | "kept">, workflow: string | null = null): OpenWorktreeRequest {
	const base = state.kept === null ? state.base.trim() : "";
	return { repository, selector: state.selector.trim(), ...(base === "" ? {} : { base }), ...workflowPart(workflow) };
}

/** False while there is nothing to open. Timber judges everything else about the text. */
export function canOpen(state: Pick<ExistingBranchFormState, "selector">): boolean {
	return state.selector.trim() !== "";
}

/**
 * The toast after `timber open` worked. A worktree that was already there was
 * only opened, and the toast says so instead of claiming something was made.
 * When the run left out the base this Timber does not take, it says so too.
 */
export function describeOpened(worktree: ReportedWorktree, created: boolean, baseLeftOut = false): string {
	const label = reportedLabel(worktree);
	const opened = created ? `Created worktree ${label}` : `Opened ${label}. Its worktree was already there.`;
	return baseLeftOut ? `${created ? `${opened}.` : opened} ${baseLeftOutNote(created)}` : opened;
}

/**
 * `repository` is the path of the primary checkout. An edit puts away the
 * failure of `submission`. `selector` fills in the field to start with, as a
 * review link's branch does (issue 676).
 */
export function createExistingBranchForm(
	store: Pick<AppStore, "openWorktree" | "listBranches">,
	repository: string,
	submission: Pick<Submission, "clearFailure">,
	selector = "",
	/** The Workflow field's first pick, as from a row of the Workflows view (issue 831). */
	workflow: string | null = null,
): ExistingBranchForm {
	let state: ExistingBranchFormState = { selector, base: "", workflow, branches: undefined, kept: null };
	const listeners = new Set<() => void>();
	let latestRead = 0;
	/** Counts edits, so a run can tell whether the fields changed while it ran. */
	let edits = 0;

	function update(change: Partial<ExistingBranchFormState>): void {
		state = { ...state, ...change };
		for (const listener of [...listeners]) listener();
	}

	/** An edit answers the failure on screen, so both the failure and its note go. */
	function edit(change: Partial<ExistingBranchFormState>): void {
		edits += 1;
		update({ ...change, kept: null });
		submission.clearFailure();
	}

	async function readBranches(): Promise<void> {
		const read = ++latestRead;
		const branches = await store.listBranches(repository);
		if (read === latestRead) update({ branches });
	}

	return {
		getState: () => state,
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		setSelector: selector => edit({ selector }),
		setBase: base => edit({ base }),
		setWorkflow: workflow => edit({ workflow }),
		readBranches,
		run(workflow = null, tag) {
			return runOpen({ store, repository, getState: () => state, update, edits: () => edits, readBranches }, workflow, tag);
		},
	};
}

/** What `run` needs of the form it runs for. */
interface RunContext {
	store: Pick<AppStore, "openWorktree">;
	repository: string;
	getState(): ExistingBranchFormState;
	update(change: Partial<ExistingBranchFormState>): void;
	/** How many edits the form has had. */
	edits(): number;
	readBranches(): Promise<void>;
}

/** What a run reports when the person closed Timber's own chooser. */
const cancelledRun = (): ModeRun => ({
	outcome: { ok: false, failure: { command: null, diagnostic: "timber open was cancelled before anything was changed.", output: null } },
	created: null,
	setup: null,
});

/** Opening again a worktree an earlier run of this dialog created finishes that creation, though Timber now finds it there. */
export function finishesCreation(before: KeptWorktree | null, reported: ReportedWorktree | null): boolean {
	return before !== null && before.created && reported !== null && sameReported(before.worktree, reported);
}

/**
 * What a run that worked reports. `opened` is Timber's report, `created`
 * whether this dialog made the worktree (Timber now, or an earlier run), and
 * `setup` the worktree when its setup is to run.
 */
export function succeededRun(opened: { worktree: ReportedWorktree; created: boolean; baseLeftOut?: true }, created: boolean, setup: ReportedWorktree | null, workflow: string | null): ModeRun {
	const toast = describeOpened(opened.worktree, opened.created, opened.baseLeftOut === true);
	// Finishing a worktree this dialog created: the toast says setup started, once it has.
	const startedToast = created && !opened.created && setup ? `Setup started in ${reportedLabel(opened.worktree)}` : undefined;
	return { outcome: { ok: true, toast }, created: created ? opened.worktree : null, setup, workflow, ...(startedToast === undefined ? {} : { startedToast }) };
}

async function runOpen(form: RunContext, workflow: string | null, tag: string | undefined): Promise<ModeRun> {
	// An edit puts `kept` away, so it is set here only while the fields still name that worktree.
	const before = form.getState().kept;
	const editsBefore = form.edits();
	form.update({ kept: null });
	const result = await form.store.openWorktree(openRequest(form.repository, form.getState(), workflow), tag);
	// A run that names no worktree tells nothing new about the kept one. While the fields still name it, it stays kept.
	const keepBefore = () => {
		if (before !== null && form.edits() === editsBefore) form.update({ kept: before });
	};
	if (result.outcome === "cancelled") {
		keepBefore();
		void form.readBranches();
		return cancelledRun();
	}
	const finishing = finishesCreation(before, result.worktree);
	const created = result.created || finishing;
	if (result.outcome === "succeeded") return succeededRun(result, created, setupOwed(result, finishing) ? result.worktree : null, workflow);
	// The command may have made a branch, and the dialog stays open.
	void form.readBranches();
	if (result.worktree) {
		// The worktree is there. The fields now name exactly it, so the next run cannot make another one.
		form.update({ kept: { worktree: result.worktree, created, workflow }, selector: result.worktree.path });
	} else {
		keepBefore();
	}
	return { outcome: { ok: false, failure: result.failure }, created: null, setup: null };
}
