import { type CSSProperties, type ChangeEvent, useLayoutEffect, useRef } from "react";
import { type TreeRow, hasOpenFolder, treeRows } from "../../mainview/file-tree";
import type { QuickOpenRow } from "../../mainview/find-files";
import { type SearchView, rootLine, searchView } from "../files-format";
import type { Files } from "../use-files";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import { Chevron, PullStrip } from "./parts";

/** How far a tree level indents a row, in pixels, and where the first level starts. */
const INDENT = 16;
const FIRST = 20;

/** A row's indent, as a variable: the style sheet adds the notch to it when the phone is sideways. */
const indent = (level: number) => ({ "--tree-indent": `${FIRST + (level - 1) * INDENT}px` }) as CSSProperties;

/**
 * The Files tab (issue 822): a search by file name over a read-only tree of
 * the worktree, as the desktop's Files view lists it. Folders are read when
 * they open; what the Show ignored files setting turns on is dimmed and marked.
 */
export function FilesPanel({ files }: { files: Files }) {
	const scroller = useRef<HTMLDivElement>(null);
	const { pull, touch } = usePull(scroller, files.refresh);
	useKeepPlace(scroller);
	// Back from a file, or from another tab: to where the list was.
	useLayoutEffect(() => {
		if (scroller.current) scroller.current.scrollTop = files.scrollTop.current;
	}, [files.scrollTop]);
	const searching = files.search.trim() !== "";
	return (
		<div className="files-panel" data-panel="files" role="tabpanel">
			<SearchField value={files.search} onChange={files.setSearch} />
			<div ref={scroller} className="scroller" onScroll={event => { files.scrollTop.current = event.currentTarget.scrollTop; }} {...touch}>
				<PullStrip refreshing={files.refreshing} pull={pull} />
				{searching ? <Matches view={searchView(files.list, files.search)} onOpen={files.setOpened} /> : <Tree files={files} />}
			</div>
		</div>
	);
}

/** The field is 16px so a phone does not zoom in on it, and 44px tall. */
function SearchField({ value, onChange }: { value: string; onChange: (text: string) => void }) {
	return (
		<form className="file-search" role="search" onSubmit={event => event.preventDefault()}>
			<input
				type="text"
				inputMode="search"
				enterKeyHint="search"
				aria-label="Search files by name"
				placeholder="Search files by name"
				autoCapitalize="off"
				autoCorrect="off"
				autoComplete="off"
				spellCheck={false}
				value={value}
				onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
			/>
			{value !== "" && <button type="button" className="file-search-clear" aria-label="Clear the search" onClick={() => onChange("")}>×</button>}
		</form>
	);
}

function Matches({ view, onOpen }: { view: SearchView; onOpen: (path: string) => void }) {
	return (
		<div data-list="matches">
			{view.line !== null && <p className={view.failed ? "repository-problem" : "empty"} role={view.failed ? "alert" : "status"}>{view.line}</p>}
			{view.rows.map(row => <MatchRow key={row.path} row={row} onOpen={onOpen} />)}
			{view.note !== null && <p className="note">{view.note}</p>}
		</div>
	);
}

function MatchRow({ row, onOpen }: { row: QuickOpenRow; onOpen: (path: string) => void }) {
	return (
		<button type="button" className={`row file-row match-row${row.ignored ? " ignored" : ""}`} data-file-path={row.path} data-ignored={row.ignored ? "true" : undefined} onClick={() => onOpen(row.path)}>
			<span className="file-text">
				<span className="file-name">{row.name}</span>
				{row.folder !== "" && <span className="file-folder">{row.folder}</span>}
			</span>
			{row.ignored && <span className="ignored-mark">ignored</span>}
		</button>
	);
}

function Tree({ files }: { files: Files }) {
	const root = rootLine(files.tree);
	if (root !== null) return <p className={root.failed ? "repository-problem" : "empty"} role={root.failed ? "alert" : "status"} data-list="tree">{root.text}</p>;
	const rows = treeRows(files.tree);
	return (
		<div data-list="tree" data-open={hasOpenFolder(rows) ? "true" : "false"}>
			{rows.map(row => row.kind === "note" ? <Note key={row.id} row={row} /> : <Entry key={row.id} row={row} onToggle={files.toggle} onOpen={files.setOpened} />)}
		</div>
	);
}

function Note({ row }: { row: Extract<TreeRow, { kind: "note" }> }) {
	return <p className={row.failure ? "repository-problem tree-note" : "note tree-note"} role={row.failure ? "alert" : undefined} style={indent(row.level)}>{row.text}</p>;
}

function Entry({ row, onToggle, onOpen }: { row: Extract<TreeRow, { kind: "entry" }>; onToggle: (folder: string) => void; onOpen: (path: string) => void }) {
	const { entry } = row;
	const folder = entry.kind === "folder";
	return (
		<button
			type="button"
			className={`row tree-row${entry.ignored ? " ignored" : ""}`}
			style={indent(row.level)}
			data-tree-path={entry.path}
			data-kind={entry.kind}
			data-ignored={entry.ignored ? "true" : undefined}
			aria-expanded={folder ? row.expanded === true : undefined}
			onClick={() => folder ? onToggle(entry.path) : onOpen(entry.path)}
		>
			<span className="tree-chevron" aria-hidden="true">{folder && <Chevron />}</span>
			<span className="tree-name">{entry.name}</span>
			{entry.ignored && <span className="visually-hidden"> ignored</span>}
			{entry.kind === "link" && <span className="ignored-mark">link</span>}
		</button>
	);
}
