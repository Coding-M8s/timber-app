import { type ReactNode, useState } from "react";
import type { ActionOutcome } from "../action-plan";
import { toneClass } from "../commit-plan";
import { runTooSoon } from "../run-guard";

/** Whether a shell is being opened from a sheet, and why none opened. */
export interface ShellState {
	opening: boolean;
	problem: string | null;
}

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
	/** What the command is called, when it is not "Runs on the desktop". */
	commandLabel?: string | undefined;
	/** Run's words, when they are not Run and Running…. */
	runLabel?: { idle: string; running: string } | undefined;
	/** Why Run is off, or null. */
	blocker: string | null;
	/** How the last Run ended. It stays here so the person reads it. */
	outcome: ActionOutcome | null;
	running: boolean;
	onRun: () => void;
	onCancel: () => void;
	/** Open a shell in the worktree, offered when the outcome asks for it. */
	onShell?: (() => void) | undefined;
	/** The shell's state: its button waits for a shell being opened, and a shell that did not open says why. */
	shell?: ShellState | undefined;
}

const RUN_LABEL = { idle: "Run", running: "Running…" };

/** A bottom sheet over the Worktree and Terminal screens: what the action would run on the desktop, and Run. One for Rebase, Run setup, Open pull request, and a chop. */
export function ActionSheet({ name, title, notes, fields, command, commandLabel = "Runs on the desktop", runLabel = RUN_LABEL, blocker, outcome, running, onRun, onCancel, onShell, shell }: ActionSheetProps) {
	const finished = outcome?.tone === "done";
	// When the sheet first drew, so a Run pressed by a tap meant for the row under it does nothing.
	const [drawnAt] = useState(() => performance.now());
	const run = () => {
		if (!runTooSoon(drawnAt, performance.now())) onRun();
	};
	return (
		<div className="sheet-backdrop" data-sheet={name}>
			<div className="sheet" role="dialog" aria-label={title}>
				<h2 className="sheet-title">{title}</h2>
				{notes.map((note, index) => <p key={index} className="sheet-note">{note}</p>)}
				{fields}
				<div className="commit-label">{commandLabel}</div>
				<pre className="commands" data-commands="sheet">{command}</pre>
				{blocker !== null && <p className="commit-blocker" data-blocker="sheet">{blocker}</p>}
				{outcome !== null && <ActionOutcomeView outcome={outcome} onShell={onShell} shell={shell} />}
				{!finished && <RunButton label={runLabel} running={running} off={blocker !== null} onRun={run} />}
				<button type="button" className="button-second" data-action="cancel" disabled={running} onClick={onCancel}>{finished ? "Close" : "Cancel"}</button>
			</div>
		</div>
	);
}

function RunButton({ label, running, off, onRun }: { label: { idle: string; running: string }; running: boolean; off: boolean; onRun: () => void }) {
	return <button type="button" className="button-main" data-action="run" disabled={running || off} onClick={onRun}>{running ? label.running : label.idle}</button>;
}

/** How an action ended: a heading, Timber's words, the conflicted files, a pull request's link, and a button for a shell. */
export function ActionOutcomeView({ outcome, onShell, shell }: { outcome: ActionOutcome; onShell?: (() => void) | undefined; shell?: ShellState | undefined }) {
	return (
		<div className="sheet-outcome" data-outcome={outcome.tone} role={outcome.tone === "done" ? "status" : "alert"}>
			{outcome.title !== null && <h3 className="sheet-outcome-title" data-outcome-title="true">{outcome.title}</h3>}
			{outcome.text !== "" && <p className={toneClass(outcome.tone)}>{outcome.text}</p>}
			{outcome.files.length > 0 && <ul className="conflict-files" data-conflicts="true">{outcome.files.map(file => <li key={file}>{file}</li>)}</ul>}
			{outcome.link !== null && <a className="sheet-link" data-link="pull-request" href={outcome.link.href} target="_blank" rel="noopener noreferrer">{outcome.link.label}</a>}
			{outcome.shell && onShell !== undefined && <button type="button" className="sync-button" data-action="open-shell" disabled={shell?.opening === true} onClick={onShell}>Open a shell</button>}
			{shell !== undefined && shell.problem !== null && <p className="repository-problem" role="alert" data-problem="rebase">{shell.problem}</p>}
		</div>
	);
}
