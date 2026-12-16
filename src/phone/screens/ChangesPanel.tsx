import { Fragment, useRef } from "react";
import type { GitOperation } from "../../shared/commit-staged";
import type { ChangeArea, FileChange, FileChangeTarget, FileChangesResult } from "../../shared/file-changes";
import { AREA_TITLES, KIND_LETTERS, fileKey, groupFileChanges, kindTone } from "../../mainview/changes-format";
import { commitRows } from "../commit-plan";
import { type DiscardAccess, useDiscarding } from "../use-discarding";
import { MORE_CHANGED_NOTE, changedLabel, changesView, countMarks, fileRowText, areaLabel } from "../phone-format";
import type { Read } from "../use-read";
import type { SpotKeeper } from "../places";
import { LIST_PLACES, useHoldPlace } from "../use-hold-place";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import { useSpot } from "../use-spot";
import { emptyChangesText } from "../changes-compare";
import { ChangesCompare, type ChangesCompareProps } from "./ChangesCompare";
import { type ConflictActions, ConflictStatus, SideButtons, SidesNote } from "./ConflictParts";
import { DiscardSheet } from "./DiscardSheet";
import { Chevron, PullStrip } from "./parts";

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
	/** Opens the commit history (issue 818). */
	onHistory: () => void;
	/** What the last commit said, shown above the list until the person leaves. */
	note: string | null;
	/** Where the list is scrolled to, kept as it scrolls and put back when it shows again after a diff. */
	spot: SpotKeeper;
	/** The "Compare with" control (issue 816). Commit shows only for Uncommitted: a commit is made from there. */
	compare: Omit<ChangesCompareProps, "result">;
	/** Choosing a side of a conflict, and Continue and Abort (issue 817). */
	conflicts: ConflictActions;
	/** Discarding a group of the Uncommitted list (issue 458). */
	discard: DiscardAccess;
}

/** The list that was read, or null while there is none. */
const listedIn = ({ result }: Read<FileChangesResult>) => (result?.outcome === "read" ? result : null);

/** The same of the Uncommitted list only, which Discard works on. */
const uncommittedIn = (read: Read<FileChangesResult>, { shown }: Pick<ChangesCompareProps, "shown">) => (shown === "uncommitted" ? listedIn(read) : null);

/** The changed files of a worktree, grouped as on the desktop, one row each. */
export function ChangesPanel({ read, onRefresh, onOpen, onCommit, onHistory, note, spot, compare, conflicts, discard }: ChangesPanelProps) {
	const scroller = useRef<HTMLDivElement>(null);
	const { pull, touch } = usePull(scroller, onRefresh);
	const view = changesView(read);
	const listed = listedIn(read);
	// The list is on screen again, as after a diff: back to where it was.
	useSpot(scroller, spot, view.files !== null, LIST_PLACES);
	useKeepPlace(scroller);
	// An edit that adds a row above the view leaves the row at the top where it was.
	useHoldPlace(scroller);
	const discarding = useDiscarding(uncommittedIn(read, compare), discard);
	const list = (
		<div ref={scroller} className="scroller" role="tabpanel" data-panel="changes" {...touch}>
			<PullStrip refreshing={view.refreshing} pull={pull} />
			<ChangesCompare {...compare} result={read.result} />
			<HistoryRow onHistory={onHistory} />
			<ReadNotes problem={view.problem} loading={view.loading} note={note} />
			<ConflictStatus read={listed} conflicts={conflicts} />
			{view.files !== null && <Files conflicts={conflicts} operation={listed?.operation ?? null} files={view.files} more={view.more} empty={emptyChangesText(read.result)} onOpen={onOpen} discard={discarding} />}
			{compare.shown === "uncommitted" && <CommitOpen files={view.files} onCommit={onCommit} />}
		</div>
	);
	return <>{list}<OpenDiscard engine={discard.engine} discarding={discarding} /></>;
}

/** The row that opens the commit history, for both comparisons (issue 818). */
function HistoryRow({ onHistory }: { onHistory: () => void }) {
	return (
		<button type="button" className="row history-row" data-action="open-history" onClick={onHistory}>
			<span className="row-text">
				<span className="row-name">Commit history</span>
			</span>
			<Chevron />
		</button>
	);
}

/** Above the list: why it was not read, that it is being read, and what the last commit said. */
function ReadNotes({ problem, loading, note }: { problem: string | null; loading: boolean; note: string | null }) {
	return (
		<>
			{problem !== null && <p className="repository-problem" role="alert">{problem}</p>}
			{loading && <p className="empty" data-loading="true">Reading changes…</p>}
			{note !== null && <p className="commit-note" role="status" data-note="committed">{note}</p>}
		</>
	);
}

/** The Discard sheet of the group it was opened for, over the whole tab (issue 458). */
function OpenDiscard({ engine, discarding }: { engine: DiscardAccess["engine"]; discarding: ReturnType<typeof useDiscarding> }) {
	if (discarding.sheet === null) return null;
	return <DiscardSheet engine={engine} plan={discarding.sheet} onRunning={discarding.hold} onDiscarded={discarding.discarded} onCancel={discarding.close} />;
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

function Files({ conflicts, operation, files, more, empty, onOpen, discard }: { discard: Pick<ReturnType<typeof useDiscarding>, "groups" | "off" | "open">; conflicts: ConflictActions; operation: GitOperation | null; files: FileChange[]; more: boolean; empty: string; onOpen: (file: FileChangeTarget) => void }) {
	if (files.length === 0) return <p className="empty">{empty}</p>;
	return (
		<>
			<div className="repository-name" data-label="changed">{changedLabel(files.length, more)}</div>
			{groupFileChanges(files).map(group => (
				<section key={group.area} data-area={group.area}>
					<GroupHeader area={group.area} count={group.files.length} onDiscard={discard.groups.includes(group.area) ? () => discard.open(group.area) : null} />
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
			{discard.off !== null && <p className="sides-note" data-permission="removal">{discard.off}</p>}
		</>
	);
}

/** A group's heading, with Discard in the error color on one that a phone may discard (issue 458). */
function GroupHeader({ area, count, onDiscard }: { area: ChangeArea; count: number; onDiscard: (() => void) | null }) {
	const name = <div className="group-name">{areaLabel(area === "base" ? SINCE_BASE : AREA_TITLES[area], count)}</div>;
	if (onDiscard === null) return name;
	return (
		<div className="group-head">
			{name}
			<button type="button" className="group-discard" data-discard={area} aria-label={`Discard ${AREA_TITLES[area].toLowerCase()} files`} onClick={onDiscard}>Discard</button>
		</div>
	);
}

/** One changed file, as a row that opens its diff. The Changes list and a commit's files use it alike. */
export function FileRow({ file, onOpen }: { file: FileChange; onOpen: (file: FileChangeTarget) => void }) {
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
