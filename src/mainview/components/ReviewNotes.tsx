import { decisionsMessageFor } from "../review-artifact-format";
import { type KeyboardEvent, type RefObject, useEffect, useId, useRef, useState } from "react";
import { reviewWaiting, runningAgents, waitsOnPerson } from "../agent-sessions";
import { AgentChoices } from "./AgentChoices";
import { estimateTerminalSize } from "../terminal-look";
import { type AgentSetting, describeAgentCommand } from "../../shared/agent";
import { defaultAgent, whyNoDefaultAgent } from "../../shared/agent-lookup";
import { type ReviewNote, noteLocation, noteSpan, quotedParts } from "../../shared/review";
import { cleanLine } from "../../shared/safe-text";
import { splitPath } from "../changes-format";
import type { PasteResult } from "../../shared/terminal";
import { useAppState, useStore } from "../store/react";
import { type AppState, repositoryPick } from "../store/state";
import type { AppStore } from "../store/store";
import {
	EMPTY_LINE, NEW_REVIEW_AGENT_NOTE, OUTDATED_REFERENCE, noNewReviewChoice, noReviewAgent, REVIEW_NOT_COPIED, REVIEW_PASTE_NOTE, REVIEW_WAITS_WARNING,
	describeNewReviewAgent, describeNoteCount, describeReference, reviewAlreadyWaiting, reviewTooLong,
} from "../review-format";
import { NO_NOTES_HINT } from "../changes-panel-format";
import { REVIEW_TITLE } from "../changes-sections-format";
import { WORKTREE_MENU_SHORTCUTS } from "../worktree-menu-format";
import type { SectionHeadProps } from "./ChangesSectionMenu";
import { NEW_AGENT, type ReviewSendLook, firstReviewPick, reviewSendLook } from "./review-notes-parts";
import { CONFLICTS_SEND_TEXT, conflictsPromptProblem, conflictsTooLong, describeBackupMade, rebaseConflictsPrompt } from "../rebase-format";
import { backupPausedRebaseArguments } from "../../shared/backups";
import { pasteProblem } from "../../shared/terminal";
import type { TimberFailure } from "../../shared/model";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../../shared/timber-result";
import type { DialogRequest } from "../store/state";
import { TimberFailureDetails } from "./TimberFailureDetails";
import { returnFocusToOpener } from "./OperationDialog";
import { useDialogDismiss } from "./dialog-dismiss";

/** Ctrl+Enter, or Cmd+Enter, saves a note from its text field; Escape cancels. */
export function noteKeys(event: Pick<KeyboardEvent<HTMLTextAreaElement>, "key" | "ctrlKey" | "metaKey" | "preventDefault" | "stopPropagation">, save: () => void, cancel: () => void): void {
	if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
		event.preventDefault();
		save();
	} else if (event.key === "Escape") {
		event.preventDefault();
		event.stopPropagation();
		cancel();
	}
}

/**
 * The field a note is written or changed in, with Save and Cancel. Saving
 * keeps the note in the window: nothing is sent.
 */
export function NoteForm({ label, initial, onChange, onSave, onCancel }: {
	label: string;
	initial: string;
	/** Hears every change of the text, for a draft that keeps it. */
	onChange?: (text: string) => void;
	onSave: (text: string) => string | null;
	onCancel: () => void;
}) {
	const [text, setText] = useState(initial);
	const [problem, setProblem] = useState<string | null>(null);
	const problemId = useId();
	const save = () => setProblem(onSave(text));
	return (
		<div className="note-form">
			<textarea
				className="note-field"
				aria-label={label}
				aria-describedby={problem === null ? undefined : problemId}
				aria-invalid={problem !== null}
				value={text}
				rows={3}
				autoFocus
				onChange={event => {
					setText(event.target.value);
					onChange?.(event.target.value);
				}}
				onKeyDown={event => noteKeys(event, save, onCancel)}
			/>
			{problem !== null && <p className="note-problem" id={problemId} role="alert">{problem}</p>}
			<div className="note-buttons">
				<button type="button" className="button quiet" onClick={onCancel}>Cancel</button>
				<button type="button" className="button primary" onClick={save}>Save note</button>
			</div>
		</div>
	);
}

/** A kept note under the lines it is on, in the diff. */
export function InlineNote({ worktree, note }: { worktree: string; note: ReviewNote }) {
	const store = useStore();
	const [editing, setEditing] = useState(false);
	const shown = useRef<HTMLDivElement>(null);
	const [refocus, setRefocus] = useState(false);
	// After editing, the keyboard comes back to the note rather than falling to the top of the window.
	useEffect(() => {
		if (!editing && refocus) {
			shown.current?.focus();
			setRefocus(false);
		}
	}, [editing, refocus]);
	const stopEditing = () => {
		setEditing(false);
		setRefocus(true);
	};
	if (editing) {
		return (
			<div className="diff-note" data-note-id={note.id}>
				<NoteForm
					label={`Note on ${noteLocation(note)}`}
					initial={note.text}
					onSave={text => {
						const problem = store.editReviewNote(worktree, note.id, text);
						if (problem === null) stopEditing();
						return problem;
					}}
					onCancel={stopEditing}
				/>
			</div>
		);
	}
	return (
		<div ref={shown} className="diff-note" data-note-id={note.id} tabIndex={-1} aria-label={`Note on ${noteLocation(note)}`}>
			{note.outdated && <span className="note-outdated">outdated</span>}
			<p className="diff-note-text">{note.text}</p>
			<div className="note-buttons">
				<button type="button" className="text-button" onClick={() => setEditing(true)}>Edit</button>
				<button
					type="button"
					className="text-button"
					onClick={event => {
						// The note goes: the keyboard stays in the diff.
						const diff = event.currentTarget.closest<HTMLElement>(".diff-body");
						store.deleteReviewNote(worktree, note.id);
						diff?.focus();
					}}
				>
					Delete
				</button>
			</div>
		</div>
	);
}

/** The reference a note leads with: where it is and its first line, as a button that shows those lines in the diff. */
function NoteReference({ note, chosen, onShow }: { note: ReviewNote; chosen: boolean; onShow: () => void }) {
	const location = noteLocation(note);
	const { folder, name } = splitPath(cleanLine(note.file.path));
	const { lines, removed } = noteSpan(note);
	const first = quotedParts(note.lines[0]!);
	return (
		<button
			type="button"
			className={`review-ref${chosen ? " chosen" : ""}`}
			data-note-id={note.id}
			aria-current={chosen ? "true" : undefined}
			aria-label={describeReference(location, note.outdated)}
			title={note.outdated ? OUTDATED_REFERENCE : `Show ${location}`}
			onClick={onShow}
		>
			<span className="review-ref-place">
				<span className="review-ref-path">
					{folder !== "" && <span className="review-ref-folder">{folder}/</span>}
					<span className="review-ref-name">{name}:{lines}</span>
				</span>
				{note.outdated
					? <span className="review-ref-tag outdated">outdated</span>
					: removed && <span className="review-ref-tag">{note.lines.length === 1 ? "removed line" : "removed lines"}</span>}
			</span>
			<span className="review-ref-line">
				<span className={`review-ref-marker ${note.lines[0]!.kind}`}>{first.marker}</span>
				{first.text.trim() === "" ? <span className="review-ref-empty">{EMPTY_LINE}</span> : first.text}
			</span>
		</button>
	);
}

/** One note in the Review section: its reference, what was written, then Edit and Delete. */
function ReviewItem({ worktree, note, chosen, problem, onShow, onDelete }: {
	worktree: string;
	note: ReviewNote;
	chosen: boolean;
	problem: string | null;
	onShow: () => void;
	onDelete: () => void;
}) {
	const store = useStore();
	const [editing, setEditing] = useState(false);
	const item = useRef<HTMLLIElement>(null);
	const location = noteLocation(note);
	// After editing, the keyboard comes back to the note's reference rather than falling to the top of the window.
	const stopEditing = () => {
		setEditing(false);
		setTimeout(() => item.current?.querySelector<HTMLElement>(".review-ref")?.focus());
	};
	return (
		<li ref={item} className="review-item">
			<NoteReference note={note} chosen={chosen} onShow={onShow} />
			{editing ? (
				<NoteForm
					label={`Note on ${location}`}
					initial={note.text}
					onSave={text => {
						const problem = store.editReviewNote(worktree, note.id, text);
						if (problem === null) stopEditing();
						return problem;
					}}
					onCancel={stopEditing}
				/>
			) : (
				<>
					<p className="review-text">{note.text}</p>
					<div className="note-buttons">
						<button type="button" className="text-button" aria-label={`Edit the note on ${location}`} onClick={() => setEditing(true)}>Edit</button>
						<button type="button" className="text-button" aria-label={`Delete the note on ${location}`} onClick={onDelete}>Delete</button>
					</div>
				</>
			)}
			{problem !== null && <p className="review-problem" aria-hidden="true">{problem}</p>}
		</li>
	);
}

/** What the Review section's parts are drawn from. */
interface ReviewSectionParts {
	store: AppStore;
	worktree: string;
	notes: readonly ReviewNote[];
	chosen: string | null;
	panel: RefObject<HTMLElement | null>;
	discardButton: RefObject<HTMLButtonElement | null>;
	problem: { id: string; text: string } | null;
	setProblem: (problem: { id: string; text: string } | null) => void;
	setCopyProblem: (problem: string | null) => void;
	discarding: boolean;
	setDiscarding: (discarding: boolean) => void;
	onGone: () => void;
}

function removeNote({ store, worktree, notes, panel, onGone }: ReviewSectionParts, index: number) {
	const next = notes[index + 1] ?? notes[index - 1];
	store.deleteReviewNote(worktree, notes[index]!.id);
	// The keyboard goes to the next note's reference, or the one before, rather than falling to the top of the window.
	if (next) setTimeout(() => panel.current?.querySelector<HTMLElement>(`.review-ref[data-note-id="${CSS.escape(next.id)}"]`)?.focus());
	else onGone();
}

async function copyNotes({ store, worktree, setCopyProblem }: ReviewSectionParts) {
	setCopyProblem(null);
	const message = await store.prepareReview(worktree);
	if (message === null) return;
	if (!await store.copyReview(message)) setCopyProblem(REVIEW_NOT_COPIED);
}

function showNote({ store, worktree, setProblem }: ReviewSectionParts, note: ReviewNote) {
	setProblem(null);
	// A diff tab shows the lines; when they cannot show, the note says why.
	void store.showReviewNote(worktree, note.id).then(text => setProblem(text === null ? null : { id: note.id, text }));
}

function reviewItems(parts: ReviewSectionParts) {
	const { worktree, notes, chosen, problem } = parts;
	return (
		<ul className="review-items">
			{notes.map((note, index) => (
				<ReviewItem
					key={note.id}
					worktree={worktree}
					note={note}
					chosen={note.id === chosen}
					problem={problem?.id === note.id ? problem.text : null}
					onShow={() => showNote(parts, note)}
					onDelete={() => removeNote(parts, index)}
				/>
			))}
		</ul>
	);
}

function discardQuestion({ store, worktree, notes, discardButton, setDiscarding, onGone }: ReviewSectionParts) {
	return (
		<div className="review-bar">
			<span className="review-question">Discard {describeNoteCount(notes.length)}?</span>
			<button
				type="button"
				className="button quiet"
				autoFocus
				onClick={() => {
					setDiscarding(false);
					setTimeout(() => discardButton.current?.focus());
				}}
			>
				Keep
			</button>
			<button
				type="button"
				className="button danger"
				onClick={() => {
					setDiscarding(false);
					store.discardReview(worktree);
					onGone();
				}}
			>
				Discard
			</button>
		</div>
	);
}

function reviewBar(parts: ReviewSectionParts) {
	const { discardButton, setDiscarding } = parts;
	if (parts.discarding) return discardQuestion(parts);
	return (
		<div className="review-bar">
			<button ref={discardButton} type="button" className="text-button" onClick={() => setDiscarding(true)}>Discard</button>
			<button type="button" className="button quiet" onClick={() => void copyNotes(parts)}>Copy review</button>
		</div>
	);
}

/** The Review section's one line: its fold, with the count, and Send review…, which is "Send…" in a narrow panel. */
function ReviewHead({ store, worktree, count, open, bodyId, onFold, head }: { store: AppStore; worktree: string; count: number; open: boolean; bodyId: string; onFold: () => void; head: SectionHeadProps }) {
	return (
		<div className="review-head" {...head}>
			<h3 className="change-group-title">
				{/* Folded, the review is one line, so the commit box keeps its room (issue 757). */}
				<button type="button" className="review-fold" aria-expanded={open} aria-controls={bodyId} aria-keyshortcuts={WORKTREE_MENU_SHORTCUTS} onClick={onFold}>
					<svg aria-hidden="true" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
						<path d={open ? "M3 6l5 5 5-5" : "M6 3l5 5-5 5"} />
					</svg>
					{REVIEW_TITLE}
					{count > 0 && <span className="change-group-count" aria-hidden="true">{count}</span>}
					<span className="visually-hidden">{describeNoteCount(count)}</span>
				</button>
			</h3>
			{count > 0 && (
				<button type="button" className="button primary small review-send" aria-label="Send review…" onClick={() => store.openDialog({ kind: "send-review", worktree })}>
					<span className="review-send-long">Send review…</span>
					<span className="review-send-short" aria-hidden="true">Send…</span>
				</button>
			)}
		</div>
	);
}

/**
 * The review of a worktree, in the Review section at the foot of the side
 * panel's Changes view: every note it has, on any file and in either
 * comparison, each led by a reference to its lines, with Discard, Copy
 * review, and Send review below. Nothing is sent from here: Send review
 * opens the preview. Before the first note it says how to leave one.
 * `onGone` is told when the last note went, so the keyboard has somewhere
 * to go. `head` opens the menu that hides the section (issue 1110), which
 * keeps the notes.
 */
export function ReviewSection({ worktree, onGone, head }: { worktree: string; onGone: () => void; head: SectionHeadProps }) {
	const store = useStore();
	const state = useAppState();
	const notes = state.reviews[worktree] ?? [];
	const panel = useRef<HTMLElement>(null);
	const discardButton = useRef<HTMLButtonElement>(null);
	const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
	const [copyProblem, setCopyProblem] = useState<string | null>(null);
	const [discarding, setDiscarding] = useState(false);
	const [open, setOpen] = useState(true);
	const chosen = state.chosenNote?.worktree === worktree ? state.chosenNote.id : null;

	// A review that went some other way, such as sent, does not come back asking to be discarded.
	useEffect(() => {
		if (notes.length === 0) {
			setDiscarding(false);
			setCopyProblem(null);
		}
	}, [notes.length]);

	const parts: ReviewSectionParts = { store, worktree, notes, chosen, panel, discardButton, problem, setProblem, setCopyProblem, discarding, setDiscarding, onGone };
	const bodyId = `review-body-${worktree}`;
	return (
		<section ref={panel} className="review-panel" aria-label="Review">
			<ReviewHead store={store} worktree={worktree} count={notes.length} open={open} bodyId={bodyId} onFold={() => setOpen(value => !value)} head={head} />
			<div id={bodyId} className="review-body" hidden={!open}>
				{notes.length === 0 ? <p className="review-hint">{NO_NOTES_HINT}</p> : reviewItems(parts)}
				{copyProblem !== null && <p className="review-problem" role="alert">{copyProblem}</p>}
				{notes.length > 0 && reviewBar(parts)}
			</div>
			{/* Always there, so what choosing a reference found is heard; the note's box shows it too. */}
			<p className="visually-hidden" role="status">{problem?.text ?? ""}</p>
		</section>
	);
}

/**
 * The agents a review can go to, and the one picked. An agent that starts or
 * ends while the dialog is open changes what is picked at first: never a new
 * one beside one that runs now. So does the default agent, once the look for
 * the agents answers.
 */
function useReviewAgents(state: AppState, worktree: string) {
	const sessions = runningAgents(state.terminals, worktree);
	// The worktree's repository may name its default agent.
	const repository = state.repositories.find(candidate => candidate.worktrees.some(each => each.id === worktree))?.path;
	const pick = repository === undefined ? undefined : repositoryPick(state, repository);
	const newAgent = defaultAgent(state.preferences.agents, state.agentLocations, pick);
	const whyNoNew = whyNoDefaultAgent(state.preferences.agents, state.agentLocations, pick);
	const waiting = reviewWaiting(state.terminals, worktree);
	const [picked, setPicked] = useState<string | null>(() => firstReviewPick(state.terminals, worktree, newAgent));
	const running = `${sessions.map(session => session.id).join(" ")}\0${newAgent?.name ?? ""}`;
	const seenRunning = useRef(running);
	useEffect(() => {
		if (seenRunning.current === running) return;
		seenRunning.current = running;
		setPicked(firstReviewPick(state.terminals, worktree, newAgent));
	});
	return { sessions, newAgent, whyNoNew, waiting, picked, setPicked };
}

/** Shows the dialog as it appears, and gives the keyboard back to what had it once it goes. */
function useModalDialog(dialog: RefObject<HTMLDialogElement | null>, store: AppStore) {
	useEffect(() => {
		const element = dialog.current;
		const opener = document.activeElement;
		if (element && !element.open) element.showModal();
		return () => {
			element?.close();
			if (opener instanceof HTMLElement) returnFocusToOpener(opener, document);
		};
	}, []);

	// The new agent is the default one: look again for which agents are installed, as the New worktree dialog does.
	useEffect(() => {
		void store.locateAgents();
	}, [store]);
}

/**
 * The review as one message, once the noted lines were read again; null
 * until then, and when there are no notes. For decisions, the findings the
 * person decided to act on, as the Review tab has them now.
 */
function useReviewMessage(store: AppStore, worktree: string, source: ReviewSource, rebase: RebaseSend | undefined) {
	// Rebase conflicts' prompt is the Rebase dialog's files and note as they were: known at once, and never read again.
	const conflictsPrompt = source === "rebase" && rebase ? rebaseConflictsPrompt(rebase.conflicts, rebase.note) : null;
	const [message, setMessage] = useState<string | null>(conflictsPrompt);
	const [prepared, setPrepared] = useState(conflictsPrompt !== null);
	useEffect(() => {
		if (source === "rebase") return;
		let current = true;
		const prepared = source === "notes" ? store.prepareReview(worktree) : Promise.resolve(decisionsMessageFor(store.getState(), worktree));
		void prepared.then(text => {
			if (!current) return;
			setMessage(text);
			setPrepared(true);
		});
		return () => {
			current = false;
		};
	}, [store, worktree, source]);

	// A worktree whose notes are gone, such as one that left the list, has nothing to send.
	useEffect(() => {
		if (prepared && message === null) store.closeDialog();
	}, [prepared, message, store]);
	return { message, prepared };
}

/** What a Send review dialog sends: the worktree's notes, the decisions on its branch's review (issue 662), or a paused rebase's conflicts (issue 779). */
export type ReviewSource = "notes" | "decisions" | "rebase";

/** The Rebase dialog's conflicts and note, which the rebase source sends after Timber's backup. */
type RebaseSend = Extract<DialogRequest, { kind: "send-rebase-conflicts" }>;

/** The words of the dialog that differ by what it sends. */
function sendWords(source: ReviewSource) {
	if (source === "rebase") {
		const text = CONFLICTS_SEND_TEXT;
		return { title: text.title, preview: text.preview, waits: text.waits, paste: text.paste, newAgent: text.newAgent, problem: text.problem, noAgent: text.noAgent };
	}
	return {
		title: source === "notes" ? "Send review" : "Send decisions", preview: "The review, exactly as it will be pasted", waits: REVIEW_WAITS_WARNING,
		paste: REVIEW_PASTE_NOTE, newAgent: NEW_REVIEW_AGENT_NOTE, problem: "The review was not pasted", noAgent: undefined,
	};
}

/** What the Send review dialog's parts are drawn from. */
interface SendReviewParts {
	store: AppStore;
	worktree: string;
	source: ReviewSource;
	agents: ReturnType<typeof useReviewAgents>;
	look: ReviewSendLook;
	message: string | null;
	sending: boolean;
	setSending: (sending: boolean) => void;
	setProblem: (problem: string | null) => void;
	/** For rebase conflicts: what is sent, the backup made so far, and Timber's failure when it was not made. */
	rebase?: RebaseSend;
	backup?: ConflictsBackup;
}

/** Pastes the review into the agent picked, or starts the new one with it; what went wrong, or null. */
async function deliverReview(parts: SendReviewParts, message: string): Promise<string | null> {
	if (parts.backup) return deliverConflicts(parts, parts.backup, message);
	const { chosen } = parts.look;
	if (chosen === null) return startAgentWith(parts, message);
	const result = await pasteInto(parts, chosen.id, message);
	return result.outcome !== "pasted" ? result.message : null;
}

/** Back the worktree up, then paste the conflicts into the agent picked or start the new one with them. A retry reuses a backup made already. */
async function deliverConflicts(parts: SendReviewParts, backup: ConflictsBackup, message: string): Promise<string | null> {
	backup.setFailure(null);
	const sent = await parts.store.sendRebaseConflicts({
		worktree: parts.worktree, session: chosenSession(parts.look), message, backup: backup.made,
		size: estimateTerminalSize(document.getElementById("workspace-panel")),
	});
	backup.set(sent.backup);
	backup.setFailure(sent.failure);
	return sent.problem;
}

/** The running agent picked, or null for the new one. */
const chosenSession = (look: ReviewSendLook): string | null => look.chosen === null ? null : look.chosen.id;

/** Start the new agent with the message: the notes' or the decisions'. */
function startAgentWith({ store, worktree, source }: SendReviewParts, message: string): Promise<string | null> {
	const size = estimateTerminalSize(document.getElementById("workspace-panel"));
	return source === "notes" ? store.startReviewAgent(worktree, message, size) : store.startDecisionsAgent(worktree, message, size);
}

/** Paste the message into the agent picked: the notes' or the decisions'. */
function pasteInto({ store, worktree, source }: SendReviewParts, session: string, message: string): Promise<PasteResult> {
	return source === "notes" ? store.sendReview(worktree, session, message) : store.sendDecisions(worktree, session, message);
}

const readyToSend = (parts: SendReviewParts) => parts.look.sendable && !parts.sending && conflictsBlocked(parts) === null;

async function send(parts: SendReviewParts) {
	const { message } = parts;
	if (message === null || !readyToSend(parts)) return;
	parts.setSending(true);
	parts.setProblem(null);
	const why = await deliverReview(parts, message);
	parts.setSending(false);
	if (why !== null) parts.setProblem(why);
}

function newAgentChoice({ agents, source }: SendReviewParts, newAgent: AgentSetting) {
	const { picked, setPicked, waiting } = agents;
	return (
		<label className="review-agent">
			<input type="radio" name="review-agent" checked={picked === NEW_AGENT} disabled={waiting !== null} onChange={() => setPicked(NEW_AGENT)} />
			<span className="review-agent-name">{describeNewReviewAgent(newAgent.name)}</span>
			<span className="review-agent-state">
				{waiting !== null ? reviewAlreadyWaiting(waiting.name) : <>{sendWords(source).newAgent} <code>{describeAgentCommand(newAgent) ?? newAgent.command}</code></>}
			</span>
		</label>
	);
}

function reviewAgentField(parts: SendReviewParts) {
	const { agents, look, sending } = parts;
	if (!look.canSend) return <p className="dialog-note">{noReviewAgent(agents.whyNoNew, sendWords(parts.source).noAgent)}</p>;
	return (
		<AgentChoices sessions={agents.sessions} picked={agents.picked} onPick={agents.setPicked} name="review-agent" legend="Paste into" disabled={sending}>
			{agents.newAgent !== null && newAgentChoice(parts, agents.newAgent)}
		</AgentChoices>
	);
}

function reviewFields(parts: SendReviewParts) {
	const { agents, look, message, source } = parts;
	const { whyNoNew } = agents;
	const words = sendWords(source);
	return (
		<div className="dialog-fields">
			{reviewAgentField(parts)}
			{look.canSend && agents.newAgent === null && typeof whyNoNew === "object" && <p className="dialog-note">{noNewReviewChoice(whyNoNew)}</p>}
			{look.chosen !== null && waitsOnPerson(look.chosen) && <p className="review-warning" role="alert">{words.waits}</p>}
			{message === null ? (
				<p className="dialog-note" role="status">Checking the noted lines</p>
			) : (
				<pre className="review-preview" tabIndex={0} aria-label={words.preview}>{message}</pre>
			)}
			{look.tooLong && <p className="review-warning" role="alert">{tooLongWarning(source, message!.length)}</p>}
			{conflictsParts(parts)}
			{look.canSend && <p className="dialog-note">{words.paste}</p>}
		</div>
	);
}

/** A message longer than one paste takes: a review can be sent in parts or copied, a conflicts prompt has its note shortened. */
function tooLongWarning(source: ReviewSource, length: number): string {
	return source === "rebase" ? conflictsTooLong(length) : reviewTooLong(length);
}

/** Why the conflicts' prompt cannot be pasted at all, such as a control character in the note, or null. Length is `tooLong`'s. */
function conflictsBlocked({ source, message, look }: Pick<SendReviewParts, "source" | "message" | "look">): string | null {
	if (source !== "rebase" || message === null || look.tooLong) return null;
	const problem = pasteProblem(message);
	return problem === null ? null : conflictsPromptProblem(problem);
}

/** For rebase conflicts: why the prompt cannot go, the backup command shown before it runs, and the backup once made. */
function conflictsParts(parts: SendReviewParts) {
	const { rebase, backup } = parts;
	if (parts.source !== "rebase" || !rebase) return null;
	const blocked = conflictsBlocked(parts);
	return (
		<>
			{blocked !== null && <p className="review-warning" role="alert">{blocked}</p>}
			<p className="dialog-command-label">{CONFLICTS_SEND_TEXT.backupFirst}</p>
			<pre className="dialog-command" aria-label="Command">{describeTimberCommand(backupPausedRebaseArguments(rebase.path, RESULT_FILE_PLACEHOLDER))}</pre>
			{backup?.made != null && <p className="dialog-note" role="status">{describeBackupMade(backup.made)}</p>}
		</>
	);
}

function sendingLabel(source: ReviewSource, look: ReviewSendLook): string {
	if (source === "rebase") return CONFLICTS_SEND_TEXT.sending;
	return look.startsNew ? "Starting" : "Pasting";
}

function reviewButtons(parts: SendReviewParts) {
	const { store, look, message, sending, setProblem, source } = parts;
	const copy = (text: string) => source === "notes" ? store.copyReview(text) : store.copyDecisions(text);
	return (
		<div className="dialog-buttons">
			<button type="button" className="button quiet" disabled={sending} onClick={() => store.closeDialog()}>Cancel</button>
			{/* Rebase conflicts go only after Timber's backup, so they are not copied around it. */}
			{source !== "rebase" && (
				<button type="button" className={look.canSend ? "button quiet" : "button primary"} disabled={message === null || sending} onClick={() => {
					if (message !== null) void copy(message).then(copied => copied || setProblem(REVIEW_NOT_COPIED));
				}}>
					Copy review
				</button>
			)}
			{look.canSend && (
				<button type="button" className="button primary" disabled={!readyToSend(parts)} onClick={() => void send(parts)}>
					{sending ? sendingLabel(source, look) : "Send"}
				</button>
			)}
		</div>
	);
}

/**
 * The preview of a review before it goes anywhere: the agent to paste it
 * into, and the message exactly as it will be pasted. The choices are the
 * worktree's running agents and a new one, the default agent (the one the
 * repository names, or the first saved agent found), with the command that starts it. What is picked at first is as for a prompt chop
 * (`promptTarget`): the new agent when none runs, the only one when it does
 * not wait on the person, and otherwise nothing, so the person picks.
 * Nothing is sent or started until Send. With no agent running and none
 * saved, Copy review is the only way out; it is there in every case.
 */
/** For rebase conflicts: the backup made so far, which a second Send uses, and Timber's failure when it was not made. */
interface ConflictsBackup {
	made: string | null;
	set: (backup: string | null) => void;
	failure: TimberFailure | null;
	setFailure: (failure: TimberFailure | null) => void;
}

function useConflictsBackup(): ConflictsBackup {
	const [made, set] = useState<string | null>(null);
	const [failure, setFailure] = useState<TimberFailure | null>(null);
	return { made, set, failure, setFailure };
}

/** Why the last Send did not go, and for rebase conflicts what Timber printed when the backup was not made. */
function sendProblem(title: string, problem: string | null, failure: TimberFailure | null) {
	if (problem === null && failure === null) return null;
	return (
		<div className="dialog-status">
			{problem !== null && (
				<div className="sidebar-error" role="alert">
					<p className="sidebar-error-title">{title}</p>
					<p className="sidebar-error-text">{problem}</p>
				</div>
			)}
			{failure !== null && <TimberFailureDetails title="What Timber said" failure={failure} />}
		</div>
	);
}

export function SendReviewDialog({ worktree, source = "notes", rebase }: { worktree: string; source?: ReviewSource; rebase?: RebaseSend }) {
	const store = useStore();
	const state = useAppState();
	const dialog = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	const agents = useReviewAgents(state, worktree);
	const [sending, setSending] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	useModalDialog(dialog, store);
	const { message, prepared } = useReviewMessage(store, worktree, source, rebase);
	const backup = useConflictsBackup();
	const look = reviewSendLook({ ...agents, message });
	const parts: SendReviewParts = { store, worktree, source, agents, look, message, sending, setSending, setProblem, ...(rebase ? { rebase, backup } : {}) };
	const words = sendWords(source);

	const dismiss = useDialogDismiss(() => {
		if (!sending) store.closeDialog();
	}, { kind: "send-review", dialog });
	return (
		<dialog
			ref={dialog}
			className="dialog fit review-dialog"
			aria-labelledby={titleId}
			{...dismiss}
		>
			<div className="dialog-form" aria-busy={sending || !prepared}>
				<header className="dialog-head">
					<h2 id={titleId} className="dialog-title">{words.title}</h2>
				</header>
				<div className="dialog-body">{reviewFields(parts)}</div>
				{sendProblem(words.problem, problem, parts.backup?.failure ?? null)}
				<footer className="dialog-foot">
					{reviewButtons(parts)}
				</footer>
			</div>
		</dialog>
	);
}
