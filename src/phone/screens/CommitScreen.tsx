import { useMemo, useState } from "react";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import {
	type CommitPlan, type CommitRow, type ReadChanges, type SyncButton, type SyncOutcome,
	commitPlan, toneClass, commitRows, isTicked, runCommit, syncButtons, toggle,
} from "../commit-plan";
import { useSyncActions } from "../use-sync-actions";
import { worktreeName } from "../phone-format";
import { Chevron, ConnectionStatus, FormScroller, HeaderButtons, type Status } from "./parts";
import { SyncSheet } from "./SyncSheet";

export interface CommitScreenProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	/** The Changes list as it was last read. */
	read: ReadChanges;
	status: Status;
	onBack: () => void;
	/** A commit was made: back to Changes with this line above the list. */
	onCommitted: (note: string) => void;
	/** After any action: read the Changes list and the repository again. */
	onChanged: () => void;
}

/** Commit to one worktree: a box per file, the message, the commands it will run on the desktop, and Pull and Push. */
export function CommitScreen({ engine, repository, worktree, read, status, onBack, onCommitted, onChanged }: CommitScreenProps) {
	const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
	const [message, setMessage] = useState("");
	const place = useMemo(() => ({ repository: repository.path, worktree: worktree.path }), [repository.path, worktree.path]);
	const plan = commitPlan(place, read, toggled, message);
	const actions = useCommitActions({ engine, repository, worktree, plan, message, onCommitted, onChanged, clearTicks: () => setToggled(new Set()) });
	const { running, sheet, outcome } = actions;
	// The list is read again as files are edited. The ticks and the message are this screen's own state, and FormScroller holds the place.
	return (
		<main className="screen" data-screen="commit">
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Back to Changes" onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1>{worktreeName(worktree)}</h1>
					<span className="row-detail">{repository.name}</span>
				</div>
				<HeaderButtons />
				<ConnectionStatus status={status} />
			</header>
			<FormScroller>
				<h2 className="commit-title">Commit to {worktreeName(worktree)}</h2>
				<CommitFiles rows={commitRows(read.files)} toggled={toggled} running={running} onToggle={key => setToggled(toggle(toggled, key))} />
				<label className="commit-label" htmlFor="commit-message">Message</label>
				<textarea id="commit-message" className="commit-message" value={message} disabled={running} onChange={event => setMessage(event.target.value)} />
				<div className="commit-label">Runs on the desktop</div>
				<pre className="commands" data-commands="commit">{plan.commands.join("\n")}</pre>
				<CommitFooter plan={plan} problem={actions.problem} outcome={sheet === null ? outcome : null} running={running} buttons={syncButtons(worktree)} onCommit={actions.commit} onSync={actions.sync} />
			</FormScroller>
			{sheet !== null && <SyncSheet sheet={sheet} outcome={outcome} running={running} onRun={() => void actions.run(sheet)} onCancel={actions.closeSheet} />}
		</main>
	);
}

interface CommitActionsInput {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	plan: CommitPlan;
	message: string;
	onCommitted: (note: string) => void;
	onChanged: () => void;
	/** Puts every box back as the index is. */
	clearTicks: () => void;
}

/** What Commit, Pull, and Push do, and what they said: Pull and Push are the shared `useSyncActions`, and Commit is added to it. */
function useCommitActions({ engine, repository, worktree, plan, message, onCommitted, onChanged, clearTicks }: CommitActionsInput) {
	const sync = useSyncActions({ engine, repository, worktree, onChanged });
	const { begin, setRunning, setProblem } = sync;

	// A commit that stopped shows why, and the list is read again so the boxes show the index as it is now.
	const commit = async () => {
		begin();
		const ran = await runCommit(engine, plan, message);
		setRunning(false);
		onChanged();
		if (ran.outcome === "committed") return onCommitted(ran.note);
		setProblem(ran.problem);
		clearTicks();
	};

	return { running: sync.running, problem: sync.problem, sheet: sync.sheet, outcome: sync.outcome, commit: () => void commit(), run: sync.run, sync: sync.sync, closeSheet: sync.closeSheet };
}

/** A box per entry of the Changes list, each starting as the index is. */
export function CommitFiles({ rows, toggled, running, onToggle }: { rows: CommitRow[]; toggled: ReadonlySet<string>; running: boolean; onToggle: (key: string) => void }) {
	return (
		<div className="commit-files" data-commit="files">
			{rows.map(row => (
				<label key={row.key} className="commit-file" data-file-path={row.file.path} data-file-area={row.file.area}>
					<input type="checkbox" checked={isTicked(row, toggled)} disabled={running} onChange={() => onToggle(row.key)} />
					<span className="file-text">
						<span className="commit-path">{row.file.path}</span>
						<span className="commit-group">{row.group}</span>
					</span>
				</label>
			))}
		</div>
	);
}

export interface CommitFooterProps {
	plan: CommitPlan;
	problem: string | null;
	/** How the last Pull or Push ended, while no sheet is open. */
	outcome: SyncOutcome | null;
	running: boolean;
	buttons: SyncButton[];
	onCommit: () => void;
	onSync: (button: SyncButton) => void;
}

/** What stopped the last action, Commit with why it may not run, and the Pull and Push buttons. */
export function CommitFooter({ plan, problem, outcome, running, buttons, onCommit, onSync }: CommitFooterProps) {
	const told = outcome !== null && outcome.text !== "" ? outcome : null;
	return (
		<>
			{problem !== null && <p className="commit-problem" role="alert" data-problem="commit">{problem}</p>}
			{told !== null && <p className={toneClass(told.tone)} role={told.tone === "done" ? "status" : "alert"} data-outcome={told.tone}>{told.text}</p>}
			<button type="button" className="button-main" data-action="commit" disabled={running || plan.blocker !== null} onClick={onCommit}>
				{running ? "Working…" : "Commit"}
			</button>
			{plan.blocker !== null && <p className="commit-blocker" data-blocker="commit">{plan.blocker}</p>}
			{buttons.length > 0 && (
				<div className="sync-buttons">
					{buttons.map(button => (
						<button key={button.action} type="button" className="sync-button" data-sync={button.action} disabled={running} onClick={() => onSync(button)}>{button.label}</button>
					))}
				</div>
			)}
		</>
	);
}
