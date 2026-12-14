import { useRef, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { startRows } from "../action-plan";
import { useBackCloses } from "../use-back-closes";
import { useShell } from "../use-shell";
import { SetupSheet } from "./ActionSheets";
import { ActionRows } from "./ActionRows";

export interface StartSessionProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	/** A session started here: the page puts it in its list and opens its terminal. */
	onSession: (session: TerminalSession) => void;
	/** Read the repository again after setup. */
	onReload: () => void;
}

/**
 * The end of the Sessions tab (issue 807): Open a shell and Run setup under "Start a session". A shell runs no Timber
 * command; Run setup shows its command in a sheet before it runs. The phone's back gesture closes the sheet.
 */
export function StartSession({ engine, repository, worktree, onSession, onReload }: StartSessionProps) {
	const shell = useShell(engine, repository.path, worktree.path, onSession);
	const [setup, setSetup] = useState(false);
	const running = useRef(false);
	useBackCloses(setup, () => {
		if (running.current) return false;
		setSetup(false);
		return true;
	});
	const choose = (id: "shell" | "setup") => {
		if (id === "shell") return shell.open();
		setSetup(true);
	};
	return (
		<>
			<div className="group-name">Start a session</div>
			{shell.problem !== null && <p className="repository-problem" role="alert" data-problem="start">{shell.problem}</p>}
			<ActionRows rows={startRows(worktree)} busy={shell.opening} onChoose={choose} />
			{setup && <SetupSheet engine={engine} repository={repository} worktree={worktree} onChanged={onReload} onCancel={() => setSetup(false)} onRunning={now => { running.current = now; }} onOpened={onSession} />}
		</>
	);
}
