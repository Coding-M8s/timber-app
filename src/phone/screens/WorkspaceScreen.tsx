import { useEffect, useRef, useState } from "react";
import type { RepositoryFetch } from "../../shared/git-fetch";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { PullRequestList } from "../../shared/pull-requests";
import type { RepositoryGroups } from "../../shared/repository-groups";
import type { TerminalSession } from "../../shared/terminal";
import type { SidebarTags, Tag } from "../../shared/worktree-tags";
import { toneClass, syncButtons } from "../commit-plan";
import type { FetchAnswer } from "../workspace-reads";
import { waitingBanner, worktreeName } from "../phone-format";
import { usePull } from "../use-pull";
import { useSyncActions } from "../use-sync-actions";
import { type PhoneAppearance, appearanceLabel } from "../appearance";
import type { BrowserDictation } from "../platform";
import { type PushView, pushRowView } from "../push-state";
import { ConnectionStatus, PullStrip, type Status, SunIcon, logo } from "./parts";
import { DictationRows } from "./DictationRows";
import { SyncSheet } from "./SyncSheet";
import { WorkspaceList, type WorkspaceListProps } from "./WorkspaceRows";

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
	pullRequests: Record<string, PullRequestList>;
	fetches: Record<string, RepositoryFetch>;
	groups: RepositoryGroups;
	/** The engine asked for Fetch and Push, or null while there is none. */
	engine: PhoneEngine | null;
	/** The sessions that need you, the one that has waited longest first. */
	waitingOrder: readonly string[];
	/** Why the last read failed, or null. */
	problem: string | null;
	status: Status;
	/** What did not start after the last New worktree, one line each. Empty when all started. */
	notice: readonly string[];
	refreshing: boolean;
	onRefresh: () => void;
	/** Open a worktree; with a session's id, its Terminal screen. */
	onOpen: (worktreeId: string, sessionId?: string) => void;
	/** Fetch now for a repository. Answers when the desktop has. */
	onFetch: (path: string) => Promise<FetchAnswer | null>;
	/** Open New worktree for the repository at this path. */
	onNewWorktree: (path: string) => void;
	/** The path of a worktree just made, to scroll into view, or null. */
	reveal: string | null;
	/** The row for `reveal` was scrolled into view. */
	onRevealed: () => void;
	/** A Push ran, or tried to: read that repository and its pull requests again. */
	onSynced: (path: string) => void;
	onDisconnect: () => void;
	/** The theme chosen with the sun button, which steps through System, Light, and Dark. */
	appearance: PhoneAppearance;
	onChangeAppearance: () => void;
	/** The "Notify this phone" row, or null where it does not apply (the demo). */
	push: PushView | null;
	/** The phone's dictation (issue 461): its settings rows show where it is available. Absent means none. */
	dictation?: BrowserDictation | undefined;
}

export function WorkspaceScreen(props: WorkspaceScreenProps) {
	const { repositories, sessions, tags, sidebarTags, pullRequests, fetches, groups, engine, waitingOrder, problem, status, notice, refreshing, onRefresh, onOpen, onFetch, onNewWorktree, reveal, onRevealed, onSynced, onDisconnect, appearance, onChangeAppearance, push, dictation } = props;
	const scroller = useRef<HTMLDivElement>(null);
	const [fetchAsked, setFetchAsked] = useState<ReadonlySet<string>>(new Set());
	const [pushing, setPushing] = useState<Pushing | null>(null);
	const [fetchNotes, setFetchNotes] = useState<Record<string, string>>({});
	const fetchPressed = (path: string) => {
		setFetchAsked(before => new Set(before).add(path));
		setFetchNotes(({ [path]: _gone, ...rest }) => rest);
		void onFetch(path).then(answer => {
			// No answer is no failure: the fetch may still have run, and the desktop's fetch status will say how it ended.
			if (answer?.outcome === "unheard") setFetchNotes(before => ({ ...before, [path]: `The fetch may still have run on the desktop: ${answer.message}` }));
		}).finally(() => setFetchAsked(before => new Set([...before].filter(each => each !== path))));
	};
	// Pull down from the top to read the list again. The scroller keeps the browser's own pull (overscroll-behavior).
	const { pull, touch } = usePull(scroller, onRefresh);
	const banner = waitingBanner(waitingOrder, sessions, repositories);
	// The row of a worktree just made comes with the next read of the list: it is scrolled to once it is there.
	useEffect(() => {
		if (reveal === null) return;
		const row = findWorktreeRow(scroller.current, reveal);
		if (row === null) return;
		row.scrollIntoView({ block: "nearest" });
		onRevealed();
	}, [reveal, repositories]);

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
				<Repositories
					repositories={repositories} problem={problem} sessions={sessions} tags={tags} sidebarTags={sidebarTags} pullRequests={pullRequests} fetches={fetches} groups={groups}
					fetchAsked={fetchAsked} fetchNotes={fetchNotes} connected={engine !== null && status !== "not-connected"} onOpen={onOpen} onFetch={fetchPressed} onNewWorktree={onNewWorktree}
					onPush={(repository, worktree) => setPushing(before => ({ key: (before?.key ?? 0) + 1, repository, worktree }))}
				/>
			</div>
			<PushRow push={push} />
			<DictationRows dictation={dictation} />
			{engine !== null && pushing !== null && <PushSheetHost key={pushing.key} engine={engine} pushing={pushing} onSynced={onSynced} onClose={() => setPushing(null)} />}
			<footer className="footer">
				<span className="footer-text">{FOOTER_TEXT[status]}</span>
				<button type="button" className="button-small" onClick={onDisconnect}>Disconnect</button>
			</footer>
		</main>
	);
}

/** The row of the worktree at this path inside the list, or null while it is not there. */
function findWorktreeRow(list: HTMLElement | null, path: string): Element | null {
	return [...(list?.querySelectorAll("[data-worktree-path]") ?? [])].find(row => row.getAttribute("data-worktree-path") === path) ?? null;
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

type RepositoriesProps = Omit<WorkspaceListProps, "repositories" | "now"> & { repositories: Repository[] | null; problem: string | null };

/** Every repository's rows, or why there are none yet. */
function Repositories({ repositories, problem, ...rest }: RepositoriesProps) {
	if (repositories === null) return problem === null ? <p className="empty" data-loading="true">Loading your workspace…</p> : null;
	if (repositories.length === 0) return <p className="empty">No repositories</p>;
	return <WorkspaceList repositories={repositories} now={Date.now()} {...rest} />;
}

/** What a Push from the list is for: the worktree whose box was pressed. A key tells a new press from the last. */
export interface Pushing {
	key: number;
	repository: Repository;
	worktree: Worktree;
}

/** The Push sheet over the list, and after it a line saying how it ended (issue 464). The sheet is the Commit screen's. */
export function PushSheetHost({ engine, pushing, onSynced, onClose }: { engine: PhoneEngine; pushing: Pushing; onSynced: (path: string) => void; onClose: () => void }) {
	const { repository, worktree } = pushing;
	const actions = useSyncActions({ engine, repository, worktree, onChanged: () => onSynced(repository.path) });
	const { sync, sheet, outcome, problem, running } = actions;
	const button = syncButtons(worktree).find(each => each.action === "push");
	useEffect(() => {
		if (button === undefined) onClose();
		else sync(button);
	}, []);
	const told = outcome !== null && outcome.text !== "" ? outcome : null;
	return (
		<>
			{problem !== null && (
				<p className="commit-problem" role="alert" data-problem="push">
					{problem}
					<button type="button" className="text-button" data-action="dismiss" onClick={onClose}>Dismiss</button>
				</p>
			)}
			{sheet === null && told !== null && (
				<p className={toneClass(told.tone)} role={told.tone === "done" ? "status" : "alert"} data-outcome={told.tone}>
					{told.text}
					<button type="button" className="text-button" data-action="dismiss" onClick={onClose}>Dismiss</button>
				</p>
			)}
			{sheet !== null && <SyncSheet sheet={sheet} outcome={outcome} running={running} onRun={() => void actions.run(sheet)} onCancel={() => {
				actions.closeSheet();
				onClose();
			}} />}
		</>
	);
}
