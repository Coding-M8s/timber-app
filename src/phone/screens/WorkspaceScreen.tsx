import { type CSSProperties, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { RepositoryLanding } from "../landing-reads";
import type { SleepingWorktree } from "../../shared/sleeping-sessions";
import type { ArenaList } from "../../shared/arenas";
import type { CrewQuestion } from "../../shared/crew";
import type { DispatchState } from "../../shared/dispatch";
import { MERGED_NAME_PROPERTY, type MergedNameColor, mergedNameValue } from "../../shared/merged-name";
import type { HomeHint } from "../home-screen";
import type { HeldDrafts } from "../use-held-edits";
import type { RepositoryFetch } from "../../shared/git-fetch";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { PullRequestList } from "../../shared/pull-requests";
import type { RepositoryGroups } from "../../shared/repository-groups";
import type { TerminalSession } from "../../shared/terminal";
import type { SidebarTags, Tag } from "../../shared/worktree-tags";
import { toneClass, syncButtons } from "../commit-plan";
import type { FetchAnswer } from "../workspace-reads";
import { type AgentsSummary, type FoundSession, agentsSummary, findSessions, statusClass, waitingBanner, worktreeName } from "../phone-format";
import type { SpotKeeper } from "../places";
import { useSpot } from "../use-spot";
import { LIST_PLACES, useHoldPlace } from "../use-hold-place";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import { useSyncActions } from "../use-sync-actions";
import { type PhoneAppearance, appearanceLabel, appearanceTheme } from "../appearance";
import { useMedia } from "../use-media";
import { useListPress } from "../use-list-press";
import type { WorktreeColors } from "../../shared/worktree-colors";
import { ConnectionStatus, GearIcon, PlanLimitsButton, PullStrip, SearchField, type Status, SunIcon, logo } from "./parts";
import type { KeepOutcome } from "../arena-view";
import type { PhoneRemovalsView } from "../use-removals";
import { HeaderCleanUpSheet } from "./CleanUpSheet";
import { ColorSheetHost } from "./ColorSheet";
import { RemovalNotices, useHeaderCleanUp } from "./Removals";
import { KeepOutcomeView } from "./KeepSheet";
import { SESSION_SEARCH_LABEL, SessionResults } from "./SessionSearch";
import { SyncSheet } from "./SyncSheet";
import { WorkspaceList, type WorkspaceListProps } from "./WorkspaceRows";

export interface WorkspaceScreenProps {
	/** Null until the first answer. */
	repositories: Repository[] | null;
	sessions: readonly TerminalSession[];
	tags: readonly Tag[];
	sidebarTags: SidebarTags;
	pullRequests: Record<string, PullRequestList>;
	/** This phone's edits not saved yet, which Clean up merged does not remove (issue 1263). */
	drafts: HeldDrafts;
	/** What the desktop removes and how this phone's runs ended (issue 1346). */
	removals: PhoneRemovalsView;
	fetches: Record<string, RepositoryFetch>;
	/** Each repository's arenas (issue 920). */
	arenas: Record<string, ArenaList>;
	/** Where Dispatch stands in each repository (issue 1233). */
	dispatches: Record<string, DispatchState>;
	/** The sleeping agents' worktrees and the crew questions (issue 1236), which the Orchestration row's count reads too. */
	sleeping?: readonly string[] | undefined;
	/** Where any session sleeps (issue 1221), by `Worktree.id`, which each such row says. */
	asleep?: Record<string, SleepingWorktree> | undefined;
	crewQuestions?: readonly CrewQuestion[] | undefined;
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
	/** Open a worktree where the person left off in it; with a session's id, its Terminal screen; with null, its list of sessions. */
	onOpen: (worktreeId: string, sessionId?: string | null) => void;
	/** Open an arena's screen (issue 920). */
	onOpenArena: (repository: string, arena: string) => void;
	/** What the last Keep came to, when its arena left the list (issue 920), or null. It stays until dismissed. */
	keepNotice: KeepOutcome | null;
	onDismissKeepNotice: () => void;
	/** Open a worktree's pull request in the app (issue 819). */
	onOpenPullRequest: (worktreeId: string) => void;
	/** Open the worktree's Review tab, from its row's new-round chip (issue 1520). */
	onOpenReview: (worktreeId: string) => void;
	/** Fetch now for a repository. Answers when the desktop has. */
	onFetch: (path: string) => Promise<FetchAnswer | null>;
	/** Open New worktree for the repository at this path. */
	onNewWorktree: (path: string) => void;
	/** Open the repository's issues. */
	onIssues: (path: string) => void;
	/** Open the repository's Orchestration board (issue 1093). Absent while its row does not show. */
	onOrchestration?: ((path: string) => void) | undefined;
	/** Each repository's landing (issue 1549), while Landing is on at the desktop. Absent, its row does not show. */
	landings?: Readonly<Record<string, RepositoryLanding>> | undefined;
	/** Open the repository's Landing (issue 1549). */
	onLanding?: ((path: string) => void) | undefined;
	/** Read the whole list again: a move was saved and the list shows no change (issue 913). */
	onReadAgain: () => void;
	/** Buzz the phone, as a lifted thing does (issue 913). */
	vibrate: (milliseconds: number) => void;
	/** The paths of the repositories folded in the list, and the tap that folds or opens one (issue 861). Folded groups are among them, as `groupFoldKey(id)` (issue 913). */
	folded: readonly string[];
	onToggleFold: (path: string) => void;
	/** The path of a worktree just made, to scroll into view, or null. */
	reveal: string | null;
	/** The row for `reveal` was scrolled into view. */
	onRevealed: () => void;
	/** A Push or a Clean up merged ran, or tried to: read that repository and its pull requests again. */
	onSynced: (path: string) => void;
	/** Open Add repository (issue 914). */
	onAddRepository: () => void;
	/** Open the Settings screen: Notify this phone, dictation, and Disconnect. */
	onSettings: () => void;
	/** Where the list is scrolled to (issue 911). Absent means not kept, as in the demo. */
	spot?: SpotKeeper | undefined;
	/** The theme chosen with the sun button, which steps through System, Light, and Dark. */
	appearance: PhoneAppearance;
	onChangeAppearance: () => void;
	/** The hint about adding Timber to the home screen (issue 860), or null where it does not apply or was closed. */
	home?: HomeView | null;
	/** How the list draws tags and header colors, as chosen on the Settings screen (issue 912). */
	colors: WorktreeColors;
	/** The color of a merged worktree's name, as chosen on the desktop (issue 1190). */
	mergedName: MergedNameColor;
}

/** The hint, and what its buttons do. */
export interface HomeView {
	hint: HomeHint;
	onClose: () => void;
	onReload: () => void;
}

/** The Fetch buttons pressed: which are still asked, and what to say of one that got no answer. */
function useFetchPresses(onFetch: WorkspaceScreenProps["onFetch"]) {
	const [fetchAsked, setFetchAsked] = useState<ReadonlySet<string>>(new Set());
	const [fetchNotes, setFetchNotes] = useState<Record<string, string>>({});
	const fetchPressed = (path: string) => {
		setFetchAsked(before => new Set(before).add(path));
		setFetchNotes(({ [path]: _gone, ...rest }) => rest);
		void onFetch(path).then(answer => {
			// No answer is no failure: the fetch may still have run, and the desktop's fetch status will say how it ended.
			if (answer?.outcome === "unheard") setFetchNotes(before => ({ ...before, [path]: `The fetch may still have run on the desktop: ${answer.message}` }));
		}).finally(() => setFetchAsked(before => new Set([...before].filter(each => each !== path))));
	};
	return { fetchAsked, fetchNotes, fetchPressed };
}

export function WorkspaceScreen(props: WorkspaceScreenProps) {
	const { repositories, sessions, tags, sidebarTags, pullRequests, drafts, removals, fetches, arenas, dispatches, sleeping, asleep, crewQuestions, groups, engine, waitingOrder, problem, status, notice, refreshing, onRefresh, onOpen, onOpenArena, keepNotice, onDismissKeepNotice, onOpenPullRequest, onOpenReview, onFetch, onNewWorktree, onIssues, onOrchestration, landings, onLanding, onReadAgain, vibrate, folded, onToggleFold, reveal, onRevealed, onSynced, onAddRepository, onSettings, spot, appearance, onChangeAppearance, home = null, colors, mergedName } = props;
	const scroller = useRef<HTMLDivElement>(null);
	const { fetchAsked, fetchNotes, fetchPressed } = useFetchPresses(onFetch);
	const [pushing, setPushing] = useState<Pushing | null>(null);
	// Pull down from the top to read the list again. The scroller keeps the browser's own pull (overscroll-behavior).
	const { pull, touch, cancel: cancelPull } = usePull(scroller, onRefresh);
	const connected = engine !== null && status !== "not-connected";
	const cleanUp = useHeaderCleanUp(engine, connected);
	// A press and hold on a row or header opens its sheet (issue 912), or drags it once the finger moves (issue 913). The rest of that touch must not pull the list.
	const press = useListPress({ scroller, repositories, arenas, tags, sidebarTags, groups, folded, engine, connected, vibrate, cancelPull, onReadAgain });
	const theme = appearanceTheme(appearance, useMedia("(prefers-color-scheme: dark)"));
	// A tag, a group, or a repository told by the desktop changes the rows above the view: the row at the top stays there.
	useSpot(scroller, spot ?? null, repositories !== null, LIST_PLACES);
	const note = useHoldPlace(scroller);
	useKeepPlace(scroller);
	const search = useSessionSearch(sessions, repositories);
	const banner = waitingBanner(waitingOrder, sessions, repositories);
	const summary = agentsSummary(sessions, repositories, banner);
	useReveal({ scroller, reveal, repositories, note, onRevealed });

	return (
		<main className="screen" data-screen="workspace">
			<header className="header">
				<img src={logo} alt="Timber" />
				<h1>Workspace</h1>
				<button type="button" className="appearance" aria-label={appearanceLabel(appearance)} title={appearanceLabel(appearance)} data-appearance={appearance} onClick={onChangeAppearance}>
					<SunIcon />
				</button>
				<PlanLimitsButton />
				<button type="button" className="settings-open" aria-label="Settings" title="Settings" data-open="settings" onClick={onSettings}>
					<GearIcon />
				</button>
				<ConnectionStatus status={status} />
			</header>
			{search.field}
			<SearchedList found={search.found} onOpen={onOpen}>
				<div ref={scroller} inert={search.found !== null} className="scroller workspace-list" data-colors={colors} style={{ [MERGED_NAME_PROPERTY]: mergedNameValue(mergedName) } as CSSProperties} {...touch}>
					<PullStrip refreshing={refreshing} pull={pull} />
					<AgentsSummaryLine summary={summary} connected={connected} onOpen={onOpen} onMarkAllRead={() => markRead(engine, summary)} />
					<NeedsYouBanner banner={banner} onOpen={onOpen} />
					<Problem problem={problem} />
					<HomeScreenHint home={home} />
					<KeepNotice outcome={keepNotice} onDismiss={onDismissKeepNotice} />
					<RemovalNotices removals={removals} />
					{notice.map((line, index) => <p key={index} className="note" role="status" data-note="new-worktree">{line}</p>)}
					<Repositories
						repositories={repositories} problem={problem} sessions={sessions} tags={tags} sidebarTags={sidebarTags} pullRequests={pullRequests} fetches={fetches} arenas={arenas} dispatches={dispatches} sleeping={sleeping} asleep={asleep} crewQuestions={crewQuestions} groups={groups}
						fetchAsked={fetchAsked} fetchNotes={fetchNotes} connected={connected} theme={theme} look={press.look} onPress={press.open} onOpen={onOpen} onOpenArena={onOpenArena} onOpenPullRequest={onOpenPullRequest} onOpenReview={onOpenReview} onFetch={fetchPressed} onNewWorktree={onNewWorktree} onIssues={onIssues} onOrchestration={onOrchestration} landings={landings} onLanding={onLanding} folded={folded} onToggleFold={onToggleFold}
						removals={removals.rows} permissions={cleanUp.permissions} cleanUpAsked={cleanUp.asked} onCleanUp={cleanUp.tap}
						onPush={(repository, worktree) => setPushing(before => ({ key: (before?.key ?? 0) + 1, repository, worktree }))}
					/>
					<AddRepositoryButton listed={repositories !== null} connected={connected} onAdd={onAddRepository} />
				</div>
			</SearchedList>
			<ColorSheetHost press={press} tags={tags} sidebarTags={sidebarTags} engine={engine} connected={connected} sessions={sessions} pullRequests={pullRequests} drafts={drafts} removals={removals} onReadAgain={onSynced} />
			<HeaderCleanUpSheet cleanUp={cleanUp} repositories={repositories} pullRequests={pullRequests} sessions={sessions} drafts={drafts} removals={removals} onReadAgain={onSynced} />
			{engine !== null && pushing !== null && <PushSheetHost key={pushing.key} engine={engine} pushing={pushing} onSynced={onSynced} onClose={() => setPushing(null)} />}
		</main>
	);
}

/** The list, and over it what the search found. The list stays laid out, so it is where it was once the text is cleared. */
function SearchedList({ found, onOpen, children }: { found: FoundSession[] | null; onOpen: WorkspaceScreenProps["onOpen"]; children: ReactNode }) {
	return (
		<div className="workspace-body">
			{children}
			{found !== null && <SessionResults found={found} onOpen={onOpen} />}
		</div>
	);
}

/** Mark all read: every finished agent the summary counts as unread. */
function markRead(engine: PhoneEngine | null, summary: AgentsSummary | null): void {
	for (const id of summary?.unread ?? []) engine?.seeTerminal(id);
}

/** The Workspace list's search of sessions by name (issue 1493): its field, shown while there is a session to find, and what it found, or null while nothing is typed. */
function useSessionSearch(sessions: readonly TerminalSession[], repositories: readonly Repository[] | null) {
	const [typed, setTyped] = useState("");
	const listed = repositories ?? [];
	const found = findSessions(sessions, listed, typed);
	const any = sessions.some(session => listed.some(repository => repository.worktrees.some(worktree => worktree.id === session.worktree)));
	const field = (any || typed !== "") && (
		<SearchField id="session-search-field" className="workspace-search" label={SESSION_SEARCH_LABEL} value={typed} open={typed !== ""} closeLabel="Clear the search" onChange={setTyped} onClear={() => setTyped("")} />
	);
	return { field, found };
}

/** What the last Keep came to, when its arena left the list (issue 920), until it is dismissed. */
function KeepNotice({ outcome, onDismiss }: { outcome: KeepOutcome | null; onDismiss: () => void }) {
	if (outcome === null) return null;
	return (
		<div className="keep-notice" data-keep-notice={outcome.tone}>
			<KeepOutcomeView outcome={outcome} />
			<button type="button" className="button-second keep-dismiss" data-action="dismiss-keep" onClick={onDismiss}>Dismiss</button>
		</div>
	);
}

const ADD_REPOSITORY_OFF = "Not connected to Timber, so no repository can be added.";

/** Add repository (issue 914), at the end of the list and under "No repositories". Nothing until the list was read. Off, with the reason, while the phone is not connected. */
function AddRepositoryButton({ listed, connected, onAdd }: { listed: boolean; connected: boolean; onAdd: () => void }) {
	if (!listed) return null;
	return (
		<button
			type="button"
			className="button-second add-repository"
			data-action="add-repository"
			title={connected ? "Add repository" : ADD_REPOSITORY_OFF}
			aria-disabled={!connected}
			onClick={() => {
				if (connected) onAdd();
			}}
		>
			Add repository
		</button>
	);
}

const MARK_ALL_READ_OFF = "Not connected to Timber, so nothing can be marked read.";

/**
 * The agents in the listed worktrees, counted by state (issue 815): "1 needs you, 2 working, 1 done", each count in its state's
 * color. While a session needs you, the counts are a button that opens its Terminal screen. Mark all read, at the line's end,
 * shows while a Done, Error, or crash is unread. Nothing when no agent runs.
 */
function AgentsSummaryLine({ summary, connected, onOpen, onMarkAllRead }: { summary: AgentsSummary | null; connected: boolean; onOpen: (worktreeId: string, sessionId?: string) => void; onMarkAllRead: () => void }) {
	if (summary === null) return null;
	const counts = summary.parts.map((part, index) => (
		<span key={part.kind}>
			{index > 0 && <span className="agents-comma">{", "}</span>}
			<span className={`agents-count ${statusClass(part.kind)}`} data-count={part.kind}>{part.words}</span>
		</span>
	));
	const { open } = summary;
	return (
		<div className="agents-summary" data-agents-summary="true">
			{open === null
				? <p className="agents-counts">{counts}</p>
				: <button type="button" className="agents-counts" data-open-waiting={open.session.id} aria-label={summary.label} onClick={() => onOpen(open.worktree.id, open.session.id)}>{counts}</button>}
			{summary.unread.length > 0 && (
				<button
					type="button"
					className="agents-mark-all"
					data-mark-all-read="true"
					title={connected ? "Mark every finished agent read" : MARK_ALL_READ_OFF}
					aria-disabled={!connected}
					onClick={() => {
						if (connected) onMarkAllRead();
					}}
				>
					Mark all read
				</button>
			)}
		</div>
	);
}

/** The row of a worktree just made comes with the next read of the list: it is scrolled to once it is there. */
function useReveal({ scroller, reveal, repositories, note, onRevealed }: { scroller: RefObject<HTMLDivElement | null>; reveal: string | null; repositories: Repository[] | null; note: () => void; onRevealed: () => void }) {
	useEffect(() => {
		if (reveal === null) return;
		const row = findWorktreeRow(scroller.current, reveal);
		if (row === null) return;
		row.scrollIntoView({ block: "nearest" });
		note();
		onRevealed();
	}, [reveal, repositories]);
}

/** The row of the worktree at this path inside the list, or null while it is not there. */
function findWorktreeRow(list: HTMLElement | null, path: string): Element | null {
	return [...(list?.querySelectorAll("[data-worktree-path]") ?? [])].find(row => row.getAttribute("data-worktree-path") === path) ?? null;
}

const HINTS: Record<HomeHint, string> = {
	ready: "To open Timber like an app, tap Share, then Add to Home Screen. It opens already paired.",
	expired: "To add Timber to the Home Screen, load this page again first, so the app opens already paired.",
};

/** What to do after pairing in Safari (issue 860): Share, Add to Home Screen, or load the page again when the app's code ran out. */
function HomeScreenHint({ home }: { home: HomeView | null }) {
	if (home === null) return null;
	const { hint, onClose, onReload } = home;
	return (
		<section className="home-hint" data-home-hint={hint}>
			<p role="status">{HINTS[hint]}</p>
			{hint === "expired" && <button type="button" className="button-small" onClick={onReload}>Reload</button>}
			<button type="button" className="button-small" aria-label="Close the Home Screen hint" onClick={onClose}>Close</button>
		</section>
	);
}

/** The session that has waited longest for you, and how many more wait. Open goes to its worktree. */
function NeedsYouBanner({ banner, onOpen }: { banner: ReturnType<typeof waitingBanner>; onOpen: (worktreeId: string, sessionId: null) => void }) {
	if (banner === null) return null;
	return (
		<button type="button" className="needs-you" data-session={banner.session.id} onClick={() => onOpen(banner.worktree.id, null)}>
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
