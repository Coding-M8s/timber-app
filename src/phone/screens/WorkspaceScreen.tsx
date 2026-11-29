import { type TouchEvent, useRef, useState } from "react";
import type { Repository } from "../../shared/model";
import type { TerminalSession } from "../../shared/terminal";
import { type SidebarTags, type Tag, tagColorVariable } from "../../shared/worktree-tags";
import { branchLabel, pullStart, repositoryProblem, statusClass, statusWord, syncMarks, waitingBanner, worktreeName, worktreeStatus, worktreeTag } from "../phone-format";
import { ConnectionStatus, logo } from "./parts";

/** How far a pull from the top must go to read the list again. */
const PULL_TO_REFRESH = 70;

export interface WorkspaceScreenProps {
	/** Null until the first answer. */
	repositories: Repository[] | null;
	sessions: readonly TerminalSession[];
	tags: readonly Tag[];
	sidebarTags: SidebarTags;
	/** The sessions that need you, the one that has waited longest first. */
	waitingOrder: readonly string[];
	/** Why the last read failed, or null. */
	problem: string | null;
	connected: boolean;
	refreshing: boolean;
	onRefresh: () => void;
	onOpen: (worktreeId: string) => void;
	onDisconnect: () => void;
}

export function WorkspaceScreen(props: WorkspaceScreenProps) {
	const { repositories, sessions, tags, sidebarTags, waitingOrder, problem, connected, refreshing, onRefresh, onOpen, onDisconnect } = props;
	const scroller = useRef<HTMLDivElement>(null);
	const start = useRef<number | null>(null);
	const [pull, setPull] = useState(0);
	const banner = waitingBanner(waitingOrder, sessions, repositories);

	// Pull down from the top to read the list again. The scroller keeps the browser's own pull (overscroll-behavior).
	const touchStart = (event: TouchEvent) => {
		start.current = pullStart(scroller.current?.scrollTop, event.touches[0]?.clientY);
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
					{pullLabel(refreshing, pull)}
				</div>
				<NeedsYouBanner banner={banner} onOpen={onOpen} />
				<Problem problem={problem} />
				<Repositories repositories={repositories} problem={problem} sessions={sessions} tags={tags} sidebarTags={sidebarTags} onOpen={onOpen} />
			</div>
			<footer className="footer">
				<span className="footer-text">Updates as you work</span>
				<button type="button" className="button-small" onClick={onDisconnect}>Disconnect</button>
			</footer>
		</main>
	);
}

/** What the space above the list says while it is pulled or read again. */
function pullLabel(refreshing: boolean, pull: number): string | null {
	if (refreshing) return "Refreshing…";
	if (pull >= PULL_TO_REFRESH) return "Release to refresh";
	return pull > 0 ? "Pull to refresh" : null;
}

/** The session that has waited longest for you, and how many more wait. Open goes to its worktree. */
function NeedsYouBanner({ banner, onOpen }: { banner: ReturnType<typeof waitingBanner>; onOpen: (worktreeId: string) => void }) {
	if (banner === null) return null;
	return (
		<button type="button" className="needs-you" data-session={banner.session.id} onClick={() => onOpen(banner.worktree.id)}>
			<span className="needs-you-dot" aria-hidden="true" />
			<span className="needs-you-text">
				<strong>{banner.session.name}</strong> in {worktreeName(banner.worktree)} needs you
				{banner.more > 0 && <span className="needs-you-more"> +{banner.more} more</span>}
			</span>
			<span className="needs-you-open">Open</span>
		</button>
	);
}

/** Why the last read failed, when it did. */
function Problem({ problem }: { problem: string | null }) {
	return problem === null ? null : <p className="repository-problem" role="alert">{problem}</p>;
}

type RepositoriesProps = Omit<RepositoryRowsProps, "repository"> & { repositories: Repository[] | null; problem: string | null };

/** Every repository's rows, or why there are none yet. */
function Repositories({ repositories, problem, ...rows }: RepositoriesProps) {
	if (repositories === null) return problem === null ? <p className="empty" data-loading="true">Loading your workspace…</p> : null;
	if (repositories.length === 0) return <p className="empty">No repositories</p>;
	return repositories.map(repository => <RepositoryRows key={repository.path} repository={repository} {...rows} />);
}

interface RepositoryRowsProps {
	repository: Repository;
	sessions: readonly TerminalSession[];
	tags: readonly Tag[];
	sidebarTags: SidebarTags;
	onOpen: (worktreeId: string) => void;
}

function RepositoryRows({ repository, sessions, tags, sidebarTags, onOpen }: RepositoryRowsProps) {
	const failed = repositoryProblem(repository);
	return (
		<section data-repository={repository.path}>
			<div className="repository-name">{repository.name}</div>
			{failed !== null
				? <p className="repository-problem">{failed}</p>
				: repository.worktrees.map(worktree => {
					const { ahead, behind } = syncMarks(worktree);
					const tag = worktreeTag(tags, sidebarTags, repository, worktree);
					const status = worktreeStatus(sessions, worktree);
					return (
						<button key={worktree.id} type="button" className="row worktree-row" data-worktree={worktree.id} data-path={worktree.path} data-tag={tag.id} onClick={() => onOpen(worktree.id)}>
							<span className="stripe" aria-hidden="true" style={{ background: tagColorVariable(tag.color) }} />
							<span className="row-text">
								<span className="row-name">{worktreeName(worktree)}</span>
								<span className="row-detail"><span className="tag-name">{tag.name}</span> · <span className="mono branch">{branchLabel(worktree)}</span></span>
							</span>
							{status !== null && (
								<span className={`row-status ${statusClass(status.kind)}`} data-status={status.kind}>
									<span className="status-dot" aria-hidden="true" />
									{statusWord(status)}
								</span>
							)}
							{ahead !== null && <span className="ahead">{ahead}</span>}
							{behind !== null && <span className="behind">{behind}</span>}
						</button>
					);
				})}
		</section>
	);
}
