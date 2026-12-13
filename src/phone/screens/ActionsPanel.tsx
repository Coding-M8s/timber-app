import { useRef, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { type ActionRow, actionRows, openShell } from "../action-plan";
import { Chevron } from "./parts";
import { useKeepPlace } from "../use-keep-place";
import { PullRequestSheet, RebaseSheet, SetupSheet } from "./ActionSheets";

export interface ActionsPanelProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	/** A session this panel started: the page puts it in its list and opens its terminal. */
	onSession: (session: TerminalSession) => void;
	onNewWorktree: () => void;
	/** Read the repository again after an action. */
	onReload: () => void;
}

type Sheet = "setup" | "rebase" | "pull-request";

/**
 * The Actions tab (issue 455): New worktree…, Open a shell, Run setup, Rebase
 * onto the saved base, and Open pull request…. Each one that runs a Timber
 * command shows it in a sheet before it runs; a shell runs none.
 */
export function ActionsPanel({ engine, repository, worktree, onSession, onNewWorktree, onReload }: ActionsPanelProps) {
	const [sheet, setSheet] = useState<Sheet | null>(null);
	const [problem, setProblem] = useState<string | null>(null);
	const [opening, setOpening] = useState(false);

	const shell = async () => {
		setOpening(true);
		setProblem(null);
		const opened = await openShell(engine, repository.path, worktree.path);
		setOpening(false);
		setSheet(null);
		if (opened.outcome === "opened") onSession(opened.session);
		else setProblem(`No shell opened: ${opened.message}`);
	};

	const choose = (row: ActionRow) => {
		if (row.id === "new-worktree") return onNewWorktree();
		if (row.id === "shell") return void shell();
		setProblem(null);
		setSheet(row.id);
	};

	const sheetProps = { engine, repository, worktree, onChanged: onReload, onCancel: () => setSheet(null) };
	const list = useRef<HTMLDivElement>(null);
	useKeepPlace(list);
	return (
		<div ref={list} className="scroller" role="tabpanel" data-panel="actions">
			{problem !== null && <p className="repository-problem" role="alert" data-problem="actions">{problem}</p>}
			{actionRows(worktree).map(row => (
				<button key={row.id} type="button" className="row action-row" data-action-row={row.id} disabled={opening || row.blocker !== null} onClick={() => choose(row)}>
					<span className="row-text">
						<span className="row-name">{row.label}</span>
						{row.blocker !== null && <span className="row-detail">{row.blocker}</span>}
					</span>
					<Chevron />
				</button>
			))}
			{sheet === "setup" && <SetupSheet {...sheetProps} onOpened={onSession} />}
			{sheet === "rebase" && <RebaseSheet {...sheetProps} onShell={() => void shell()} />}
			{sheet === "pull-request" && <PullRequestSheet {...sheetProps} />}
		</div>
	);
}
