import { useEffect, useState } from "react";
import { type IssueTrackers, defaultSuggestionTracker } from "../../shared/issue-trackers";
import type { BranchSuggestion, IssueTracker, Worktree } from "../../shared/model";
import { initialOnto } from "../../shared/rebase-command";
import { baseFromText } from "../../shared/timber-base";
import {
	ADOPT_ISSUE_HINT, ADOPT_LINK_FAILED_NOTE, ADOPT_NOTE, type AdoptIssue, ADOPT_SETUP_HINT, ADOPT_SETUP_LABEL, adoptFollowUps, adoptLinkedHint, adoptIssueSelector, describeAdoptTitle,
} from "../adopt-format";
import { type BaseFailureKind, BASE_FAILED_NOTE, BASE_FAILED_TITLE, BASE_FIELD_HINT, BASE_NOT_RUN_TITLE, BASE_REFUSED_NOTE, BASE_REFUSED_TITLE } from "../base-change-format";
import { worktreeLabel } from "../format";
import { useAppState, useStore, useSubmission } from "../store/react";
import type { DialogRequest } from "../store/state";
import type { SubmissionState } from "../store/submission";
import { BranchField } from "./BranchField";
import { OperationDialog } from "./OperationDialog";
import { type AdoptionResult, runAdoption } from "./adopt-worktree-parts";
import { useBaseSuggestions } from "./base-suggestions";
import { useListedWorktree } from "./listed-worktree";
import { setBaseCommandFor } from "./SetBaseDialog";
import { TrackerField, chosenTracker } from "./worktree-modes/tracker-choice";
import { WorkflowField, type WorkflowOptions, chosenWorkflow } from "./worktree-modes/workflow-choice";

export interface AdoptWorktreeDialogViewProps {
	/** The worktree as the list has it, or null when it left the list. */
	worktree: Worktree | null;
	/** The registered path the dialog was opened for, kept for when the worktree left the list. */
	path: string;
	/** The bases to offer. Undefined while they are read, null when they could not be read. */
	bases: readonly BranchSuggestion[] | null | undefined;
	base: string;
	onBase: (base: string) => void;
	/** The Issue field as typed. */
	issue: string;
	onIssue: (issue: string) => void;
	/** The trackers the repository has set up: undefined while they are read. */
	trackers: IssueTrackers | undefined;
	/** The tracker picked in the Tracker field, or null for the default. */
	tracker: IssueTracker | null;
	onTracker: (tracker: IssueTracker | null) => void;
	/** Whether setup runs after the base is saved and the issue linked. */
	setup: boolean;
	onSetup: (setup: boolean) => void;
	workflows: WorkflowOptions;
	/** The workflow picked for setup, or null for none. */
	workflow: string | null;
	onWorkflow: (workflow: string | null) => void;
	submission: SubmissionState;
	/** The step the latest run failed at, or null. */
	failed: AdoptionResult["failed"];
	/** How saving the base failed, for the words above its failure. */
	baseFailureKind: BaseFailureKind | null;
	onSubmit: () => void;
	onClose: () => void;
}

/** The failure's title and note: a failed link comes after the base was saved, and says so. */
function failureWords(failed: AdoptionResult["failed"], baseFailureKind: BaseFailureKind | null) {
	if (failed === "issue") return { title: "Could not link the issue", note: <p className="dialog-note">{ADOPT_LINK_FAILED_NOTE}</p> };
	const refused = baseFailureKind === "refused";
	const title = refused ? BASE_REFUSED_TITLE : baseFailureKind === "not-run" ? BASE_NOT_RUN_TITLE : BASE_FAILED_TITLE;
	const note = baseFailureKind !== null && baseFailureKind !== "not-run" ? <p className="dialog-note">{refused ? BASE_REFUSED_NOTE : BASE_FAILED_NOTE}</p> : undefined;
	return { title, note };
}

/** The issue the Issue field links to, with the tracker picked or else the default one. */
const typedIssue = ({ issue, trackers, tracker }: Pick<AdoptWorktreeDialogViewProps, "issue" | "trackers" | "tracker">) =>
	adoptIssueSelector(issue, chosenTracker(trackers, tracker) ?? defaultSuggestionTracker(trackers));

/** The words under the Issue field: why the text cannot be linked, the link the worktree has, or what the field is for. */
function issueHint(linked: AdoptIssue, worktree: Worktree): string {
	if (linked.kind === "invalid") return linked.reason;
	return worktree.issue?.kind === "linked" ? adoptLinkedHint(worktree.issue.tracker, worktree.issue.key) : ADOPT_ISSUE_HINT;
}

/** The Base, Issue, and Tracker fields. */
function AdoptFields(props: AdoptWorktreeDialogViewProps & { worktree: Worktree }) {
	const { worktree, bases, base, onBase, issue, onIssue, trackers, tracker, onTracker, submission } = props;
	const linked = typedIssue(props);
	return (
		<>
			<p className="dialog-note">{ADOPT_NOTE}</p>
			<BranchField label="Base" value={base} branches={bases} disabled={submission.running} onChange={onBase} />
			<p className="dialog-note">{BASE_FIELD_HINT}</p>
			<label className="field">
				<span className="field-label">Issue</span>
				<input className="field-input" name="issue" value={issue} disabled={submission.running} spellCheck={false} autoComplete="off" placeholder="github:42" onChange={event => onIssue(event.target.value)} />
				<span className="field-hint" role={linked.kind === "invalid" ? "alert" : undefined}>{issueHint(linked, worktree)}</span>
			</label>
			<TrackerField options={trackers} chosen={chosenTracker(trackers, tracker)} disabled={submission.running} onPick={onTracker} />
		</>
	);
}

/** The setup checkbox, and the Workflow field while it is ticked. */
function SetupFields({ setup, onSetup, workflows, workflow, onWorkflow, submission }: AdoptWorktreeDialogViewProps) {
	return (
		<>
			<label className="done-check">
				<input type="checkbox" name="setup" checked={setup} disabled={submission.running} onChange={event => onSetup(event.target.checked)} />
				<span>{ADOPT_SETUP_LABEL}</span>
			</label>
			<p className="dialog-note">{ADOPT_SETUP_HINT}</p>
			{setup && <WorkflowField options={workflows} chosen={chosenWorkflow(workflows, workflow)} disabled={submission.running} onPick={onWorkflow} />}
		</>
	);
}

/** What Set up with Timber shows for a given state. It holds no state of its own (see `AdoptWorktreeDialog` below). */
export function AdoptWorktreeDialogView(props: AdoptWorktreeDialogViewProps) {
	const { worktree, path, base, setup, workflows, workflow, submission, failed, baseFailureKind, onSubmit, onClose } = props;
	const where = worktree?.path ?? path;
	const linked = typedIssue(props);
	const failure = failureWords(failed, baseFailureKind);
	return (
		<OperationDialog
			title={worktree ? describeAdoptTitle(worktreeLabel(worktree)) : `${path} is no longer in the list`}
			command={setBaseCommandFor(where, base)}
			followUps={adoptFollowUps(where, linked.kind === "selector" ? linked.selector : null, setup ? { workflow: chosenWorkflow(workflows, workflow) } : null)}
			submission={submission}
			submitLabel="Set up"
			runningLabel="Setting up the worktree"
			failureTitle={failure.title}
			failureNote={failure.note}
			canSubmit={worktree !== null && baseFromText(base) !== null && linked.kind !== "invalid"}
			cancelLabel={worktree ? "Cancel" : "Close"}
			onSubmit={onSubmit}
			onClose={onClose}
		>
			{worktree ? (
				<>
					<AdoptFields {...props} worktree={worktree} />
					<SetupFields {...props} />
				</>
			) : (
				<p className="dialog-note">This worktree left the list while the dialog was open, so there is nothing to set up here. Nothing was run.</p>
			)}
		</OperationDialog>
	);
}

/**
 * Set up with Timber for a worktree not created with Timber (issue 324),
 * from its menu or the palette. The Base field starts as the repository's
 * default base and offers its branches, as Set base does; the issue and
 * setup are optional. Submitting runs the commands shown, in order
 * (`runAdoption`). Every step that worked closes the dialog with a toast; a
 * refusal or a failure stays in it with Timber's words and what was typed.
 */
export function AdoptWorktreeDialog({ request }: { request: Extract<DialogRequest, { kind: "adopt-worktree" }> }) {
	const store = useStore();
	const state = useAppState();
	const { repository, worktree, path, never } = useListedWorktree(store, state, request);
	const [base, setBase] = useState(() => (repository?.fallbackBase ? initialOnto({ kind: "assigned", ref: repository.fallbackBase }) : ""));
	const [issue, setIssue] = useState("");
	const [tracker, setTracker] = useState<IssueTracker | null>(null);
	const [setup, setSetup] = useState(false);
	const [workflow, setWorkflow] = useState<string | null>(null);
	const [trackers, setTrackers] = useState<IssueTrackers | undefined>(undefined);
	const [workflows, setWorkflows] = useState<WorkflowOptions>(undefined);
	const [result, setResult] = useState<Pick<AdoptionResult, "failed" | "baseFailureKind">>({ failed: null, baseFailureKind: null });
	const bases = useBaseSuggestions(store, request.repository, repository);
	const { submission, state: submissionState } = useSubmission(() => store.closeDialog());

	useEffect(() => {
		let gone = false;
		void store.readIssueTrackers(request.repository).then(read => {
			if (!gone) setTrackers(read);
		});
		void store.listWorkflows(request.repository).then(read => {
			if (!gone) setWorkflows(read);
		});
		return () => {
			gone = true;
		};
	}, [store, request.repository]);

	if (never) return null;

	const edited = <T,>(set: (value: T) => void) => (value: T) => {
		set(value);
		submission.clearFailure();
	};

	const run = () => {
		const linked = typedIssue({ issue, trackers, tracker });
		if (!worktree || linked.kind === "invalid") return;
		const plan = {
			repository: request.repository,
			worktree: { id: worktree.id, path: worktree.path, branch: worktree.branch },
			label: worktreeLabel(worktree),
			base,
			issue: linked.kind === "selector" ? linked.selector : null,
			setup: setup ? { workflow: chosenWorkflow(workflows, workflow) } : null,
		};
		setResult({ failed: null, baseFailureKind: null });
		void submission.submit(async () => {
			const ran = await runAdoption(store, plan);
			setResult(ran);
			return ran.outcome;
		});
	};

	return (
		<AdoptWorktreeDialogView
			worktree={worktree}
			path={path}
			bases={bases}
			base={base}
			onBase={edited(setBase)}
			issue={issue}
			onIssue={edited(setIssue)}
			trackers={trackers}
			tracker={tracker}
			onTracker={edited(setTracker)}
			setup={setup}
			onSetup={setSetup}
			workflows={workflows}
			workflow={workflow}
			onWorkflow={setWorkflow}
			submission={submissionState}
			failed={result.failed}
			baseFailureKind={result.baseFailureKind}
			onSubmit={run}
			onClose={() => store.closeDialog()}
		/>
	);
}
