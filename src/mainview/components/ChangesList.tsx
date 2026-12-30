import { type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { readCommentCounts, speakCommentCount } from "../review-comments-format";
import { CommentCount, ReviewCommentsLine } from "./ReviewComments";
import { type FileChange, sameFileChange } from "../../shared/file-changes";
import type { Repository, Worktree } from "../../shared/model";
import {
	AREA_TITLES, COMPARISONS, COMPARISON_LABELS, INDEX_WRITE_FAILED, MORE_FILES_NOTE, NO_REFRESH, type RefreshSpan, describeIndexCommand, describeNoChanges, fileAfterKey,
	groupFileChanges, groupIndexWrite, listedOrder, nextRefreshSpan, speakLineCounts,
} from "../changes-format";
import type { IndexAction } from "../../shared/index-writes";
import { fileDiscardable } from "../../shared/discard-files";
import { countFiles, filesActions, keyFiles, rowFiles, sameAction, selectBy, selectionKey } from "../changes-selection";
import { opensWorktreeMenu } from "../worktree-menu-format";
import { type FileMenu, type FileSelecting, askDiscard, useFileMenu, useFileSelection, writeFiles } from "./ChangesFileMenu";
import { discardTooltip } from "./changes-file-menu-parts";
import { NESTED_REPOSITORY_LABEL } from "../../shared/nested-repository";
import { shownIndexCommand } from "../store/changes-view";
import { DISCARD_ALL_LABEL, DISCARD_LABEL } from "../discard-format";
import { CHANGES_CLOSE_LABEL, changesWanted, takesChangesPanelKey } from "../changes-panel-format";
import { onScreen } from "../on-screen";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { BASE_ACTION_TITLE, describeBaseAction } from "../base-change-format";
import { ModeSwitch } from "./worktree-modes/ModeSwitch";
import { useAppState, useStore } from "../store/react";
import { type AppState, type ChangesView, changesBusy, fileViewed, selectedWorktree, writesWait } from "../store/state";
import { type ChangeRow, type ChangesListing, type WorktreeChangesLook, describeChangeRow, describeWorktreeChanges, filesIn, rowKeyWrite } from "./changes-list-parts";
import type { AppStore } from "../store/store";
import { StatusGlyph } from "./StatusGlyph";
import { ConflictBar, ConflictSideButtons, useConflictFocus } from "./ChangesConflicts";
import { describeSides } from "../../shared/conflicts";
import { CommitBox, CommitFromBase } from "./CommitBox";
import { useHandHeight } from "./fitted-message-box";
import { KindLetter, fileKey } from "./KindLetter";
import { ReviewSection } from "./ReviewNotes";
import type { ChangesSection } from "../../shared/changes-sections";
import { shownChangesSections } from "../changes-sections-format";
import { type SectionHeadProps, sectionPanelItems, useSectionHeads } from "./ChangesSectionMenu";
import { CommitGraph } from "./CommitGraph";
import { LineCounts } from "./LineCounts";
import { FactsSection } from "./FactsSection";
import { PanelEmpty, PanelError, PanelMenu } from "./SidePanelStates";
import { SidePanelShell, type SidePanelShellProps, toggleSidePanel, useSidePanelFocus } from "./SidePanel";
import { worktreeLabel } from "../format";
import { isMac } from "../platform";
import { iconFor } from "../file-icons";
import { currentAppearance, onAppearanceChange } from "../theme-apply";
import { FileIcon } from "./FileIcon";
import { useTabLayout } from "../tiling/layout-state";
import { visibleTabs } from "../store/panes";

export const FOLDER_MISSING_CHANGES = "The worktree's folder is missing, so there are no changes to read.";

/** How long the refresh indicator stays after a read ends, so reads one after another show as one refresh. */
export const REFRESH_HOLD_MS = 300;

/** Show the Changes view when it is hidden and hide it when it shows, from the shortcut (see ./SidePanel.tsx). */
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

interface FileListState {
	store: AppStore;
	state: AppState;
	view: ListedView;
	buttons: RefObject<Map<string, HTMLButtonElement>>;
	order: readonly FileChange[];
	tabStop: FileChange | null;
	setFocused: (key: string | null) => void;
	writable: boolean;
	selection: FileSelecting;
	menu: FileMenu;
	/** Which drawings the file icons take, as in the Files panel. */
	appearance: ReturnType<typeof currentAppearance>;
}

interface FileListParts extends FileListState {
	actions: ReturnType<typeof fileListActions>;
}

/** Stage, unstage, and discard from the list, and the list's own keys. Where the keyboard goes afterwards is the store's (see ../store/changes-view.ts). */
function fileListActions({ store, view, buttons, order, tabStop, setFocused, writable, selection }: FileListState) {
	const write = (action: IndexAction, files: readonly FileChange[]) => writeFiles(store, view, action, files);
	/** Ask before discarding `files`. */
	const discard = (files: readonly FileChange[]) => askDiscard(store, view, files);
	/** A Discard button's tooltip: the commands, or why the files cannot be discarded. */
	const discardTitle = (files: readonly FileChange[]) => discardTooltip(filesActions(files, view.hasCommit).discardSteps);

	/** The keys that select, with Uncommitted: whether it was one. */
	const selects = (event: KeyboardEvent<HTMLDivElement>): boolean => {
		const what = writable ? selectionKey(event, isMac(), selection.files.length > 0) : null;
		if (what === null || tabStop === null) return false;
		const act = {
			all: () => selection.all(order),
			clear: () => selection.clear(tabStop),
			toggle: () => selection.select(order, tabStop, "toggle"),
			extend: () => {
				const to = fileAfterKey(order, tabStop, event.key)!;
				selection.extend(order, tabStop, to);
				focus(to);
			},
		};
		act[what]();
		return true;
	};
	const focus = (file: FileChange) => {
		setFocused(fileKey(file));
		buttons.current.get(fileKey(file))?.focus();
	};
	const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
		if (selects(event)) return event.preventDefault();
		// Alt+Up and Alt+Down open the previous and next file (see ./DiffTab.tsx), so they do not move the keyboard here too.
		if (withModifier(event)) return;
		const next = fileAfterKey(order, tabStop, event.key);
		if (next === null) return;
		event.preventDefault();
		selection.moved(next);
		focus(next);
	};
	return { write, discard, discardTitle, onKey };
}

/** Open the menu of the row's file, or of the selected ones: at the pointer, or under the row when `at` is null. */
function showRowMenu({ selection, menu }: FileListParts, row: ChangeRow, file: FileChange, event: { preventDefault(): void; currentTarget: HTMLButtonElement }, at: { left: number; top: number } | null) {
	event.preventDefault();
	menu.show({ name: row.key, button: event.currentTarget, files: rowFiles(selection.files, file) }, at);
}

/** Delete asks to discard, as the row's Discard does; Space stages or unstages, where Enter opens the diff. With files selected, both take those. */
function writeByKey({ actions, view, selection }: FileListParts, file: FileChange, event: KeyboardEvent<HTMLButtonElement>) {
	const write = rowKeyWrite(event, keyFiles(selection.files, file), view.hasCommit);
	if (write === null) return;
	event.preventDefault();
	if (event.repeat) return;
	if (write.action === "discard") actions.discard(write.files);
	else actions.write(write.action, write.files);
}

/** The keys on a file, with Uncommitted: Base is review only. */
function onRowKey(parts: FileListParts, row: ChangeRow, file: FileChange, event: KeyboardEvent<HTMLButtonElement>) {
	if (!parts.writable) return;
	if (opensWorktreeMenu(event)) showRowMenu(parts, row, file, event, null);
	else writeByKey(parts, file, event);
}

/** What the mouse does on a file: a plain click opens its diff, one with Ctrl or Shift selects as in VS Code, and a right-click opens the menu. */
function fileMouse(parts: FileListParts, row: ChangeRow, file: FileChange) {
	const { store, order, writable, selection, setFocused } = parts;
	const by = (event: MouseEvent) => (writable ? selectBy(event, isMac()) : null);
	return {
		// Shift+click would select the text between two rows.
		onMouseDown: (event: MouseEvent) => {
			if (event.shiftKey && writable) event.preventDefault();
		},
		// A click opens the diff in the pane's preview tab, a double click in a tab of its own (issue 746).
		onClick: (event: MouseEvent<HTMLButtonElement>) => {
			const how = by(event);
			if (how === null) {
				selection.clear(file);
				return void store.selectChangedFile(file);
			}
			selection.select(order, file, how);
			setFocused(row.key);
			event.currentTarget.focus();
		},
		onDoubleClick: (event: MouseEvent) => {
			if (by(event) === null) void store.selectChangedFile(file, true);
		},
		onContextMenu: (event: MouseEvent<HTMLButtonElement>) => {
			if (writable) showRowMenu(parts, row, file, event, { left: event.clientX, top: event.clientY });
		},
	};
}

function fileButton(parts: FileListParts, row: ChangeRow, file: FileChange, comments: number) {
	const { buttons, setFocused, appearance } = parts;
	const { key } = row;
	return (
		<button
			type="button"
			className={row.fileClass}
			aria-current={row.current}
			aria-label={comments > 0 ? `${row.label}, ${speakCommentCount(comments)}` : row.label}
			aria-keyshortcuts={row.keyShortcuts}
			title={row.title}
			tabIndex={row.tabIndex}
			data-side-panel-focus={row.tabIndex === 0 ? "" : undefined}
			ref={element => {
				if (element) buttons.current.set(key, element);
				else buttons.current.delete(key);
			}}
			onFocus={() => setFocused(key)}
			{...fileMouse(parts, row, file)}
			onKeyDown={event => onRowKey(parts, row, file, event)}
		>
			<FileIcon className="change-file-icon" icon={iconFor(row.name, row.nested ? "folder" : "file", false, appearance)} />
			<span className="change-file-name">{row.name}</span>
			{row.folder !== "" && <span className="change-file-folder">{row.folder}</span>}
			{row.viewed && <ViewedMark />}
			{comments > 0 && <CommentCount count={comments} />}
			{row.nested ? <span className="change-counts change-nested" aria-hidden="true">{NESTED_REPOSITORY_LABEL}</span> : <LineCounts file={file} />}
			<KindLetter file={file} />
		</button>
	);
}

/** A row's button when it takes several files says how many: "Stage 3", spoken as "Stage 3 files". */
const several = (label: string, files: readonly FileChange[], file: FileChange) =>
	(files.length > 1 ? { text: `${label} ${files.length}`, spoken: `${label} ${countFiles(files.length)}` } : { text: label, spoken: `${label} ${file.path}` });

function stageButton({ state, view, setFocused, actions, selection }: FileListParts, row: ChangeRow, file: FileChange) {
	const { own } = row;
	if (own === null) return null;
	const files = sameAction(rowFiles(selection.files, file), file);
	const { text, spoken } = several(own.label, files, file);
	return (
		<button
			type="button"
			className="change-file-action"
			title={describeIndexCommand(shownIndexCommand(view, own.action, files))}
			aria-label={spoken}
			aria-disabled={writesWait(state, view) || undefined}
			tabIndex={row.tabIndex}
			onFocus={() => setFocused(row.key)}
			onClick={() => actions.write(own.action, files)}
		>
			{text}
		</button>
	);
}

function discardButton({ state, view, setFocused, actions, selection }: FileListParts, row: ChangeRow, file: FileChange) {
	if (!row.discards) return null;
	const files = filesActions(rowFiles(selection.files, file), view.hasCommit).discard;
	const { text, spoken } = several(DISCARD_LABEL, files, file);
	return (
		<button
			type="button"
			className="change-file-action discard"
			title={actions.discardTitle(files)}
			aria-label={spoken}
			aria-haspopup="dialog"
			aria-disabled={writesWait(state, view) || undefined}
			tabIndex={row.tabIndex}
			onFocus={() => setFocused(row.key)}
			onClick={() => actions.discard(files)}
		>
			{text}
		</button>
	);
}

/** A conflicted file's Ours and Theirs, with Uncommitted. */
function sideButtons({ state, view, writable, setFocused }: FileListParts, row: ChangeRow, file: FileChange) {
	const path = selectedWorktree(state)?.worktree.path;
	return writable && file.area === "conflicted" && path !== undefined && (
		<ConflictSideButtons view={view} path={path} file={file} waits={writesWait(state, view)} tabIndex={row.tabIndex} onFocus={() => setFocused(row.key)} />
	);
}

function fileRow(parts: FileListParts, file: FileChange) {
	const { state, view, writable, tabStop } = parts;
	const viewed = fileViewed(state, view.worktree, view.compared, file);
	const row = describeChangeRow(file, { writable, hasCommit: view.hasCommit, tabStop, selected: view.selected, viewed, picked: parts.selection.has(file) });
	// Review comments are on the pull request's diff, which is the comparison with the base.
	const comments = view.compared === "base" ? readCommentCounts(state.reviewComments[view.worktree]).get(file.path) ?? 0 : 0;
	return (
		<li key={row.key} className={row.rowClass}>
			{fileButton(parts, row, file, comments)}
			{(row.own !== null || row.discards) && (
				<span className="change-file-actions">
					{sideButtons(parts, row, file)}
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
			onClick={() => actions.discard(discardable)}
		>
			{DISCARD_ALL_LABEL}
		</button>
	);
}

function groupIndexButton({ state, view, actions }: FileListParts, group: FileGroup, all: ReturnType<typeof groupIndexWrite>) {
	return all !== null && (
		<button
			type="button"
			className="change-group-action"
			title={describeIndexCommand(shownIndexCommand(view, all.action, all.files))}
			aria-label={`${all.label}: ${filesIn(all.files.length, group.area)}`}
			aria-disabled={writesWait(state, view) || undefined}
			onClick={() => actions.write(all.action, all.files)}
		>
			{all.label}
		</button>
	);
}

function changeGroup(parts: FileListParts, group: FileGroup) {
	const { view, writable } = parts;
	const all = writable ? groupIndexWrite(group.area, group.files) : null;
	const discardable = writable ? group.files.filter(file => fileDiscardable(file, view.hasCommit)) : [];
	return (
		<section key={group.area} className="change-group" aria-label={AREA_TITLES[group.area]}>
			<div className="change-group-head">
				<h3 className="change-group-title">
					{AREA_TITLES[group.area]}
					<span className="change-group-count">{group.files.length}</span>
				</h3>
				{groupIndexButton(parts, group, all)}
				{discardAllButton(parts, group, discardable)}
			</div>
			{writable && group.area === "conflicted" && <p className="change-sides">{describeSides(view.operation)}</p>}
			<ul className="change-files">
				{group.files.map(file => fileRow(parts, file))}
			</ul>
		</section>
	);
}

/**
 * The list of changed files, grouped as `git status` groups them, through
 * the filter. Choosing one opens its diff in a diff tab, which marks it
 * here. One file is a tab stop; the arrows move the keyboard to the others
 * without opening them. A file marked Viewed is dimmed and checked. Each
 * file shows the icon the Files panel shows for its name.
 *
 * With Uncommitted, each file has Stage, Unstage, or Mark resolved, shown on
 * hover and keyboard focus (not the focus a click gives), and Space on the file does the same; a conflicted
 * file has Ours and Theirs too. Each group
 * has Stage all, Unstage all, or Mark all resolved, for the files it shows.
 * Above the groups, the bar with the counts has one more Stage all, for
 * every file shown in Unstaged and Untracked (see `stageAllButton`).
 * Each button's tooltip is the command it runs. Afterwards the keyboard
 * stays on the file, in its new group. Each file of Unstaged, Staged (once
 * there is a commit), and Untracked also has Discard, and Delete on the file
 * does the same; each of those groups has Discard all, last in its heading. They open a dialog
 * that asks first; afterwards the keyboard goes to the file that took the
 * discarded one's place.
 *
 * With Uncommitted, several files can be selected as in VS Code (issue
 * 1606): Ctrl+click, Shift+click, Shift with the arrows, Ctrl+Space, and
 * Ctrl+A. They keep the open file's mark, and Stage, Unstage, Discard,
 * Space, Delete, and the right-click menu then take all of them.
 */
function FileList({ view, dimmed, selection, menu }: { view: ListedView; dimmed: string; selection: FileSelecting; menu: FileMenu }) {
	const store = useStore();
	const state = useAppState();
	const buttons = useRef(new Map<string, HTMLButtonElement>());
	const order = listedOrder(view.files);
	const [focused, setFocused] = useState<string | null>(null);
	const focusedFile = focused === null ? undefined : order.find(file => fileKey(file) === focused);
	// The file the keyboard was on, else the open one, else the first, takes the tab stop.
	const tabStop = focusedFile ?? (view.selected === null ? undefined : order.find(file => sameFileChange(file, view.selected!))) ?? order[0] ?? null;
	const writable = view.compared === "uncommitted";
	const appearance = useSyncExternalStore(onAppearanceChange, currentAppearance, currentAppearance);

	// A list that just mounted did not hold the keyboard, so it takes no write's file.
	useEffect(() => {
		store.takeKeyboard();
	}, [store]);
	// After a write the store names the file the keyboard goes to (see ../store/changes-view.ts); it moves once no dialog is open.
	useEffect(() => {
		if (state.dialog !== null) return;
		const next = store.takeKeyboard();
		if (next === null) return;
		setFocused(fileKey(next));
		buttons.current.get(fileKey(next))?.focus();
	});

	const listState: FileListState = { store, state, view, buttons, order, tabStop, setFocused, writable, selection, menu, appearance };
	const parts: FileListParts = { ...listState, actions: fileListActions(listState) };
	return (
		<div className={`change-groups${dimmed}`} onKeyDown={parts.actions.onKey}>
			<span className="visually-hidden" role="status">{selection.spoken}</span>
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
	/** Whether a write button waits, as while another write or a commit runs. */
	waits: boolean;
	selection: FileSelecting;
	menu: FileMenu;
	/** How many review notes the worktree has. */
	notes: number;
}

/**
 * What the commit box keeps while Base shows in its place: whether Base's
 * Commit… asked for the message box, which takes the keyboard once
 * Uncommitted shows, and the height the box was stretched to by hand.
 */
function useCommitFocus(message: string) {
	const [wanted, setWanted] = useState(false);
	const focused = useCallback(() => setWanted(false), []);
	return { wanted, setWanted, focused, hand: useHandHeight(message) };
}

/** The files' part of the view, which takes the keyboard back after a conflict action. */
function useListRef(dialog: AppState["dialog"]) {
	const list = useRef<HTMLDivElement>(null);
	useConflictFocus(dialog, list);
	return list;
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
		<div className="changes-compare-switch">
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
		? <CommitBox repository={repository} worktree={worktree} view={{ ...view!, files: files! }} focusWanted={commit.wanted} onFocused={commit.focused} hand={commit.hand} />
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

/** The list's own Stage all: every file shown in Unstaged and Untracked, in one `git add`. Never a conflict. */
function stageAllButton({ store, look, waits }: ChangesParts) {
	const { stageAll, view } = look;
	return stageAll !== null && view !== null && (
		<button
			type="button"
			className="text-button changes-stage-all"
			title={describeIndexCommand(shownIndexCommand(view, "stage", stageAll.files))}
			aria-label={stageAll.label}
			aria-disabled={waits || undefined}
			onClick={() => {
				if (!waits) void store.writeIndex("stage", stageAll.files);
			}}
		>
			Stage all
		</button>
	);
}

function changesBar(parts: ChangesParts) {
	const { refreshing, look } = parts;
	const { totals } = look;
	return (
		<div className="changes-bar">
			<span className="changes-state">
				{refreshing && <span className="changes-spinner"><StatusGlyph status={{ kind: "working", progress: null }} /></span>}
				<span className="changes-count" role="status" title={look.countText}>
					{look.countText}
					{totals !== null && <span className="visually-hidden">, {speakLineCounts(totals)}</span>}
				</span>
				{totals !== null && <LineCounts file={totals} />}
			</span>
			{/* Always there, so it speaks once when a refresh starts; "Reading changes" already speaks for an empty list. */}
			<span className="visually-hidden" role="status">{look.refreshNote}</span>
			<span className="changes-bar-actions">
				{stageAllButton(parts)}
			</span>
		</div>
	);
}

function readProblem({ store, repository, look }: ChangesParts) {
	const problem = look.view?.problem;
	return problem != null && <PanelError title="Could not read the changes" detail={problem} onRetry={() => void store.reloadRepository(repository.path)} />;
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

const LISTINGS: Record<NonNullable<ChangesListing>, (look: WorktreeChangesLook, parts: Pick<ChangesParts, "selection" | "menu">) => ReactNode> = {
	clean: look => (
		<div className={`changes-clean${look.dimmed}`}>
			<PanelEmpty icon="changes" title="No changes" text={describeNoChanges(look.compared, look.base)} />
		</div>
	),
	"no-match": look => (
		<div className="changes-no-match">
			<PanelEmpty icon="search" title="No changed files match" text={look.filterResult} />
		</div>
	),
	files: (look, { selection, menu }) => <FileList view={{ ...look.view!, files: look.shownFiles! }} dimmed={look.dimmed} selection={selection} menu={menu} />,
};

/** The merge or rebase in progress, over the list: it shows with no file left to list too. Base is review only. */
function conflictBar({ worktree, look, waits }: ChangesParts) {
	const { view } = look;
	return view?.compared === "uncommitted" && view.files !== null && <ConflictBar view={{ ...view, files: view.files }} worktree={worktree} waits={waits} />;
}

function changesFiles(parts: ChangesParts) {
	const { ids, list, look } = parts;
	return (
		<div className="changes-files" ref={list}>
			{comparedLine(parts)}
			{look.unavailable !== null && <p className="changes-base-note" id={ids.baseNote}>{look.unavailable}</p>}
			{look.view?.compared === "base" && <ReviewCommentsLine repository={parts.repository.path} worktree={parts.worktree} />}
			{changesBar(parts)}
			{readProblem(parts)}
			{writeProblem(parts)}
			{conflictBar(parts)}
			{look.listing !== null && LISTINGS[look.listing](look, parts)}
			{look.more && <p className="changes-more">{MORE_FILES_NOTE}</p>}
		</div>
	);
}

/** Refresh, in the header: reads the repository's worktrees and their changes again, turning while it reads. */
function refreshButton({ store, repository, refreshing }: ChangesParts) {
	return (
		<button
			type="button"
			className="icon-button side-panel-refresh"
			aria-label="Refresh"
			title="Read this repository's worktrees and their changes again"
			aria-disabled={refreshing}
			onClick={() => {
				if (!refreshing) void store.reloadRepository(repository.path);
			}}
		>
			<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
				<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" />
			</svg>
		</button>
	);
}

/** The header's ⋯: Change base…, Discard all… for every file Uncommitted lists that can be discarded, the sections at the foot to show or hide, and Reset order for those. */
function moreMenu({ store, repository, worktree, look, notes }: ChangesParts, resetOrder: () => void) {
	const view = look.view;
	const discardable = view?.compared === "uncommitted" ? (look.files ?? []).filter(file => fileDiscardable(file, view.hasCommit)) : [];
	return (
		<PanelMenu
			label="More changes actions"
			items={[
				{ label: describeBaseAction(worktree.base), onSelect: () => store.openDialog({ kind: "set-base", repository: repository.path, worktree: worktree.id }) },
				{
					label: `${DISCARD_ALL_LABEL}…`,
					separatorAfter: true,
					unavailable: discardable.length === 0 ? "Only in Uncommitted, with a change to discard." : null,
					onSelect: () => store.openDialog({ kind: "discard-files", repository: repository.path, worktree: worktree.id, files: discardable.map(file => ({ area: file.area, path: file.path, previousPath: file.previousPath })) }),
				},
				...sectionPanelItems(store, notes, resetOrder),
			]}
		/>
	);
}

/** How many reads with a spinner, such as Refresh, ended since the view showed: the graph and the sections under it read again after each (issue 836). */
function useRefreshCount(refreshing: boolean): number {
	const [count, setCount] = useState(0);
	const [was, setWas] = useState(refreshing);
	// Set while rendering, as React allows for state that follows props.
	if (was !== refreshing) {
		setWas(refreshing);
		if (!refreshing) setCount(count + 1);
	}
	return count;
}

/**
 * The foot of the view: each section that is not hidden, in the order
 * the menus list them in, the person's own (issues 1215 and 1216). A hidden one is not drawn, so it reads
 * nothing. With none there is no foot, and the files take its room. The
 * styles are told how many show.
 */
function changesFooter({ repository, worktree, list }: ChangesParts, state: AppState, refreshed: number, head: (section: ChangesSection) => SectionHeadProps): Pick<SidePanelShellProps, "footer" | "style"> {
	const draw = (section: ChangesSection) => {
		if (section === "graph") return <CommitGraph key={section} repository={repository} worktree={worktree} refreshed={refreshed} head={head(section)} />;
		if (section !== "review") return <FactsSection key={section} section={section} repository={repository} worktree={worktree} refreshed={refreshed} head={head(section)} />;
		return (
			<ReviewSection
				key={section}
				worktree={worktree.id}
				head={head(section)}
				onGone={() => {
					// The section goes back to its hint with its last note: the keyboard goes to the list.
					setTimeout(() => (list.current?.querySelector<HTMLElement>('.change-file[tabindex="0"]') ?? document.getElementById(CHOPS_PANEL_ID))?.focus());
				}}
			/>
		);
	};
	const shown = shownChangesSections(state);
	return { footer: shown.length > 0 ? shown.map(draw) : null, style: { "--sections": shown.length } as CSSProperties };
}

/** What the state says the view shows, whether its writes wait, and the files selected in it with their menu. */
function useChangesLook(store: AppStore, state: AppState, worktree: Worktree, overList: boolean) {
	const look = describeWorktreeChanges(state, worktree, overList);
	const selection = useFileSelection(look.view, look.shownFiles);
	const menu = useFileMenu(store, look.view, selection);
	return { look, selection, menu, waits: look.view !== null && writesWait(state, look.view) };
}

/** What the Changes view shows for a worktree: in the header Refresh and ⋯; Compare with and the filter under it; the commit box pinned under them; the base, the counts, and the files; and its sections at its foot. */
function WorktreeChanges({ repository, worktree, titleId }: { repository: Repository; worktree: Worktree; titleId: string }) {
	const store = useStore();
	const state = useAppState();
	const ids = useChangesIds();
	const busy = changesBusy(state, repository.path, worktree.id);
	const refreshing = useHeld(busy, REFRESH_HOLD_MS);
	const listed = state.changes?.worktree === worktree.id && state.changes.files !== null;
	const overList = useRefreshSpan(worktree.id, refreshing, listed).overList;
	const refreshed = useRefreshCount(refreshing);
	const list = useListRef(state.dialog);
	const commit = useCommitFocus(state.commitMessages[worktree.id] ?? "");
	const notes = state.reviews[worktree.id]?.length ?? 0;
	const sections = useSectionHeads(notes);
	const shell = { view: "changes", className: "changes-panel", bodyClassName: "changes-panel-body", titleId, context: worktreeLabel(worktree), closeLabel: CHANGES_CLOSE_LABEL } as const;

	const { look, selection, menu, waits } = useChangesLook(store, state, worktree, overList);

	if (!worktree.pathExists) return <SidePanelShell {...shell}>{missingFolder()}</SidePanelShell>;

	const parts: ChangesParts = { store, repository, worktree, ids, list, refreshing, overList, commit, look, waits, selection, menu, notes };
	const toolbar = (
		<>
			{compareSwitch(parts)}
			{filterBox(parts)}
		</>
	);
	return (
		<SidePanelShell {...shell} actions={<>{refreshButton(parts)}{moreMenu(parts, sections.resetOrder)}</>} toolbar={toolbar} pinned={commitArea(parts) || null} {...changesFooter(parts, state, refreshed, sections.head)} extra={<>{sections.extra}{menu.menu}</>}>
			<div className="changes">{changesFiles(parts)}</div>
		</SidePanelShell>
	);
}

/**
 * The side panel's Changes view: what changed in the selected worktree,
 * with Stage, Unstage, Discard, and the commit box above the files in Uncommitted, and the review of its notes at its foot. Choosing a file opens
 * its diff in a diff tab. The changes are read by `ChangesReader`.
 */
export function ChangesList() {
	const state = useAppState();
	const titleId = useId();
	useSidePanelFocus("changes");
	const selected = selectedWorktree(state);

	if (selected === null) {
		return (
			<SidePanelShell view="changes" className="changes-panel" bodyClassName="changes-panel-body" titleId={titleId} closeLabel={CHANGES_CLOSE_LABEL}>
				<PanelEmpty icon="changes" title="No worktree selected" text="Pick a worktree in the sidebar to see its changes." />
			</SidePanelShell>
		);
	}
	return <WorktreeChanges key={selected.worktree.id} repository={selected.repository} worktree={selected.worktree} titleId={titleId} />;
}

/**
 * Reads the selected worktree's changes while the Changes view, its diff
 * tab, or a file tab of its files shows, and again whenever its status on screen is read again, which
 * is when the repository reloads. It draws nothing. The store decides
 * whether that read shows a spinner (`follows`): not when the file watch
 * caused the reload.
 */
export function ChangesReader() {
	const store = useStore();
	const state = useAppState();
	const selected = selectedWorktree(state);
	// A diff tab shown in any pane wants the changes, so its diff keeps up (issue 746).
	useTabLayout(selected?.worktree.id ?? "");
	const wanted = changesWanted(state, onScreen(state), selected ? visibleTabs(selected.worktree.id) : []);
	const repository = selected?.repository.path ?? null;
	// `worktree` is a new object after every reload of its repository, so this follows the rest of the status.
	const worktree = selected?.worktree ?? null;
	useEffect(() => {
		if (wanted && repository !== null && worktree !== null && worktree.pathExists) void store.readChanges(repository, worktree.id, { follows: true });
	}, [store, wanted, repository, worktree]);
	return null;
}

/**
 * Shows or hides the Changes view from the keyboard, as its rail button
 * does. It draws nothing. It listens on the window in the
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
