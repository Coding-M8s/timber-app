import { type ComponentProps, type Dispatch, Fragment, type ReactNode, type RefObject, type SetStateAction, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { diffImageSides } from "../../shared/diff-images";
import type { Comparison, DiffLine, FileChange, FileDiff, FileDiffResult } from "../../shared/file-changes";
import { NOTE_LINE_LIMIT, type NoteDraft, type ReviewNote, chooseNoteLine, notableLine, sameNotedLine } from "../../shared/review";
import { InlineNote } from "./ReviewNotes";
import { CommentThreadBox, ElsewhereThreads } from "./ReviewComments";
import { type CommentThread, type PlacedThreads, fileThreads, placeThreads, placedNewLines, readComments, threadsAtLine } from "../review-comments-format";
import { type DraggedRange, describeDraggedRange, dragNoteEnd, rowAtY } from "../review-drag";
import type { Worktree } from "../../shared/model";
import { describeDiffNotice, describeFileArea, diffCounts } from "../changes-format";
import { isNestedRepository, nestedRepositoryFolder, nestedRepositoryNoDiff } from "../../shared/nested-repository";
import { OPEN_IN_EDITOR } from "../editor-format";
import { diffPictureTooLarge } from "../file-view-format";
import { useAppState, useStore } from "../store/react";
import { type AppState, type ChangesView, type DiffTab, sidePanelShown, sidePanelView } from "../store/state";
import type { AppStore } from "../store/store";
import { type ShownRange, baseCommit, bringsNoteIntoView, closeTargets, fileNotesOf, firstTabStop, forThisFile, inShownRange, layoutHunks, lineShownHere, notedNewLines, noteInView, noteShownHere } from "./diff-view-parts";
import { toggleSidePanel } from "./SidePanel";
import { EditorIcon, useOpenInEditor } from "./OpenInEditor";
import { DraftForm, type Drag, type LiveDrag, type Noting, hunkMarks, lineTarget, lineTone, lineWords, onPlus, stepLineTarget } from "./DiffNoting";
import { type DiffMarks, DiffSectionHeader, DiffText, markerOf, useDiffMarks } from "./DiffText";
import type { CodeSpan } from "../diff-highlight";
import { type DiffSide, MIN_SPLIT_WIDTH, SPLIT_TOO_NARROW, type SplitRow, shownLayout, splitRows, trackLines } from "../../shared/diff-split";
import { DIFF_LAYOUTS, type DiffLayout } from "../../shared/layout";
import { ModeSwitch } from "./worktree-modes/ModeSwitch";
import type { WordRange } from "../diff-words";
import { KindLetter, fileKey } from "./KindLetter";
import { LineCounts } from "./LineCounts";
import { type ShownSection, type UnchangedGap, describeUnchangedLines, fillUnchanged, gapHoldsLine, shownSections } from "../diff-unchanged";
import { speakLineCounts } from "../changes-format";
import { type DiffMatch, drawnLineKey } from "../diff-search";
import { DiffEditor, type DiffEditorHandle, type LiveText, useLiveText } from "./DiffEditor";
import { editorRowAt } from "./diff-editor-events";
import { DiffImages } from "./DiffImages";
import { type DiffFile, DiffFileNotes, DiffSaveButtons, type EditedDiffText, onSaveKey, useDiffFile } from "./DiffEditing";
import { type DiffFind, DiffFindBar, inFindBar, onDiffFindKey, useDiffFind } from "./DiffFind";

/*
 * The diff of one changed file, with review notes on its lines: a click or
 * Shift+click on a line number, or a drag of its `+`, starts a note, kept
 * notes show under their lines, and outdated ones say so (see
 * docs/architecture.md, "The Changes view"). A diff tab draws it.
 *
 * Each line is drawn in two parts, so what builds on this plugs in without
 * reworking the tab: `lineTone` gives a line's background, from its kind
 * and how notes mark it, and `LineContent` draws its text, colored as code
 * with its changed words marked (`DiffText`). `layout` says
 * how the lines are laid out: Unified, one column, or Split, old and new
 * side by side (`splitRows` in src/shared/diff-split.ts). In Split a note
 * or a range is on one side, and takes only that side's lines.
 */

export const HIDE_SIDE_PANEL = "Hide side panel";
export const SHOW_SPLIT_ANYWAY = "Show Split anyway";

/** The labels of the layout switch, in the order of `DIFF_LAYOUTS`. */
const LAYOUT_LABELS: Record<DiffLayout, string> = { unified: "Unified", split: "Split" };

/**
 * The Unified | Split switch, in a diff tab's own header. The choice is
 * saved for every worktree.
 */
export function DiffLayoutSwitch() {
	const store = useStore();
	const state = useAppState();
	return (
		<span className="diff-layout">
			<ModeSwitch
				label="Diff layout"
				labels={DIFF_LAYOUTS.map(choice => LAYOUT_LABELS[choice])}
				selected={DIFF_LAYOUTS.indexOf(state.layout.diffLayout)}
				disabled={false}
				onSelect={index => store.chooseDiffLayout(DIFF_LAYOUTS[index]!)}
			/>
		</span>
	);
}

/** How long the lines of a chosen reference stay marked in the diff. */
export const SHOWN_LINES_MS = 1500;

/** The matches of the diff's search on each line as drawn, and the one stepped to. */
interface FoundMarks {
	byLine: ReadonlyMap<string, readonly { from: number; to: number }[]>;
	current: DiffMatch | null;
}

/** The text of a line, after its numbers and marker, with the search's matches on it. The one place a line's content is drawn. */
function LineContent({ line, spans, word, found, at }: {
	line: DiffLine;
	spans: readonly CodeSpan[] | undefined;
	word: WordRange | null;
	found: FoundMarks;
	/** Where the line is drawn: its section, hunk, index, and side in Split. */
	at: { section: number; hunk: number; line: number; side: DiffSide | null };
}) {
	const { current } = found;
	const here = current !== null && current.section === at.section && current.hunk === at.hunk && current.line === at.line && current.side === at.side;
	return <DiffText text={line.text} kind={line.kind} spans={spans} word={word} found={found.byLine.get(drawnLineKey(at.section, at.hunk, at.line, at.side))} current={here ? current.from : null} />;
}

/** The button of a line's numbers: a click starts a note there, Shift stretches the note being written to it, and its `+` drags a range. */
function NoteTarget({ noting, section, lines, hunkIndex, index, side, numbers }: {
	noting: Noting;
	section: number;
	lines: readonly DiffLine[];
	hunkIndex: number;
	index: number;
	/** The column of Split it is in, or null in Unified. */
	side: DiffSide | null;
	numbers: readonly (number | null)[];
}) {
	const line = lines[index]!;
	const stop = noting.tabStop;
	const tabStop = stop !== null && stop.section === section && stop.hunk === hunkIndex && stop.line === index && stop.side === side;
	return (
		<button
			type="button"
			className="diff-note-target"
			tabIndex={tabStop ? 0 : -1}
			data-line={lineTarget(section, hunkIndex, index, side)}
			data-side={side ?? undefined}
			aria-label={`Add a note on ${lineWords(line)}`}
			title={side === null
				? "Add a note. Drag the + over more lines of this hunk, or Shift+click one, for a range."
				: "Add a note. Drag the + over more lines of this side of the hunk, or Shift+click one, for a range."}
			onPointerDown={event => {
				if (event.button !== 0 || event.shiftKey || !onPlus(event.target)) return;
				noting.startDrag(event, section, lines, hunkIndex, index, side);
			}}
			onPointerMove={noting.moveDrag}
			onPointerUp={noting.endDrag}
			onPointerCancel={noting.cancelDrag}
			onLostPointerCapture={noting.cancelDrag}
			onClick={event => {
				if (noting.afterDrag()) return;
				noting.choose(section, lines, hunkIndex, index, event.shiftKey, side);
			}}
			onKeyDown={event => {
				if (stepLineTarget(event.currentTarget, event.key, event.altKey)) event.preventDefault();
				else if (event.key === "Enter" && event.shiftKey) {
					event.preventDefault();
					noting.choose(section, lines, hunkIndex, index, true, side);
				}
			}}
		>
			<span className="diff-note-plus" aria-hidden="true">+</span>
			{numbers.map((number, at) => <span key={at} className="diff-number">{number ?? ""}</span>)}
		</button>
	);
}

/** What a hunk needs to be drawn, in either layout. */
interface HunkProps {
	lines: readonly DiffLine[];
	header: string;
	section: number;
	hunkIndex: number;
	noting: Noting;
	marks: DiffMarks;
	/** Split shown anyway in a tab too narrow for it: the hunk keeps its readable width, and the diff scrolls sideways. */
	cramped: boolean;
	/** The unchanged lines before a hunk or after the last, shown, rather than Git's hunk. */
	unchanged: boolean;
	found: FoundMarks;
}

/** The row that shows the unchanged lines before a hunk, or after the last. */
export function UnchangedRow({ count, onExpand }: { count: number; onExpand: () => void }) {
	return (
		<button type="button" className="diff-gap" onClick={onExpand}>
			<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
				<path d="m7 15 5 5 5-5M7 9l5-5 5 5" />
			</svg>
			{describeUnchangedLines(count)}
		</button>
	);
}

/** The pull request's review threads on one line, under it, styled as notes. */
function LineThreads({ noting, line }: { noting: Noting; line: DiffLine }) {
	if (noting.comments.length === 0) return null;
	return threadsAtLine(noting.comments, line).map(thread => (
		<CommentThreadBox key={thread.root.id} thread={thread} noting={{ worktree: noting.worktree, comparison: noting.comparison, file: noting.file, line }} />
	));
}


/** A hunk in one column: each line with its old and new numbers, removed lines above what they became. */
function UnifiedHunk({ lines, header, section, hunkIndex, noting, marks, unchanged, found }: HunkProps) {
	const { drafting, inDraft, chosen, anchored } = hunkMarks(noting, section, hunkIndex, lines);
	const high = drafting === null ? -1 : Math.max(drafting.anchor, drafting.end);
	return (
		<div className={unchanged ? "diff-hunk unchanged" : "diff-hunk"} data-hunk={`${section}-${hunkIndex}`}>
			{header !== "" && <div className="diff-hunk-header">{header}</div>}
			{lines.map((line, lineIndex) => {
				const notable = notableLine(line);
				const here = noting.notes.filter(note => sameNotedLine(note.lines[note.lines.length - 1]!, line));
				const shown = (noting.shown !== null && noting.shown.lines.some(noted => sameNotedLine(noted, line))) || inShownRange(line, noting.shownRange);
				return (
					<Fragment key={lineIndex}>
						<div className={lineTone(line, { notable, noting: chosen(lineIndex, null), dragAnchor: anchored(lineIndex, null), shown })}>
							{notable ? (
								<NoteTarget noting={noting} section={section} lines={lines} hunkIndex={hunkIndex} index={lineIndex} side={null} numbers={[line.oldLine, line.newLine]} />
							) : (
								<>
									<span className="diff-number">{line.oldLine ?? ""}</span>
									<span className="diff-number">{line.newLine ?? ""}</span>
								</>
							)}
							<span className="diff-marker" aria-hidden="true">{markerOf(line)}</span>
							<LineContent line={line} spans={marks.colors?.[section]?.[hunkIndex]?.[lineIndex]} word={marks.words[section]?.[hunkIndex]?.[lineIndex] ?? null} found={found} at={{ section, hunk: hunkIndex, line: lineIndex, side: null }} />
						</div>
						{here.map(note => <InlineNote key={note.id} worktree={noting.worktree} note={note} />)}
						<LineThreads noting={noting} line={line} />
						{drafting !== null && lineIndex === high && inDraft(lineIndex, null) && <DraftForm noting={noting} draft={drafting} last={line} />}
					</Fragment>
				);
			})}
		</div>
	);
}

/** The lines of a row of Split, left then right, that are in the note's range. */
const draftedIndexes = (row: SplitRow, inDraft: (index: number, cell: DiffSide | null) => boolean) =>
	(["old", "new"] as const).filter(side => row[side] !== null && inDraft(row[side], side)).map(side => row[side]!);

/** Where the note's field goes in Split: under the last row with a line of its range, and the line it is written for, the range's last. */
function splitFormPlace(rows: readonly SplitRow[], lines: readonly DiffLine[], high: number, inDraft: (index: number, cell: DiffSide | null) => boolean) {
	let formRow = -1;
	let formLine: DiffLine | null = null;
	rows.forEach((row, at) => {
		for (const index of draftedIndexes(row, inDraft)) {
			formRow = at;
			if (index === high) formLine = lines[index]!;
		}
	});
	return { formRow, formLine: formLine ?? lines[high] ?? null };
}

/**
 * A hunk side by side (`splitRows`): old lines on the left with their old
 * numbers, new on the right with their new numbers, an edited line beside
 * what it became, and a hatched empty cell where a side has no line. Notes
 * and the note's field go under the row, across both sides.
 */
function SplitHunk({ lines, header, section, hunkIndex, noting, marks, cramped, unchanged, found }: HunkProps) {
	const { drafting, inDraft, chosen, anchored } = hunkMarks(noting, section, hunkIndex, lines);
	const rows = useMemo(() => splitRows(lines), [lines]);
	// The note's field goes under the last row with a line of its range.
	const { formRow, formLine } = drafting === null ? { formRow: -1, formLine: null } : splitFormPlace(rows, lines, Math.max(drafting.anchor, drafting.end), inDraft);
	const cell = (index: number | null, side: DiffSide) => {
		if (index === null) return <div className="diff-cell-empty" aria-hidden="true" />;
		const line = lines[index]!;
		const notable = notableLine(line);
		const shown = (noting.shown !== null && noting.shown.lines.some(noted => sameNotedLine(noted, line))) || (side === "new" && inShownRange(line, noting.shownRange));
		const number = side === "old" ? line.oldLine : line.newLine;
		return (
			<div className={`${lineTone(line, { notable, noting: chosen(index, side), dragAnchor: anchored(index, side), shown })} diff-cell`} data-side={side}>
				{notable
					? <NoteTarget noting={noting} section={section} lines={lines} hunkIndex={hunkIndex} index={index} side={side} numbers={[number]} />
					: <span className="diff-number">{number ?? ""}</span>}
				<span className="diff-marker" aria-hidden="true">{markerOf(line)}</span>
				<LineContent line={line} spans={marks.colors?.[section]?.[hunkIndex]?.[index]} word={marks.words[section]?.[hunkIndex]?.[index] ?? null} found={found} at={{ section, hunk: hunkIndex, line: index, side }} />
			</div>
		);
	};
	return (
		<div className={unchanged ? "diff-hunk diff-hunk-split unchanged" : "diff-hunk diff-hunk-split"} data-hunk={`${section}-${hunkIndex}`} style={cramped ? { minWidth: MIN_SPLIT_WIDTH } : undefined}>
			{header !== "" && <div className="diff-hunk-header">{header}</div>}
			{rows.map((row, at) => {
				const here = noting.notes.filter(note => {
					const last = note.lines[note.lines.length - 1]!;
					return (row.old !== null && sameNotedLine(last, lines[row.old]!)) || (row.new !== null && sameNotedLine(last, lines[row.new]!));
				});
				return (
					<Fragment key={at}>
						<div className="diff-split-row">
							{cell(row.old, "old")}
							{cell(row.new, "new")}
						</div>
						{here.map(note => <InlineNote key={note.id} worktree={noting.worktree} note={note} />)}
						{/* An unchanged line is one row with the same line on both sides: its threads show once. */}
						{row.old !== null && <LineThreads noting={noting} line={lines[row.old]!} />}
						{row.new !== null && row.new !== row.old && <LineThreads noting={noting} line={lines[row.new]!} />}
						{drafting !== null && formLine !== null && at === formRow && <DraftForm noting={noting} draft={drafting} last={formLine} />}
					</Fragment>
				);
			})}
		</div>
	);
}

function Section({ section, index, noting, marks, layout, cramped, found }: { section: ShownSection; index: number; noting: Noting; marks: DiffMarks; layout: DiffLayout; cramped: boolean; found: FoundMarks }) {
	return (
		<div className="diff-section">
			<DiffSectionHeader lines={section.header} />
			{section.hunks.map((hunk, hunkIndex) => {
				const gap = hunk.unchanged;
				if (gap !== null && !gap.shown) return <UnchangedRow key={hunkIndex} count={gap.count} onExpand={() => noting.expand(gap.from, index, hunkIndex)} />;
				// A slot of unchanged lines, before a hunk or after the last, with nothing to show.
				if (hunk.lines.length === 0 && hunk.header === "") return null;
				const props: HunkProps = { lines: hunk.lines, header: hunk.header, section: index, hunkIndex, noting, marks, cramped, unchanged: gap !== null, found };
				return layout === "split" ? <SplitHunk key={hunkIndex} {...props} /> : <UnifiedHunk key={hunkIndex} {...props} />;
			})}
		</div>
	);
}

/** A diff with no text, so its marks have nothing to color. */
const NO_SECTIONS: readonly ShownSection[] = [];

/** The sections as the diff draws them: Git's hunks, and the unchanged lines between them, filled in and shown or not. */
function useShownSections(result: FileDiffResult | null, unchanged: readonly string[] | null, gapShown: (gap: UnchangedGap) => boolean): readonly ShownSection[] {
	const diff = result?.outcome === "read" ? result.diff : null;
	return useMemo(() => (diff === null ? NO_SECTIONS : shownSections(diff, unchanged, gapShown)), [diff, unchanged, gapShown]);
}

const NOTHING_OPENED: readonly number[] = [];

/** The diff's lines, or why it has none. A nested repository has no diff at all: it says what it is, whatever the engine answered. */
function DiffBody(props: ComponentProps<typeof ReadDiffBody>) {
	return isNestedRepository(props.file) ? <DiffNotice notice={nestedRepositoryNoDiff(props.file.path)} /> : <ReadDiffBody {...props} />;
}

function ReadDiffBody({ file, result, pictures, commit, noting, elsewhere, layout, cramped, sections, found, editor }: {
	file: FileChange;
	/** The pull request's review threads on this file that are on no line of its diff, shown at its top. */
	elsewhere: readonly CommentThread[];
	result: FileDiffResult | null;
	/** A binary file's body: its pictures, or `fallback` when it is none (issue 1528). */
	pictures: (shown: FileChange, fallback: ReactNode) => ReactNode;
	commit: string | null;
	noting: Noting;
	layout: DiffLayout;
	cramped: boolean;
	/** The sections as drawn (`useShownSections`). */
	sections: readonly ShownSection[];
	found: FoundMarks;
	/** Draws the lines in the text editor, while the diff can be edited; null for the read-only lines. */
	editor: ((marks: DiffMarks) => ReactNode) | null;
}) {
	const marks = useDiffMarks(file.path, sections);
	// Text typed stays, also while no diff is there to lay it out in.
	if (editor !== null && result?.outcome !== "read") return editor(marks);
	if (result === null) return <p className="diff-reading" role="status">Reading the diff</p>;
	if (result.outcome !== "read") {
		return (
			<div className="sidebar-error diff-problem" role="alert">
				<p className="sidebar-error-title">Could not show the changes of {file.path}</p>
				<p className="sidebar-error-text">{result.message}</p>
			</div>
		);
	}
	const shown = result.file ?? file;
	// The first line number button in the order the diff draws them: in Split, row by row, the left one first.
	const withStop = { ...noting, tabStop: firstTabStop(sections, layout) };
	return (
		<>
			{noticeOrPictures(result.diff, shown, commit, pictures)}
			<ElsewhereThreads threads={elsewhere} />
			{editor !== null ? editor(marks) : sections.map((section, index) => <Section key={index} section={section} index={index} noting={withStop} marks={marks} layout={layout} cramped={cramped} found={found} />)}
		</>
	);
}

/** Why a diff has no lines to draw, in place of them. */
function DiffNotice({ notice }: { notice: { title: string; text: string } }) {
	return (
		<div className="diff-notice">
			<p className="empty-title">{notice.title}</p>
			<p className="empty-text">{notice.text}</p>
		</div>
	);
}

/** What stands above a diff's lines: why there are none, or, for a binary file that is an image, its pictures (issue 1528). */
function noticeOrPictures(diff: FileDiff, shown: FileChange, commit: string | null, pictures: (shown: FileChange, fallback: ReactNode) => ReactNode): ReactNode {
	const described = describeDiffNotice(diff, shown, commit);
	const notice = described !== null && <DiffNotice notice={described} />;
	return diff.kind === "binary" ? pictures(shown, notice) : notice;
}

/**
 * The pictures of a changed image, in the comparison the list shows. They are
 * read again with the file's version, which changes with what its sides hold,
 * and with the branch point of the base. A staged picture is the index's.
 */
function changePictures({ store, repository, worktree, view, file, layout, fallback }: { store: AppStore; repository: string; worktree: Worktree; view: ChangesView; file: FileChange; layout: DiffLayout; fallback: ReactNode }) {
	const compare = view.compared ?? "uncommitted";
	const request = { repository, worktree: worktree.path, compare, file: { area: file.area, path: file.path, previousPath: file.previousPath } };
	return (
		<DiffImages
			// Another file starts with nothing read, so one file's picture never shows as another's.
			key={`${compare}\0${file.area}\0${file.path}`}
			path={file.path}
			sides={diffImageSides(file.kind)}
			version={`${file.version}\0${baseCommit(view) ?? ""}`}
			layout={layout}
			read={side => store.readFileImage({ ...request, side })}
			tooLarge={diffPictureTooLarge}
			fallback={fallback}
		/>
	);
}

function OpenFileButton({ repository, worktree, file }: { repository: string; worktree: Worktree; file: FileChange }) {
	const { action, open } = useOpenInEditor(repository, worktree, file.path);
	return (
		<button
			type="button"
			className="button quiet diff-editor"
			title={action.tooltip}
			aria-haspopup={action.opensSettings ? "dialog" : undefined}
			disabled={!action.available}
			onClick={open}
		>
			<EditorIcon />
			{OPEN_IN_EDITOR}
		</button>
	);
}

/** What the drag of a `+` needs between renders: the diff's body, the drag as the pointer events see it, its label, and whether a click is to be ignored. */
interface DragKit {
	body: RefObject<HTMLDivElement | null>;
	/** The drag as the pointer events see it, with what they need between renders. */
	dragging: RefObject<LiveDrag | null>;
	dragLabel: RefObject<HTMLDivElement | null>;
	/** Set when letting go of a drag started a note, or Escape let go of it, so the click that may follow neither starts another nor makes it one line again. */
	dragged: RefObject<boolean>;
	setDrag: (drag: Drag | null) => void;
}

/** Put the drag's label beside the pointer. Moved here, not through React, so a long diff is not drawn again on every move. */
function placeDragLabel({ dragging, dragLabel }: DragKit) {
	const live = dragging.current;
	if (live !== null && dragLabel.current !== null) dragLabel.current.style.transform = `translate(${live.x + 14}px, ${live.y + 16}px)`;
}

/** Ignore the click that may follow the pointer being let go: where it lands depends on the engine, and the next click after that counts again. */
function skipClick({ dragged }: DragKit) {
	dragged.current = true;
	setTimeout(() => {
		dragged.current = false;
	});
}

/**
 * Stop dragging without starting a note. With `held`, the pointer is still
 * pressed, as after Escape: the click that comes once it is let go starts
 * nothing either.
 */
function dropDrag(kit: DragKit, held = false) {
	const live = kit.dragging.current;
	if (live === null) return;
	kit.dragging.current = null;
	kit.setDrag(null);
	if (live.button.hasPointerCapture(live.pointer)) live.button.releasePointerCapture(live.pointer);
	if (held) window.addEventListener("pointerup", () => skipClick(kit), { capture: true, once: true });
}

/** In Split, the rows of a side, with the empty cells left out: a pointer over one is in the gap under the row above. In Unified (null), every row. */
const rowsOfSide = (side: DiffSide | null) => side === null ? ":scope > .diff-line" : `.diff-line[data-side="${side}"]`;

/** Whether a hunk is drawn in the layout a drag started in: Split for a drag on a side, Unified for one with none. */
const drawnAsDragged = (hunkElement: Element, side: DiffSide | null) => hunkElement.classList.contains("diff-hunk-split") === (side !== null);

/** The rows on screen of the drag's track, or null once the hunk was drawn again with other lines, or in the other layout, since the drag started. */
function dragRows(body: HTMLDivElement | null, { section, hunk, side }: Drag, trackLength: number): HTMLElement[] | null {
	const hunkElement = body?.querySelector(`[data-hunk="${section}-${hunk}"]`);
	if (!hunkElement || !drawnAsDragged(hunkElement, side)) return null;
	const rows = [...hunkElement.querySelectorAll<HTMLElement>(rowsOfSide(side))];
	return rows.length === trackLength ? rows : null;
}

/** Finds the place in the drag's track of the line at a height on screen, from the rows near the anchor, or null once those rows are gone. */
function readOnlyRowAt(body: HTMLDivElement | null, drag: Drag, track: readonly number[]): ((y: number) => number) | null {
	const rows = dragRows(body, drag, track.length);
	if (rows === null) return null;
	const start = track.indexOf(drag.anchor);
	const from = Math.max(0, start - NOTE_LINE_LIMIT);
	const near = rows.slice(from, start + NOTE_LINE_LIMIT + 1).map(row => row.getBoundingClientRect());
	return y => from + rowAtY(near, y);
}

/** Finds the place in the drag's track of the line at a height on screen, in the diff's editor or its read-only lines, or null once they were drawn otherwise. */
function drawnRows(body: HTMLDivElement | null, { drag, lines }: LiveDrag): ((y: number) => number) | null {
	const track = trackLines(lines, drag.side);
	return editorRowAt(body, drag, track) ?? readOnlyRowAt(body, drag, track);
}

/** Whether a range ends where the drag already does. */
const sameEnd = (drag: Drag, range: DraggedRange) => range.end === drag.end && range.stop === drag.stop;

/** Find the line of the hunk under the pointer and where the range ends, from the rows on screen near the anchor. */
function measureDrag(kit: DragKit) {
	const live = kit.dragging.current;
	if (live === null) return;
	const { anchor, side } = live.drag;
	const rowAt = drawnRows(kit.body.current, live);
	// The hunk was drawn again with other lines, or in the other layout, since the drag started: it ends.
	if (rowAt === null) return dropDrag(kit);
	const range = dragNoteEnd(live.lines, anchor, rowAt(live.y), side);
	if (sameEnd(live.drag, range)) return;
	live.drag = { ...live.drag, ...range, moved: true, label: describeDraggedRange(live.lines, anchor, range, side) };
	kit.setDrag(live.drag);
}

/** The diff's body, the note being written, the range the `+` of a line is dragged over, and what the pointer events keep between renders. */
function useDragKit() {
	const body = useRef<HTMLDivElement>(null);
	const [draft, setDraft] = useState<NoteDraft | null>(null);
	// The range the `+` of a line is dragged over. Drawn again only when its end changes, never on every move of the pointer.
	const [drag, setDrag] = useState<Drag | null>(null);
	const dragging = useRef<LiveDrag | null>(null);
	const dragLabel = useRef<HTMLDivElement | null>(null);
	const dragged = useRef(false);
	const kit: DragKit = { body, dragging, dragLabel, dragged, setDrag };
	return { body, draft, setDraft, drag, kit };
}

/** Escape lets go of a drag, and so does the diff read again, or another file, comparison, or layout: its lines may be gone. */
function useDragEnds(kit: DragKit, dragActive: boolean, shownWith: readonly unknown[]) {
	// Escape lets go of a drag before anything else sees it, so it does not cancel the note being written.
	useEffect(() => {
		if (!dragActive) return;
		const onKey = (event: globalThis.KeyboardEvent) => {
			// Escape in the search bar closes the bar, and the drag goes on.
			if (event.key !== "Escape" || inFindBar(event.target)) return;
			event.preventDefault();
			event.stopPropagation();
			dropDrag(kit, true);
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [dragActive]);

	// The diff read again, or another file or comparison, ends a drag: its lines may be gone.
	useEffect(() => () => dropDrag(kit), shownWith);
}

/** The layout the tab shows: the one chosen, or Unified with why where Split cannot show, and the tab's width it follows. */
export function useShownLayout(result: FileDiffResult | null, layout: DiffLayout) {
	const section = useRef<HTMLElement>(null);
	const layoutNote = useId();
	// The tab's width, so a tab too narrow for two columns shows Unified. Null until measured.
	const [width, setWidth] = useState<number | null>(null);
	useEffect(() => {
		const element = section.current;
		if (element === null || typeof ResizeObserver === "undefined") return;
		setWidth(element.getBoundingClientRect().width);
		const observer = new ResizeObserver(entries => setWidth(entries[entries.length - 1]!.contentRect.width));
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	// "Show Split anyway" in a tab too narrow for it: kept while the tab shows, never saved.
	const [forced, setForced] = useState(false);
	const shown = shownLayout(layout, width, layoutHunks(result), forced);
	return { section, layoutNote, shown, setForced };
}

/** Where the keyboard goes for a reference: its note, or else the first line number button of its lines. */
const referenceFocus = (note: HTMLElement | null, first: HTMLElement | null) => note ?? first?.querySelector<HTMLElement>(".diff-note-target") ?? null;

/** Scroll a reference's lines, or its note, into view, and give the keyboard to it. */
function showNoteIn(body: HTMLElement, id: string) {
	const first = body.querySelector<HTMLElement>(".diff-line.shown");
	const note = body.querySelector<HTMLElement>(`[data-note-id="${CSS.escape(id)}"]`);
	// An outdated note whose lines all left the diff has nowhere to show: the Review section said so.
	(first ?? note)?.scrollIntoView({ block: "center" });
	referenceFocus(note, first)?.focus({ preventScroll: true });
}

/** A reference chosen in the Review section comes into view once its file's diff shows, and its lines stay marked for a moment. */
function useNoteInView({ store, inView, inViewNote, selected, view, worktree, body, editor }: {
	store: AppStore;
	inView: AppState["noteInView"];
	inViewNote: ReviewNote | null;
	selected: ChangesView["selected"];
	view: ChangesView;
	worktree: Worktree;
	body: RefObject<HTMLDivElement | null>;
	editor: RefObject<DiffEditorHandle | null>;
}) {
	// The note this effect brought into view last, so that reading the diff again does not scroll to it again.
	const scrolled = useRef<object | null>(null);
	useEffect(() => {
		if (inView === null || !bringsNoteIntoView(inView, { worktree: worktree.id, diffRead: view.diff !== null, scrolled: scrolled.current, note: inViewNote, selected })) return;
		scrolled.current = inView;
		const show = () => {
			if (body.current !== null) showNoteIn(body.current, inView.id);
		};
		// The editor draws only the lines in view, so it goes to the note first.
		if (editor.current !== null && inViewNote !== null) editor.current.revealNote(inViewNote, show);
		else show();
		setTimeout(() => {
			if (store.getState().noteInView === inView) store.reviewNoteShown();
		}, SHOWN_LINES_MS);
	}, [inView, inViewNote, selected, view.diff, worktree.id, store]);
}

/** The gaps of unchanged lines shown in this file and comparison, by their first new line, and whether a gap shows. Another file starts with none. */
function useOpenedGaps(view: ChangesView, file: FileChange, fileNotes: readonly ReviewNote[], range: ShownRange | null, commentLines: readonly number[]) {
	const here = `${view.compared ?? ""}\0${fileKey(file)}`;
	const [opened, setOpened] = useState<{ key: string; from: readonly number[] }>({ key: here, from: [] });
	const openedHere = opened.key === here ? opened.from : NOTHING_OPENED;
	// A gap that holds a noted line shows by itself, so the note shows under its line and its reference can mark it.
	// So does the gap that holds a review finding's line, once its `path:line` was chosen.
	// And so does a gap that holds a line a review comment is on.
	const notedNumbers = [...notedNewLines(fileNotes), ...(range === null ? [] : [range.from]), ...commentLines];
	const openKey = `${openedHere.join(",")}|${notedNumbers.join(",")}`;
	const gapShown = useMemo(() => {
		const open = new Set(openedHere);
		return (gap: UnchangedGap) => open.has(gap.from) || gapHoldsLine(gap, notedNumbers);
		// The key holds both lists, so the check changes only when they do.
	}, [openKey]);
	const openGaps = (from: readonly number[]) => setOpened(now => {
		const before = now.key === here ? now.from : NOTHING_OPENED;
		const added = from.filter(gap => !before.includes(gap));
		return added.length === 0 ? now : { key: here, from: [...before, ...added] };
	});
	return { gapShown, openGaps };
}

/** The notes on this file in this comparison, the one whose reference was chosen, brought into view, and the gaps of unchanged lines shown. */
function useNotesHere({ store, state, worktree, view, file, body, editor }: {
	store: AppStore;
	state: AppState;
	worktree: Worktree;
	view: ChangesView;
	file: FileChange;
	body: RefObject<HTMLDivElement | null>;
	editor: RefObject<DiffEditorHandle | null>;
}) {
	const inViewNote = noteInView(state.noteInView, state.reviews, worktree.id);
	useNoteInView({ store, inView: state.noteInView, inViewNote, selected: view.selected, view, worktree, body, editor });
	const comparison = view.compared ?? "uncommitted";
	const fileNotes = fileNotesOf(state.reviews[worktree.id], comparison, file);
	const shownRange = lineShownHere(state.lineInView, worktree.id, comparison, file);
	useLineInView({ store, inView: state.lineInView, range: shownRange, view, body });
	const comments = useCommentsHere(state.reviewComments[worktree.id], comparison, file, view);
	const { gapShown, openGaps } = useOpenedGaps(view, file, fileNotes, shownRange, comments.openLines);
	return { inViewNote, shownRange, comparison, fileNotes, gapShown, openGaps, comments };
}

const NO_LINES: readonly number[] = [];
const NO_COMMENTS = { placed: [], elsewhere: [], openLines: NO_LINES } as const satisfies PlacedThreads & { openLines: readonly number[] };

/**
 * The pull request's review threads on this file, in Base only, where the
 * diff of the pull request is: those on a line of the diff with its gaps
 * filled in, and the others for the top of the file. The new lines they are
 * on open their gaps.
 */
function useCommentsHere(read: AppState["reviewComments"][string] | undefined, comparison: Comparison, file: FileChange, view: ChangesView): PlacedThreads & { openLines: readonly number[] } {
	const diff = view.diff?.outcome === "read" ? view.diff.diff : null;
	return useMemo(() => {
		if (comparison !== "base" || diff === null) return NO_COMMENTS;
		const threads = fileThreads(readComments(read), file.path);
		if (threads.length === 0) return NO_COMMENTS;
		const placed = placeThreads(threads, fillUnchanged(diff, view.unchanged));
		return { ...placed, openLines: placedNewLines(placed.placed) };
	}, [read, comparison, file.path, diff, view.unchanged]);
}

/** A review finding's `path:line` comes into view once its file's diff shows, with the keyboard on it, and its lines stay marked for a moment. */
function useLineInView({ store, inView, range, view, body }: {
	store: AppStore;
	inView: AppState["lineInView"];
	range: ShownRange | null;
	view: ChangesView;
	body: RefObject<HTMLDivElement | null>;
}) {
	const scrolled = useRef<object | null>(null);
	useEffect(() => {
		if (inView === null || range === null || view.diff === null || scrolled.current === inView) return;
		scrolled.current = inView;
		// After this draw, so a gap that holds the line has opened.
		setTimeout(() => {
			if (body.current !== null) showNoteIn(body.current, "");
		});
		setTimeout(() => {
			if (store.getState().lineInView === inView) store.reviewLineShown();
		}, SHOWN_LINES_MS);
	}, [inView, range, view.diff, store]);
}

/** What a diff's note being written does: start at a line or stretch to it, take typing, and close. */
function draftMethods(draft: NoteDraft | null, key: string, comparison: Comparison, setDraft: Dispatch<SetStateAction<NoteDraft | null>>, body: RefObject<HTMLDivElement | null>, layout: DiffLayout): Pick<Noting, "choose" | "type" | "close"> {
	return {
		choose(section, hunk, hunkIndex, line, extend, side) {
			setDraft(chooseNoteLine(draft, { key, comparison, section, hunk: hunkIndex, line, side }, hunk, extend));
		},
		type: text => setDraft(current => current && { ...current, text }),
		close() {
			const ended = draft;
			setDraft(null);
			if (ended === null) return;
			// After the form is gone, the keyboard goes back to the line the note ended on: in Split, on its side, or either for a note started in Unified.
			const targets = closeTargets(layout, ended.side);
			setTimeout(() => {
				const target = targets.map(side => body.current?.querySelector<HTMLElement>(`[data-line="${lineTarget(ended.section, ended.hunk, ended.end, side)}"]`)).find(found => found != null);
				target?.focus();
			});
		},
	};
}

/** What dragging the `+` of a line does: start, follow the pointer, start the note when let go, or stop. */
function dragMethods(kit: DragKit, key: string, comparison: Comparison, setDraft: Dispatch<SetStateAction<NoteDraft | null>>): Pick<Noting, "startDrag" | "moveDrag" | "endDrag" | "cancelDrag" | "afterDrag"> {
	const { dragging, dragged, setDrag } = kit;
	return {
		startDrag(event, section, lines, hunkIndex, line, side) {
			// No text selection and no focus on the button: letting go gives the keyboard to the note's field.
			event.preventDefault();
			event.currentTarget.setPointerCapture(event.pointerId);
			dragged.current = false;
			const start: Drag = { key, comparison, section, hunk: hunkIndex, anchor: line, end: line, side, stop: null, moved: false, label: describeDraggedRange(lines, line, { end: line, stop: null }, side) };
			dragging.current = { drag: start, lines, button: event.currentTarget, pointer: event.pointerId, x: event.clientX, y: event.clientY };
			setDrag(start);
		},
		moveDrag(event) {
			const live = dragging.current;
			// Only the pointer that pressed the `+` drags.
			if (live === null || event.pointerId !== live.pointer) return;
			live.x = event.clientX;
			live.y = event.clientY;
			placeDragLabel(kit);
			measureDrag(kit);
		},
		endDrag(event) {
			const live = dragging.current;
			if (live === null || event.pointerId !== live.pointer) return;
			dragging.current = null;
			setDrag(null);
			const { key, section, hunk, anchor, end, side } = live.drag;
			// The note starts here, also on one line, so it does not wait on a click the engine may send elsewhere.
			skipClick(kit);
			const at = (at: number) => ({ key, comparison, section, hunk, line: at, side });
			setDraft(current => {
				const here = forThisFile(current, key, comparison);
				// As a click on the first line and a Shift+click on the last: the text typed so far is kept.
				return chooseNoteLine(chooseNoteLine(here, at(anchor), live.lines, false), at(end), live.lines, true);
			});
		},
		cancelDrag: () => dropDrag(kit),
		afterDrag() {
			if (!dragged.current) return false;
			dragged.current = false;
			return true;
		},
	};
}

/** The line that names the diff's file, with its counts, the tab's controls, View file, Open in editor, and Close. */
function diffTitle({ store, repository, worktree, file, area, save, steps, review, viewed, onClose }: {
	store: AppStore;
	repository: string;
	worktree: Worktree;
	file: FileChange;
	area: string;
	/** Save and Discard, while there is something to save. */
	save: ReactNode;
	steps: ReactNode;
	review: ReactNode;
	viewed: ReactNode;
	onClose: () => void;
}) {
	const counts = speakLineCounts(file);
	// A deleted file is not on disk, so there is nothing to open, and a nested repository is a folder, which neither opens.
	const nested = isNestedRepository(file);
	const onDisk = file.kind !== "deleted" && !nested;
	const path = nested ? nestedRepositoryFolder(file.path) : file.path;
	return (
		<div className="diff-title">
			{steps}
			<KindLetter file={file} />
			<span className="diff-path" title={path}>
				{file.previousPath !== null && <span className="diff-previous">{file.previousPath} → </span>}
				{path}
			</span>
			<span className="diff-area">{area}</span>
			{!nested && <LineCounts file={file} />}
			{!nested && counts !== "" && <span className="visually-hidden">{counts}</span>}
			{review}
			{viewed}
			{/* One group at the end of the line, which wraps as a whole where the diff is narrow. */}
			<span className="diff-actions">
				{save}
				{onDisk && (
					<button type="button" className="button quiet diff-editor" title={`Show ${file.path} as it is now, in a tab of its own`} onClick={() => store.openFile(worktree.id, file.path)}>
						View file
					</button>
				)}
				{onDisk && <OpenFileButton repository={repository} worktree={worktree} file={file} />}
				<button type="button" className="button quiet diff-close" title={`Close the diff of ${path}`} onClick={onClose}>Close</button>
			</span>
		</div>
	);
}

/** Why the tab shows Unified, with ways to make room for Split, or to show it anyway, where the tab is too narrow. */
export function layoutNoteLine({ store, state, reason, layoutNote, setForced }: { store: AppStore; state: AppState; reason: string; layoutNote: string; setForced: (forced: boolean) => void }) {
	return (
		<div className="diff-layout-note">
			<p id={layoutNote} role="status">{reason}</p>
			{reason === SPLIT_TOO_NARROW && (
				<span className="diff-layout-actions">
					{sidePanelShown(state) && (
						<button type="button" className="button quiet" title="Hide the side panel, so the diff has room for two columns" onClick={() => void toggleSidePanel(store, sidePanelView(state))}>
							{HIDE_SIDE_PANEL}
						</button>
					)}
					<button type="button" className="button quiet" title="Show old and new side by side in this tab, scrolling sideways where it is too narrow" onClick={() => setForced(true)}>
						{SHOW_SPLIT_ANYWAY}
					</button>
				</span>
			)}
		</div>
	);
}

/** The range's label beside the pointer while a `+` is dragged, once the range reached another line. */
function dragLabelLayer(kit: DragKit, drag: Drag | null) {
	if (drag?.moved !== true) return null;
	return createPortal(
		// Only for the eye: the note's field says the range once the pointer is let go.
		<div
			className="diff-drag-label"
			aria-hidden="true"
			ref={element => {
				kit.dragLabel.current = element;
				placeDragLabel(kit);
			}}
		>
			{drag.label}
		</div>,
		document.body,
	);
}

/** What the diff of this file needs to take notes: its notes, the note being written and the drag here, and what they do. */
function notingFor({ worktree, comparison, file, fileNotes, comments, inViewNote, shownRange, draft, setDraft, drag, kit, layout, openGap }: {
	worktree: Worktree;
	comparison: Comparison;
	file: FileChange;
	fileNotes: readonly ReviewNote[];
	comments: PlacedThreads["placed"];
	inViewNote: ReviewNote | null;
	shownRange: ShownRange | null;
	draft: NoteDraft | null;
	setDraft: Dispatch<SetStateAction<NoteDraft | null>>;
	drag: Drag | null;
	kit: DragKit;
	layout: DiffLayout;
	openGap: (from: number) => void;
}): Noting {
	const key = fileKey(file);
	const ownDraft = forThisFile(draft, key, comparison);
	return {
		worktree: worktree.id,
		comparison,
		file,
		notes: fileNotes,
		comments,
		shown: noteShownHere(inViewNote, comparison, file),
		shownRange,
		draft: ownDraft,
		tabStop: null,
		...draftMethods(ownDraft, key, comparison, setDraft, kit.body, layout),
		drag: forThisFile(drag, key, comparison),
		...dragMethods(kit, key, comparison, setDraft),
		expand(from, section, hunk) {
			openGap(from);
			// The row goes; the keyboard goes to the first line it showed, on the left in Split.
			setTimeout(() => kit.body.current?.querySelector<HTMLElement>(`[data-line="${lineTarget(section, hunk, 0, layout === "split" ? "old" : null)}"]`)?.focus());
		},
	};
}

/** What the title says of the file: its counts and area, of both parts while a staged file shows with its unstaged edits. */
function titledFile(file: FileChange, { staged, result }: DiffFile): { file: FileChange; area: string } {
	const area = describeFileArea(file);
	if (staged !== "both") return { file, area };
	return { file: result?.outcome === "read" ? { ...file, ...diffCounts(result.diff) } : file, area: `${area} and unstaged` };
}

/** What the search bar searches for, or null while it is closed or empty. */
const searchedFor = ({ open, query, caseSensitive, wholeWord, regex, scope }: DiffFind) => open && query !== "" ? { query, caseSensitive, wholeWord, regex, scope: scope?.range ?? null } : null;

/** Draws the diff of the file `of` names in its text editor. */
function editorOf(of: string, { memory, view, text, basis }: EditedDiffText, live: LiveText | null, find: DiffFind, rest: Pick<ComponentProps<typeof DiffEditor>, "store" | "sections" | "layout" | "cramped" | "noting" | "openGaps" | "body" | "handle">) {
	const search = { find: searchedFor(find), current: live?.place(find.found.current) ?? null, onSelection: find.onSelection };
	// Made anew with the other layout, another diff of the file, or a new memory, as after Discard: the text and its undo history are kept in the memory.
	const key = `${memory.id} ${rest.layout} ${view.id} ${of}`;
	return (marks: DiffMarks) => <DiffEditor key={key} {...rest} {...search} view={view} memory={memory} text={text} notStaged={basis?.result.notStaged ?? NOTHING_OPENED} marks={marks} />;
}

interface DiffViewProps {
	repository: string;
	worktree: Worktree;
	view: ChangesView;
	file: FileChange;
	/** The diff tab that shows it. */
	tab: DiffTab;
	/** The file left the list while the tab holds unsaved edits. */
	unlisted: boolean;
	layout: DiffLayout;
	steps: ReactNode;
	review: ReactNode;
	viewed: ReactNode;
	/** Close the diff, from the Close button at the end of its title line. */
	onClose: () => void;
}

/** What a diff shows and how it is worked with, from the store and what is being done in it. */
function useShownDiff({ worktree, view, file, tab, layout }: DiffViewProps) {
	const store = useStore();
	const state = useAppState();
	const { body, draft, setDraft, drag, kit } = useDragKit();
	const shownFile = useDiffFile({ store, state, changes: view, file, tab });
	const { edited, result } = shownFile;
	const editor = useRef<DiffEditorHandle | null>(null);
	const { section, layoutNote, shown, setForced } = useShownLayout(result, layout);
	useDragEnds(kit, drag !== null, [view.diff, view.selected, view.compared, shown.layout]);
	const { inViewNote, shownRange, comparison, fileNotes, gapShown, openGaps, comments } = useNotesHere({ store, state, worktree, view, file, body, editor });
	const noting = notingFor({ worktree, comparison, file, fileNotes, comments: comments.placed, inViewNote, shownRange, draft, setDraft, drag, kit, layout: shown.layout, openGap: from => openGaps([from]) });
	const sections = useShownSections(result, shownFile.lines, gapShown);
	const live = useLiveText(edited?.text ?? null, sections, shown.layout);
	const find = useDiffFind({ store, shown: { file: fileKey(file), comparison: view.compared, sections: live?.live.sections ?? sections }, layout: shown.layout, section, body, editor, replaceable: edited !== null && state.preferences.findAndReplace });
	const titled = titledFile(file, shownFile);
	const editorFor = edited === null ? null : editorOf(fileKey(file), edited, live, find, { store, sections, layout: shown.layout, cramped: shown.cramped, noting, openGaps, body, handle: editor });
	return { store, state, body, section, editor, kit, shownFile, shown, layoutNote, setForced, noting, elsewhere: comments.elsewhere, sections, find, titled, editorFor };
}

/**
 * The diff of a changed file of `view`, under a line that names it, with
 * its line counts, View file and Open in editor. `steps` goes first in that
 * line: the previous and next file buttons. `review` and `viewed` go before
 * View file: a diff tab's Review button, when it shows, and its Viewed box.
 * `layout` is the layout chosen (`DiffLayoutSwitch`); a tab too narrow for
 * Split, or a conflict's combined diff, shows Unified and says why.
 */
export function DiffView(props: DiffViewProps) {
	const { repository, worktree, view, file, tab, unlisted, steps, review, viewed, onClose } = props;
	const { store, state, body, section, editor, kit, shownFile, shown, layoutNote, setForced, noting, elsewhere, sections, find, titled, editorFor } = useShownDiff(props);
	return (
		<section
			className="changes-diff"
			ref={section}
			data-layout={shown.layout}
			aria-label={`Diff of ${file.path}`}
			onKeyDown={event => {
				onDiffFindKey(find, event);
				onSaveKey(event, store, shownFile, editor);
			}}
		>
			{diffTitle({
				store, repository, worktree, ...titled,
				save: <DiffSaveButtons store={store} file={file} shown={shownFile} handle={editor} />, steps, review, viewed, onClose,
			})}
			<DiffFileNotes store={store} tab={tab.id} shown={shownFile} unlisted={unlisted} handle={editor} />
			{shown.reason !== null && layoutNoteLine({ store, state, reason: shown.reason, layoutNote, setForced })}
			<DiffFindBar find={find} path={file.path} />
			<div
				className={noting.drag === null ? "diff-body" : "diff-body dragging"}
				ref={body}
				tabIndex={0}
				aria-label={`Changes of ${file.path}`}
				// A wheel turned while dragging moves the lines under a pointer that stands still.
				onScroll={() => measureDrag(kit)}
			>
				<DiffBody
					file={file}
					result={shownFile.result}
					pictures={(changed, fallback) => changePictures({ store, repository, worktree, view, file: changed, layout: shown.layout, fallback })}
					commit={baseCommit(view)}
					noting={noting}
					elsewhere={elsewhere}
					layout={shown.layout}
					cramped={shown.cramped}
					sections={sections}
					found={find.found}
					editor={editorFor}
				/>
			</div>
			{dragLabelLayer(kit, noting.drag)}
		</section>
	);
}
