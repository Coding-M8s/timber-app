import { type ChangeEvent, useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef } from "react";
import { treeRows } from "../../mainview/file-tree";
import { type OpenTarget, treeOrder } from "../file-order";
import { rootLine, searchView } from "../files-format";
import type { IconLookup } from "../use-file-icons";
import type { Files, ListName } from "../use-files";
import { BLOCK_PIXELS } from "../tree-blocks";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import { type Viewport, useViewport } from "../use-viewport";
import { FindChoice, type OpenFile, Names, TextResults } from "./FilesFind";
import { Tree, TreeBar } from "./FilesTree";
import { PullStrip } from "./parts";

/** Which list the panel shows. */
function listOf(files: Files): ListName {
	if (!files.finding) return "tree";
	return files.mode === "text" ? "text" : "names";
}

/**
 * The Files tab (issues 822 and 915): a field over a read-only tree of the worktree, as the desktop's Files view lists
 * it. Folders are read when they open; what the Show ignored files setting turns on is dimmed and marked. Over the
 * tree a bar names the folder in sight, with Up and Fold all. Focusing the field opens the search, which finds a file
 * by name, the recent ones first, or searches the text of every file. Each list keeps its own scroll place. The tree draws only the rows near the screen (src/phone/tree-blocks.ts).
 */
export function FilesPanel({ files, icons }: { files: Files; icons: IconLookup }) {
	const scroller = useRef<HTMLDivElement>(null);
	const { pull, touch } = usePull(scroller, files.refresh);
	useKeepPlace(scroller);
	const list = listOf(files);
	const root = rootLine(files.tree);
	const rows = useMemo(() => treeRows(files.tree), [files.tree]);
	const rowsNow = useRef(rows);
	rowsNow.current = rows;
	const latest = useRef(files);
	latest.current = files;
	// Which rows of the tree are near the screen; a scroll within the same blocks draws nothing again.
	const { view, onScroll, measure } = useViewport(scroller, BLOCK_PIXELS, list);
	// Back from a file, from another tab, or from another list: to where that list was, and the rows there drawn before the first paint. A changed query starts at the top.
	useLayoutEffect(() => {
		if (scroller.current === null) return;
		scroller.current.scrollTop = latest.current.places.current[list];
		measure();
	}, [list, files.search, files.wholeWord, measure]);
	const open = useCallback((target: OpenTarget, order: readonly OpenTarget[]) => latest.current.open({ ...target, order }), []);
	const openFromTree = useCallback((path: string) => open({ path, line: null }, treeOrder(rowsNow.current)), [open]);
	const toggle = useCallback((folder: string) => latest.current.toggle(folder), []);
	const foldAll = useCallback(() => latest.current.foldAll(), []);
	return (
		<div className="files-panel" data-panel="files" role="tabpanel">
			<div className="files-top">
				<SearchField files={files} />
				{files.finding
					? <FindChoice mode={files.mode} wholeWord={files.wholeWord} onMode={files.setMode} onWholeWord={files.setWholeWord} />
					: root === null && <TreeBar rows={rows} scroller={scroller} worktree={files.tree.worktree} lastOpened={files.lastOpened} onToggle={toggle} onFoldAll={foldAll} />}
			</div>
			<div key={list} ref={scroller} className="scroller" data-scroller={list} onScroll={event => { files.places.current[list] = event.currentTarget.scrollTop; onScroll(event.currentTarget); }} {...touch}>
				<PullStrip refreshing={files.refreshing} pull={pull} />
				<FilesList list={list} files={files} icons={icons} rows={rows} view={view} root={root} onOpen={open} onFromTree={openFromTree} onToggle={toggle} />
			</div>
		</div>
	);
}

/** What the scrolling column holds for the list shown. */
function FilesList({ list, files, icons, rows, view, root, onOpen, onFromTree, onToggle }: { list: ListName; files: Files; icons: IconLookup; rows: ReturnType<typeof treeRows>; view: Viewport; root: ReturnType<typeof rootLine>; onOpen: OpenFile; onFromTree: (path: string) => void; onToggle: (folder: string) => void }) {
	if (list === "names") return <NameMatches files={files} icons={icons} onOpen={onOpen} />;
	if (list === "text") return <TextResults state={files.text.state} query={files.search} icons={icons} onOpen={onOpen} />;
	if (root !== null) return <p className={root.failed ? "repository-problem" : "empty"} role={root.failed ? "alert" : "status"} data-list="tree">{root.text}</p>;
	return <Tree rows={rows} view={view} icons={icons} onToggle={onToggle} onOpen={onFromTree} />;
}

/** The matches by name: computed under a deferred copy of the text, so typing never waits for them. */
function NameMatches({ files, icons, onOpen }: { files: Files; icons: IconLookup; onOpen: OpenFile }) {
	const text = useDeferredValue(files.search);
	const view = useMemo(() => searchView(files.list, text, files.recent), [files.list, text, files.recent]);
	return <Names view={view} icons={icons} onOpen={onOpen} />;
}

/** The field is 16px so a phone does not zoom in on it, and 44px tall. Its x clears the text and leaves the search. */
function SearchField({ files }: { files: Files }) {
	const input = useRef<HTMLInputElement>(null);
	const label = files.mode === "text" && files.finding ? "Search the text of every file" : "Search files by name";
	const clear = () => {
		files.setSearch("");
		files.setFinding(false);
		input.current?.blur();
	};
	return (
		<form className="file-search" role="search" onSubmit={event => event.preventDefault()}>
			<input
				ref={input}
				id="file-search-field"
				type="text"
				inputMode="search"
				enterKeyHint="search"
				aria-label={label}
				placeholder={label}
				autoCapitalize="off"
				autoCorrect="off"
				autoComplete="off"
				spellCheck={false}
				value={files.search}
				onFocus={() => files.setFinding(true)}
				onChange={(event: ChangeEvent<HTMLInputElement>) => files.setSearch(event.target.value)}
			/>
			{(files.finding || files.search !== "") && <button type="button" className="file-search-clear" aria-label={files.search === "" ? "Close the search" : "Clear the search"} onClick={clear}>×</button>}
		</form>
	);
}
