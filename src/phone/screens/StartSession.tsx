import { useRef, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { NO_AGENT_FOUND, type StartRow, startRows } from "../action-plan";
import { useAgents } from "../use-agents";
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
 * The end of the Sessions tab (issue 807): Open a shell, Run setup, and Start <agent> for each saved agent (issue 813)
 * under "Start a session". A shell and an agent run no Timber command and start at once, as the desktop's + does, and
 * open on the Terminal screen; Run setup shows its command in a sheet before it runs. The phone's back gesture closes
 * the sheet.
 */
export function StartSession({ engine, repository, worktree, onSession, onReload }: StartSessionProps) {
	const { agents, read } = useAgents(engine);
	const shell = useShell(engine, repository.path, worktree.path, onSession);
	const [setup, setSetup] = useState(false);
	const running = useRef(false);
	useBackCloses(setup, () => {
		if (running.current) return false;
		setSetup(false);
		return true;
	});
	const choose = (id: StartRow["id"]) => {
		if (id === "shell") return shell.open();
		if (id === "setup") return setSetup(true);
		shell.openAgent(id.slice("agent:".length));
	};
	return (
		<>
			<div className="group-name">Start a session</div>
			{shell.problem !== null && <p className="repository-problem" role="alert" data-problem="start">{shell.problem}</p>}
			<ActionRows rows={startRows(worktree, agents)} busy={shell.opening} onChoose={choose} />
			{read && agents.length === 0 && <p className="note" data-note="no-agent">{NO_AGENT_FOUND}</p>}
			{setup && <SetupSheet engine={engine} repository={repository} worktree={worktree} onChanged={onReload} onCancel={() => setSetup(false)} onRunning={now => { running.current = now; }} onOpened={onSession} />}
		</>
	);
}
