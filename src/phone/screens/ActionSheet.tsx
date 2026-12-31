import { type ReactNode, useState } from "react";
import { type ActionOutcome, isOver, leftToShell } from "../action-plan";
import { toneClass } from "../commit-plan";
import { runTooSoon } from "../run-guard";
import type { RunStep } from "../../mainview/workflow-start-format";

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
	/** The command as the desktop shows it, or each step of an action that runs more than one. Null while there is none to show. */
	command: string | readonly RunStep[] | null;
	/** What the command is called, when it is not "Runs on the desktop". */
	commandLabel?: string | undefined;
	/** Why Run is off, or null. */
	blocker: string | null;
	/** How the last Run ended. It stays here so the person reads it. */
	outcome: ActionOutcome | null;
	running: boolean;
	/** The button's word, when it is not Run. */
	runLabel?: string | undefined;
	/** The button's word while it runs, when it is not Running…. */
	runningLabel?: string | undefined;
	/** Whether the button is in the error color, for what throws work away. */
	danger?: boolean | undefined;
	onRun: () => void;
	onCancel: () => void;
	/** Open a shell in the worktree, offered when the outcome asks for it. */
	onShell?: (() => void) | undefined;
	/** Open the Changes tab, offered when the outcome asks for it. */
	onChanges?: (() => void) | undefined;
	/** The shell's state: its button waits for a shell being opened, and a shell that did not open says why. */
	shell?: ShellState | undefined;
}

/** A bottom sheet over the Worktree and Terminal screens: what the action would run on the desktop, and Run. One for Rebase, Run setup, Open pull request, a chop, and a workflow. */
export function ActionSheet({ name, title, notes, fields, command, commandLabel = "Runs on the desktop", blocker, outcome, running, runLabel, runningLabel, danger, onRun, onCancel, ...ways }: ActionSheetProps) {
	const left = leftToShell(outcome);
	// When the sheet first drew, so a Run pressed by a tap meant for the row under it does nothing.
	const [drawnAt] = useState(() => performance.now());
	const run = () => {
		if (!runTooSoon(drawnAt, performance.now())) onRun();
	};
	return (
		<div className="sheet-backdrop" data-sheet={name}>
			<div className="sheet" role="dialog" aria-label={title}>
				<h2 className="sheet-title">{title}</h2>
				{!left && <WhatRuns notes={notes} fields={fields} command={command} commandLabel={commandLabel} blocker={blocker} />}
				{outcome !== null && <ActionOutcomeView outcome={outcome} {...ways} />}
				<SheetButtons finished={isOver(outcome)} label={runLabel} runningLabel={runningLabel} danger={danger} running={running} blocked={blocker !== null} onRun={run} onCancel={onCancel} />
			</div>
		</div>
	);
}

interface RunButtonProps {
	label: string | undefined;
	runningLabel: string | undefined;
	danger: boolean | undefined;
	running: boolean;
	blocked: boolean;
	onRun: () => void;
}

/** Run, until the action is done, and Cancel, which is Close then. */
function SheetButtons({ finished, onCancel, ...button }: RunButtonProps & { finished: boolean; onCancel: () => void }) {
	return (
		<>
			{!finished && <RunButton {...button} />}
			<button type="button" className="button-second" data-action="cancel" disabled={button.running} onClick={onCancel}>{finished ? "Close" : "Cancel"}</button>
		</>
	);
}

function RunButton({ label = "Run", runningLabel = "Running…", danger = false, running, blocked, onRun }: RunButtonProps) {
	return <button type="button" className={danger ? "button-main danger" : "button-main"} data-action="run" disabled={running || blocked} onClick={onRun}>{running ? runningLabel : label}</button>;
}

/** What Run would do: the notes, the fields, the command, and why Run is off. */
function WhatRuns({ notes, fields, command, commandLabel, blocker }: Pick<ActionSheetProps, "notes" | "fields" | "command" | "blocker"> & { commandLabel: string }) {
	return (
		<>
			{notes.map((note, index) => <p key={index} className="sheet-note">{note}</p>)}
			{fields}
			{command !== null && (
				<>
					<div className="commit-label">{commandLabel}</div>
					<SheetCommand command={command} />
				</>
			)}
			{blocker !== null && <p className="commit-blocker" data-blocker="sheet">{blocker}</p>}
		</>
	);
}

/** The command, or each step of more than one. */
function SheetCommand({ command }: { command: string | readonly RunStep[] }) {
	return typeof command === "string" ? <pre className="commands" data-commands="sheet">{command}</pre> : <RunSteps steps={command} />;
}

/** What Run does, step by step: a note, and the command under it when the phone knows it. */
function RunSteps({ steps }: { steps: readonly RunStep[] }) {
	return steps.map((step, index) => (
		<div key={index} className="sheet-step" data-step={index}>
			<p className="sheet-note">{step.note}</p>
			{step.command !== null && <pre className="commands" data-commands="sheet">{step.command}</pre>}
		</div>
	));
}

/** How an action ended: a heading, Timber's words, the conflicted files, a pull request's link, and a button for a shell. */
export function ActionOutcomeView({ outcome, onShell, shell, onChanges }: { outcome: ActionOutcome; onShell?: (() => void) | undefined; shell?: ShellState | undefined; onChanges?: (() => void) | undefined }) {
	return (
		<div className="sheet-outcome" data-outcome={outcome.tone} role={outcome.tone === "done" ? "status" : "alert"}>
			{outcome.title !== null && <h3 className="sheet-outcome-title" data-outcome-title="true">{outcome.title}</h3>}
			{outcome.text !== "" && <p className={toneClass(outcome.tone)}>{outcome.text}</p>}
			{outcome.files.length > 0 && <ul className="conflict-files" data-conflicts="true">{outcome.files.map(file => <li key={file}>{file}</li>)}</ul>}
			{outcome.link !== null && <a className="sheet-link" data-link="pull-request" href={outcome.link.href} target="_blank" rel="noopener noreferrer">{outcome.link.label}</a>}
			{outcome.changes !== undefined && onChanges !== undefined && <button type="button" className="sync-button" data-action="open-changes" onClick={onChanges}>{outcome.changes}</button>}
			{outcome.shell && onShell !== undefined && <button type="button" className="sync-button" data-action="open-shell" disabled={shell?.opening === true} onClick={onShell}>Open a shell</button>}
			{shell !== undefined && shell.problem !== null && <p className="repository-problem" role="alert" data-problem="rebase">{shell.problem}</p>}
		</div>
	);
}
