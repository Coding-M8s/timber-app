import type { ButtonHTMLAttributes, CSSProperties, KeyboardEvent, MouseEvent, ReactNode, Ref } from "react";
import { pullRequestOf } from "../../shared/pull-requests";
import type { Repository, Worktree } from "../../shared/model";
import { REMOVE_REPOSITORY_HINT, TIMBER_LIST_FAILURE_TITLE, worktreeLabel } from "../format";
import { describeRepository } from "../shell";
import { MOVE_REPOSITORY_HINT, MOVE_REPOSITORY_SHORTCUTS, canMoveWorktrees } from "../repository-drag";
import { mostUrgent } from "../../shared/session-status";
import { type AppState, type Removal, botOfWorktree, chipsOf, editedThisTurnOf, isBeingRemoved, isSnoozed, removalAt, removalStatusOf, rowSessionsOf, sessionsOf, syncOptionsOf } from "../store/state";
import { onScreen } from "../on-screen";
import { snoozeEntry } from "../sleep-format";
import type { AppStore } from "../store/store";
import { describeRemovalFailed } from "../done-format";
import type { PortClashMark } from "../../shared/ports";
import { describePortClash } from "../ports-format";
import { describeCleanUpButton } from "../clean-up-format";
import { OpenInEditorIconButton } from "./OpenInEditor";
import { keyboardToTerminal } from "../palette-run";
import { BackupsSection } from "./BackupsSection";
import { WorktreeRow } from "./WorktreeRow";
import { WorktreeRows } from "./WorktreeRows";
import { pinsOf } from "../../shared/layout";
import { blockOf } from "../../shared/row-blocks";
import { sidebarRank } from "../sidebar-pins";
import { SidebarIconView } from "./SidebarIcon";
import { repositoryIcon } from "../../shared/sidebar-icons";
import { IssuesRow } from "./IssuesBoard";
import { LandingRow } from "./LandingRow";
import { OrchestrationRow } from "./OrchestrationBoard";
import { WORKTREE_MENU_SHORTCUTS, type WorktreeMenuItemId, worktreeMenuChoice } from "../worktree-menu-format";
import { pullInsteadOfRebase } from "../sync-action-format";
import { headerColor, tagOf, worktreeTagId } from "../../shared/worktree-tags";
import type { Theme } from "../../shared/theme";
import { tagStyle } from "../tag-style";
import { ARENA_BETA_NOTE, type ArenaRows, BETA, describeArenaHeader, groupArenaRows } from "../arena-format";
import { type SectionHeadLook, describeSectionHead, rowChoiceDoneAtOnce, sectionHeaderTitle } from "./repository-section-parts";
import { isMac } from "../platform";
import { newWorktreeTitle } from "../workspace-keys";
import { type AgentListRows, type ShownAgentRows, nestedRowsOf, shownAgentRows } from "../agent-worktree-rows";
import { unseenStatuses } from "../seen-status";
import { AgentWorktreeList } from "./AgentWorktreeList";
import { describeAgentList } from "./agent-worktrees-parts";
import { type PickedRow, type Picks, describePickedMenu, describePicks, pickedAfter, pickedInOrder, pickedMenuAction, pickedMenuItems, runDeleteKey } from "../sidebar-picks";

export interface RepositorySectionProps {
	state: AppState;
	/**
	 * The theme that shows, for a header in a custom color's own tint. The
	 * sidebar calls this as a function, not as a component, so it takes the
	 * theme from the sidebar's hook rather than one of its own.
	 */
	theme: Pick<Theme, "ui">;
	store: AppStore;
	repository: Repository;
	/** The worktrees that match the filter, all of them when none is typed. */
	matches: readonly Worktree[];
	/** Whether the section shows its worktrees: not collapsed, or matching while a filter is typed. */
	open: boolean;
	/** The filter, trimmed and in lower case. */
	query: string;
	/** Whether a filter is typed or one of the filter menu is on (issue 848), so some rows may not show and none moves. */
	filtering: boolean;
	now: number;
	/** What the ids that tie the header to its descriptions start with, and the place of the section, so they are unique. */
	idBase: string;
	index: number;
	/** Classes beside `group`, such as the drag marks. */
	marks: readonly string[];
	sectionRef: Ref<HTMLElement>;
	/** Whether the header says it can be moved with the keys. */
	movable: boolean;
	/** The header button's own ref and handlers: dragging, keys, and the click that collapses it. */
	header: Pick<ButtonHTMLAttributes<HTMLButtonElement>, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onLostPointerCapture" | "onKeyDown" | "onClick"> & { ref: Ref<HTMLButtonElement> };
	/** Whether a fetch of it was asked for and has not answered yet. */
	fetchAsked: boolean;
	/** Whether it is being forgotten. */
	removing: boolean;
	/** The rows that share a host port with another worktree, by worktree path (see ../ports-format.ts). */
	clashMarks: ReadonlyMap<string, readonly PortClashMark[]>;
	/** The More button, last in the header. */
	more: ReactNode;
	/** Whether the repository's menu is open. The header has no tooltip then: it would cover the menu. */
	menuOpen: boolean;
	/** A right-click on the header row, which opens the same menu as More. */
	onHeadContextMenu: (event: MouseEvent<HTMLDivElement>) => void;
	/** The identity the list has now for the worktree at this path, which is what the Done dialog is opened with. */
	listedIdAt: (path: string) => string | null;
	selectedId: string | null;
	/** What the sidebar gives each arena's header, by the arena's name: its menu and the ways to open it (issue 891). */
	arenaHead: (name: string) => ArenaHeadParts;
	/** The picked rows (issue 849), of this repository or another, or null for none. */
	picks: Picks | null;
	/** Keep these as the picked rows, or null to clear them. */
	onPicks: (picks: Picks | null) => void;
}

/** The props of an open section's rows: its own, the paths of its rows in the order drawn, and those picked among them. */
type ListProps = RepositorySectionProps & { order: readonly string[]; picked: readonly string[] };

/** An arena header's menu, which holds Color, and what opens it: More, a right-click, or the menu keys on the header. */
export interface ArenaHeadParts {
	ref: Ref<HTMLButtonElement>;
	/** The More button, last in the header. */
	more: ReactNode;
	/** The menu, while it is open. */
	menu: ReactNode;
	/** Whether the menu is open. The header has no tooltip then: it would cover the menu. */
	menuOpen: boolean;
	onContextMenu: (event: MouseEvent<HTMLDivElement>) => void;
	onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

/** The header button, which collapses the section: its name, icon, count, and what went wrong, said quietly. */
function headerButton({ state, repository, open, movable, header, menuOpen }: RepositorySectionProps, look: SectionHeadLook) {
	const { summary, statuses, fetchMarker, pullProblem, backupProblem } = look;
	return (
		<button
			type="button"
			className="group-header"
			aria-expanded={open}
			aria-describedby={look.describedBy}
			aria-keyshortcuts={movable ? `${MOVE_REPOSITORY_SHORTCUTS} ${WORKTREE_MENU_SHORTCUTS}` : WORKTREE_MENU_SHORTCUTS}
			title={sectionHeaderTitle(describeRepository(repository), menuOpen, movable, MOVE_REPOSITORY_HINT)}
			{...header}
		>
			<svg className={open ? "chevron open" : "chevron"} aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
				<path d="M3.5 2 6.5 5 3.5 8" />
			</svg>
			<SidebarIconView icon={repositoryIcon(state.sidebarIcons, repository.path)} />
			<span className="group-name">{repository.name}</span>
			{summary && (
				// Its words are the button's description too.
				<span className={`group-status status-${mostUrgent(statuses)}`} aria-hidden="true">{summary}</span>
			)}
			{fetchMarker && (
				// Quiet: a word beside the name, never a dialog. Its sentences are the button's description.
				<span className="group-flag fetch-failed" title={fetchMarker.tooltip} aria-hidden="true">{fetchMarker.text}</span>
			)}
			{pullProblem && (
				// As quiet as a failed fetch: one lookup answers for the whole repository, so it is said here once.
				<span className="group-flag pulls-failed" title={pullProblem.tooltip} aria-hidden="true">{pullProblem.text}</span>
			)}
			{backupProblem && (
				// As quiet as the others: one read answers for the whole repository.
				<span className="group-flag backups-failed" title={backupProblem.tooltip} aria-hidden="true">{backupProblem.text}</span>
			)}
			{repository.available
				? <span className="group-count">{repository.worktrees.length}</span>
				: <span className="group-flag">unavailable</span>}
		</button>
	);
}

/** The header button's descriptions, hidden, so the quiet words beside its name are said. */
function headerDescriptions({ ids, fetchMarker, pullProblem, backupProblem, summary }: SectionHeadLook) {
	return (
		<>
			{fetchMarker && <span id={ids.fetch} hidden>{fetchMarker.tooltip}</span>}
			{pullProblem && <span id={ids.pulls} hidden>{pullProblem.tooltip}</span>}
			{backupProblem && <span id={ids.backups} hidden>{backupProblem.tooltip}</span>}
			{summary && <span id={ids.summary} hidden>{`Agents: ${summary}.`}</span>}
		</>
	);
}

/** Clean up merged, shown only while there is something to clean up, so it is visible without pointing at the header. */
function cleanUpButton({ store, repository }: RepositorySectionProps, cleanUpCount: number) {
	if (cleanUpCount <= 0) return false;
	return (
		<button
			type="button"
			className="icon-button group-clean-up"
			aria-haspopup="dialog"
			aria-label={describeCleanUpButton(repository.name, cleanUpCount)}
			title={describeCleanUpButton(repository.name, cleanUpCount)}
			onClick={() => store.openDialog({ kind: "clean-up-merged", repository: repository.path })}
		>
			<svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
				<path d="M2.5 4.5h11M6 4.5V2.5h4v2M4 4.5l.7 9h6.6l.7-9" />
				<path d="M6.5 9l1.2 1.2L10 8" />
			</svg>
			<span className="group-clean-up-count" aria-hidden="true">{cleanUpCount}</span>
		</button>
	);
}

/** Fetch now and New, for a repository that is there. */
function fetchAndNew({ state, store, repository }: RepositorySectionProps, { fetching, fetchLabel, nothingToFetch, newWorktreeLabel }: SectionHeadLook) {
	if (!repository.available) return false;
	return (
		<>
			<button
				type="button"
				className={fetching ? "icon-button group-fetch fetching" : "icon-button group-fetch"}
				aria-label={fetchLabel}
				title={fetchLabel}
				aria-busy={fetching}
				aria-disabled={fetching || nothingToFetch !== null}
				onClick={() => {
					if (!fetching && nothingToFetch === null) void store.fetchNow(repository.path);
				}}
			>
				<svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
					<path d="M8 2v8M4.5 6.5 8 10l3.5-3.5" />
					<path d="M2.5 11v2.5h11V11" />
				</svg>
			</button>
			<button
				type="button"
				className="icon-button group-new"
				aria-label={`New in ${repository.name}`}
				title={newWorktreeTitle(state, repository, newWorktreeLabel, isMac())}
				aria-haspopup="dialog"
				onClick={() => store.openDialog({ kind: "new-worktree", repository: repository.path })}
			>
				<svg aria-hidden="true" width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
					<path d="M5.5 1.5v8M1.5 5.5h8" />
				</svg>
			</button>
		</>
	);
}

function sectionHead(props: RepositorySectionProps, look: SectionHeadLook, style: CSSProperties | undefined) {
	const { repository, more, onHeadContextMenu } = props;
	const { color } = look;
	return (
		<div
			className={[repository.available ? "group-head" : "group-head unavailable", color !== null ? "colored" : ""].filter(Boolean).join(" ")}
			// A header's color colors only the header. It has no tag, so it says nothing to assistive technology.
			style={style}
			onContextMenu={onHeadContextMenu}
		>
			{headerButton(props, look)}
			{headerDescriptions(look)}
			{cleanUpButton(props, look.cleanUpCount)}
			{fetchAndNew(props, look)}
			{more}
		</div>
	);
}

/** Why Timber could not list the worktrees, and what shows instead. */
function listFailure(repository: Repository) {
	if (!repository.available || repository.failure === null) return false;
	return (
		<div className="sidebar-error group-failure" role="alert">
			<p className="sidebar-error-title">{TIMBER_LIST_FAILURE_TITLE}</p>
			<p className="sidebar-error-text">{repository.failure}</p>
			<p className="sidebar-error-text">
				{repository.worktrees.length > 0 ? "Showing the worktrees that were listed last." : "No worktrees are shown."}
			</p>
		</div>
	);
}

/** A removal whose row does not show, said in its group. */
function removalNote({ store, repository, listedIdAt }: RepositorySectionProps, removal: Removal) {
	const label = worktreeLabel(removal.worktree);
	if (removal.status.kind === "running") {
		return <p key={removal.worktree.path} className="sidebar-note removal-running" title={removal.worktree.path}>Removing {label}</p>;
	}
	if (removal.status.kind === "waiting") {
		return <p key={removal.worktree.path} className="sidebar-note removal-running" title={removal.worktree.path}>Waiting to remove {label}</p>;
	}
	return (
		<div key={removal.worktree.path} className="sidebar-error group-failure removal-failure">
			<p className="sidebar-error-title">{describeRemovalFailed(label, false)}</p>
			{removal.status.gone && <p className="sidebar-error-text">The worktree is no longer in the list. What is left of it, such as its branch, is what the list and Git show now.</p>}
			<p className="sidebar-error-text path">{removal.worktree.path}</p>
			<div className="removal-failure-actions">
				<button
					type="button"
					className="text-button"
					aria-haspopup="dialog"
					aria-label={`Details: ${describeRemovalFailed(label, false)}`}
					onClick={() => store.openDialog({ kind: "done-worktree", repository: repository.path, worktree: listedIdAt(removal.worktree.path) ?? removal.worktree.id })}
				>
					Details
				</button>
				<button type="button" className="text-button" aria-label={`Dismiss: ${describeRemovalFailed(label, false)}`} onClick={() => store.dismissRemoval(repository.path, removal.worktree.path)}>Dismiss</button>
			</div>
		</div>
	);
}

/** The controls beside a row: Details of a removal that failed, and Open in editor. */
function rowActions({ store, repository }: RepositorySectionProps, worktree: Worktree, removal: Removal | null) {
	return (
		<>
			{removal?.status.kind === "failed" && (
				<button
					type="button"
					className="text-button row-removal-details"
					aria-haspopup="dialog"
					aria-label={`Details: ${describeRemovalFailed(worktreeLabel(worktree), false)}`}
					title={`What Timber said when it did not finish removing ${worktreeLabel(worktree)}`}
					onClick={() => store.openDialog({ kind: "done-worktree", repository: repository.path, worktree: worktree.id })}
				>
					Details
				</button>
			)}
			<OpenInEditorIconButton repository={repository.path} worktree={worktree} />
		</>
	);
}

/** What the menu of picked rows needs of each: its snooze, and whether Timber removes it. */
function pickedRowsOf({ state, repository, picked }: ListProps): PickedRow[] {
	return picked.flatMap(path => repository.worktrees.filter(worktree => worktree.path === path)).map(worktree => ({
		worktree,
		snooze: snoozeEntry(isSnoozed(state, worktree.id), chipsOf(state, worktree.id).length, sessionsOf(state, worktree.id), state.sleepRefusals),
		removing: isBeingRemoved(state, repository.path, worktree.path),
	}));
}

/** Open the confirm of a picked action, for every picked row. */
function openPicked({ store, repository, picked }: ListProps, rows: readonly PickedRow[], id: WorktreeMenuItemId): void {
	const action = pickedMenuAction(rows, id);
	if (action !== null) store.openDialog({ kind: "picked-worktrees", action, repository: repository.path, paths: picked });
}

/** The Delete key on a row (issue 849), as `deleteKeyTarget` says: the row's own Done (`single`) with nothing picked, else about the picks. */
function deleteKey(props: ListProps, single: () => void): void {
	const { store, state, repository } = props;
	const rows = pickedRowsOf(props);
	runDeleteKey(rows, {
		row: single,
		one: worktree => {
			const request = worktreeMenuChoice(repository.path, worktree, "done", isBeingRemoved(state, repository.path, worktree.path));
			if (request) store.openDialog(request);
		},
		picked: () => openPicked(props, rows, "done"),
		refused: note => store.showToast(note, true),
	});
}

/**
 * The picking parts of a row (issue 849): whether it is picked, how a
 * modified click changes the picks, what the Delete key opens, and, while
 * it is one of several picked, their menu in place of its own.
 */
function pickParts(props: ListProps, worktree: Worktree, single: () => void) {
	const { state, store, repository, picked, picks, order } = props;
	const isPicked = picked.includes(worktree.path);
	const several = isPicked && picked.length > 1;
	const rows = several ? pickedRowsOf(props) : [];
	return {
		picked: isPicked,
		onPick: (mode: "toggle" | "range") => props.onPicks(pickedAfter(picks, repository.path, worktree.path, mode, order)),
		onDeleteKey: () => deleteKey(props, single),
		pickedMenu: several ? { label: describePickedMenu(rows.length), items: pickedMenuItems(rows), onChoose: (id: WorktreeMenuItemId) => openPicked(props, rows, id) } : undefined,
		// Whether Snooze can run is checked for every picked row's sessions, as the row's own menu checks its own.
		onMenuOpen: () => void store.checkSleepable(rows.length > 0 ? rows.flatMap(row => sessionsOf(state, row.worktree.id)).filter(session => session.state.kind === "running").map(session => session.id) : sessionsOf(state, worktree.id).filter(session => session.state.kind === "running").map(session => session.id)),
	};
}

/** One worktree's row. `pinned` is left out for a row that cannot be pinned: an arena's attempt or an agent worktree (issue 848). */
function rowOf(props: ListProps, worktree: Worktree, label?: string, canMove = false, pinned?: boolean) {
	const { state, store, repository, clashMarks, selectedId } = props;
	const pullRequests = state.pullRequests[repository.path];
	const removal = removalAt(state, repository.path, worktree.path);
	const removalStatus = removalStatusOf(state, repository.path, worktree.path);
	const syncOptions = syncOptionsOf(state, repository.path, worktree.path);
	// The Pull that takes Rebase's place in the row's menu, as in More's (issue 758). Drawing and choosing use this one.
	const pullInstead = pullInsteadOfRebase(repository, worktree, syncOptions);
	// The Delete key on a row that is not one of several picked: its own Done, as its menu's (issue 849).
	const done = () => {
		const request = worktreeMenuChoice(repository.path, worktree, "done", isBeingRemoved(state, repository.path, worktree.path), syncOptions, pullInstead);
		if (request) store.openDialog(request);
	};
	return (
		<WorktreeRow
			worktree={worktree}
			label={label}
			movable={canMove}
			pinned={pinned}
			selected={worktree.id === selectedId}
			onSelect={() => {
				// A plain click clears the picks (issue 849).
				props.onPicks(null);
				// Choosing a worktree, by click, Enter, or Space, shows its Workspace tab from any tab, with the keyboard in its shown session (issue 1145).
				store.showWorktree(worktree.id);
				keyboardToTerminal(store, worktree.id);
			}}
			pullRequest={pullRequestOf(pullRequests, worktree.path)}
			pullRequestHost={pullRequests?.ok ? pullRequests.host : undefined}
			remotes={repository.remotes}
			onOpenLink={url => void store.openLink(url)}
			issue={state.issues[worktree.id]}
			removal={removalStatus}
			sessions={rowSessionsOf(state, worktree.id)}
			// A session shows as a notification's click shows it, a sleeping chip too, which starts it (issue 1008).
			onShowSession={id => store.revealSession(id, true)}
			onShowReview={() => store.showReview(worktree.id)}
			edited={editedThisTurnOf(state, worktree)}
			seen={state.seenStatuses}
			tag={tagOf(state.preferences.tags, worktreeTagId(state.sidebarTags, repository.path, worktree.path))}
			tags={state.preferences.tags}
			portClash={describePortClash(clashMarks.get(worktree.path))}
			bot={botOfWorktree(state, repository.path, worktree.path)}
			actions={rowActions(props, worktree, removal)}
			onSyncAction={action => store.openDialog({ kind: "sync-action", action, repository: repository.path, worktree: worktree.id })}
			syncOptions={syncOptions}
			pullInstead={pullInstead}
			snooze={snoozeEntry(isSnoozed(state, worktree.id), chipsOf(state, worktree.id).length, sessionsOf(state, worktree.id), state.sleepRefusals)}
			{...pickParts(props, worktree, done)}
			onMenuChoice={id => {
				if (rowChoiceDoneAtOnce(store, repository.path, worktree, id)) return;
				// For this row's worktree, not the selected one, and without selecting it.
				const request = worktreeMenuChoice(repository.path, worktree, id, isBeingRemoved(state, repository.path, worktree.path), syncOptions, pullInstead);
				if (request) store.openDialog(request);
			}}
		/>
	);
}

/**
 * An arena's attempts together under its header, which shows the arena's
 * dashboard (issue 782) and stays selected while it shows. The header takes
 * a color from its menu (issue 891), tinted as a repository's is.
 */
function arenaRows(props: ListProps, arena: ArenaRows) {
	const { store, state, repository } = props;
	const header = describeArenaHeader(arena, repository.remotes);
	const shown = onScreen(state);
	const selected = shown.kind === "arena" && shown.repository === repository.path && shown.arena === arena.name;
	const head = props.arenaHead(arena.name);
	const color = headerColor(state.sidebarTags, { kind: "arena", repository: repository.path, name: arena.name });
	return (
		<section key={arena.name} className="arena-rows" aria-label={header.title}>
			<div
				className={color === null ? "arena-head-row" : "arena-head-row colored"}
				style={color === null ? undefined : tagStyle(color, props.theme)}
				onContextMenu={head.onContextMenu}
			>
				<button
					type="button"
					className={selected ? "arena-head selected" : "arena-head"}
					aria-current={selected}
					aria-keyshortcuts={WORKTREE_MENU_SHORTCUTS}
					title={head.menuOpen ? undefined : `Show every attempt of ${arena.name} and its agent, and compare them from there. ${ARENA_BETA_NOTE}`}
					ref={head.ref}
					onKeyDown={head.onKeyDown}
					onClick={() => store.showArena(repository.path, arena.name)}
				>
					<span className="arena-name">{header.title}</span>
					<span className="arena-beta">{BETA}</span>
					<span className="arena-detail">{header.detail}</span>
				</button>
				{head.more}
				{head.menu}
			</div>
			<ul className="rows">{arena.rows.map(({ worktree, attempt }) => <li key={worktree.id}>{rowOf(props, worktree, attempt.label)}</li>)}</ul>
		</section>
	);
}

/** The rows of an open section that show: an arena's attempts under it, and the rest with each one's agent worktrees under it. */
interface ShownRows {
	arenas: ArenaRows[];
	agents: ShownAgentRows;
}

function shownRowsOf({ state, repository, matches, query }: RepositorySectionProps): ShownRows {
	// Attempts sit together under their arena, matched by path as Timber lists them; the rest as before.
	const grouped = groupArenaRows(matches, state.arenas[repository.path]);
	// Agent worktrees sit under the worktree whose session made them, nested from every row so a match keeps its place (issue 503).
	return { arenas: grouped.arenas, agents: shownAgentRows(nestedRowsOf(state, repository), grouped.plain, query, state.layout.openAgentLists) };
}

/** The paths of the rows drawn, in the order drawn: each top-level row with its open list of agent worktrees after it, then the arenas' attempts. */
function drawnOrder(rows: ShownRows): string[] {
	return [...rows.agents.drawn, ...rows.arenas.flatMap(arena => arena.rows.map(({ worktree }) => worktree.path))];
}

/** Whether a worktree's row is drawn: at the top level, in an open list of agent worktrees, or among an arena's attempts. */
function isDrawn(rows: ShownRows | null, path: string): boolean {
	return rows !== null && (rows.agents.drawn.has(path) || rows.arenas.some(arena => arena.rows.some(({ worktree }) => worktree.path === path)));
}

/** The list of agent worktrees under a row, when it has one. Its rows never move. */
function agentList(props: ListProps, parent: Worktree, list: AgentListRows | undefined) {
	if (list === undefined) return null;
	const { state, store } = props;
	const ids = new Set(list.all.map(worktree => worktree.id));
	// Only while collapsed, as a folded repository header does: the unseen states of their agents.
	const statuses = list.open ? [] : unseenStatuses(state.terminals.filter(session => ids.has(session.worktree)), state.seenStatuses);
	const look = describeAgentList({ count: list.all.length, open: list.open, statuses, parent: worktreeLabel(parent) });
	return <AgentWorktreeList list={list} look={look} onToggle={() => store.toggleAgentList(parent.path)} render={worktree => rowOf(props, worktree)} />;
}

type RowPreferences = Pick<AppState["preferences"], "showOrchestration" | "orchestrationPlace" | "showLanding">;

/** The Issues row and the Orchestration row, and the Landing row under them while Settings shows it (issue 1538). */
function boardRows(preferences: RowPreferences, repository: string) {
	return (
		<>
			{issueRows(preferences, repository)}
			{preferences.showLanding && <li><LandingRow repository={repository} /></li>}
		</>
	);
}

/**
 * The Issues row, and the Orchestration row while Settings shows it, under
 * Issues or beside it on one line, as Settings places it (issue 1090).
 */
function issueRows(preferences: RowPreferences, repository: string) {
	if (!preferences.showOrchestration) return <li><IssuesRow repository={repository} /></li>;
	if (preferences.orchestrationPlace === "beside") {
		return (
			<li className="board-rows">
				<IssuesRow repository={repository} />
				<OrchestrationRow repository={repository} />
			</li>
		);
	}
	return (
		<>
			<li><IssuesRow repository={repository} /></li>
			<li><OrchestrationRow repository={repository} /></li>
		</>
	);
}

/** The worktrees of an open section, the issues board first. */
function worktreeList(props: ListProps, rows: ShownRows) {
	const { repository, query, filtering } = props;
	// Rows can be moved among each other unless a filter is on. Attempts of an arena, and agent worktrees, stay where they are.
	const movable = canMoveWorktrees(rows.agents.top.length, filtering);
	// Pinned rows come first (issue 848), then each tag's (issue 1526), and a row moves only among the rows of its block, so one alone in it does not move.
	const pins = pinsOf(props.state.layout, repository.path);
	const rank = sidebarRank(props.state, repository.path);
	const paths = rows.agents.top.map(worktree => worktree.path);
	const movesInBlock = (path: string) => movable && blockOf(paths, rank, path).length >= 2;
	return (
		<>
			<WorktreeRows
				repository={repository.path}
				worktrees={rows.agents.top}
				movable={movable}
				rank={rank}
				// The board comes first in each repository, then its Orchestration board while Settings shows it (issue 1090). While a filter is typed, only worktrees are searched, so they step aside.
				first={query === "" && boardRows(props.state.preferences, repository.path)}
				render={worktree => rowOf(props, worktree, undefined, movesInBlock(worktree.path), pins.includes(worktree.path))}
				after={worktree => agentList(props, worktree, rows.agents.lists.get(worktree.path))}
			/>
			{rows.arenas.map(arena => arenaRows(props, arena))}
		</>
	);
}

/** The rows of an open section, with a line above them while some are picked (issue 849), which says how many and what to do. */
function pickedList(props: RepositorySectionProps, rows: ShownRows) {
	const order = drawnOrder(rows);
	const picked = pickedInOrder(props.picks, props.repository.path, order);
	return (
		<>
			{picked.length > 0 && <p className="picks-note" role="status">{describePicks(picked.length)}</p>}
			{worktreeList({ ...props, order, picked }, rows)}
		</>
	);
}

/** An open section whose folder is gone, with the way to forget it. */
function missingFolder({ store, repository, removing }: RepositorySectionProps) {
	return (
		<div className="group-missing">
			<p className="group-missing-text">The folder is missing, or it is no longer a Git repository.</p>
			<p className="group-missing-text path">{repository.path}</p>
			<p className="group-missing-text">{REMOVE_REPOSITORY_HINT}</p>
			<button
				type="button"
				className="text-button"
				disabled={removing}
				onClick={() => void store.removeRepository(repository.path)}
			>
				Remove
			</button>
		</div>
	);
}

/**
 * One repository's section of the sidebar: its header with its controls, and
 * below it its worktrees, backups, and what went wrong. A plain function of
 * its props, with no hooks of its own, so the sidebar draws it in place.
 */
export function RepositorySection(props: RepositorySectionProps) {
	const { state, repository, open, query, now, marks, sectionRef } = props;
	const look = describeSectionHead(props);
	const headStyle = look.color === null ? undefined : tagStyle(look.color, props.theme);
	const rows = open && repository.available ? shownRowsOf(props) : null;
	return (
		<section
			ref={sectionRef}
			className={["group", ...marks].join(" ")}
			aria-label={repository.name}
			data-repository={repository.path}
		>
			{sectionHead(props, look, headStyle)}
			{listFailure(repository)}
			{state.removals
				// A removal whose row does not show, because the worktree left the list, the group or its list of agent worktrees
				// is collapsed, or the filter hides it, is said here in its group instead. The toast that announced it points here.
				.filter(removal => removal.repository === repository.path && !isDrawn(rows, removal.worktree.path))
				.map(removal => removalNote(props, removal))}
			{rows !== null && pickedList(props, rows)}
			{/* While a filter is typed, only worktrees are searched, so backups step aside. */}
			{open && repository.available && query === "" && <BackupsSection repository={repository.path} list={state.backups[repository.path]} now={now} />}
			{open && !repository.available && missingFolder(props)}
		</section>
	);
}
