import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Comparison, FileChangeTarget, FileChangesRequest, FileChangesResult } from "../../shared/file-changes";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { PullRequestList } from "../../shared/pull-requests";
import type { TerminalSession } from "../../shared/terminal";
import { describeShownStatus } from "../../shared/session-status";
import type { PhoneAppearance } from "../appearance";
import type { ReadChanges } from "../commit-plan";
import type { TerminalDevice } from "../platform";
import { baseFellBack, compareView } from "../changes-compare";
import { SESSION_CLOSED_NOTE, sessionKindLabel, sessionStatus, sessionsIn, statusClass, syncMarkList, worktreeName } from "../phone-format";
import { TAB_LABELS } from "../../mainview/shell";
import { useFiles } from "../use-files";
import { useKeepPlace } from "../use-keep-place";
import { type PullTab, usePullTab } from "../use-pull-tab";
import { useRead } from "../use-read";
import { ActionsPanel } from "./ActionsPanel";
import { ChangesPanel } from "./ChangesPanel";
import { CommitScreen } from "./CommitScreen";
import { DiffScreen } from "./DiffScreen";
import { FileScreen } from "./FileScreen";
import { FilesPanel } from "./FilesPanel";
import { TerminalScreen } from "./TerminalScreen";
import { PullLine, PullRequestPanel } from "./PullRequestPanel";
import { Chevron, ConnectionStatus, Marks, SessionIcon, type Status } from "./parts";

export interface WorktreeScreenProps {
	engine: PhoneEngine;
	/** A session of the worktree to open on the Terminal screen at once: its mark on the Workspace list was pressed. */
	openSession?: string | undefined;
	repository: Repository;
	worktree: Worktree;
	sessions: readonly TerminalSession[];
	status: Status;
	/** Goes up whenever the app reads the workspace again. The Changes list is read again with it. */
	reloadTick: number;
	/** The page's light or dark choice, which the Terminal screen's xterm draws in. */
	appearance: PhoneAppearance;
	/** The phone's dictation (issue 461), clipboard (issue 810), and text size store (issue 811), for the Terminal screen. Absent means none. */
	device?: TerminalDevice | undefined;
	onBack: () => void;
	/** Read the repository's worktrees again, as after a commit, a pull, or a push. */
	onReload: () => void;
	/** A session the Actions tab started, to put in the page's list. The screen opens its terminal. */
	onSession: (session: TerminalSession) => void;
	/** Open the New worktree screen for this repository. */
	onNewWorktree: () => void;
	/** This repository's pull requests, as the Workspace list has them (issue 819). Undefined before the first read. */
	pullRequests?: PullRequestList | undefined;
	/** The tab to open on, when a row's pull request was pressed. Without it, Sessions. */
	initialTab?: "pull-request" | undefined;
}

type Tab = "sessions" | "changes" | "files" | "actions" | "pull-request";

/**
 * One worktree: its sessions, each of which opens on the Terminal screen (issue 450), and its changes with a
 * read-only diff of each file, and Commit with Pull and Push (issue 454), and Files, a read-only tree with a search by
 * name and a preview of each file (issue 822), and Actions: New worktree, a shell, Run setup,
 * Rebase, and Open pull request (issue 455). A session
 * closed on the desktop while open here goes back to the list with a note.
 */
export function WorktreeScreen(props: WorktreeScreenProps) {
	const { engine, openSession, repository, worktree, sessions, status, reloadTick, appearance, device, onBack, onReload, onSession, onNewWorktree, pullRequests, initialTab } = props;
	const [tab, setTab] = useState<Tab>(initialTab ?? "sessions");
	const { shownSession, closedNote, open, close } = useOpenSession(sessions, openSession);
	const onChanges = tab === "changes";
	const changes = useChanges(engine, repository, worktree, onChanges, reloadTick);
	const { commit } = changes;
	const files = useFiles(engine, repository.path, worktree.path, tab === "files", reloadTick);
	const started = startedBy(onSession, open);
	const pull = usePullTab({ engine, repository, worktree, list: pullRequests, shown: tab === "pull-request", status });

	const over = screenOver({ engine, repository, worktree, status, reloadTick, appearance, device, onReload, shownSession, close, changes, files, commit, onChanges });
	if (over !== null) return over;

	const panels = tabPanels({ engine, repository, worktree, sessions, closedNote, open, changes, files, commit, started, onNewWorktree, onReload, pullRequests, pull });
	return (
		<main className="screen" data-screen="worktree" data-worktree={worktree.id}>
			<WorktreeHeader repository={repository} worktree={worktree} status={status} onBack={onBack} />
			<PullLine worktree={worktree} list={pullRequests} sessions={sessions} onOpen={() => setTab("pull-request")} />
			<Tabs tab={tab} onTab={setTab} />
			{panels[tab]}
		</main>
	);
}

/** Every tab's panel; only the chosen tab's is drawn. */
function tabPanels(view: {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	sessions: readonly TerminalSession[];
	closedNote: boolean;
	open: (id: string) => void;
	changes: ReturnType<typeof useChanges>;
	files: ReturnType<typeof useFiles>;
	commit: ReturnType<typeof useCommit>;
	started: (session: TerminalSession) => void;
	onNewWorktree: () => void;
	onReload: () => void;
	pullRequests: PullRequestList | undefined;
	pull: PullTab;
}): Record<Tab, ReactNode> {
	const { engine, repository, worktree, sessions, closedNote, open, changes, files, commit, started, onNewWorktree, onReload, pullRequests, pull } = view;
	return {
		sessions: <SessionsPanel sessions={sessionsIn(sessions, worktree)} closedNote={closedNote} onOpen={open} />,
		changes: <ChangesPanel key={changes.compare.shown} read={changes.read} onRefresh={changes.load} onOpen={changes.setOpened} onCommit={commit.start} note={commit.note} scrollTop={changes.listTop} compare={changes.compare} />,
		files: <FilesPanel files={files} />,
		actions: <ActionsPanel engine={engine} repository={repository} worktree={worktree} onSession={started} onNewWorktree={onNewWorktree} onReload={onReload} />,
		"pull-request": <PullRequestPanel worktree={worktree} list={pullRequests} pull={pull} />,
	};
}

/** What a session just started does: tell the app, and open its terminal. */
const startedBy = (onSession: (session: TerminalSession) => void, open: (id: string) => void) => (session: TerminalSession) => {
	onSession(session);
	open(session.id);
};

/** What a session, a commit, or a diff puts over the worktree's tabs, or null when the tabs show. */
function screenOver(view: {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	status: Status;
	reloadTick: number;
	appearance: PhoneAppearance;
	device: TerminalDevice | undefined;
	onReload: () => void;
	shownSession: TerminalSession | null;
	close: () => void;
	changes: ReturnType<typeof useChanges>;
	/** The Files tab's state, which holds a file open only while that tab is shown. */
	files: ReturnType<typeof useFiles>;
	commit: ReturnType<typeof useCommit>;
	/** Whether the Changes tab is open, the only one the Commit screen shows over. */
	onChanges: boolean;
}): ReactNode {
	const { engine, repository, worktree, status, reloadTick, appearance, device, onReload, shownSession, close, changes, files, commit, onChanges } = view;
	if (shownSession !== null) {
		return <TerminalScreen key={shownSession.id} engine={engine} worktree={worktree} session={shownSession} status={status} appearance={appearance} device={device} onBack={close} />;
	}
	if (onChanges && commit.shown !== null) {
		const changed = () => {
			changes.load();
			onReload();
		};
		return <CommitScreen engine={engine} repository={repository} worktree={worktree} read={commit.shown} status={status} onBack={commit.cancel} onCommitted={commit.committed} onChanged={changed} />;
	}
	if (files.opened !== null) {
		return <FileScreen key={files.opened} engine={engine} repository={repository.path} worktree={worktree.path} path={files.opened} onBack={() => files.setOpened(null)} status={status} reloadTick={reloadTick} />;
	}
	const { request, opened, setOpened } = changes;
	if (opened === null) return null;
	const listed = changes.read.result?.outcome === "read" ? changes.read.result.files : null;
	return <DiffScreen key={`${opened.area}\0${opened.path}\0${opened.previousPath ?? ""}`} engine={engine} request={request} target={opened} listed={listed} onBack={() => setOpened(null)} onStep={setOpened} onGone={changes.goneFromDiff} status={status} reloadTick={reloadTick} />;
}

/** What a list was compared with: what its answer says, since Base can fall back, or what was asked for while there is none. */
const comparedIn = (answer: FileChangesResult | null, asked: Comparison): Comparison => answer?.outcome === "read" ? answer.compared : asked;

/**
 * The worktree's Changes: the list, read when the tab opens and again with every reload of the workspace while it is
 * open, and the file whose diff is open, if any. Base and Uncommitted are two reads, each keeping its own answer and
 * problem, and only the one that is shown is read (issue 816); the Commit screen, whose state is here too, always uses the Uncommitted one.
 */
function useChanges(engine: PhoneEngine, repository: Repository, worktree: Worktree, onChanges: boolean, reloadTick: number) {
	const listTop = useRef(0);
	const [opened, setOpened] = useState<FileChangeTarget | null>(null);
	const [chosen, setChosen] = useState<Comparison>("uncommitted");
	const requestOf = useCallback(
		(compare: Comparison): FileChangesRequest => ({ repository: repository.path, worktree: worktree.path, compare }),
		[repository.path, worktree.path],
	);
	const [uncommitted, loadUncommitted] = useRead(useCallback(() => engine.readFileChanges(requestOf("uncommitted")), [engine, requestOf]));
	const [base, loadBase] = useRead(useCallback(() => engine.readFileChanges(requestOf("base")), [engine, requestOf]));
	const view = compareView(chosen, base, uncommitted);
	const { shown } = view;
	const load = shown === "base" ? loadBase : loadUncommitted;
	useEffect(() => {
		if (onChanges) load();
	}, [onChanges, reloadTick, load]);
	const choose = useCallback((comparison: Comparison) => {
		if (comparison === shown && comparison === chosen) return;
		// The list starts at its top, and a diff of the other list is not this one's.
		listTop.current = 0;
		setOpened(null);
		// Only a Base answer that fell back is read again here, so it is never taken for the new one; otherwise the effect reads it.
		if (comparison === "base" && baseFellBack(base.result)) loadBase();
		setChosen(comparison);
	}, [shown, chosen, base.result, loadBase]);
	const goneFromDiff = useCallback(() => {
		setOpened(null);
		load();
	}, [load]);
	const compared = comparedIn(view.read.result, shown);
	// The same request while the comparison is: an open diff is not read again because the list was.
	const request = useMemo(() => requestOf(compared), [requestOf, compared]);
	const commit = useCommit(uncommitted.result);
	// A diff shows only on the Changes tab.
	return { request, read: view.read, uncommitted, load, opened: onChanges ? opened : null, setOpened, listTop, goneFromDiff, commit, compare: { shown, unavailable: view.unavailable, onChoose: choose } };
}

/**
 * The Commit screen's state: whether it is open, the list it shows, and the note Changes shows after a commit. It
 * keeps the last list read, so a reload that fails or is still waiting does not close it and lose the message and
 * the boxes.
 */
function useCommit(result: FileChangesResult | null) {
	const [committing, setCommitting] = useState(false);
	const [note, setNote] = useState<string | null>(null);
	const listed: ReadChanges | null = result?.outcome === "read" ? result : null;
	const lastListed = useRef(listed);
	if (listed !== null) lastListed.current = listed;
	const forCommit = listed ?? lastListed.current;
	return {
		shown: committing ? forCommit : null,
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
	};
}

function Tabs({ tab, onTab }: { tab: Tab; onTab: (tab: Tab) => void }) {
	const row = useRef<HTMLDivElement>(null);
	// On a narrow phone the row scrolls, and the pull request's tab can be chosen from the line above it or a row: its name is brought into view.
	useEffect(() => {
		row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [tab]);
	return (
		<div ref={row} className="tabs" role="tablist">
			<button type="button" role="tab" className="tab" aria-selected={tab === "sessions"} onClick={() => onTab("sessions")}>Sessions</button>
			<button type="button" role="tab" className="tab" aria-selected={tab === "changes"} onClick={() => onTab("changes")}>Changes</button>
			<button type="button" role="tab" className="tab" aria-selected={tab === "files"} onClick={() => onTab("files")}>Files</button>
			<button type="button" role="tab" className="tab" aria-selected={tab === "actions"} onClick={() => onTab("actions")}>Actions</button>
			<button type="button" role="tab" className="tab" data-tab="pull-request" aria-selected={tab === "pull-request"} onClick={() => onTab("pull-request")}>{TAB_LABELS["pull-request"]}</button>
		</div>
	);
}

/**
 * The session open on the Terminal screen, if any, from the desktop's list as it is now. Once the open session is
 * gone from the list, closed on the desktop, the screen goes back to the list and says so.
 */
function useOpenSession(sessions: readonly TerminalSession[], initial: string | undefined) {
	const [openId, setOpenId] = useState<string | null>(initial ?? null);
	const [closedNote, setClosedNote] = useState(false);
	const shownSession = openId === null ? null : sessions.find(session => session.id === openId) ?? null;
	useEffect(() => {
		if (openId !== null && shownSession === null) {
			setOpenId(null);
			setClosedNote(true);
		}
	}, [openId, shownSession]);
	const open = useCallback((id: string) => {
		setClosedNote(false);
		setOpenId(id);
	}, []);
	const close = useCallback(() => setOpenId(null), []);
	return { shownSession, closedNote, open, close };
}

function WorktreeHeader({ repository, worktree, status, onBack }: { repository: Repository; worktree: Worktree; status: Status; onBack: () => void }) {
	return (
		<header className="header worktree-header">
			<button type="button" className="back" aria-label="Back to Workspace" onClick={onBack}>
				<Chevron back size={20} />
			</button>
			<div className="worktree-title">
				<h1>{worktreeName(worktree)}</h1>
				<span className="row-detail">{repository.name}<Marks marks={syncMarkList(worktree)} /></span>
			</div>
			<ConnectionStatus status={status} />
		</header>
	);
}

function SessionsPanel({ sessions, closedNote, onOpen }: { sessions: readonly TerminalSession[]; closedNote: boolean; onOpen: (id: string) => void }) {
	const list = useRef<HTMLDivElement>(null);
	useKeepPlace(list);
	return (
		<div ref={list} className="scroller" role="tabpanel">
			{closedNote && <p className="note" role="status">{SESSION_CLOSED_NOTE}</p>}
			{sessions.length === 0
				? <p className="empty">No sessions are open in this worktree.</p>
				: sessions.map(session => <SessionRow key={session.id} session={session} onOpen={() => onOpen(session.id)} />)}
		</div>
	);
}

/** A session, with its status in the desktop's words and color, live; a session with no status mark, such as a plain shell, says what it is. */
function SessionRow({ session, onOpen }: { session: TerminalSession; onOpen: () => void }) {
	const status = sessionStatus(session);
	return (
		<button type="button" className="row session" data-session={session.id} onClick={onOpen}>
			<SessionIcon session={session} />
			<span className="row-text">
				<span className="row-name">{session.name}</span>
				{status === null
					? <span className="row-detail">{sessionKindLabel(session)}</span>
					: <span className={`row-detail ${statusClass(status.kind)}`} data-status={status.kind}>{describeShownStatus(status)}</span>}
			</span>
			<Chevron />
		</button>
	);
}
