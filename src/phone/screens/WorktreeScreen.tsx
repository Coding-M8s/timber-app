import { type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FileChangeTarget } from "../../shared/file-changes";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { PullRequestList } from "../../shared/pull-requests";
import type { TerminalSession } from "../../shared/terminal";
import type { PhoneAppearance } from "../appearance";
import type { NewWorktreeRun } from "../action-plan";
import type { TerminalDevice } from "../platform";
import { SESSION_CLOSED_NOTE, isUnread, sessionsIn, syncMarkList, worktreeName } from "../phone-format";
import { TAB_LABELS } from "../../mainview/shell";
import { closeTerminalLabel } from "../../mainview/terminal-format";
import { EditIcon } from "../../mainview/components/ChopIcons";
import { useBackCloses } from "../use-back-closes";
import { drawnRowsOf } from "../moves";
import { type BotsState, useBots } from "../use-bots";
import { type Chops, useChops } from "../use-chops";
import { type ContainersState, useContainers } from "../use-containers";
import { useCloseSession } from "../use-close-session";
import { fileSteps } from "../../mainview/file-order";
import type { RecentFilesView } from "../use-recent-files";
import { useFileChange } from "../use-file-change";
import { useFileIcons } from "../use-file-icons";
import { finishSheet, resolveSheet } from "../../shared/conflict-sheets";
import { useConflicts } from "../use-conflicts";
import type { FileDrafts } from "../file-drafts";
import { useFiles } from "../use-files";
import { type PlaceKeeper, type Start, type WorktreePlace, openedPart, spotKeeper, unkeptPlace, unkeptSpot, worktreeStart } from "../places";
import { LIST_PLACES } from "../use-hold-place";
import { useSpot } from "../use-spot";
import { useKeepPlace } from "../use-keep-place";
import type { PhoneReview } from "../review-state";
import { useReviewDiff } from "../use-review-diff";
import { type PullTab, usePullTab } from "../use-pull-tab";
import { type Workflows, useWorkflows } from "../use-workflows";
import { createWorktreeChanges } from "../worktree-changes";
import { type OpeningTab, type PhoneView, type WorktreeTab, moreButton } from "../worktree-views";
import { ActionSheet } from "./ActionSheet";
import { BotsPanel } from "./BotsPanel";
import { BranchSheet, useBranchSheet } from "./BranchSheet";
import { ChangesPanel } from "./ChangesPanel";
import { ChopsPanel } from "./ChopsPanel";
import { ContainersPanel } from "./ContainersPanel";
import { CloseSheet } from "./CloseSheet";
import { useRenameSheet } from "./RenameSheet";
import { CommitHistory } from "./CommitHistory";
import { CommitScreen } from "./CommitScreen";
import type { ConflictActions } from "./ConflictParts";
import { DiffScreen } from "./DiffScreen";
import { FileScreen } from "./FileScreen";
import { FilesPanel } from "./FilesPanel";
import { StartSheets, useStartSheet } from "./StartSheet";
import { TerminalScreen } from "./TerminalScreen";
import { PullLine, PullRequestPanel } from "./PullRequestPanel";
import { ReviewPanel } from "./ReviewPanel";
import { WorkflowsPanel } from "./WorkflowsPanel";
import { ViewsSheet } from "./ViewsSheet";
import { SleepingSessions } from "./SleepingSessions";
import { BranchButton, Chevron, ClearIcon, ConnectionStatus, HeaderButtons, Marks, SessionIcon, SessionStatusLine, type Status } from "./parts";

export interface WorktreeScreenProps {
	engine: PhoneEngine;
	/** A session of the worktree to open on the Terminal screen at once: its mark on the Workspace list was pressed. */
	openSession?: string | undefined;
	repository: Repository;
	worktree: Worktree;
	/** What orders the Workspace list, whose order the Containers view's groups keep. Without it they are as Git lists them. */
	list?: Parameters<typeof drawnRowsOf>[0] | undefined;
	sessions: readonly TerminalSession[];
	status: Status;
	/** Goes up whenever the app reads the workspace again. The Changes list is read again with it. */
	reloadTick: number;
	/** The page's light or dark choice, which the Terminal screen's xterm draws in. */
	appearance: PhoneAppearance;
	/** The phone's dictation (issue 461), clipboard (issue 810), and text size store (issue 811), for the Terminal screen. Absent means none. */
	device?: TerminalDevice | undefined;
	/** Where this phone keeps edits of files that are not saved yet (issue 823). */
	drafts: FileDrafts;
	onBack: () => void;
	/** Back from the Terminal screen of the session it opened on goes where `onBack` does, as for a worker opened from the Orchestration board (issue 1093). */
	leaveFromSession?: boolean | undefined;
	/** Read the repository's worktrees again, as after a commit, a pull, or a push. */
	onReload: () => void;
	/** A session the start sheet or another sheet started, to put in the page's list. The screen opens its terminal. */
	onSession: (session: TerminalSession) => void;
	/** Start a new branch from this worktree's, on the New worktree screen (issue 820). `session` is the one whose terminal was open, to come back to. */
	onNewBranch: (session: string | undefined) => void;
	/** Open a session of another worktree, in that worktree: one a bot started (issue 917). */
	onOpenElsewhere: (session: TerminalSession) => void;
	/** Whether the worktree is snoozed, so one button wakes its sleeping sessions (issue 1221). */
	snoozed?: boolean;
	/** It waits to be removed or is being removed (issue 1346), so Done is off. */
	removing?: boolean;
	/** Done removed this worktree (issue 458): go to Workspace, whatever this screen was opened from, and read the repository again. Called also when the list lost the worktree first, and this screen is gone. */
	onRemoved: (notice: string | null) => void;
	/** This repository's pull requests, as the Workspace list has them (issue 819). Undefined before the first read. */
	pullRequests?: PullRequestList | undefined;
	/** A workflow was started here (issue 918): the page shows its notes and keeps its agent's wait for setup, if it has one, as after New worktree. */
	onWorkflowStarted: (run: Pick<NewWorktreeRun, "notes" | "waiting">) => void;
	/** Go to New worktree with this workflow picked. */
	onNewWorktree: (workflow: string) => void;
	/** The tab to open on, when a row's pull request or its sessions were pressed, or New worktree goes back to Workflows. Without it, the one last shown. */
	initialTab?: OpeningTab | undefined;
	/** The files opened lately in each worktree, and a way to remember one (issue 915). Absent, none are kept. */
	recentFiles?: RecentFilesView | undefined;
	/** The Review tab's state for this desktop (issue 1520). */
	review: PhoneReview;
	/** Where the person left off in this worktree (issue 911, src/phone/places.ts), read once. Absent, as in the demo, means a blank one that is not kept. */
	place?: PlaceKeeper | undefined;
	/** The app came back to this screen by itself, so it shows exactly what it showed. */
	restored?: boolean | undefined;
}

/**
 * One worktree: its sessions, each of which opens on the Terminal screen (issue 450), and its changes with a
 * read-only diff of each file, and Commit with Pull and Push (issue 454), and Files, a tree with a search by
 * name and a preview of each file (issue 822), which can be edited and saved (issue 823). The Sessions tab's plus opens the start sheet (issue 950), and the header's
 * Branch button opens Rebase, New branch (issue 820), Open pull request (issue 807), and Done (issue 458), over the Terminal screen too. Each session has an x
 * that closes it, after a question when it runs (issue 813). A session closed while open here goes back to the list
 * with a note. More, at the end of the tabs, opens the other views of the desktop's side panel (issue 916).
 */
export function WorktreeScreen(props: WorktreeScreenProps) {
	const { engine, repository, worktree, list, sessions, status, reloadTick, appearance, device, onBack, onReload, onNewBranch, onRemoved, onWorkflowStarted, onNewWorktree, onOpenElsewhere, onSession, snoozed, pullRequests, recentFiles, drafts, removing = false } = props;
	const { place, start } = useStart(props);
	const { chosen, tab, reviewed, setTab } = useTab(props, start.tab);
	const { shownSession, closedNote, open, fresh, started, opened, closeShown, hideShown } = useShownSession(props, start.session, place);
	const onChanges = tab === "changes";
	const changes = useChanges(engine, repository, worktree, status, onChanges, reloadTick, place, start.diff);
	const { commit } = changes;
	const conflicts = useConflicts(engine, status, () => {
		changes.load();
		onReload();
	});
	const files = useFiles({ engine, repository: repository.path, worktree: worktree.path, active: tab === "files", reloadTick, recents: recentFiles, place, start: start.file });
	const icons = useFileIcons(tab === "files", appearance);
	const fileDiff = useFileDiff(engine, repository, worktree, files.opened, reloadTick);
	const lists = useRepositoryLists(engine, repository.path, tab, status, reloadTick);
	const pull = usePullTab({ engine, repository, worktree, list: pullRequests, shown: tab === "pull-request", status, place });
	const showing = showingOf(shownSession !== null, files.opened !== null, changes.opened !== null);
	useEffect(() => place.change({ tab: chosen, showing }), [place, chosen, showing]);

	const branch = useBranchSheet();
	const views = useViewsSheet(setTab);

	const { reviewPanel, lineDiff } = useReviewViews(props, place, tab, shownSession, opened);
	const over = screenOver({ lineDiff, engine, repository, worktree, status, reloadTick, appearance, device, drafts, onReload, shownSession, fresh, close: closeShown, changes, files, commit, onChanges, onBranch: branch.open, place, ...fileDiff });
	const panels = () => tabPanels({ engine, repository, worktree, ordered: orderedRows(list, repository), removal: conflicts.permissions?.removal !== false, clipboard: device?.clipboard, sessions, closedNote, connected: status !== "not-connected", open, changes, conflicts, files, icons, commit, started, opened, onReload, pullRequests, pull, ...lists, onWorkflowStarted, onNewWorktree, onOpenElsewhere, place, drafts, woken: onSession, snoozed: snoozed === true, reviewPanel });
	// The Branch sheet is drawn over whichever screen is shown, and stays when the session under it is closed on the desktop.
	return (
		<>
			{over ?? (
				<main className="screen" data-screen="worktree" data-worktree={worktree.id}>
					<WorktreeHeader repository={repository} worktree={worktree} status={status} onBack={onBack} onBranch={branch.open} />
					<PullLine worktree={worktree} list={pullRequests} sessions={sessions} onOpen={() => setTab("pull-request")} />
					<Tabs tab={tab} reviewed={reviewed} onTab={setTab} onMore={views.open} />
					{panels()[tab]}
					{views.sheet}
				</main>
			)}
			<BranchSheet engine={engine} repository={repository} worktree={worktree} branch={branch} onSession={opened} onNewBranch={() => onNewBranch(shownSession?.id)} onReload={onReload} onChanges={() => { hideShown(); setTab("changes"); }} sessions={sessions} permissions={conflicts.permissions} drafts={drafts} connected={status !== "not-connected"} removing={removing} pullRequests={pullRequests} onRemoved={onRemoved} />
			<ConflictSheetView conflicts={conflicts} />
		</>
	);
}

/** A repository's worktrees as the Workspace list draws them, its arenas' attempts after the rest. */
function orderedRows(list: WorktreeScreenProps["list"], repository: Repository): readonly Worktree[] {
	if (list === undefined) return repository.worktrees;
	const { plain, arenas } = drawnRowsOf(list, repository);
	return [...plain, ...arenas.flatMap(arena => arena.rows.map(row => row.worktree))];
}

/** The chosen tab, and the one shown: a branch whose review went, or a place left on one that has none now, shows Sessions. */
function useTab({ review, worktree }: WorktreeScreenProps, start: WorktreeTab) {
	const [chosen, setTab] = useState<WorktreeTab>(start);
	const reviewed = useHasReview(review, worktree);
	const tab: WorktreeTab = chosen === "review" && !reviewed ? "sessions" : chosen;
	return { chosen, tab, reviewed, setTab };
}

/** The Review tab (issue 1520), and the diff a finding's `path:line` opened, drawn over it while the tab shows with no session over it. */
function useReviewViews({ engine, repository, worktree, sessions, status, reloadTick, review, device }: WorktreeScreenProps, place: PlaceKeeper, tab: WorktreeTab, session: unknown, onSent: (session: TerminalSession) => void) {
	const diff = useReviewDiff(engine, repository.path, worktree.path, status !== "not-connected", tab === "review" && session === null);
	const reviewPanel = <ReviewPanel review={review} repository={repository} worktree={worktree} status={status} reloadTick={reloadTick} onOpenLine={diff.open} spot={spotKeeper(place, "review")}
		send={{ engine, sessions, clipboard: device?.clipboard, onSent }}
		onSeen={round => {
			if (worktree.branch !== null) engine.reviewSeen({ repository: repository.path, branch: worktree.branch, round });
		}} />;
	const lineDiff = tab === "review" && session === null && diff.opened !== null
		? <DiffScreen engine={engine} {...diff.opened} backLabel="Back to Review" onBack={diff.close} onGone={diff.close} status={status} reloadTick={reloadTick} />
		: null;
	return { reviewPanel, lineDiff };
}

/** The sheet of a conflict action: a side to keep, Continue, or Abort, with the commands the desktop would run. */
function ConflictSheetView({ conflicts }: { conflicts: ReturnType<typeof useConflicts> }) {
	const { sheet, running, outcome, run, close } = conflicts;
	if (sheet === null) return null;
	return (
		<ActionSheet
			key={`${sheet.name} ${sheet.title}`} name={sheet.name} title={sheet.title} notes={sheet.notes} command={sheet.commands.join("\n")}
			blocker={sheet.blocker} outcome={outcome} running={running} runLabel={sheet.label} danger={sheet.danger} onRun={run} onCancel={close}
		/>
	);
}

/** What the views without a tab list of the repository: its chops, its bots (issue 917), its workflows, and its containers (issue 1621). Each is read while its view shows. */
function useRepositoryLists(engine: PhoneEngine, repository: string, tab: WorktreeTab, status: Status, reloadTick: number): { chops: Chops; bots: BotsState; workflows: Workflows; containers: ContainersState } {
	const chops = useChops(engine, repository, tab === "chops", reloadTick);
	const bots = useBots({ engine, repository, shown: tab === "bots", status });
	const workflows = useWorkflows(engine, repository, tab === "workflows", reloadTick);
	const containers = useContainers({ engine, repository, shown: tab === "containers", status });
	return { chops, bots, workflows, containers };
}

/** The open file's own change, and the path of the file whose diff is open over it (issue 915), if any, which is forgotten with the file. */
function useFileDiff(engine: PhoneEngine, repository: Repository, worktree: Worktree, opened: ReturnType<typeof useFiles>["opened"], reloadTick: number) {
	const fileChange = useFileChange(engine, repository.path, worktree.path, opened?.path ?? null, reloadTick);
	const fileOpen = opened !== null;
	const [diffOf, setDiffOf] = useState<string | null>(null);
	useEffect(() => {
		if (!fileOpen) setDiffOf(null);
	}, [fileOpen]);
	return { fileChange, diffOf, setDiffOf };
}

/** The Views sheet behind More (issue 916), which the back gesture closes: opening it, and what it draws. */
function useViewsSheet(onChoose: (view: PhoneView) => void) {
	const [shown, setShown] = useState(false);
	const close = () => setShown(false);
	useBackCloses(shown, () => {
		close();
		return true;
	});
	const choose = (view: PhoneView) => {
		close();
		onChoose(view);
	};
	return { open: () => setShown(true), sheet: shown ? <ViewsSheet onClose={close} onChoose={choose} /> : null };
}

/** The worktree's place, and what the screen starts with. What was asked for by name is opened as by a tap. */
function useStart({ place: kept, openSession, initialTab, restored, sessions, worktree }: WorktreeScreenProps): { place: PlaceKeeper; start: Start } {
	const [made] = useState(() => {
		const place = kept ?? unkeptPlace();
		if (openSession !== undefined) place.change(openedPart(place.now(), { session: openSession }));
		const listed = (id: string) => sessionsIn(sessions, worktree).some(session => session.id === id);
		return { place, start: worktreeStart(place.now(), { restored, session: openSession, tab: initialTab }, listed) };
	});
	return made;
}

/** Whether the Review tab shows: the branch has a review, as the listing says, or one was already read. */
function useHasReview(review: PhoneReview, worktree: Worktree): boolean {
	const held = () => review.snapshot().reviewTabs[worktree.id]?.record?.round != null;
	const read = useSyncExternalStore(review.subscribe, held, held);
	return read || worktree.review != null;
}

/** What is over the tabs: a session covers a file or a diff. */
const showingOf = (session: boolean, file: boolean, diff: boolean): WorktreePlace["showing"] => session ? "session" : file ? "file" : diff ? "diff" : null;

/** Every tab's panel; only the chosen tab's is drawn. */
function tabPanels(view: {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	ordered: readonly Worktree[];
	/** Whether this phone may remove containers. */
	removal: boolean;
	clipboard: TerminalDevice["clipboard"];
	containers: ContainersState;
	sessions: readonly TerminalSession[];
	closedNote: boolean;
	connected: boolean;
	open: (id: string) => void;
	changes: ReturnType<typeof useChanges>;
	conflicts: ReturnType<typeof useConflicts>;
	files: ReturnType<typeof useFiles>;
	icons: ReturnType<typeof useFileIcons>;
	commit: ChangesView["commit"];
	started: (session: TerminalSession, fresh: boolean) => void;
	/** A session that joins the list and stays shut, as each of Wake does. */
	woken: (session: TerminalSession) => void;
	snoozed: boolean;
	/** For a session that opens without the focus on its field, such as a chop's or a workflow's. */
	opened: (session: TerminalSession) => void;
	onReload: () => void;
	pullRequests: PullRequestList | undefined;
	pull: PullTab;
	chops: Chops;
	bots: BotsState;
	workflows: Workflows;
	onWorkflowStarted: (run: Pick<NewWorktreeRun, "notes" | "waiting">) => void;
	onNewWorktree: (workflow: string) => void;
	onOpenElsewhere: (session: TerminalSession) => void;
	place: PlaceKeeper;
	drafts: FileDrafts;
	reviewPanel: ReactNode;
}): Record<WorktreeTab, ReactNode> {
	const { engine, repository, worktree, ordered, removal, clipboard, containers, sessions, closedNote, connected, open, changes, conflicts, files, icons, commit, started, opened, onReload, pullRequests, pull, chops, bots, workflows, onWorkflowStarted, onNewWorktree, onOpenElsewhere, place: kept, drafts, woken, snoozed, reviewPanel } = view;
	const place = { repository: repository.path, worktree: worktree.path };
	const conflictActions = {
		allowed: conflicts.allowed,
		note: conflicts.note,
		onSide: (...[operation, file, side]: Parameters<ConflictActions["onSide"]>) => conflicts.open(resolveSheet(place, operation, file, side)),
		onFinish: (...[operation, action]: Parameters<ConflictActions["onFinish"]>) => conflicts.open(finishSheet(place, operation, action)),
	};
	// The desktop tells of its own write too; this reads at once, also when it cannot watch the worktree.
	const discarded = () => {
		changes.load();
		onReload();
	};
	const discard = { engine, place, drafts, allowed: conflicts.permissions?.removal ?? null, onDiscarded: discarded };
	return {
		sessions: <SessionsPanel engine={engine} repository={repository} worktree={worktree} sessions={sessionsIn(sessions, worktree)} closedNote={closedNote} connected={connected} onOpen={open} onSession={started} onWoken={woken} onReload={onReload} place={kept} snoozed={snoozed} />,
		changes: <ChangesPanel key={changes.compare.shown} read={changes.read} onRefresh={changes.load} onOpen={changes.setOpened} onCommit={commit.start} onHistory={changes.history.open} note={commit.note} spot={changes.spot} compare={changes.compare} conflicts={conflictActions} discard={discard} />,
		files: <FilesPanel files={files} icons={icons} />,
		chops: <ChopsPanel engine={engine} repository={repository} worktree={worktree} sessions={sessions} chops={chops} onSession={opened} />,
		bots: <BotsPanel bots={bots} sessions={sessions.filter(session => repository.worktrees.some(each => each.id === session.worktree))} onOpenSession={session => session.worktree === worktree.id ? open(session.id) : onOpenElsewhere(session)} />,
		workflows: <WorkflowsPanel engine={engine} repository={repository} worktree={worktree} workflows={workflows} onSession={opened} onWorkflowStarted={onWorkflowStarted} onNewWorktree={onNewWorktree} />,
		containers: <ContainersPanel key={repository.path} engine={engine} repository={repository.path} worktrees={ordered} containers={containers} removal={removal} clipboard={clipboard} />,
		"pull-request": <PullRequestPanel worktree={worktree} list={pullRequests} pull={pull} />,
		review: reviewPanel,
	};
}

/**
 * The session shown on the Terminal screen (`useOpenSession`), and the one started from this screen last, whose field
 * takes the focus once it can be typed in (issue 950). `started` takes whether the start sheet started it; `opened` is
 * for another sheet, such as a rebase's shell, whose session opens without the focus; `closeShown` goes back from a
 * terminal, which opened again later was not just started, or leaves the worktree (`leaveFromSession`).
 */
function useShownSession({ sessions, onSession, onBack, leaveFromSession, openSession: from }: WorktreeScreenProps, openSession: string | null, place: PlaceKeeper) {
	const { shownSession, closedNote, open, close } = useOpenSession(sessions, openSession, place);
	const [fresh, setFresh] = useState<string | null>(null);
	const started = startedBy(onSession, open, setFresh);
	const opened = (session: TerminalSession) => started(session, false);
	const closeShown = () => {
		if (leaveFromSession && shownSession?.id === from) return onBack();
		setFresh(null);
		close();
	};
	// `hideShown` takes the terminal away and stays on the worktree, wherever it was opened from.
	return { shownSession, closedNote, open, fresh, started, opened, closeShown, hideShown: close };
}

/** What a session just started does: tell the app, open its terminal, and, when `fresh` (the start sheet started it), mark it as the one whose field takes the focus. */
const startedBy = (onSession: (session: TerminalSession) => void, open: (id: string) => void, setFresh: (id: string | null) => void) => (session: TerminalSession, fresh: boolean) => {
	onSession(session);
	setFresh(fresh ? session.id : null);
	open(session.id);
};

/** What a session, a commit, or a diff puts over the worktree's tabs, or null when the tabs show. */
function screenOver(view: {
	/** The diff a finding opened over the Review tab (`useReviewViews`), which covers the screen. */
	lineDiff: ReactNode;
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	status: Status;
	reloadTick: number;
	appearance: PhoneAppearance;
	device: TerminalDevice | undefined;
	drafts: FileDrafts;
	onReload: () => void;
	shownSession: TerminalSession | null;
	/** The session started from this screen last, if any: its field takes the focus. */
	fresh: string | null;
	close: () => void;
	changes: ReturnType<typeof useChanges>;
	/** The Files tab's state, which holds a file open only while that tab is shown. */
	files: ReturnType<typeof useFiles>;
	commit: ChangesView["commit"];
	/** Whether the Changes tab is open, the only one the Commit screen shows over. */
	onChanges: boolean;
	/** Open the Branch sheet, from the Terminal screen's header. */
	onBranch: () => void;
	/** The File screen's Diff button: the diff it offers, and the path of the file whose diff is open. */
	fileChange: ReturnType<typeof useFileChange>;
	diffOf: string | null;
	setDiffOf: (path: string | null) => void;
	place: PlaceKeeper;
}): ReactNode {
	const { engine, repository, worktree, status, reloadTick, appearance, device, drafts, onReload, shownSession, fresh, close, changes, files, commit, onChanges, onBranch, fileChange, diffOf, setDiffOf, place } = view;
	if (view.lineDiff !== null) return view.lineDiff;
	if (shownSession !== null) {
		return <TerminalScreen key={shownSession.id} engine={engine} worktree={worktree} session={shownSession} status={status} appearance={appearance} device={{ ...device, spot: spotKeeper(place, "session", () => place.now().session === shownSession.id) }} focusField={fresh === shownSession.id} onBack={close} onBranch={onBranch} />;
	}
	if (onChanges && commit.shown !== null) {
		const changed = () => {
			changes.load();
			onReload();
		};
		return <CommitScreen engine={engine} repository={repository} worktree={worktree} read={commit.shown} status={status} onBack={commit.cancel} onCommitted={commit.committed} onChanged={changed} />;
	}
	if (files.opened !== null) return fileOver({ engine, repository, worktree, status, reloadTick, device, drafts, files, fileChange, diffOf, setDiffOf, opened: files.opened });
	return changesOver({ engine, repository, worktree, status, reloadTick, changes });
}

/** What the Changes tab puts over itself: the commit history (issue 818), or the diff of the file open on its list. */
function changesOver(view: { engine: PhoneEngine; repository: Repository; worktree: Worktree; status: Status; reloadTick: number; changes: ChangesView }): ReactNode {
	const { engine, repository, worktree, status, reloadTick, changes } = view;
	if (!changes.history.shown) return diffOver(view);
	return <CommitHistory engine={engine} repository={repository} worktree={worktree} status={status} reloadTick={reloadTick} onBack={changes.history.close} />;
}

/** The Diff screen of the file open on the Changes list, or null when none is. */
function diffOver(view: { engine: PhoneEngine; status: Status; reloadTick: number; changes: ChangesView }): ReactNode {
	const { engine, status, reloadTick, changes } = view;
	const { request, opened, setOpened } = changes;
	if (opened === null) return null;
	const listed = changes.read.result?.outcome === "read" ? changes.read.result.files : null;
	return <DiffScreen key={`${opened.area}\0${opened.path}\0${opened.previousPath ?? ""}`} engine={engine} request={request} target={opened} listed={listed} onBack={() => setOpened(null)} onStep={setOpened} onGone={changes.goneFromDiff} kept={{ restored: changes.restored, spot: changes.diffSpot ?? unkeptSpot }} status={status} reloadTick={reloadTick} />;
}

/** The File screen, or the diff the Diff button opened over it (issue 915). */
function fileOver(view: {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	status: Status;
	reloadTick: number;
	device: TerminalDevice | undefined;
	drafts: FileDrafts;
	files: ReturnType<typeof useFiles>;
	fileChange: ReturnType<typeof useFileChange>;
	diffOf: string | null;
	setDiffOf: (path: string | null) => void;
	opened: NonNullable<ReturnType<typeof useFiles>["opened"]>;
}): ReactNode {
	const { engine, repository, worktree, status, reloadTick, device, drafts, files, fileChange, diffOf, setDiffOf, opened: file } = view;
	const offer = fileChange.offer;
	if (diffOf === file.path && offer !== null) {
		const gone = () => {
			setDiffOf(null);
			fileChange.again();
		};
		return <DiffScreen key={`${offer.target.area}\0${offer.target.path}`} engine={engine} request={offer.list.request} target={offer.target} listed={offer.list.files} backLabel="Back to the file" onBack={() => setDiffOf(null)} onGone={gone} status={status} reloadTick={reloadTick} />;
	}
	return <FileScreen key={file.path} engine={engine} repository={repository.path} worktree={worktree.path} path={file.path} line={file.line} steps={fileSteps(file.order, file.path)} onStep={files.step} device={device} onDiff={offer === null ? undefined : () => setDiffOf(file.path)} changesRead={fileChange.settled} top={files.fileTop} onBack={files.close} onGone={files.onGone} status={status} reloadTick={reloadTick} drafts={drafts} onSaved={fileChange.again} />;
}

type ChangesView = ReturnType<typeof useChanges>;

/**
 * Thin React adapter over `createWorktreeChanges` (`../worktree-changes.ts`). Only the Commit screen's UI state
 * (`committing`, `note`) and whether the commit history is open stay in React.
 */
function useChanges(engine: PhoneEngine, repository: Repository, worktree: Worktree, status: Status, onChanges: boolean, reloadTick: number, place: PlaceKeeper, start: FileChangeTarget | null) {
	const [store] = useState(() => createWorktreeChanges({ engine, repository: repository.path, worktree: worktree.path, place, startDiff: start, active: onChanges, reloadTick }));
	const snap = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
	const connected = status === "connected";
	useEffect(() => {
		store.sync({ engine, active: onChanges, connected, reloadTick });
	}, [store, engine, onChanges, connected, reloadTick]);
	useEffect(() => () => store.dispose(), [store]);

	const [committing, setCommitting] = useState(false);
	const [note, setNote] = useState<string | null>(null);
	const [historyOpen, setHistoryOpen] = useState(false);
	const setOpened = useCallback((target: FileChangeTarget | null) => {
		if (target === null) store.closeDiff();
		else store.openDiff(target);
	}, [store]);

	return {
		request: snap.request,
		read: snap.read,
		load: store.load,
		// A diff shows only on the Changes tab. The module keeps it while another tab is shown, so coming back draws it at once.
		opened: onChanges ? snap.opened : null,
		diffSpot: onChanges ? snap.diffSpot : null,
		restored: snap.restored,
		setOpened,
		spot: snap.spot,
		goneFromDiff: store.diffGone,
		compare: { shown: snap.shown, unavailable: snap.unavailable, onChoose: store.choose },
		commit: {
			shown: committing ? snap.commitRead : null,
			note,
			start: () => {
				setNote(null);
				setCommitting(true);
			},
			cancel: () => setCommitting(false),
			committed: (said: string) => {
				setCommitting(false);
				setNote(said);
			},
		},
		history: {
			shown: onChanges && historyOpen,
			open: () => setHistoryOpen(true),
			close: () => setHistoryOpen(false),
		},
	};
}

/** The tabs, with Review when the branch has a review, which scroll sideways when they do not fit, and More after them, which never scrolls away. */
function Tabs({ tab, reviewed, onTab, onMore }: { tab: WorktreeTab; reviewed: boolean; onTab: (tab: WorktreeTab) => void; onMore: () => void }) {
	const more = moreButton(tab);
	const row = useRef<HTMLDivElement>(null);
	// On a narrow phone the row scrolls, and the pull request's tab can be chosen from the line above it or a row: its name is brought into view.
	useEffect(() => {
		row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [tab]);
	return (
		<div className="tabs-row">
			<div ref={row} className="tabs" role="tablist">
				<button type="button" role="tab" className="tab" aria-selected={tab === "sessions"} onClick={() => onTab("sessions")}>Sessions</button>
				<button type="button" role="tab" className="tab" aria-selected={tab === "changes"} onClick={() => onTab("changes")}>Changes</button>
				<button type="button" role="tab" className="tab" aria-selected={tab === "files"} onClick={() => onTab("files")}>Files</button>
				<button type="button" role="tab" className="tab" data-tab="pull-request" aria-selected={tab === "pull-request"} onClick={() => onTab("pull-request")}>{TAB_LABELS["pull-request"]}</button>
				{reviewed && <button type="button" role="tab" className="tab" data-tab="review" aria-selected={tab === "review"} onClick={() => onTab("review")}>{TAB_LABELS.review}</button>}
			</div>
			<button type="button" className="tabs-more" data-action="views" data-shown={more.shown} aria-haspopup="dialog" aria-label={more.shown ? `${more.label}, more views` : "More views"} onClick={onMore}>{more.label}</button>
		</div>
	);
}

/**
 * The session open on the Terminal screen, if any, from the desktop's list as it is now. Once the open session is
 * gone from the list, closed on the desktop or from another phone, the screen goes back to the list and says so.
 */
function useOpenSession(sessions: readonly TerminalSession[], initial: string | null, place: PlaceKeeper) {
	const [openId, setOpenId] = useState<string | null>(initial);
	const [closedNote, setClosedNote] = useState(false);
	const shownSession = openId === null ? null : sessions.find(session => session.id === openId) ?? null;
	useEffect(() => {
		if (openId !== null && shownSession === null) {
			setOpenId(null);
			setClosedNote(true);
		}
	}, [openId, shownSession]);
	const open = useCallback((id: string) => {
		place.change(openedPart(place.now(), { session: id }));
		setClosedNote(false);
		setOpenId(id);
	}, [place]);
	const close = useCallback(() => setOpenId(null), []);
	return { shownSession, closedNote, open, close };
}

function WorktreeHeader({ repository, worktree, status, onBack, onBranch }: { repository: Repository; worktree: Worktree; status: Status; onBack: () => void; onBranch: () => void }) {
	return (
		<header className="header worktree-header">
			<button type="button" className="back" aria-label="Back to Workspace" onClick={onBack}>
				<Chevron back size={20} />
			</button>
			<div className="worktree-title">
				<h1>{worktreeName(worktree)}</h1>
				<span className="row-detail">{repository.name}<Marks marks={syncMarkList(worktree)} /></span>
			</div>
			<BranchButton onOpen={onBranch} />
			<HeaderButtons />
			<ConnectionStatus status={status} />
		</header>
	);
}

/** Why Mark read does nothing while the phone has no connection. */
const MARK_READ_OFF = "Not connected to Timber, so nothing can be marked read.";

/** Why the plus does nothing while the phone has no connection. */
const START_OFF = "Not connected to Timber, so no session can start.";

/** The plus that opens the start sheet (issue 950): small at the end of the Sessions heading, large in the middle of an empty tab. Off, with the reason, while not connected. */
function StartButton({ large, connected, onOpen }: { large: boolean; connected: boolean; onOpen: () => void }) {
	const size = large ? 28 : 14;
	return (
		<button
			type="button"
			className={large ? "start-plus start-plus-large" : "start-plus"}
			data-start-session={large ? "large" : "small"}
			aria-label="Start a session"
			title={connected ? "Start a session" : START_OFF}
			aria-disabled={!connected}
			onClick={() => {
				if (connected) onOpen();
			}}
		>
			<svg aria-hidden="true" width={size} height={size} viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
				<path d="M7 1.5v11M1.5 7h11" />
			</svg>
		</button>
	);
}

/** The Sessions list's scroller, put back where the person left it (issue 911) and kept in place. */
function useSessionsList(place: PlaceKeeper) {
	const list = useRef<HTMLDivElement>(null);
	useSpot(list, spotKeeper(place, "sessions"), true, LIST_PLACES);
	useKeepPlace(list);
	return list;
}

/** A tap on a sleeping session opens what it woke; Wake all stays on the list. */
const woke = (onSession: (session: TerminalSession, fresh: boolean) => void, onWoken: (session: TerminalSession) => void) =>
	(session: TerminalSession, opens: boolean) => opens ? onSession(session, false) : onWoken(session);

/** The sessions that run in the worktree, each with its x, or that there are none, with the button that starts one. */
function OpenSessions({ engine, sessions, connected, closing, onStart, onOpen }: { engine: PhoneEngine; sessions: readonly TerminalSession[]; connected: boolean; closing: ReturnType<typeof useCloseSession>; onStart: () => void; onOpen: (id: string) => void }) {
	const renaming = useRenameSheet(engine, sessions, connected);
	if (sessions.length === 0) {
		return (
			<div className="start-empty">
				<StartButton large connected={connected} onOpen={onStart} />
				<p className="empty">No sessions are open in this worktree.</p>
			</div>
		);
	}
	return (
		<>
			<div className="sessions-head">
				<div className="group-name">Sessions</div>
				<StartButton large={false} connected={connected} onOpen={onStart} />
			</div>
			{sessions.map(session => <SessionRow key={session.id} session={session} connected={connected} closing={closing.closing.includes(session.id)} onOpen={() => onOpen(session.id)} onRead={() => void engine.seeTerminal(session.id)} onRename={() => renaming.open(session.id)} onClose={() => closing.press(session)} />)}
			{renaming.sheet}
		</>
	);
}

function SessionsPanel({ engine, repository, worktree, sessions, closedNote, connected, onOpen, onSession, onWoken, onReload, place, snoozed }: { engine: PhoneEngine; repository: Repository; worktree: Worktree; place: PlaceKeeper; snoozed: boolean; onWoken: (session: TerminalSession) => void; sessions: readonly TerminalSession[]; closedNote: boolean; connected: boolean; onOpen: (id: string) => void; onSession: (session: TerminalSession, fresh: boolean) => void; onReload: () => void }) {
	const list = useSessionsList(place);
	const closing = useCloseSession(engine, sessions);
	const { asking } = closing;
	const start = useStartSheet();
	return (
		<div ref={list} className={sessions.length === 0 ? "scroller sessions-empty" : "scroller"} role="tabpanel">
			{closedNote && <p className="note" role="status">{SESSION_CLOSED_NOTE}</p>}
			{closing.listProblem !== null && <p className="repository-problem" role="alert" data-problem="close">{closing.listProblem}</p>}
			<OpenSessions engine={engine} sessions={sessions} connected={connected} closing={closing} onStart={start.open} onOpen={onOpen} />
			<SleepingSessions snoozed={snoozed} onFresh={start.open} engine={engine} repository={repository.path} worktree={worktree} sessions={sessions} connected={connected} onSession={woke(onSession, onWoken)} />
			<StartSheets engine={engine} repository={repository} worktree={worktree} sheet={start} onSession={onSession} onReload={onReload} />
			{asking !== null && <CloseSheet session={asking} running={closing.closing.includes(asking.id)} problem={closing.sheetProblem} onClose={closing.confirm} onCancel={closing.cancel} />}
		</div>
	);
}

/**
 * A session, with its status in the desktop's words and color, live; a session with no status mark, such as a plain
 * shell, says what it is. An unread Done, Error, or crash has Mark read beside the row (issue 815); a read one says
 * "seen" in the quiet color, as the desktop's words do. Then a pencil renames it (issue 1493), and last an x closes it
 * (issue 813), off while that is running.
 */
export function SessionRow({ session, connected, closing, onOpen, onRead, onRename, onClose }: { session: TerminalSession; connected: boolean; closing: boolean; onOpen: () => void; onRead: () => void; onRename: () => void; onClose: () => void }) {
	const label = closeTerminalLabel(session);
	return (
		<div className="session-item">
			<button type="button" className="row session" data-session={session.id} onClick={onOpen}>
				<SessionIcon session={session} />
				<span className="row-text">
					<span className="row-name">{session.name}</span>
					<SessionStatusLine session={session} />
				</span>
				<Chevron />
			</button>
			{isUnread(session) && (
				<button
					type="button"
					className="session-mark-read"
					data-mark-read={session.id}
					aria-label={`Mark ${session.name} read`}
					title={connected ? `Mark ${session.name} read` : MARK_READ_OFF}
					aria-disabled={!connected}
					onClick={() => {
						if (connected) onRead();
					}}
				>
					Mark read
				</button>
			)}
			<button type="button" className="session-rename-open" data-rename-session={session.id} aria-label={`Rename ${session.name}`} title={`Rename ${session.name}`} onClick={onRename}>
				<EditIcon />
			</button>
			<button type="button" className="session-close" data-close-session={session.id} aria-label={label} title={label} disabled={closing} onClick={onClose}>
				<ClearIcon />
			</button>
		</div>
	);
}
