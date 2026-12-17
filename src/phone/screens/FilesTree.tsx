import { type CSSProperties, type RefObject, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hasOpenFolder, type TreeRow } from "../../mainview/file-tree";
import type { FolderEntry } from "../../shared/worktree-folders";
import { folderInSight } from "../files-place";
import { type TreePiece, TREE_ROW, drawPlan, noteBlocks, placeToShow, rowTop } from "../tree-blocks";
import type { Viewport } from "../use-viewport";
import type { IconLookup } from "../use-file-icons";
import { Chevron } from "./parts";
import { RowIcon } from "./RowIcon";

/** How far a tree level indents a row, in pixels, and where the first level starts. */
const INDENT = 16;
const FIRST = 20;

/** A row's indent, as a variable: the style sheet adds the notch to it when the phone is sideways. */
const indent = (level: number) => ({ "--tree-indent": `${FIRST + (level - 1) * INDENT}px` }) as CSSProperties;

/** The name of the worktree's own folder, which the bar shows in place of a path. */
const folderName = (worktree: string) => worktree.slice(worktree.lastIndexOf("/") + 1) || worktree;

const parentOf = (folder: string) => folder.slice(0, Math.max(0, folder.lastIndexOf("/")));

export interface TreeBarProps {
	rows: readonly TreeRow[];
	scroller: RefObject<HTMLDivElement | null>;
	worktree: string;
	lastOpened: string | null;
	onToggle: (folder: string) => void;
	onFoldAll: () => void;
}

/**
 * The bar over the tree, which does not scroll away: Up folds the folder in sight, the path of that folder, and Fold
 * all. The folder in sight is its own state, set only when the path changes, so scrolling draws no row again.
 */
export function TreeBar({ rows, scroller, worktree, lastOpened, onToggle, onFoldAll }: TreeBarProps) {
	const [sight, setSight] = useState("");
	const latest = useRef({ rows, lastOpened });
	latest.current = { rows, lastOpened };
	const reveal = useRef<string | null>(null);
	/** The folder Up made the one in sight: it stays while any of its rows is in view. */
	const hint = useRef<string | null>(null);
	const measure = useCallback(() => {
		const element = scroller.current;
		if (element === null) return;
		setSight(folderInSight(latest.current.rows, element.scrollTop, element.clientHeight, TREE_ROW, hint.current ?? latest.current.lastOpened));
	}, [scroller]);
	useEffect(() => {
		const element = scroller.current;
		if (element === null) return;
		// A folder opened is the one in sight now, not the one Up chose.
		if (lastOpened !== null) hint.current = null;
		measure();
		element.addEventListener("scroll", measure, { passive: true });
		return () => element.removeEventListener("scroll", measure);
	}, [scroller, measure, lastOpened]);
	// When the rows change, after Up folded a folder its row is kept in view, and then the folder in sight is worked out again: a folder closed by its own row is no longer the one in sight.
	useEffect(() => {
		const element = scroller.current;
		if (element === null) return;
		const folder = reveal.current;
		reveal.current = null;
		if (folder !== null) {
			// The row may not be drawn, so its place comes from its index, from where the tree starts in the pane.
			const index = rows.findIndex(row => row.kind === "entry" && row.entry.path === folder);
			const tree = element.querySelector("[data-list=tree]");
			if (index !== -1 && tree !== null) {
				const start = tree.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop;
				element.scrollTop = placeToShow(start + rowTop(index), element.scrollTop, element.clientHeight);
			}
		}
		measure();
	}, [rows, scroller, measure]);
	// Up folds an open folder only: it never opens a closed one, whatever the bar still says.
	const sightOpen = sight !== "" && rows.some(row => row.kind === "entry" && row.entry.path === sight && row.expanded === true);
	const up = () => {
		if (!sightOpen) return;
		reveal.current = sight;
		hint.current = parentOf(sight);
		setSight(parentOf(sight));
		onToggle(sight);
	};
	const foldAll = () => {
		hint.current = null;
		setSight("");
		onFoldAll();
		if (scroller.current !== null) scroller.current.scrollTop = 0;
	};
	const shown = sight === "" ? folderName(worktree) : sight;
	return (
		<div className="tree-bar">
			<button type="button" className="tree-bar-button" data-bar="up" aria-label={`Up to ${sight === "" ? "the top" : parentOf(sight) === "" ? folderName(worktree) : parentOf(sight)}`} disabled={!sightOpen} onClick={up}>
				<Chevron back size={20} />
			</button>
			<span className="tree-bar-path" data-bar="path" title={shown}><bdi dir="ltr">{shown}</bdi></span>
			<button type="button" className="tree-bar-button" data-bar="fold" aria-label="Fold all folders" disabled={!hasOpenFolder(rows)} onClick={foldAll}>
				<FoldIcon />
			</button>
		</div>
	);
}

/** Two chevrons pointing in, for folding everything. */
function FoldIcon() {
	return (
		<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			<path d="M5 3.5 10 8l5-4.5" />
			<path d="M5 16.5 10 12l5 4.5" />
		</svg>
	);
}

export interface TreeProps {
	rows: readonly TreeRow[];
	/** Where the pane is scrolled to and how tall it shows, which tells which rows are near the screen. */
	view: Viewport;
	icons: IconLookup;
	onToggle: (folder: string) => void;
	onOpen: (path: string) => void;
}

/**
 * The rows of the tree, those near the screen only (`drawPlan`): a stretch of rows far away is one placeholder of the
 * height its rows take, so the scroll bar and the place are those of the whole tree. Rows keep their keys (their
 * paths) whichever block they fall in, so a folder opened above does not draw the rows below it again, and a row is
 * drawn again only when its entry, level, openness, icon, or callbacks change. The row with keyboard focus stays drawn.
 * A screen reader gets the rows drawn, each a button with its name and, for a folder, whether it is open.
 */
export function Tree({ rows, view, icons, onToggle, onOpen }: TreeProps) {
	const notes = useMemo(() => noteBlocks(rows), [rows]);
	const focus = useRef<string | null>(null);
	const focused = focus.current === null ? null : rows.findIndex(row => row.id === focus.current);
	if (focused === -1) focus.current = null;
	const plan = drawPlan(rows.length, notes, view, focused);
	return (
		<div
			data-list="tree"
			data-open={hasOpenFolder(rows) ? "true" : "false"}
			data-rows={rows.length}
			onFocus={event => {
				focus.current = (event.target as HTMLElement).closest<HTMLElement>("[data-tree-path]")?.dataset.treePath ?? null;
			}}
			onBlur={() => {
				focus.current = null;
			}}
		>
			{plan.flatMap(piece => drawn(piece, rows, icons, onToggle, onOpen))}
		</div>
	);
}

/** The elements of one piece of the plan. */
function drawn(piece: TreePiece, rows: readonly TreeRow[], icons: IconLookup, onToggle: (folder: string) => void, onOpen: (path: string) => void) {
	if (piece.kind === "gap") return [<div key={`\0gap${piece.from}`} className="tree-gap" style={{ height: piece.height }} aria-hidden="true" />];
	return rows.slice(piece.from, piece.to).map(row => row.kind === "note"
		? <Note key={row.id} level={row.level} text={row.text} failure={row.failure} />
		: <Entry key={row.id} entry={row.entry} level={row.level} expanded={row.expanded} icon={icons(row.entry.name, row.expanded === null ? "file" : "folder", row.expanded === true)} onToggle={onToggle} onOpen={onOpen} />);
}

const Note = memo(function Note({ level, text, failure }: { level: number; text: string; failure: boolean }) {
	return <p className={failure ? "repository-problem tree-note" : "note tree-note"} role={failure ? "alert" : undefined} style={indent(level)}>{text}</p>;
});

interface EntryProps {
	entry: FolderEntry;
	level: number;
	/** For a folder, whether it is open. Null for a file or a link. */
	expanded: boolean | null;
	icon: string | null;
	onToggle: (folder: string) => void;
	onOpen: (path: string) => void;
}

const Entry = memo(function Entry({ entry, level, expanded, icon, onToggle, onOpen }: EntryProps) {
	const folder = entry.kind === "folder";
	return (
		<button
			type="button"
			className={`row tree-row${entry.ignored ? " ignored" : ""}`}
			style={indent(level)}
			data-tree-path={entry.path}
			data-kind={entry.kind}
			data-ignored={entry.ignored ? "true" : undefined}
			aria-expanded={folder ? expanded === true : undefined}
			onClick={() => folder ? onToggle(entry.path) : onOpen(entry.path)}
		>
			<span className="tree-chevron" aria-hidden="true">{folder && <Chevron />}</span>
			<RowIcon icon={icon} />
			<span className="tree-name">{entry.name}</span>
			{entry.ignored && <span className="visually-hidden"> ignored</span>}
			{entry.kind === "link" && <span className="ignored-mark">link</span>}
		</button>
	);
});
