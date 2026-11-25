import { type KeyboardEvent, type ReactNode, type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";
import { type FileChange, sameFileChange } from "../../shared/file-changes";
import type { Repository, Worktree } from "../../shared/model";
import {
	AREA_TITLES, COMPARISONS, COMPARISON_LABELS, INDEX_WRITE_FAILED, MORE_FILES_NOTE, NO_REFRESH, type RefreshSpan, describeIndexCommand, describeLineCounts, describeNoChanges, fileAfterKey,
	groupFileChanges, groupIndexAction, listedOrder, movedEntry, nextRefreshSpan, speakLineCounts,
} from "../changes-format";
import { type IndexAction, indexCommand } from "../../shared/index-writes";
import { discardCommand, fileDiscardable } from "../../shared/discard-files";
import { DISCARD_ALL_LABEL, DISCARD_LABEL } from "../discard-format";
import { CHANGES_CLOSE_LABEL, CHANGES_PANEL_TITLE, describeChangesPanelEmpty, takesChangesPanelKey } from "../changes-panel-format";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { BASE_ACTION_TITLE, describeBaseAction } from "../base-change-format";
import { ModeSwitch } from "./worktree-modes/ModeSwitch";
import { useAppState, useStore } from "../store/react";
import { type AppState, type ChangesView, changesBusy, changesWanted, fileViewed, selectedWorktree, writesWait } from "../store/state";
import { type ChangeRow, type ChangesListing, type WorktreeChangesLook, changeRowKey, describeChangeRow, describeWorktreeChanges, filesIn } from "./changes-list-parts";
import type { AppStore } from "../store/store";
import { StatusGlyph } from "./StatusGlyph";
import { CommitBox, CommitFromBase } from "./CommitBox";
import { KindLetter, fileKey } from "./KindLetter";
import { ReviewSection } from "./ReviewNotes";
import { SidePanelTitle, hideSidePanel, toggleSidePanel, useSidePanelFocus } from "./SidePanel";
import { isMac } from "../platform";

export const FOLDER_MISSING_CHANGES = "The worktree's folder is missing, so there are no changes to read.";

/** How long the refresh indicator stays after a read ends, so reads one after another show as one refresh. */
export const REFRESH_HOLD_MS = 300;

/** Show the Changes view when it is hidden and hide it when it shows, from the title bar button or the shortcut (see ./SidePanel.tsx). */
export function toggleChangesPanel(store: AppStore): boolean {
	return toggleSidePanel(store, "changes");
}

/**
 * True while `busy`, and for `holdMs` after it ends. A Refresh reloads the
 * repository and then reads the changes; between the two nothing runs for a
 * moment. Held, they show one spinner and make one announcement, and a quick
 * read still shows long enough to be seen.
 */
function useHeld(busy: boolean, holdMs: number): boolean {
	const [held, setHeld] = useState(busy);
	useEffect(() => {
		if (busy) {
			setHeld(true);
			return;
		}
		const timer = setTimeout(() => setHeld(false), holdMs);
		return () => clearTimeout(timer);
	}, [busy, holdMs]);
	return busy || held;
}

/** The refresh this render is part of, kept from render to render (see `nextRefreshSpan`). */
function useRefreshSpan(worktree: string, active: boolean, listShown: boolean): RefreshSpan {
	const [span, setSpan] = useState(() => nextRefreshSpan(NO_REFRESH, worktree, active, listShown));
	const next = nextRefreshSpan(span, worktree, active, listShown);
	// Set while rendering, as React allows for state that follows props: it renders again at once with `next`.
	if (next !== span) setSpan(next);
	return next;
}

/** A file's `+12 -3`, colored, or nothing when Git counted none. Only for the eye: the row's label says it. */
export function LineCounts({ file }: { file: Pick<FileChange, "added" | "removed"> }) {
	const counts = describeLineCounts(file);
	if (counts === null) return null;
	return (
		<span className="change-counts" aria-hidden="true">
			<span className="change-added">{counts.added}</span> <span className="change-removed">{counts.removed}</span>
		</span>
	);
}

/** The check of a file marked Viewed. Only for the eye: the row's label says it. */
function ViewedMark() {
	return (
		<svg className="change-viewed-mark" aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
			<path d="M5 12.5 10 17 19 7" />
		</svg>
	);
}

type ListedView = ChangesView & { files: readonly FileChange[] };
type FileGroup = ReturnType<typeof groupFileChanges>[number];

/** What the list keeps from render to render, and what it worked out this render. */
/** Whether a key comes with Alt, Ctrl, or Meta held. */
function withModifier(event: KeyboardEvent): boolean {
	return event.altKey || event.ctrlKey || event.metaKey;
}

/** The focus to move after a write, once the list was read again after the write ended and the Discard dialog has closed; else null. */
function followDue<T extends { settled: number }>(follow: T | null, settledWrites: number, dialogOpen: boolean): T | null {
	return follow === null || settledWrites === follow.settled || dialogOpen ? null : follow;
}

interface FileListState {
	store: AppStore;
	state: AppState;
	view: ListedView;
	buttons: RefObject<Map<string, HTMLButtonElement>>;
	following: RefObject<{ path: string; index: number; settled: number } | null>;
	order: readonly FileChange[];
	tabStop: FileChange | null;
	setFocused: (key: string | null) => void;
	writable: boolean;
}

interface FileListParts extends FileListState {
	actions: ReturnType<typeof fileListActions>;
}

/** Stage, unstage, and discard from the list, with the keyboard following the file; and the list's own keys. */
function fileListActions({ store, state, view, buttons, following, order, tabStop, setFocused }: FileListState) {
	const write = (action: IndexAction, files: readonly FileChange[], follow: FileChange) => {
		if (writesWait(state, view)) return;
		following.current = { path: follow.path, index: Math.max(0, order.findIndex(file => sameFileChange(file, follow))), settled: view.settledWrites };
		void store.writeIndex(action, files).then(result => {
			if (result === null) following.current = null;
		});
	};

	/** Ask before discarding `files`; once the list is read again after it, the keyboard follows `follow` as after a write. */
	const discard = (files: readonly FileChange[], follow: FileChange) => {
		if (writesWait(state, view) || files.length === 0) return;
		following.current = { path: follow.path, index: Math.max(0, order.findIndex(file => sameFileChange(file, follow))), settled: view.settledWrites };
		store.openDialog({ kind: "discard-files", repository: view.repository, worktree: view.worktree, files: files.map(file => ({ area: file.area, path: file.path, previousPath: file.previousPath })) });
	};
	/** A Discard button's tooltip: the command, or why the files cannot be discarded together. */
	const discardTitle = (files: readonly FileChange[]) => {
		const planned = discardCommand(files, view.hasCommit);
		return planned.ok ? describeIndexCommand(planned.command) : planned.message;
	};

	const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
		// Alt+Up and Alt+Down open the previous and next file (see ./DiffTab.tsx), so they do not move the keyboard here too.
		if (withModifier(event)) return;
		const next = fileAfterKey(order, tabStop, event.key);
		if (next === null) return;
		event.preventDefault();
		setFocused(fileKey(next));
		buttons.current.get(fileKey(next))?.focus();
	};
	return { write, discard, discardTitle, onKey };
}

/** Delete asks to discard, as the row's Discard does; Space stages or unstages, where Enter opens the diff. */
function onRowKey({ actions }: FileListParts, row: ChangeRow, file: FileChange, event: KeyboardEvent<HTMLButtonElement>) {
	const action = changeRowKey(event, row);
	if (action === null) return;
	event.preventDefault();
	if (event.repeat) return;
	if (action === "discard") actions.discard([file], file);
	else actions.write(row.own!.action, [file], file);
}

function fileButton(parts: FileListParts, row: ChangeRow, file: FileChange) {
	const { store, buttons, setFocused } = parts;
	const { key } = row;
	return (
		<button
			type="button"
			className={row.fileClass}
			aria-current={row.current}
			aria-label={row.label}
			aria-keyshortcuts={row.keyShortcuts}
			title={row.title}
			tabIndex={row.tabIndex}
			ref={element => {
				if (element) buttons.current.set(key, element);
				else buttons.current.delete(key);
			}}
			onFocus={() => setFocused(key)}
			onClick={() => void store.selectChangedFile(file)}
			onKeyDown={event => onRowKey(parts, row, file, event)}
		>
			<span className="change-file-name">{row.name}</span>
			{row.folder !== "" && <span className="change-file-folder">{row.folder}</span>}
			{row.viewed && <ViewedMark />}
			<LineCounts file={file} />
			<KindLetter file={file} />
		</button>
	);
}

function stageButton({ state, view, setFocused, actions }: FileListParts, row: ChangeRow, file: FileChange) {
	const { own } = row;
	return own !== null && (
		<button
			type="button"
			className="change-file-action"
			title={describeIndexCommand(indexCommand(own.action, [file], view.hasCommit))}
			aria-label={`${own.label} ${file.path}`}
			aria-disabled={writesWait(state, view) || undefined}
			tabIndex={row.tabIndex}
			onFocus={() => setFocused(row.key)}
			onClick={() => actions.write(own.action, [file], file)}
		>
			{own.label}
		</button>
	);
}

function discardButton({ state, view, setFocused, actions }: FileListParts, row: ChangeRow, file: FileChange) {
	return row.discards && (
		<button
			type="button"
			className="change-file-action discard"
			title={actions.discardTitle([file])}
			aria-label={`${DISCARD_LABEL} ${file.path}`}
			aria-haspopup="dialog"
			aria-disabled={writesWait(state, view) || undefined}
			tabIndex={row.tabIndex}
			onFocus={() => setFocused(row.key)}
			onClick={() => actions.discard([file], file)}
		>
			{DISCARD_LABEL}
		</button>
	);
}

function fileRow(parts: FileListParts, file: FileChange) {
	const { state, view, writable, tabStop } = parts;
	const viewed = fileViewed(state, view.worktree, view.compared, file);
	const row = describeChangeRow(file, { writable, hasCommit: view.hasCommit, tabStop, selected: view.selected, viewed });
	return (
		<li key={row.key} className={row.rowClass}>
			{fileButton(parts, row, file)}
			{(row.own !== null || row.discards) && (
				<span className="change-file-actions">
					{stageButton(parts, row, file)}
					{discardButton(parts, row, file)}
				</span>
			)}
		</li>
	);
}

function discardAllButton({ state, view, actions }: FileListParts, group: FileGroup, discardable: readonly FileChange[]) {
	return discardable.length > 0 && (
		<button
			type="button"
			className="change-group-action discard"
			title={actions.discardTitle(discardable)}
			aria-label={`${DISCARD_ALL_LABEL}: ${filesIn(discardable.length, group.area)}`}
			aria-haspopup="dialog"
			aria-disabled={writesWait(state, view) || undefined}
			onClick={() => actions.discard(discardable, discardable[0]!)}
		>
			{DISCARD_ALL_LABEL}
		</button>
	);
}

function groupIndexButton({ state, view, actions }: FileListParts, group: FileGroup, all: ReturnType<typeof groupIndexAction>) {
	return all !== null && (
		<button
			type="button"
			className="change-group-action"
			title={describeIndexCommand(indexCommand(all.action, group.files, view.hasCommit))}
			aria-label={`${all.label}: ${filesIn(group.files.length, group.area)}`}
			aria-disabled={writesWait(state, view) || undefined}
			onClick={() => actions.write(all.action, group.files, group.files[0]!)}
		>
			{all.label}
		</button>
	);
}

function changeGroup(parts: FileListParts, group: FileGroup) {
	const { view, writable } = parts;
	const all = writable ? groupIndexAction(group.area) : null;
	const discardable = writable ? group.files.filter(file => fileDiscardable(file, view.hasCommit)) : [];
	return (
		<section key={group.area} className="change-group" aria-label={AREA_TITLES[group.area]}>
			<div className="change-group-head">
				<h3 className="change-group-title">
					{AREA_TITLES[group.area]}
					<span className="change-group-count">{group.files.length}</span>
				</h3>
				{discardAllButton(parts, group, discardable)}
				{groupIndexButton(parts, group, all)}
			</div>
			<ul className="change-files">
				{group.files.map(file => fileRow(parts, file))}
			</ul>
		</section>
	);
}

/**
 * The list of changed files, grouped as `git status` groups them, through
 * the filter. Choosing one opens its diff in the diff tab, which marks it
 * here. One file is a tab stop; the arrows move the keyboard to the others
 * without opening them. A file marked Viewed is dimmed and checked.
 *
 * With Uncommitted, each file has Stage, Unstage, or Mark resolved, shown on
 * hover and keyboard focus, and Space on the file does the same; each group
 * has Stage all, Unstage all, or Mark all resolved, for the files it shows.
 * Each button's tooltip is the command it runs. Afterwards the keyboard
 * stays on the file, in its new group. Each file of Unstaged, Staged (once
 * there is a commit), and Untracked also has Discard, and Delete on the file
 * does the same; each of those groups has Discard all. They open a dialog
 * that asks first; afterwards the keyboard goes to the file that took the
 * discarded one's place.
 */
function FileList({ view, dimmed }: { view: ListedView; dimmed: string }) {
	const store = useStore();
	const state = useAppState();
	const buttons = useRef(new Map<string, HTMLButtonElement>());
	const order = listedOrder(view.files);
	const [focused, setFocused] = useState<string | null>(null);
	// The file the keyboard follows after a stage or unstage, by path, and where it was in the list.
	const following = useRef<{ path: string; index: number; settled: number } | null>(null);
	const focusedFile = focused === null ? undefined : order.find(file => fileKey(file) === focused);
	// The file the keyboard was on, else the open one, else the first, takes the tab stop.
	const tabStop = focusedFile ?? (view.selected === null ? undefined : order.find(file => sameFileChange(file, view.selected!))) ?? order[0] ?? null;
	const writable = view.compared === "uncommitted";

	useEffect(() => {
		const follow = followDue(following.current, view.settledWrites, state.dialog !== null);
		if (follow === null) return;
		following.current = null;
		// The file in its new group, else whatever took its place.
		const next = movedEntry(view.files, follow.path) ?? order[Math.min(follow.index, order.length - 1)];
		if (!next) return;
		setFocused(fileKey(next));
		buttons.current.get(fileKey(next))?.focus();
	});

	const listState: FileListState = { store, state, view, buttons, following, order, tabStop, setFocused, writable };
	const parts: FileListParts = { ...listState, actions: fileListActions(listState) };
	return (
		<div className={`change-groups${dimmed}`} onKeyDown={parts.actions.onKey}>
			{groupFileChanges(view.files).map(group => changeGroup(parts, group))}
		</div>
	);
}

/** What the pieces of a worktree's Changes view share. */
interface ChangesParts {
	store: AppStore;
	repository: Repository;
	worktree: Worktree;
	ids: { baseNote: string; filterId: string };
	list: RefObject<HTMLDivElement | null>;
	refreshing: boolean;
	overList: boolean;
	commit: ReturnType<typeof useCommitFocus>;
	look: WorktreeChangesLook;
}

/** Base's Commit… asks for the message box, which takes the keyboard once Uncommitted shows. */
function useCommitFocus() {
	const [wanted, setWanted] = useState(false);
	const focused = useCallback(() => setWanted(false), []);
	return { wanted, setWanted, focused };
}

function useChangesIds() {
	return { baseNote: useId(), filterId: useId() };
}

function missingFolder() {
	return (
		<div className="empty">
			<p className="empty-title">No changes to show</p>
			<p className="empty-text">{FOLDER_MISSING_CHANGES}</p>
		</div>
	);
}

function compareSwitch({ store, ids, look }: ChangesParts) {
	const { compared, unavailable } = look;
	return (
		<div className="changes-compare">
			<span className="changes-compare-label" aria-hidden="true">Compare with</span>
			<ModeSwitch
				label="Compare with"
				labels={COMPARISONS.map(choice => COMPARISON_LABELS[choice])}
				selected={COMPARISONS.indexOf(compared)}
				disabled={false}
				unavailable={COMPARISONS.map(choice => choice === "base" && unavailable !== null)}
				{...(unavailable === null ? {} : { describedBy: ids.baseNote })}
				onSelect={index => void store.compareChanges(COMPARISONS[index]!)}
			/>
		</div>
	);
}

function comparedLine({ store, repository, worktree, look }: ChangesParts) {
	return (
		<div className="changes-compare">
			{look.comparedShows && <span className="changes-compared" title={look.shown.title}>{look.shown.text}</span>}
			<button
				type="button"
				className="text-button changes-base-action"
				title={BASE_ACTION_TITLE}
				aria-haspopup="dialog"
				onClick={() => store.openDialog({ kind: "set-base", repository: repository.path, worktree: worktree.id })}
			>
				{describeBaseAction(worktree.base)}
			</button>
		</div>
	);
}

function commitArea({ store, repository, worktree, commit, look }: ChangesParts) {
	const { view, files } = look;
	return look.commitShows && (view!.compared === "uncommitted"
		? <CommitBox repository={repository} worktree={worktree} view={{ ...view!, files: files! }} focusWanted={commit.wanted} onFocused={commit.focused} />
		: (
			<CommitFromBase
				onChoose={() => {
					commit.setWanted(true);
					void store.compareChanges("uncommitted");
				}}
			/>
		));
}

function filterBox({ store, worktree, ids, list, look }: ChangesParts) {
	const { files, filter } = look;
	const clearFilter = (event: KeyboardEvent<HTMLInputElement>) => {
		event.preventDefault();
		event.stopPropagation();
		store.setChangesFilter(worktree.id, "");
	};
	// Down goes into the list, to the file that takes its tab stop.
	const enterList = (event: KeyboardEvent<HTMLInputElement>) => {
		const target = list.current?.querySelector<HTMLElement>('.change-file[tabindex="0"]');
		if (!target) return;
		event.preventDefault();
		target.focus();
	};
	return files !== null && files.length > 0 && (
		<div className="changes-filter">
			<label htmlFor={ids.filterId} className="visually-hidden">Filter changed files</label>
			<svg className="changes-filter-icon" aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
				<circle cx="11" cy="11" r="7" />
				<path d="m20 20-3.5-3.5" />
			</svg>
			<input
				id={ids.filterId}
				type="text"
				className="changes-filter-input"
				placeholder="Filter files"
				value={filter}
				spellCheck={false}
				autoComplete="off"
				onChange={event => store.setChangesFilter(worktree.id, event.target.value)}
				onKeyDown={event => {
					if (event.key === "Escape" && filter !== "") clearFilter(event);
					else if (event.key === "ArrowDown") enterList(event);
				}}
			/>
			{/* Always there, so a screen reader hears how many files match as the filter changes. */}
			<span className="visually-hidden" role="status">{look.filterResult}</span>
		</div>
	);
}

function changesBar({ store, repository, refreshing, look }: ChangesParts) {
	const { totals } = look;
	return (
		<div className="changes-bar">
			<span className="changes-state">
				{refreshing && <span className="changes-spinner"><StatusGlyph status={{ kind: "working", progress: null }} /></span>}
				<span className="changes-count" role="status">
					{look.countText}
					{totals !== null && <span className="visually-hidden">, {speakLineCounts(totals)}</span>}
				</span>
				{totals !== null && <LineCounts file={totals} />}
			</span>
			{/* Always there, so it speaks once when a refresh starts; "Reading changes" already speaks for an empty list. */}
			<span className="visually-hidden" role="status">{look.refreshNote}</span>
			<button
				type="button"
				className="text-button"
				disabled={refreshing}
				title="Read this repository's worktrees and their changes again"
				onClick={() => void store.reloadRepository(repository.path)}
			>
				Refresh
			</button>
		</div>
	);
}

function readProblem({ look }: ChangesParts) {
	const problem = look.view?.problem;
	return problem != null && (
		<div className="sidebar-error" role="alert">
			<p className="sidebar-error-title">Could not read the changes</p>
			<p className="sidebar-error-text">{problem}</p>
		</div>
	);
}

function writeProblem({ look }: ChangesParts) {
	const problem = look.view?.writeProblem;
	return problem != null && (
		<div className="sidebar-error" role="alert">
			<p className="sidebar-error-title">{INDEX_WRITE_FAILED[problem.action]}</p>
			{problem.command !== null && <p className="sidebar-error-text"><code>{problem.command}</code></p>}
			<p className="sidebar-error-text">{problem.message}</p>
		</div>
	);
}

const LISTINGS: Record<NonNullable<ChangesListing>, (look: WorktreeChangesLook) => ReactNode> = {
	clean: look => (
		<div className={`changes-clean${look.dimmed}`}>
			<p className="empty-title">No changes</p>
			<p className="empty-text">{describeNoChanges(look.compared, look.base)}</p>
		</div>
	),
	"no-match": look => <p className="empty-text changes-no-match">{look.filterResult}</p>,
	files: look => <FileList view={{ ...look.view!, files: look.shownFiles! }} dimmed={look.dimmed} />,
};

function changesFiles(parts: ChangesParts) {
	const { ids, list, look } = parts;
	return (
		<div className="changes-files" ref={list}>
			{compareSwitch(parts)}
			{comparedLine(parts)}
			{look.unavailable !== null && <p className="changes-base-note" id={ids.baseNote}>{look.unavailable}</p>}
			{commitArea(parts)}
			{filterBox(parts)}
			{changesBar(parts)}
			{readProblem(parts)}
			{writeProblem(parts)}
			{look.listing !== null && LISTINGS[look.listing](look)}
			{look.more && <p className="changes-more">{MORE_FILES_NOTE}</p>}
		</div>
	);
}

/** What the Changes view lists for a worktree: Compare with, the base, the commit box (or Base's Commit…), the counts and Refresh, the files, and the Review section. */
function WorktreeChanges({ repository, worktree }: { repository: Repository; worktree: Worktree }) {
	const store = useStore();
	const state = useAppState();
	const ids = useChangesIds();
	const busy = changesBusy(state, repository.path, worktree.id);
	const refreshing = useHeld(busy, REFRESH_HOLD_MS);
	const listed = state.changes?.worktree === worktree.id && state.changes.files !== null;
	const overList = useRefreshSpan(worktree.id, refreshing, listed).overList;
	const list = useRef<HTMLDivElement>(null);
	const commit = useCommitFocus();

	if (!worktree.pathExists) return missingFolder();

	const look = describeWorktreeChanges(state, worktree, overList);
	const parts: ChangesParts = { store, repository, worktree, ids, list, refreshing, overList, commit, look };
	return (
		<div className="changes">
			{changesFiles(parts)}
			<ReviewSection
				key={worktree.id}
				worktree={worktree.id}
				onGone={() => {
					// The section goes back to its hint with its last note: the keyboard goes to the list.
					setTimeout(() => (list.current?.querySelector<HTMLElement>('.change-file[tabindex="0"]') ?? document.getElementById(CHOPS_PANEL_ID))?.focus());
				}}
			/>
		</div>
	);
}

/**
 * The side panel's Changes view: what changed in the selected worktree,
 * with Stage, Unstage, Discard, and Commit in Uncommitted and the review of its notes at its foot. Choosing a file opens
 * its diff in the diff tab. The changes are read by `ChangesReader`.
 */
export function ChangesList() {
	const store = useStore();
	const state = useAppState();
	const titleId = useId();
	useSidePanelFocus("changes");
	const selected = selectedWorktree(state);
	const empty = describeChangesPanelEmpty(selected !== null);

	return (
		<aside id={CHOPS_PANEL_ID} className="chops-panel changes-panel" data-view="changes" aria-labelledby={titleId} tabIndex={-1}>
			<div className="chops-panel-head">
				<SidePanelTitle view="changes" titleId={titleId} title={CHANGES_PANEL_TITLE} />
				<button type="button" className="icon-button chops-panel-close" aria-label={CHANGES_CLOSE_LABEL} title={CHANGES_CLOSE_LABEL} onClick={() => hideSidePanel(store)}>
					<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
						<path d="M4 4l8 8M12 4l-8 8" />
					</svg>
				</button>
			</div>
			<div className="chops-panel-body changes-panel-body">
				{selected === null || empty !== null
					? <p className="empty-text changes-panel-empty">{empty}</p>
					: <WorktreeChanges key={selected.worktree.id} repository={selected.repository} worktree={selected.worktree} />}
			</div>
		</aside>
	);
}

/**
 * Reads the selected worktree's changes while the Changes view or its diff
 * tab shows, and again whenever its status on screen is read again, which
 * is when the repository reloads. It draws nothing. The store decides
 * whether that read shows a spinner (`follows`): not when the file watch
 * caused the reload.
 */
export function ChangesReader() {
	const store = useStore();
	const state = useAppState();
	const selected = selectedWorktree(state);
	const wanted = changesWanted(state);
	const repository = selected?.repository.path ?? null;
	// `worktree` is a new object after every reload of its repository, so this follows the rest of the status.
	const worktree = selected?.worktree ?? null;
	useEffect(() => {
		if (wanted && repository !== null && worktree !== null && worktree.pathExists) void store.readChanges(repository, worktree.id, { follows: true });
	}, [store, wanted, repository, worktree]);
	return null;
}

/**
 * Shows or hides the Changes view from the keyboard, as the title bar's
 * Changes button does. It draws nothing. It listens on the window in the
 * capture phase, so it hears the keys of a focused terminal too. The key is
 * taken only when it showed or hid the panel.
 */
export function ChangesShortcut() {
	const store = useStore();
	useEffect(() => {
		const onKeyDown = (event: globalThis.KeyboardEvent) => {
			if (!takesChangesPanelKey(event, store.getState(), isMac())) return;
			event.preventDefault();
			// A held chord shows or hides the panel once.
			if (!event.repeat) toggleChangesPanel(store);
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [store]);
	return null;
}
