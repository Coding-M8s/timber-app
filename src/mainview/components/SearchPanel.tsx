import { type KeyboardEvent, memo, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { textOrder } from "../file-order";
import { iconFor } from "../file-icons";
import { isWholeWordKey } from "../search-files-format";
import { SEARCH_VIEW_CLOSE_LABEL, comparePaths, type SearchViewFile, type SearchViewModel, type SearchViewRow, replacePlan, searchListKey, searchOf, searchViewModel } from "../search-view-format";
import { isMac } from "../platform";
import { useAppState, useStore } from "../store/react";
import { type SearchViewState, selectedWorktree } from "../store/state";
import type { AppStore } from "../store/store";
import { worktreeLabel } from "../format";
import { FileIcon } from "./FileIcon";
import { currentAppearance, onAppearanceChange } from "../theme-apply";
import { FieldToggle, REPLACE_ALL_ICON, REPLACE_ICON } from "./FindWidget";
import { ReplaceArrow } from "./ReplaceArrow";
import { SidePanelShell, useSidePanelFocus } from "./SidePanel";
import { PanelEmpty, PanelFilter } from "./SidePanelStates";
import { useTextSearchRun } from "./use-text-search-run";

/*
 * The side panel's Search view (issue 1661), as VS Code's: find, and replace
 * when its row is shown, across the files of the selected worktree. Matches
 * are grouped by file; files fold; a match opens its file at the line and
 * the list stays. It is offered while Find and replace is on.
 */

/** The row buttons the arrow keys step through. */
const ROW = "[data-search-row]";

/** The list's own keys (`searchListKey`). */
function onListKey(event: KeyboardEvent<HTMLElement>, fold: (path: string, folded: boolean) => void) {
	const row = (event.target as HTMLElement).closest<HTMLElement>(ROW);
	if (row === null) return;
	const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(ROW)];
	const does = searchListKey(event.key, { file: row.dataset.file, index: rows.indexOf(row) });
	if (does === null) return;
	event.preventDefault();
	if ("fold" in does) fold(does.fold, does.away);
	else rows[does.to]?.focus();
}

interface RowActions {
	/** Null while the rows offer no replace: the replace row is hidden, or they are lines found already. */
	replace: ((path: string, at?: { line: number; column: number }) => void) | null;
	open: (path: string, row: SearchViewRow) => void;
	/** The rows cannot be replaced right now. Their buttons stay, so the keyboard keeps its place. */
	busy: boolean;
}

/** One match: the line around it, with the replacement beside the text struck through once one is typed. */
const MatchRow = memo(function MatchRow({ path, row, replacement, replace, open, busy }: { path: string; row: SearchViewRow; replacement: string } & RowActions) {
	const replacing = replacement !== "";
	return (
		<li className="search-view-match">
			<button type="button" className="search-view-line" data-search-row="" title={`Line ${row.line}`} onClick={() => open(path, row)}>
				<span className="search-view-text">
					{row.before}
					<span className={replacing ? "search-view-old" : "search-view-found"}>{row.match}</span>
					{replacing && <span className="search-view-new">{replacement}</span>}
					{row.after}
				</span>
			</button>
			{replace !== null && (
				<button type="button" className="icon-button search-view-replace" aria-label={`Replace the match at line ${row.line} of ${path}`} title="Replace" aria-disabled={busy} onClick={() => { if (!busy) replace(path, row); }}>{REPLACE_ICON}</button>
			)}
		</li>
	);
});

function FileGroup({ file, folded, replacement, fold, replace, open, busy }: { file: SearchViewFile; folded: boolean; replacement: string; fold: (path: string, folded: boolean) => void } & RowActions) {
	const count = file.rows.length;
	const appearance = useSyncExternalStore(onAppearanceChange, currentAppearance, currentAppearance);
	return (
		<li className="search-view-file">
			<div className="search-view-file-head">
				<button type="button" className="search-view-name" data-search-row="" data-file={file.path} aria-expanded={!folded} title={file.path} onClick={() => fold(file.path, !folded)}>
					<span className="search-view-chevron" aria-hidden="true">{folded ? "▸" : "▾"}</span>
					<FileIcon className="search-view-icon" icon={iconFor(file.name, "file", false, appearance)} />
					<span className="search-view-basename">{file.name}</span>
					<span className="search-view-folder">{file.folder}</span>
					<span className="search-view-count" aria-label={`${count} ${count === 1 ? "result" : "results"}`}>{count}</span>
				</button>
				{replace !== null && (
					<button type="button" className="icon-button search-view-replace" aria-label={`Replace all in ${file.path}`} title="Replace all in this file" aria-disabled={busy} onClick={() => { if (!busy) replace(file.path); }}>{REPLACE_ICON}</button>
				)}
			</div>
			{!folded && (
				<ul className="search-view-matches">
					{file.rows.map(row => <MatchRow key={row.key} path={file.path} row={row} replacement={replacement} replace={replace} open={open} busy={busy} />)}
				</ul>
			)}
		</li>
	);
}

/**
 * Gives the keyboard, after a replace from a row, to the button now where
 * that row's was, so matches can be replaced one after another. Call what it
 * gives as the replace is asked for.
 */
function useKeptPlace(list: React.RefObject<HTMLUListElement | null>, model: SearchViewModel) {
	const place = useRef<number | null>(null);
	const buttons = () => [...list.current?.querySelectorAll<HTMLElement>(".search-view-replace") ?? []];
	useEffect(() => {
		if (place.current === null || !model.replaceable) return;
		const at = place.current;
		place.current = null;
		// Only when nothing has it, as after its row went: a person typing elsewhere keeps the keyboard.
		if (document.activeElement !== null && document.activeElement !== document.body) return;
		const rest = buttons();
		rest[Math.min(at, rest.length - 1)]?.focus();
	}, [model]);
	return () => {
		const at = buttons().indexOf(document.activeElement as HTMLElement);
		place.current = at < 0 ? null : at;
	};
}

/** Open a match's file at its line. After Shift+F12 it is a jump go back returns from. The list stays. */
function openMatch(store: AppStore, worktree: string, path: string, row: SearchViewRow): void {
	const search = searchOf(store.getState(), worktree);
	const matches = search.answer?.result.outcome === "found" ? search.answer.result.matches : [];
	// Previous and Next file go in the order the list draws.
	const order = textOrder(matches).sort((a, b) => comparePaths(a.path, b.path));
	store.openFile(worktree, path, { line: row.line, column: row.column }, search.from === undefined ? undefined : { kind: "from", place: search.from }, { from: { order, path } });
}

/** The newest search for the words and switches as set, run while the view shows. */
function useViewSearch(store: AppStore, worktree: string, search: SearchViewState) {
	return useTextSearchRun({
		store, worktree, query: search.query, wholeWord: search.wholeWord, matchCase: search.matchCase, each: true, shown: search.answer, again: search.again,
		answered: answer => store.changeSearch(worktree, { answer }),
	});
}

/** The find field takes the keyboard, its text selected, when a key opened the view. */
function useAskedFocus(store: AppStore, field: React.RefObject<HTMLDivElement | null>) {
	const asked = useAppState().searchFocus;
	useEffect(() => {
		if (!asked) return;
		const input = field.current?.querySelector("input");
		input?.focus();
		input?.select();
		store.searchFocused();
	}, [asked, store, field]);
}

function SearchFields({ worktree, search }: { worktree: string; search: SearchViewState }) {
	const store = useStore();
	const field = useRef<HTMLDivElement>(null);
	useAskedFocus(store, field);
	const change = (patch: Parameters<AppStore["changeSearch"]>[1]) => store.changeSearch(worktree, patch);
	return (
		<div ref={field} className="search-view-fields">
			<ReplaceArrow shown={search.replaceShown} onToggle={() => change({ replaceShown: !search.replaceShown })} />
			<div className="search-view-inputs">
				<PanelFilter label="Search" value={search.query} focusTarget className="with-toggles" clearButton={false} onChange={query => change({ query })} input={{
					onKeyDown: event => {
						if (isWholeWordKey(event.nativeEvent)) change({ wholeWord: !search.wholeWord });
						else if (event.key === "Enter") store.searchAgain(worktree);
						else return;
						event.preventDefault();
					},
				}}>
					<span className="search-view-toggles">
						<FieldToggle label="Match case" pressed={search.matchCase} onToggle={matchCase => change({ matchCase })}>Aa</FieldToggle>
						<FieldToggle label="Whole word" title={`Whole word (${isMac() ? "Option" : "Alt"}+W)`} pressed={search.wholeWord} onToggle={wholeWord => change({ wholeWord })}><span className="search-view-word">ab</span></FieldToggle>
					</span>
				</PanelFilter>
				{search.replaceShown && (
					<div className="search-view-replace-row">
						<div className="side-panel-search">
							{REPLACE_ICON}
							<input type="text" className="filter" aria-label="Replace" placeholder="Replace" spellCheck={false} value={search.replacement} onChange={event => change({ replacement: event.target.value })} />
						</div>
						<button type="button" className="icon-button search-view-replace-all" aria-label="Replace all" title="Replace all" disabled={replacePlan(store.getState(), worktree, "all").count === 0 || search.replacing} onClick={() => store.openDialog({ kind: "replace-all", worktree })}>{REPLACE_ALL_ICON}</button>
					</div>
				)}
			</div>
		</div>
	);
}

function SearchResults({ worktree, search, model, stopped }: { worktree: string; search: SearchViewState; model: SearchViewModel; stopped: boolean }) {
	const store = useStore();
	const list = useRef<HTMLUListElement>(null);
	const keepPlace = useKeptPlace(list, model);
	const folded = new Set(search.folded);
	const fold = (path: string, away: boolean) => {
		const rest = searchOf(store.getState(), worktree).folded.filter(other => other !== path);
		store.changeSearch(worktree, { folded: away ? [...rest, path] : rest });
	};
	// The same functions while nothing about them changes, so rows that did not change are not drawn again.
	const open = useMemo(() => (path: string, row: SearchViewRow) => openMatch(store, worktree, path, row), [store, worktree]);
	const replace = useMemo(() => (path: string, at?: { line: number; column: number }) => {
		keepPlace();
		void store.replaceMatches(worktree, { path, ...(at ? { line: at.line, column: at.column } : {}) });
	}, [store, worktree]);
	return (
		<>
			<div className="search-view-summary" role="status">
				{model.summary !== "" && <p>{model.summary}</p>}
				{stopped && <p>The search was stopped. Press Enter to search again.</p>}
				{model.note !== null && <p>{model.note}</p>}
				{search.replacing && <p>Replacing...</p>}
				{search.report !== null && <p>{search.report}</p>}
			</div>
			{model.empty !== null && <p className="search-view-empty">{model.empty}</p>}
			<ul ref={list} className="search-view-list" aria-label="Results" onKeyDown={event => onListKey(event, fold)}>
				{model.files.map(file => (
					<FileGroup key={file.path} file={file} folded={folded.has(file.path)} replacement={search.replaceShown ? search.replacement : ""} fold={fold} replace={search.replaceShown && model.holdsVersions ? replace : null} open={open} busy={!model.replaceable} />
				))}
			</ul>
		</>
	);
}

/** The view over one worktree: its own search state, running while it shows. */
function WorktreeSearch({ worktree, name }: { worktree: string; name: string }) {
	const store = useStore();
	const state = useAppState();
	const search = searchOf(state, worktree);
	const { searching, stopped } = useViewSearch(store, worktree, search);
	// Made again only when this worktree's search changes, so other news of the app redraws no row.
	const model = useMemo(() => searchViewModel(search, searching, name), [search, searching, name]);
	return (
		<SidePanelShell view="search" className="search-panel" titleId="search-panel-title" context={name} closeLabel={SEARCH_VIEW_CLOSE_LABEL} toolbar={<SearchFields worktree={worktree} search={search} />}>
			<SearchResults worktree={worktree} search={search} model={model} stopped={stopped} />
		</SidePanelShell>
	);
}

export function SearchPanel() {
	const selected = selectedWorktree(useAppState());
	useSidePanelFocus("search");
	if (selected === null) {
		return (
			<SidePanelShell view="search" className="search-panel" titleId="search-panel-title" closeLabel={SEARCH_VIEW_CLOSE_LABEL}>
				<PanelEmpty icon="search" title="No worktree selected" text="Select a worktree to search its files." />
			</SidePanelShell>
		);
	}
	return <WorktreeSearch key={selected.worktree.id} worktree={selected.worktree.id} name={worktreeLabel(selected.worktree)} />;
}
