import { Fragment, useLayoutEffect, useRef } from "react";
import type { GitOperation } from "../../shared/commit-staged";
import type { FileChange, FileChangeTarget, FileChangesResult } from "../../shared/file-changes";
import { AREA_TITLES, KIND_LETTERS, fileKey, groupFileChanges, kindTone } from "../../mainview/changes-format";
import { commitRows } from "../commit-plan";
import { MORE_CHANGED_NOTE, changedLabel, changesView, countMarks, fileRowText, areaLabel } from "../phone-format";
import type { Read } from "../use-read";
import { useHoldPlace } from "../use-hold-place";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import { emptyChangesText } from "../changes-compare";
import { ChangesCompare, type ChangesCompareProps } from "./ChangesCompare";
import { type ConflictActions, ConflictStatus, SideButtons, SidesNote } from "./ConflictParts";
import { PullStrip } from "./parts";

/**
 * What the Changes tab has read: the desktop's last answer, if any, why the
 * latest read failed, if it did, and whether one is running. A failed read
 * keeps the list already on screen.
 */
export type ChangesRead = Read<FileChangesResult>;

export interface ChangesPanelProps {
	read: ChangesRead;
	onRefresh: () => void;
	onOpen: (file: FileChangeTarget) => void;
	/** Opens the Commit screen. */
	onCommit: () => void;
	/** What the last commit said, shown above the list until the person leaves. */
	note: string | null;
	/** Where the list is scrolled to, kept as it scrolls and put back when it shows again after a diff. */
	scrollTop: { current: number };
	/** The "Compare with" control (issue 816). Commit shows only for Uncommitted: a commit is made from there. */
	compare: Omit<ChangesCompareProps, "result">;
	/** Choosing a side of a conflict, and Continue and Abort (issue 817). */
	conflicts: ConflictActions;
}

/** The list that was read, or null while there is none. */
const listedIn = ({ result }: Read<FileChangesResult>) => (result?.outcome === "read" ? result : null);

/** The changed files of a worktree, grouped as on the desktop, one row each. */
export function ChangesPanel({ read, onRefresh, onOpen, onCommit, note, scrollTop, compare, conflicts }: ChangesPanelProps) {
	const scroller = useRef<HTMLDivElement>(null);
	const { pull, touch } = usePull(scroller, onRefresh);
	useKeepPlace(scroller);
	const view = changesView(read);
	const listed = listedIn(read);
	// The list is on screen again, as after a diff: back to where it was.
	useLayoutEffect(() => {
		if (scroller.current) scroller.current.scrollTop = scrollTop.current;
	}, [scrollTop]);
	// An edit that adds a row above the view leaves the row at the top where it was.
	useHoldPlace(scroller);
	return (
		<div ref={scroller} className="scroller" role="tabpanel" data-panel="changes" onScroll={event => { scrollTop.current = event.currentTarget.scrollTop; }} {...touch}>
			<PullStrip refreshing={view.refreshing} pull={pull} />
			<ChangesCompare {...compare} result={read.result} />
			{view.problem !== null && <p className="repository-problem" role="alert">{view.problem}</p>}
			{view.loading && <p className="empty" data-loading="true">Reading changes…</p>}
			{note !== null && <p className="commit-note" role="status" data-note="committed">{note}</p>}
			<ConflictStatus read={listed} conflicts={conflicts} />
			{view.files !== null && <Files conflicts={conflicts} operation={listed?.operation ?? null} files={view.files} more={view.more} empty={emptyChangesText(read.result)} onOpen={onOpen} />}
			{compare.shown === "uncommitted" && <CommitOpen files={view.files} onCommit={onCommit} />}
		</div>
	);
}

/** The button to the Commit screen, while there is something to commit. */
function CommitOpen({ files, onCommit }: { files: FileChange[] | null; onCommit: () => void }) {
	if (files === null || commitRows(files).length === 0) return null;
	return (
		<div className="commit-open">
			<button type="button" className="button-main" data-action="open-commit" onClick={onCommit}>Commit…</button>
		</div>
	);
}

/** The title of Base's own group: the desktop's is "Changed", which the phone's list already says above it. */
const SINCE_BASE = "Since the base";

function Files({ conflicts, operation, files, more, empty, onOpen }: { conflicts: ConflictActions; operation: GitOperation | null; files: FileChange[]; more: boolean; empty: string; onOpen: (file: FileChangeTarget) => void }) {
	if (files.length === 0) return <p className="empty">{empty}</p>;
	return (
		<>
			<div className="repository-name" data-label="changed">{changedLabel(files.length, more)}</div>
			{groupFileChanges(files).map(group => (
				<section key={group.area} data-area={group.area}>
					<div className="group-name">{areaLabel(group.area === "base" ? SINCE_BASE : AREA_TITLES[group.area], group.files.length)}</div>
					{group.area === "conflicted" && <SidesNote operation={operation} allowed={conflicts.allowed} />}
					{group.files.map(file => (
						<Fragment key={fileKey(file)}>
							<FileRow file={file} onOpen={onOpen} />
							{file.area === "conflicted" && conflicts.allowed === true && <SideButtons file={file} onSide={side => conflicts.onSide(operation, file, side)} />}
						</Fragment>
					))}
				</section>
			))}
			{more && <p className="note">{MORE_CHANGED_NOTE}</p>}
		</>
	);
}

function FileRow({ file, onOpen }: { file: FileChange; onOpen: (file: FileChangeTarget) => void }) {
	const { name, detail } = fileRowText(file);
	return (
		<button
			type="button"
			className="row file-row"
			data-file-area={file.area}
			data-file-path={file.path}
			onClick={() => onOpen({ area: file.area, path: file.path, previousPath: file.previousPath })}
		>
			<span className={`file-letter ${kindTone(file.kind)}`}>{KIND_LETTERS[file.kind]}</span>
			<span className="file-text">
				<span className="file-name">{name}</span>
				{detail !== null && <span className="file-folder">{detail}</span>}
			</span>
			{countMarks(file).map(mark => <span key={mark.className} className={mark.className}>{mark.text}</span>)}
		</button>
	);
}
