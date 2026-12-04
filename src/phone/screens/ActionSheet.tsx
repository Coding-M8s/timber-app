import type { ReactNode } from "react";
import type { ActionOutcome } from "../action-plan";
import { toneClass } from "../commit-plan";

export interface ActionSheetProps {
	/** Which sheet it is, for the page's own markers. */
	name: string;
	title: string;
	/** Sentences above the command, such as what the action does to the branch. */
	notes: readonly string[];
	/** The sheet's own fields, above the command. */
	fields?: ReactNode;
	/** The command as the desktop shows it. */
	command: string;
	/** Why Run is off, or null. */
	blocker: string | null;
	/** How the last Run ended. It stays here so the person reads it. */
	outcome: ActionOutcome | null;
	running: boolean;
	onRun: () => void;
	onCancel: () => void;
	/** Open a shell in the worktree, offered when the outcome asks for it. */
	onShell?: (() => void) | undefined;
}

/** A bottom sheet over the Actions tab: what the action would run on the desktop, and Run. One for Rebase, Run setup, and Open pull request. */
export function ActionSheet({ name, title, notes, fields, command, blocker, outcome, running, onRun, onCancel, onShell }: ActionSheetProps) {
	const finished = outcome?.tone === "done";
	return (
		<div className="sheet-backdrop" data-sheet={name}>
			<div className="sheet" role="dialog" aria-label={title}>
				<h2 className="sheet-title">{title}</h2>
				{notes.map((note, index) => <p key={index} className="sheet-note">{note}</p>)}
				{fields}
				<div className="commit-label">Runs on the desktop</div>
				<pre className="commands" data-commands="sheet">{command}</pre>
				{blocker !== null && <p className="commit-blocker" data-blocker="sheet">{blocker}</p>}
				{outcome !== null && <ActionOutcomeView outcome={outcome} onShell={onShell} />}
				{!finished && <button type="button" className="button-main" data-action="run" disabled={running || blocker !== null} onClick={onRun}>{running ? "Running…" : "Run"}</button>}
				<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onCancel}>{finished ? "Close" : "Cancel"}</button>
			</div>
		</div>
	);
}

/** How an action ended: a heading, Timber's words, the conflicted files, a pull request's link, and a button for a shell. */
export function ActionOutcomeView({ outcome, onShell }: { outcome: ActionOutcome; onShell?: (() => void) | undefined }) {
	return (
		<div className="sheet-outcome" data-outcome={outcome.tone} role={outcome.tone === "done" ? "status" : "alert"}>
			{outcome.title !== null && <h3 className="sheet-outcome-title" data-outcome-title="true">{outcome.title}</h3>}
			{outcome.text !== "" && <p className={toneClass(outcome.tone)}>{outcome.text}</p>}
			{outcome.files.length > 0 && <ul className="conflict-files" data-conflicts="true">{outcome.files.map(file => <li key={file}>{file}</li>)}</ul>}
			{outcome.link !== null && <a className="sheet-link" data-link="pull-request" href={outcome.link.href} target="_blank" rel="noopener noreferrer">{outcome.link.label}</a>}
			{outcome.shell && onShell !== undefined && <button type="button" className="sync-button" data-action="open-shell" onClick={onShell}>Open a shell</button>}
		</div>
	);
}
