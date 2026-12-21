import { type MutableRefObject, type ReactNode, useEffect, useRef, useState } from "react";
import { CREATE_RUNNING, CREATE_SUBMIT, type PullRequestCreationFailure, pullRequestCommandFor, reviewerFieldOf } from "../pull-request-create-format";
import { GENERATE_FAILED, describeGenerating, generatorOf } from "../generate-format";
import { useAppState, useStore, useSubmission } from "../store/react";
import type { DialogRequest } from "../store/state";
import type { AppStore } from "../store/store";
import type { SubmissionOutcome } from "../store/submission";
import { type Draft, draftOf, publishOutcome, pullRequestDialogLook, pullRequestWriter, uncommittedNote, worktreeListed } from "./generate-pull-request-parts";
import { GeneratedNotices } from "./GenerateText";
import { OperationDialog } from "./OperationDialog";
import { ReviewersField } from "./ReviewersField";

type GenerateRequest = Extract<DialogRequest, { kind: "generate-pull-request" }>;
type Written = Extract<Draft, { state: "written" }>;

/** Starts the agent once the dialog opens, and stops it when the dialog closes before it answered. */
function useWriting(store: AppStore, request: GenerateRequest, by: { name: string }, run: MutableRefObject<string | null>, setDraft: (draft: Draft) => void) {
	useEffect(() => {
		// Not in the same turn, so an effect that React runs twice starts one agent.
		const id = crypto.randomUUID();
		const timer = setTimeout(() => {
			run.current = id;
			void store.writePullRequest(request.repository, request.worktree, id).then(result => {
				if (run.current !== id) return;
				run.current = null;
				setDraft(draftOf(result, by.name));
			});
		}, 0);
		return () => {
			clearTimeout(timer);
			if (run.current === id) {
				run.current = null;
				store.stopRun(id);
			}
		};
	}, [store, request.repository, request.worktree, by]);
}

function writingProgress(by: string) {
	return (
		<div className="dialog-progress">
			<div className="progress" role="progressbar" aria-label={describeGenerating(by, "pull-request")} />
			<p className="dialog-progress-text" role="status">{describeGenerating(by, "pull-request")} Nothing is published: you see it first.</p>
		</div>
	);
}

function draftFailure(draft: Extract<Draft, { state: "failed" }>) {
	return (
		<div className="sidebar-error" role="alert">
			<p className="sidebar-error-title">{GENERATE_FAILED["pull-request"]}</p>
			{draft.command !== null && <p className="sidebar-error-text"><code>{draft.command}</code></p>}
			<pre className="commit-output">{draft.message}</pre>
		</div>
	);
}

/** The written title and description, editable, with what the person should know first, then the Reviewers field when there is a form. */
function writtenFields(written: Written, uncommitted: string | null, edit: (change: Partial<{ title: string; body: string }>) => void, reviewers: ReactNode) {
	return (
		<>
			<p className="dialog-note">{written.note}</p>
			{uncommitted !== null && <p className="dialog-note">{uncommitted}</p>}
			<label className="field">
				<span className="field-label">Title</span>
				<input className="field-input" name="title" value={written.title} onChange={event => edit({ title: event.target.value })} />
			</label>
			<label className="field">
				<span className="field-label">Description</span>
				<textarea className="field-input pull-create-body" name="body" rows={9} value={written.body} onChange={event => edit({ body: event.target.value })} />
			</label>
			<GeneratedNotices text={`${written.title}\n${written.body}`} />
			{reviewers}
		</>
	);
}

/** The dialog's body: the agent writing, its failure, or the text it wrote. */
function draftBody(draft: Draft, by: string, uncommitted: string | null, edit: (change: Partial<{ title: string; body: string }>) => void, reviewers: ReactNode) {
	if (draft.state === "writing") return writingProgress(by);
	if (draft.state === "failed") return draftFailure(draft);
	return writtenFields(draft, uncommitted, edit, reviewers);
}

/**
 * One click to a pull request: the agent writes its title and description,
 * then they show here, editable, with the exact `timber pr` command. Nothing
 * is published before the button. The text stays in the dialog until then:
 * Cancel stops the agent and leaves the Pull request tab's title and
 * description as they were. The Reviewers field is the tab's own: it edits
 * the worktree's form, so what is typed in either shows in both and stays
 * after Cancel.
 * A failure of Timber stays in the dialog, and only a pull request that was
 * opened, or found open, closes it.
 */
export function GeneratePullRequestDialog({ request }: { request: GenerateRequest }) {
	const store = useStore();
	const state = useAppState();
	const { submission, state: submissionState } = useSubmission(() => {
		store.closeDialog();
		store.showTab("pull-request");
	});
	const [draft, setDraft] = useState<Draft>({ state: "writing" });
	const [failed, setFailed] = useState<PullRequestCreationFailure | null>(null);
	const run = useRef<string | null>(null);
	const [by] = useState(() => pullRequestWriter(generatorOf(state)));
	const form = state.pullRequestForms[request.worktree];
	const listed = worktreeListed(state.repositories, request.repository, request.worktree);

	useWriting(store, request, by, run, setDraft);

	const look = pullRequestDialogLook(draft, failed, listed);
	const { written } = look;
	const command = written && form ? pullRequestCommandFor(form.worktree, { ...form, title: written.title, body: written.body }) : by.command;
	const edit = (change: Partial<{ title: string; body: string }>) => {
		if (written) setDraft({ ...written, ...change });
		submission.clearFailure();
	};
	const publish = () => {
		if (!written) return;
		void submission.submit(async (): Promise<SubmissionOutcome> => {
			const shown = await store.createPullRequest(request.worktree, { announce: false, text: { title: written.title, body: written.body } });
			setFailed(shown?.failure ?? null);
			return publishOutcome(shown);
		});
	};
	const failureNote = failed?.note;
	const reviewers = form && (
		<ReviewersField
			value={form.reviewers}
			{...reviewerFieldOf(state.pullRequests[request.repository], form.suggested.lookup)}
			disabled={submissionState.running || form.running}
			onChange={value => {
				store.editPullRequestForm(request.worktree, { reviewers: value });
				submission.clearFailure();
			}}
		/>
	);

	return (
		<OperationDialog
			kind="generate-pull-request"
			title={look.title}
			command={command}
			submission={submissionState}
			submitLabel={CREATE_SUBMIT}
			runningLabel={CREATE_RUNNING}
			failureTitle={look.failureTitle}
			{...(failureNote ? { failureNote: <p className="dialog-note">{failureNote}</p> } : {})}
			canSubmit={look.canSubmit}
			cancelLabel={look.cancelLabel}
			// While the agent writes, a click outside does not stop it; Cancel and Escape do.
			busy={draft.state === "writing"}
			onSubmit={publish}
			onClose={() => store.closeDialog()}
		>
			{draftBody(draft, by.name, uncommittedNote(state.changes, request.worktree), edit, reviewers)}
		</OperationDialog>
	);
}
