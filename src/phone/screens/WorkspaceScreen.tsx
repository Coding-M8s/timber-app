import { type TouchEvent, useRef, useState } from "react";
import type { Repository } from "../../shared/model";
import { branchLabel, repositoryProblem, syncMarks, worktreeName } from "../phone-format";
import { Chevron, ConnectionStatus, logo } from "./parts";

/** How far a pull from the top must go to read the list again. */
const PULL_TO_REFRESH = 70;

export interface WorkspaceScreenProps {
	/** Null until the first answer. */
	repositories: Repository[] | null;
	/** Why the last read failed, or null. */
	problem: string | null;
	connected: boolean;
	refreshing: boolean;
	onRefresh: () => void;
	onOpen: (worktreeId: string) => void;
	onDisconnect: () => void;
}

export function WorkspaceScreen(props: WorkspaceScreenProps) {
	const { repositories, problem, connected, refreshing, onRefresh, onOpen, onDisconnect } = props;
	const scroller = useRef<HTMLDivElement>(null);
	const start = useRef<number | null>(null);
	const [pull, setPull] = useState(0);

	// Pull down from the top to read the list again. The scroller keeps the browser's own pull (overscroll-behavior).
	const touchStart = (event: TouchEvent) => {
		start.current = (scroller.current?.scrollTop ?? 0) <= 0 ? event.touches[0]?.clientY ?? null : null;
	};
	const touchMove = (event: TouchEvent) => {
		if (start.current === null) return;
		setPull(Math.max(0, (event.touches[0]?.clientY ?? start.current) - start.current));
	};
	const touchEnd = () => {
		if (start.current !== null && pull >= PULL_TO_REFRESH) onRefresh();
		start.current = null;
		setPull(0);
	};

	return (
		<main className="screen" data-screen="workspace">
			<header className="header">
				<img src={logo} alt="Timber" />
				<h1>Workspace</h1>
				<ConnectionStatus connected={connected} />
			</header>
			<div ref={scroller} className="scroller" onTouchStart={touchStart} onTouchMove={touchMove} onTouchEnd={touchEnd} onTouchCancel={touchEnd}>
				<div className="pull" style={{ height: refreshing ? 28 : Math.min(pull / 2, 48) }} aria-live="polite">
					{refreshing ? "Refreshing…" : pull >= PULL_TO_REFRESH ? "Release to refresh" : pull > 0 ? "Pull to refresh" : null}
				</div>
				{problem !== null && <p className="repository-problem" role="alert">{problem}</p>}
				{repositories === null
					? problem === null && <p className="empty" data-loading="true">Loading your workspace…</p>
					: repositories.length === 0
						? <p className="empty">No repositories</p>
						: repositories.map(repository => <RepositoryRows key={repository.path} repository={repository} onOpen={onOpen} />)}
			</div>
			<footer className="footer">
				<span className="footer-text">Pull down to refresh</span>
				<button type="button" className="button-small" onClick={onDisconnect}>Disconnect</button>
			</footer>
		</main>
	);
}

function RepositoryRows({ repository, onOpen }: { repository: Repository; onOpen: (worktreeId: string) => void }) {
	const failed = repositoryProblem(repository);
	return (
		<section data-repository={repository.path}>
			<div className="repository-name">{repository.name}</div>
			{failed !== null
				? <p className="repository-problem">{failed}</p>
				: repository.worktrees.map(worktree => {
					const { ahead, behind } = syncMarks(worktree);
					return (
						<button key={worktree.id} type="button" className="row" data-worktree={worktree.id} data-path={worktree.path} onClick={() => onOpen(worktree.id)}>
							<span className="row-text">
								<span className="row-name">{worktreeName(worktree)}</span>
								<span className="row-detail mono">{branchLabel(worktree)}</span>
							</span>
							{ahead !== null && <span className="ahead">{ahead}</span>}
							{behind !== null && <span className="behind">{behind}</span>}
							<Chevron />
						</button>
					);
				})}
		</section>
	);
}
