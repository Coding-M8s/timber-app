import { type RefObject, useEffect, useId, useLayoutEffect, useRef } from "react";
import type { FileChange } from "../../shared/file-changes";
import type { Repository, Worktree } from "../../shared/model";
import {
	COMMIT_BUTTON, COMMIT_FAILED, COMMIT_FROM_BASE_BUTTON, COMMIT_FROM_BASE_TITLE, COMMIT_MESSAGE_LABEL, COMMIT_MESSAGE_PLACEHOLDER,
	describeCommitButton, describeCommitted, isCommitKey,
} from "../commit-format";
import { CREATE_PULL_BUTTON, describeGenerating, generateTitle } from "../generate-format";
import { useAppState, useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { GenerateButton, GenerationOutcome, SparkIcon } from "./GenerateText";
import type { ChangesView, CommitRun } from "../store/state";
import { focusWorktreeRow } from "../sidebar-focus";
import type { SyncControl } from "../sync-action-format";
import { type CommitBoxLook, commitBoxLook } from "./commit-box-parts";
import { type HandHeight, useFittedMessageBox } from "./fitted-message-box";

const mac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/** What the commit box's pieces draw from. */
interface CommitBoxParts {
	store: AppStore;
	repository: Repository;
	worktree: Worktree;
	look: CommitBoxLook;
	boxId: string;
	noteId: string;
	box: RefObject<HTMLTextAreaElement | null>;
	commit: () => void;
}

function createPullButton({ store, repository, worktree, look: { generator, pullBlocker } }: CommitBoxParts) {
	return (
		<div className="commit-top">
			<button
				type="button"
				className="text-button spark-button commit-create-pull"
				title={generateTitle(generator, "pull-request", pullBlocker, true)}
				aria-haspopup="dialog"
				aria-disabled={pullBlocker !== null}
				onClick={() => {
					if (pullBlocker === null) store.openDialog({ kind: "generate-pull-request", repository: repository.path, worktree: worktree.id });
				}}
			>
				<SparkIcon />{CREATE_PULL_BUTTON}
			</button>
		</div>
	);
}

/** The message box, with Generate in its corner below the text. */
function messageBox({ store, worktree, look, boxId, noteId, box, commit }: CommitBoxParts) {
	return (
		<div className="generate-box">
			<textarea
				id={boxId}
				ref={box}
				className="commit-message"
				rows={3}
				placeholder={COMMIT_MESSAGE_PLACEHOLDER}
				value={look.message}
				readOnly={look.running}
				spellCheck={true}
				aria-describedby={noteId}
				onChange={event => store.setCommitMessage(worktree.id, event.target.value)}
				onKeyDown={event => {
					if (!isCommitKey(event)) return;
					event.preventDefault();
					commit();
				}}
			/>
			<GenerateButton
				run={look.generation}
				title={generateTitle(look.generator, "commit", look.generateBlocker)}
				blocked={look.generateBlocker !== null}
				onGenerate={() => void store.generateCommitMessage()}
				onStop={() => store.stopGenerating(worktree.id, "commit")}
			/>
		</div>
	);
}

/** The commit just made, with the row's Push when the row offers one. */
function commitDone({ store, repository, worktree, look: { committed, push } }: CommitBoxParts) {
	return committed !== null && (
		<div className="commit-done">
			<span role="status">{describeCommitted(committed.short)}</span>
			{push && <CommitPush push={push} path={worktree.path} onPush={() => store.openDialog({ kind: "sync-action", action: "push", repository: repository.path, worktree: worktree.id })} />}
		</div>
	);
}

/**
 * The row's Push, beside the commit. Where the Push setting skips the dialog
 * it runs at once, with the command in its tooltip, and is off until the push
 * ends. It goes once the branch is pushed: the keyboard then goes from it to
 * the worktree's row, as it does after the dialog.
 */
function CommitPush({ push, path, onPush }: { push: SyncControl; path: string; onPush: () => void }) {
	const button = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => {
		const drawn = button.current;
		return () => {
			// Still in the page here, so this says whether the keyboard goes with it.
			if (drawn === null || document.activeElement !== drawn) return;
			setTimeout(() => {
				if (document.activeElement === null || document.activeElement === document.body) focusWorktreeRow(path);
			}, 0);
		};
	}, [path]);
	return (
		<button
			ref={button}
			type="button"
			className="text-button"
			title={push.title}
			aria-haspopup={push.opensDialog ? "dialog" : undefined}
			// Marked, not disabled, while it runs, so the keyboard stays on it.
			aria-disabled={push.busy ? true : undefined}
			aria-busy={push.running ? true : undefined}
			onClick={() => {
				if (!push.busy) onPush();
			}}
		>
			Push
		</button>
	);
}

/** What Git and the hooks printed when no commit was made. */
function commitProblem(problem: CommitRun["problem"]) {
	return problem !== null && (
		<div className="sidebar-error" role="alert">
			<p className="sidebar-error-title">{COMMIT_FAILED}</p>
			{problem.command !== null && <p className="sidebar-error-text"><code>{problem.command}</code></p>}
			<pre className="commit-output">{problem.message}</pre>
		</div>
	);
}

/**
 * The top of the Changes view in Uncommitted, above the files: the commit message box and
 * Commit, which commits only what is staged (`git commit -F -`, shown in its
 * tooltip and while it runs). Ctrl+Enter, or Cmd+Enter on macOS, commits from
 * the box. Commit is disabled, with the reason beside it, while nothing is
 * staged, the message is empty, a merge or rebase is in progress, or HEAD is
 * detached. After a commit it says the commit, with the row's Push when the
 * row offers one; when none is made, it shows what Git and the hooks printed,
 * and the message stays.
 *
 * Generate, in the box's corner, has an agent write the message from the
 * staged diff. "Create pull request", at the top, has it write a pull
 * request's text and shows that in a dialog before anything is published:
 * the form itself is in the Pull request tab only.
 *
 * The message box grows with its text, up to about 40% of the panel, and
 * keeps a size set by hand until it is emptied (`useFittedMessageBox`);
 * `hand` is that size, kept by the Changes view.
 *
 * `focusWanted` gives the box the keyboard once, as Base's Commit… asks.
 */
export function CommitBox({ repository, worktree, view, focusWanted, onFocused, hand }: {
	repository: Repository;
	worktree: Worktree;
	view: ChangesView & { files: readonly FileChange[] };
	focusWanted: boolean;
	onFocused: () => void;
	hand: HandHeight;
}) {
	const store = useStore();
	const state = useAppState();
	const boxId = useId();
	const noteId = useId();
	const box = useRef<HTMLTextAreaElement>(null);
	const look = commitBoxLook(state, repository, worktree, view);
	useFittedMessageBox(box, look.message, hand);

	// Looked for once, so Generate knows which agents are there. Nothing starts.
	const unknown = state.agentLocations === null;
	useEffect(() => {
		if (unknown) void store.locateAgents();
	}, [unknown, store]);

	useEffect(() => {
		if (!focusWanted) return;
		box.current?.focus();
		onFocused();
	}, [focusWanted, onFocused]);

	const commit = () => {
		if (!look.disabled) void store.commitStaged();
	};
	const parts: CommitBoxParts = { store, repository, worktree, look, boxId, noteId, box, commit };

	return (
		<div className="commit-box">
			{createPullButton(parts)}
			<label htmlFor={boxId} className="visually-hidden">{COMMIT_MESSAGE_LABEL}</label>
			{messageBox(parts)}
			{look.generation?.running && <div className="progress" role="progressbar" aria-label={describeGenerating(look.generation.by, "commit")} />}
			<GenerationOutcome worktree={worktree.id} kind="commit" run={look.generation} what="box" />
			<div className="commit-actions">
				<p className="commit-note" id={noteId} role="status">{look.note}</p>
				<button type="button" className="button primary commit-button" disabled={look.disabled} title={describeCommitButton(mac)} aria-describedby={noteId} onClick={commit}>
					{COMMIT_BUTTON}
				</button>
			</div>
			{commitDone(parts)}
			{commitProblem(look.problem)}
		</div>
	);
}

/** Base's stand-in for the box: switches to Uncommitted, where the box takes the keyboard. */
export function CommitFromBase({ onChoose }: { onChoose: () => void }) {
	return (
		<div className="commit-box commit-from-base">
			<button type="button" className="text-button" title={COMMIT_FROM_BASE_TITLE} onClick={onChoose}>{COMMIT_FROM_BASE_BUTTON}</button>
		</div>
	);
}
