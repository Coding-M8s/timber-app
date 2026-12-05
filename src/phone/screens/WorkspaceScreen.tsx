import { useRef } from "react";
import type { Repository } from "../../shared/model";
import type { TerminalSession } from "../../shared/terminal";
import { type SidebarTags, type Tag, tagColorVariable } from "../../shared/worktree-tags";
import { branchLabel, repositoryProblem, statusClass, statusWord, syncMarks, waitingBanner, worktreeName, worktreeStatus, worktreeTag } from "../phone-format";
import { usePull } from "../use-pull";
import { type PhoneAppearance, appearanceLabel } from "../appearance";
import { type PushView, pushRowView } from "../push-state";
import { ConnectionStatus, PullStrip, type Status, SunIcon, logo } from "./parts";

/** The footer's note: the demo says its rows are samples. */
const FOOTER_TEXT: Record<Status, string> = {
	connected: "Updates as you work",
	"not-connected": "Updates as you work",
	demo: "Sample data · nothing leaves the phone",
};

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
	status: Status;
	/** What did not start after the last New worktree, one line each. Empty when all started. */
	notice: readonly string[];
	refreshing: boolean;
	onRefresh: () => void;
	onOpen: (worktreeId: string) => void;
	onDisconnect: () => void;
	/** The theme chosen with the sun button, which steps through System, Light, and Dark. */
	appearance: PhoneAppearance;
	onChangeAppearance: () => void;
	/** The "Notify this phone" row, or null where it does not apply (the demo). */
	push: PushView | null;
}

export function WorkspaceScreen(props: WorkspaceScreenProps) {
	const { repositories, sessions, tags, sidebarTags, waitingOrder, problem, status, notice, refreshing, onRefresh, onOpen, onDisconnect, appearance, onChangeAppearance, push } = props;
	const scroller = useRef<HTMLDivElement>(null);
	// Pull down from the top to read the list again. The scroller keeps the browser's own pull (overscroll-behavior).
	const { pull, touch } = usePull(scroller, onRefresh);
	const banner = waitingBanner(waitingOrder, sessions, repositories);

	return (
		<main className="screen" data-screen="workspace">
			<header className="header">
				<img src={logo} alt="Timber" />
				<h1>Workspace</h1>
				<button type="button" className="appearance" aria-label={appearanceLabel(appearance)} title={appearanceLabel(appearance)} data-appearance={appearance} onClick={onChangeAppearance}>
					<SunIcon />
				</button>
				<ConnectionStatus status={status} />
			</header>
			<div ref={scroller} className="scroller" {...touch}>
				<PullStrip refreshing={refreshing} pull={pull} />
				<NeedsYouBanner banner={banner} onOpen={onOpen} />
				<Problem problem={problem} />
				{notice.map((line, index) => <p key={index} className="note" role="status" data-note="new-worktree">{line}</p>)}
				<Repositories repositories={repositories} problem={problem} sessions={sessions} tags={tags} sidebarTags={sidebarTags} onOpen={onOpen} />
			</div>
			<PushRow push={push} />
			<footer className="footer">
				<span className="footer-text">{FOOTER_TEXT[status]}</span>
				<button type="button" className="button-small" onClick={onDisconnect}>Disconnect</button>
			</footer>
		</main>
	);
}

/** The switch for this phone's notifications (issue 460). Off and disabled, with the reason, where it cannot work. */
function PushRow({ push }: { push: PushView | null }) {
	if (push === null) return null;
	const { row, busy, error, onToggle } = push;
	const { note, checked, disabled } = pushRowView(row, busy);
	return (
		<section className="push-row" data-push={row.kind}>
			<div className="push-line">
				<div className="push-text">
					<span className="push-title" id="push-title">Notify this phone</span>
					{note !== null && <span className="push-note">{note}</span>}
				</div>
				<button type="button" role="switch" className="switch" aria-labelledby="push-title" aria-checked={checked} disabled={disabled} onClick={onToggle} />
			</div>
			{error !== null && <p className="push-error" role="alert">{error}</p>}
		</section>
	);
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
