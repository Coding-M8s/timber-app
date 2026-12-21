import { useEffect, useId, useRef } from "react";
import { backupPausedRebaseArguments } from "../../shared/backups";
import { RESOLVE_NOTE_LIMIT } from "../../shared/timber-rebase";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../../shared/timber-result";
import {
	CONFLICTS_OUTPUT_TITLE, CONFLICTS_SEND_TEXT, HANDOFF_SETTINGS_LINK, type RebaseConflicts, RESOLVE_BLOCKED, RESOLVE_BY_AGENT_STEPS, RESOLVE_BY_AGENT_TITLE, RESOLVE_NOTE_HINT, RESOLVE_NOTE_LABEL,
	RESOLVE_WITH_AGENT_TITLE, RESOLVE_WITH_AI, RESOLVE_YOURSELF_TITLE, type ResolveChoice, SEND_NOTE_HINT, SEND_TO_AGENT_STEPS, SEND_TO_AGENT_TITLE, SEND_TO_AGENT_WHY, type SendReason,
	describeConflictCount, describeConflictsLead, describeConflictsTitle, rebaseResolveCommandFor, resolveNoteBlocked,
} from "../rebase-format";
import { TimberRunOutput } from "./TimberFailureDetails";
import { useDialogDismiss } from "./dialog-dismiss";

/** Until the dialog has read Timber's settings, the button names no agent and is off. */
export const NO_RESOLVE: ResolveChoice = { label: RESOLVE_WITH_AI, blocked: RESOLVE_BLOCKED.reading, send: null, handoff: null, mismatch: null };

interface RebaseConflictsViewProps {
	label: string;
	/** The worktree's registered path, which the command names. */
	path: string;
	conflicts: RebaseConflicts;
	/** The repository's remote names, for naming the base (`Repository.remotes`). */
	remotes?: readonly string[] | undefined;
	onOpenTerminal: (() => void) | undefined;
	resolve: ResolveChoice;
	note: string;
	onNote: ((note: string) => void) | undefined;
	/** Starts Timber's resolve, or in send mode opens the Send dialog. */
	onResolve: (() => void) | undefined;
	onSettings: ((reason: SendReason) => void) | undefined;
	/** Opens Settings, Agents at the handoff, from the note that it does not match the coding assistant. */
	onHandoffSettings: (() => void) | undefined;
	onClose: () => void;
}

/**
 * What the conflicts view shows about the agent button: the command it runs
 * first, the note's hint and limit, and its tooltip. In send mode (issue
 * 779) that is Timber's backup command, and the note goes into the prompt as
 * typed; only the whole prompt's paste limit applies, in the Send dialog.
 */
function resolveParts(resolve: ResolveChoice, path: string, note: string) {
	if (resolve.send !== null) {
		return {
			command: describeTimberCommand(backupPausedRebaseArguments(path, RESULT_FILE_PLACEHOLDER)),
			commandLabel: CONFLICTS_SEND_TEXT.backupFirst, steps: SEND_TO_AGENT_STEPS,
			hint: SEND_NOTE_HINT, limit: undefined, blocked: null, title: SEND_TO_AGENT_TITLE,
		};
	}
	return {
		command: rebaseResolveCommandFor(path, note), commandLabel: "Timber command", steps: RESOLVE_BY_AGENT_STEPS,
		hint: RESOLVE_NOTE_HINT, limit: RESOLVE_NOTE_LIMIT, blocked: resolve.blocked ?? resolveNoteBlocked(note), title: RESOLVE_WITH_AGENT_TITLE,
	};
}

/** Under Send to agent: why Timber's own resolve is not offered, and a link to where its need is set. */
function sendWhy(reason: SendReason | null, onSettings: ((reason: SendReason) => void) | undefined) {
	if (reason === null) return null;
	const why = SEND_TO_AGENT_WHY[reason];
	return (
		<p className="dialog-note">
			{why.text} <button type="button" className="text-button" onClick={() => onSettings?.(reason)}>{why.link}</button>
		</p>
	);
}

/**
 * What the dialog shows once Git paused the rebase on conflicts: every
 * conflicted path, then the two ways on, each with its own button. One opens
 * a terminal in the worktree. The other opens a terminal running
 * `timber rebase --resolve` there, with the command above its button and an
 * optional note for the agent, or sends the files to an agent the app picks.
 * What Timber printed is closed at the end. The rebase is left exactly as Git
 * left it. The keyboard starts on the title, so an Enter meant for the form
 * before it starts nothing.
 */
export function RebaseConflictsView({ label, path, conflicts, remotes, onOpenTerminal, resolve, note, onNote, onResolve, onSettings, onHandoffSettings, onClose }: RebaseConflictsViewProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	const title = useRef<HTMLHeadingElement>(null);
	const titleId = useId();
	useEffect(() => {
		const element = dialog.current;
		if (element && !element.open) element.showModal();
		title.current?.focus();
		return () => element?.close();
	}, []);
	const dismiss = useDialogDismiss(onClose, { kind: "rebase-conflicts", dialog });
	const { failure } = conflicts;
	return (
		<dialog ref={dialog} className="dialog" aria-labelledby={titleId} {...dismiss}>
			<div className="dialog-form">
				<header className="dialog-head">
					<h2 ref={title} id={titleId} className="dialog-title rebase-conflicts-title" tabIndex={-1}>{describeConflictsTitle(label)}</h2>
				</header>
				<p className="dialog-note">{describeConflictsLead(conflicts.base, remotes)}</p>
				<div className="field">
					<p className="field-label rebase-conflicts-count">{describeConflictCount(conflicts.conflicts.length)}</p>
					<ul className="rebase-conflicts" aria-label="Conflicted files" tabIndex={0}>
						{conflicts.conflicts.map(file => <li key={file}>{file}</li>)}
					</ul>
				</div>
				<section className="rebase-way" aria-label={RESOLVE_YOURSELF_TITLE}>
					<h3 className="rebase-way-title">{RESOLVE_YOURSELF_TITLE}</h3>
					<p className="dialog-note rebase-advice">
						Fix and stage the files, then run <code>git rebase --continue</code>. To go back to before the rebase, run <code>git rebase --abort</code>.
					</p>
					<button type="button" className="button primary" onClick={onOpenTerminal}>Open a terminal here</button>
				</section>
				<AgentWay path={path} resolve={resolve} note={note} onNote={onNote} onResolve={onResolve} onSettings={onSettings} onHandoffSettings={onHandoffSettings} />
				<details className="failure-details">
					<summary>{CONFLICTS_OUTPUT_TITLE}</summary>
					<p className="failure-diagnostic">{failure.diagnostic}</p>
					<TimberRunOutput command={failure.command} output={failure.output} />
				</details>
				<footer className="dialog-foot">
					<div className="dialog-buttons">
						<button type="button" className="button quiet" onClick={onClose}>Close</button>
					</div>
				</footer>
			</div>
		</dialog>
	);
}

/** Under the button: how Timber hands the conflicts over, and, when that does not match the coding assistant, why, with a link to the handoff (issue 1004). */
function handoffParts(resolve: ResolveChoice, onHandoffSettings: (() => void) | undefined) {
	if (resolve.handoff === null) return null;
	return (
		<>
			<p className="dialog-note">{resolve.handoff}</p>
			{resolve.mismatch !== null && (
				<p className="dialog-note" role="note">
					{resolve.mismatch} <button type="button" className="text-button" onClick={() => onHandoffSettings?.()}>{HANDOFF_SETTINGS_LINK}</button>
				</p>
			)}
		</>
	);
}

/**
 * The way on with an agent. Its button stays focusable while off, with why as
 * its tooltip and, unless it is only a moment's wait, in the open under it.
 */
function AgentWay({ path, resolve, note, onNote, onResolve, onSettings, onHandoffSettings }: Pick<RebaseConflictsViewProps, "path" | "resolve" | "note" | "onNote" | "onResolve" | "onSettings" | "onHandoffSettings">) {
	const noteId = useId();
	const { command, commandLabel, steps, hint, limit, blocked, title } = resolveParts(resolve, path, note);
	return (
		<section className="rebase-way" aria-label={RESOLVE_BY_AGENT_TITLE}>
			<h3 className="rebase-way-title">{RESOLVE_BY_AGENT_TITLE}</h3>
			<p className="dialog-note">{steps}</p>
			{sendWhy(resolve.send, onSettings)}
			<div className="field">
				<label className="field-label" htmlFor={noteId}>{RESOLVE_NOTE_LABEL}</label>
				<textarea
					id={noteId}
					className="field-input rebase-note"
					rows={2}
					maxLength={limit}
					placeholder={hint}
					value={note}
					onChange={event => onNote?.(event.target.value)}
				/>
			</div>
			<div className="rebase-way-command">
				<p className="dialog-command-label">{commandLabel}</p>
				<pre className="dialog-command" aria-label="Command">{command}</pre>
			</div>
			<button
				type="button"
				className="button"
				aria-disabled={blocked !== null}
				title={blocked ?? title}
				onClick={() => blocked === null && onResolve?.()}
			>
				{resolve.label}
			</button>
			{blocked !== null && blocked !== RESOLVE_BLOCKED.reading && <p className="dialog-note" role="note">{blocked}</p>}
			{handoffParts(resolve, onHandoffSettings)}
		</section>
	);
}
