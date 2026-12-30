import { useEffect, useId, useRef } from "react";
import {
	type AgentWayAction, CONFLICTS_OUTPUT_TITLE, HANDOFF_SETTINGS_LINK, type RebaseConflicts, RESOLVE_BLOCKED, RESOLVE_BY_AGENT_TITLE, RESOLVE_NOTE_LABEL, RESOLVE_YOURSELF_TITLE,
	type ResolveChoice, type ResolveOffer, SEND_TO_AGENT_WHY, type SendReason, agentWay, describeConflictCount, describeConflictsLead, describeConflictsTitle, resolveChoice,
} from "../rebase-format";
import { TimberRunOutput } from "./TimberFailureDetails";
import { useDialogDismiss } from "./dialog-dismiss";

/** Until the dialog has read Timber's settings, Resolve names no agent, and both buttons are off. */
export const NO_RESOLVE: ResolveChoice = resolveChoice(true, null);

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
	/** Starts Timber's resolve. */
	onResolve: (() => void) | undefined;
	/** Opens the Send dialog. */
	onSend: (() => void) | undefined;
	onSettings: ((reason: SendReason) => void) | undefined;
	/** Opens Settings, Agents at the handoff, from the note that it does not match the coding assistant. */
	onHandoffSettings: (() => void) | undefined;
	onClose: () => void;
}

/** Over Send to agent when it is the only button: why Timber's own resolve is not offered, and a link to where its need is set. */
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
 * a terminal in the worktree. The other has an optional note for the agent
 * and up to two buttons, with the command each runs above them: a terminal
 * running `timber rebase --resolve` there, when Timber can, and always
 * sending the files to an agent the person picks (issue 1181).
 * What Timber printed is closed at the end. The rebase is left exactly as Git
 * left it. The keyboard starts on the title, so an Enter meant for the form
 * before it starts nothing.
 */
export function RebaseConflictsView({ label, path, conflicts, remotes, onOpenTerminal, resolve, note, onNote, onResolve, onSend, onSettings, onHandoffSettings, onClose }: RebaseConflictsViewProps) {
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
		<dialog ref={dialog} className="dialog fit rebase-conflicts-dialog" aria-labelledby={titleId} {...dismiss}>
			<div className="dialog-form">
				<header className="dialog-head">
					<h2 ref={title} id={titleId} className="dialog-title rebase-conflicts-title" tabIndex={-1}>{describeConflictsTitle(label)}</h2>
				</header>
				<div className="dialog-body">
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
					<AgentWay path={path} resolve={resolve} note={note} onNote={onNote} onResolve={onResolve} onSend={onSend} onSettings={onSettings} onHandoffSettings={onHandoffSettings} />
					<details className="failure-details">
						<summary>{CONFLICTS_OUTPUT_TITLE}</summary>
						<p className="failure-diagnostic">{failure.diagnostic}</p>
						<TimberRunOutput command={failure.command} output={failure.output} />
					</details>
				</div>
				<footer className="dialog-foot">
					<div className="dialog-buttons">
						<button type="button" className="button quiet" onClick={onClose}>Close</button>
					</div>
				</footer>
			</div>
		</dialog>
	);
}

/** Under the buttons: how Timber hands the conflicts over, and, when that does not match the coding assistant, why, with a link to the handoff (issue 1004). */
function handoffParts(resolve: ResolveOffer, onHandoffSettings: (() => void) | undefined) {
	if (resolve.kind !== "offered") return null;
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

/** One button for an agent. It stays focusable while off, with why as its tooltip. */
function AgentButton({ action: { label, title, blocked }, onClick }: { action: AgentWayAction; onClick: (() => void) | undefined }) {
	return (
		<button type="button" className="button" aria-disabled={blocked !== null} title={blocked ?? title} onClick={() => blocked === null && onClick?.()}>
			{label}
		</button>
	);
}

/** The way on with an agent. Why a button is off is also in the open under them, unless it is only a moment's wait. */
function AgentWay({ path, resolve, note, onNote, onResolve, onSend, onSettings, onHandoffSettings }: Pick<RebaseConflictsViewProps, "path" | "resolve" | "note" | "onNote" | "onResolve" | "onSend" | "onSettings" | "onHandoffSettings">) {
	const noteId = useId();
	const { steps, why, hint, actions } = agentWay(resolve, path, note);
	const run = { resolve: onResolve, send: onSend };
	const reasons = actions.map(action => action.blocked).filter(blocked => blocked !== null && blocked !== RESOLVE_BLOCKED.reading);
	return (
		<section className="rebase-way" aria-label={RESOLVE_BY_AGENT_TITLE}>
			<h3 className="rebase-way-title">{RESOLVE_BY_AGENT_TITLE}</h3>
			<p className="dialog-note">{steps}</p>
			{sendWhy(why, onSettings)}
			<div className="field">
				<label className="field-label" htmlFor={noteId}>{RESOLVE_NOTE_LABEL}</label>
				<textarea
					id={noteId}
					className="field-input rebase-note"
					rows={2}
					placeholder={hint}
					value={note}
					onChange={event => onNote?.(event.target.value)}
				/>
			</div>
			{actions.map(action => (
				<div key={action.kind} className="rebase-way-command">
					<p className="dialog-command-label">{action.commandLabel}</p>
					<pre className="dialog-command" aria-label="Command">{action.command}</pre>
				</div>
			))}
			<div className="rebase-way-buttons">
				{actions.map(action => <AgentButton key={action.kind} action={action} onClick={run[action.kind]} />)}
			</div>
			{reasons.map(reason => <p key={reason} className="dialog-note" role="note">{reason}</p>)}
			{handoffParts(resolve.resolve, onHandoffSettings)}
		</section>
	);
}
