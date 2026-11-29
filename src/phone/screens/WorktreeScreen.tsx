import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileChangeTarget, FileChangesRequest } from "../../shared/file-changes";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { TerminalSession } from "../../shared/terminal";
import { describeShownStatus } from "../../shared/session-status";
import { sessionKindLabel, sessionStatus, sessionsIn, statusClass, syncMarkList, worktreeName } from "../phone-format";
import { useRead } from "../use-read";
import { ChangesPanel } from "./ChangesPanel";
import { DiffScreen } from "./DiffScreen";
import { AgentIcon, Chevron, ConnectionStatus, Marks, ShellIcon } from "./parts";

export interface WorktreeScreenProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	sessions: readonly TerminalSession[];
	connected: boolean;
	/** Goes up whenever the app reads the workspace again. The Changes list is read again with it. */
	reloadTick: number;
	onBack: () => void;
}

type Tab = "sessions" | "changes";

/** One worktree: its sessions, and its changes with a read-only diff of each file. Actions comes in a later issue; sessions open in #450. */
export function WorktreeScreen({ engine, repository, worktree, sessions, connected, reloadTick, onBack }: WorktreeScreenProps) {
	const [tab, setTab] = useState<Tab>("sessions");
	const listTop = useRef(0);
	const [opened, setOpened] = useState<FileChangeTarget | null>(null);
	const request = useMemo<FileChangesRequest>(
		() => ({ repository: repository.path, worktree: worktree.path, compare: "uncommitted" }),
		[repository.path, worktree.path],
	);

	const run = useCallback(() => engine.readFileChanges(request), [engine, request]);
	const [read, load] = useRead(run);

	const onChanges = tab === "changes";
	// Opening the tab reads the list, and so does every reload of the workspace while it is open.
	useEffect(() => {
		if (onChanges) load();
	}, [onChanges, reloadTick, load]);

	const goneFromDiff = useCallback(() => {
		setOpened(null);
		load();
	}, [load]);

	if (onChanges && opened !== null) {
		return <DiffScreen key={`${opened.area}\0${opened.path}`} engine={engine} request={request} target={opened} onBack={() => setOpened(null)} onGone={goneFromDiff} connected={connected} reloadTick={reloadTick} />;
	}

	return (
		<main className="screen" data-screen="worktree" data-worktree={worktree.id}>
			<WorktreeHeader repository={repository} worktree={worktree} connected={connected} onBack={onBack} />
			<div className="tabs" role="tablist">
				<button type="button" role="tab" className="tab" aria-selected={!onChanges} onClick={() => setTab("sessions")}>Sessions</button>
				<button type="button" role="tab" className="tab" aria-selected={onChanges} onClick={() => setTab("changes")}>Changes</button>
				<button type="button" role="tab" className="tab" aria-selected="false" disabled>Actions</button>
			</div>
			{onChanges
				? <ChangesPanel read={read} onRefresh={load} onOpen={setOpened} scrollTop={listTop} />
				: <SessionsPanel sessions={sessionsIn(sessions, worktree)} />}
		</main>
	);
}

function WorktreeHeader({ repository, worktree, connected, onBack }: { repository: Repository; worktree: Worktree; connected: boolean; onBack: () => void }) {
	return (
		<header className="header worktree-header">
			<button type="button" className="back" aria-label="Back to Workspace" onClick={onBack}>
				<Chevron back size={20} />
			</button>
			<div className="worktree-title">
				<h1>{worktreeName(worktree)}</h1>
				<span className="row-detail">{repository.name}<Marks marks={syncMarkList(worktree)} /></span>
			</div>
			<ConnectionStatus connected={connected} />
		</header>
	);
}

function SessionsPanel({ sessions }: { sessions: readonly TerminalSession[] }) {
	return (
		<div className="scroller" role="tabpanel">
			{sessions.length === 0
				? <p className="empty">No sessions are open in this worktree.</p>
				: sessions.map(session => <SessionRow key={session.id} session={session} />)}
			<p className="note">Opening a session is not available yet.</p>
		</div>
	);
}

/** A session, with its status in the desktop's words and color, live; a session with no status mark, such as a plain shell, says what it is. */
function SessionRow({ session }: { session: TerminalSession }) {
	const status = sessionStatus(session);
	return (
		<div className="row session" data-session={session.id}>
			{session.kind === "agent" ? <AgentIcon /> : <ShellIcon />}
			<span className="row-text">
				<span className="row-name">{session.name}</span>
				{status === null
					? <span className="row-detail">{sessionKindLabel(session)}</span>
					: <span className={`row-detail ${statusClass(status.kind)}`} data-status={status.kind}>{describeShownStatus(status)}</span>}
			</span>
		</div>
	);
}
