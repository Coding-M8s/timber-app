import { type FormEvent, type MouseEvent, useEffect, useState } from "react";
import { AgentIcon } from "../../mainview/components/AgentIcon";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { COMMAND_TEXT_LIMIT, type TerminalSession, typedCommandProblem } from "../../shared/terminal";
import { NO_AGENT_FOUND, type StartRow, commandBlocker, setupRows, startOfRow, startRows } from "../action-plan";
import { runTooSoon } from "../run-guard";
import { useSessionStarts } from "../use-agents";
import { useSheets } from "../use-sheets";
import { useShell } from "../use-shell";
import { SetupSheet } from "./ActionSheets";
import { ActionRows } from "./ActionRows";
import { ShellIcon, UnbrandedAgentIcon } from "./parts";

/** Which sheet the Sessions tab's plus has open: the start sheet, or the Run setup sheet chosen from it. */
export type StartSheetState = "start" | "setup" | null;

/** The start sheet's state (issue 950), owned by the Sessions tab. Run setup replaces the sheet in place. */
export const useStartSheet = () => useSheets<NonNullable<StartSheetState>>("start");

export interface StartSheetsProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	sheet: ReturnType<typeof useStartSheet>;
	/**
	 * A session started here: the page puts it in its list and opens its terminal. `fresh` is true for what the start
	 * sheet itself started, whose field then takes the focus, and false for setup, whose output is read, not typed in.
	 */
	onSession: (session: TerminalSession, fresh: boolean) => void;
	/** Read the repository again after setup. */
	onReload: () => void;
}

/** The start sheet, or the Run setup sheet chosen from it, which replaces it. */
export function StartSheets({ engine, repository, worktree, sheet, onSession, onReload }: StartSheetsProps) {
	const { close, running } = sheet;
	if (sheet.sheet === null) return null;
	const started = (fresh: boolean) => (session: TerminalSession) => {
		close();
		onSession(session, fresh);
	};
	// While a start or setup runs, the back gesture is refused, so what did not start is still said and nothing typed is lost.
	const onRunning = (now: boolean) => {
		running.current = now;
	};
	if (sheet.sheet === "setup") {
		return <SetupSheet engine={engine} repository={repository} worktree={worktree} onChanged={onReload} onCancel={close} onRunning={onRunning} onOpened={started(false)} />;
	}
	return <StartSheet engine={engine} repository={repository} worktree={worktree} onSession={started(true)} onSetup={() => sheet.choose("setup")} onCancel={close} onRunning={onRunning} />;
}

/** A start row's mark: the shell's, the agent's own icon (an unknown agent's when the registry does not know it), or a multiplexer's. */
function StartIcon({ row }: { row: StartRow }) {
	const { look } = row;
	if (look.kind === "shell") return <ShellIcon />;
	if (look.kind === "multiplexer") return <MultiplexerIcon />;
	return look.program === null ? <UnbrandedAgentIcon /> : <AgentIcon brand={look.program} size={20} />;
}

/** Two panes side by side, for a multiplexer. */
function MultiplexerIcon() {
	return (
		<svg className="multiplexer-icon" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-2)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<rect x="3" y="4" width="18" height="16" rx="2" />
			<path d="M12 4v16" />
		</svg>
	);
}

interface StartSheetProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	onSession: (session: TerminalSession) => void;
	onSetup: () => void;
	onCancel: () => void;
	/** Told when a start begins and ends. */
	onRunning: (now: boolean) => void;
}

/**
 * The start sheet (issue 950): a field for a command, run in a new terminal in the person's own shell so their aliases
 * work, then Terminal, each saved agent that was found with its icon, and each saved multiplexer, as the desktop's +
 * offers them, and apart from those, Run setup, which shows its command first. Each starts at once, as the desktop's
 * + does, and the sheet closes on the new session's terminal. What did not start is said in the sheet, and the
 * command stays typed. A press in the first moments after the sheet drew is ignored, so the tap that opened it
 * starts nothing.
 */
function StartSheet({ engine, repository, worktree, onSession, onSetup, onCancel, onRunning }: StartSheetProps) {
	const { starts, read } = useSessionStarts(engine);
	const shell = useShell(engine, repository.path, worktree.path, onSession);
	useEffect(() => onRunning(shell.opening), [shell.opening, onRunning]);
	const [command, setCommand] = useState("");
	const [drawnAt] = useState(() => performance.now());
	const settled = () => !runTooSoon(drawnAt, performance.now());
	const blocker = commandBlocker(worktree);
	const setup = setupRows(worktree);
	const ready = blocker === null && typedCommandProblem(command) === null;
	const run = (event: FormEvent) => {
		event.preventDefault();
		if (ready && !shell.opening && settled()) shell.start({ kind: "command", text: command });
	};
	const choose = (id: StartRow["id"]) => {
		if (settled()) shell.start(startOfRow(id));
	};
	const tapped = (event: MouseEvent) => {
		if (event.target === event.currentTarget && !shell.opening) onCancel();
	};
	return (
		<div className="sheet-backdrop" data-sheet="start" onClick={tapped}>
			<div className="sheet" role="dialog" aria-label="Start a session">
				<h2 className="sheet-title">Start a session</h2>
				<form className="start-command" onSubmit={run}>
					<label className="commit-label" htmlFor="start-command">Run a command</label>
					<div className="start-command-row">
						<input
							id="start-command"
							className="start-command-field"
							data-field="command"
							type="text"
							value={command}
							placeholder="npm run dev"
							maxLength={COMMAND_TEXT_LIMIT}
							autoCapitalize="off"
							autoCorrect="off"
							autoComplete="off"
							spellCheck={false}
							enterKeyHint="go"
							disabled={blocker !== null}
							onChange={event => setCommand(event.target.value)}
						/>
						<button type="submit" className="button-main start-command-run" data-action="run-command" disabled={!ready || shell.opening}>Run</button>
					</div>
					<p className="sheet-note">{blocker ?? "Runs in a new terminal in your shell on the desktop, so your aliases work."}</p>
				</form>
				{shell.problem !== null && <p className="repository-problem" role="alert" data-problem="start">{shell.problem}</p>}
				<div className="sheet-rows" data-rows="start">
					<ActionRows rows={startRows(worktree, starts)} busy={shell.opening} onChoose={choose} icon={row => <StartIcon row={row} />} />
				</div>
				{read && starts.agents.length === 0 && <p className="note" data-note="no-agent">{NO_AGENT_FOUND}</p>}
				{setup.length > 0 && (
					<>
						<div className="group-name sheet-group">Set up</div>
						<div className="sheet-rows" data-rows="setup">
							<ActionRows rows={setup} busy={shell.opening} onChoose={() => settled() && onSetup()} />
						</div>
					</>
				)}
				<button type="button" className="button-second" data-action="cancel" disabled={shell.opening} onClick={onCancel}>Cancel</button>
			</div>
		</div>
	);
}
