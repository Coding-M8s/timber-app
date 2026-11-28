import type { Repository, Worktree } from "../../shared/model";
import type { TerminalSession } from "../../shared/terminal";
import { sessionKindLabel, sessionsIn, syncMarks, worktreeName } from "../phone-format";
import { AgentIcon, Chevron, ConnectionStatus, ShellIcon } from "./parts";

export interface WorktreeScreenProps {
	repository: Repository;
	worktree: Worktree;
	sessions: readonly TerminalSession[];
	connected: boolean;
	onBack: () => void;
}

/** One worktree and its sessions. Changes and Actions come in later issues; sessions open in #450. */
export function WorktreeScreen({ repository, worktree, sessions, connected, onBack }: WorktreeScreenProps) {
	const { ahead, behind } = syncMarks(worktree);
	const here = sessionsIn(sessions, worktree);
	return (
		<main className="screen" data-screen="worktree" data-worktree={worktree.id}>
			<header className="header worktree-header">
				<button type="button" className="back" aria-label="Back to Workspace" onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1>{worktreeName(worktree)}</h1>
					<span className="row-detail">
						{repository.name}
						{ahead !== null && <> · <span className="ahead">{ahead}</span></>}
						{behind !== null && <> {ahead === null ? "· " : ""}<span className="behind">{behind}</span></>}
					</span>
				</div>
				<ConnectionStatus connected={connected} />
			</header>
			<div className="tabs" role="tablist">
				<button type="button" role="tab" className="tab" aria-selected="true">Sessions</button>
				<button type="button" role="tab" className="tab" aria-selected="false" disabled>Changes</button>
				<button type="button" role="tab" className="tab" aria-selected="false" disabled>Actions</button>
			</div>
			<div className="scroller" role="tabpanel">
				{here.length === 0
					? <p className="empty">No sessions are open in this worktree.</p>
					: here.map(session => (
						<div key={session.id} className="row session" data-session={session.id}>
							{session.kind === "agent" ? <AgentIcon /> : <ShellIcon />}
							<span className="row-text">
								<span className="row-name">{session.name}</span>
								<span className="row-detail">{sessionKindLabel(session)}</span>
							</span>
						</div>
					))}
				<p className="note">Opening a session is not available yet.</p>
			</div>
		</main>
	);
}
