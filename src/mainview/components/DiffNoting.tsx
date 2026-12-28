import type { PointerEvent } from "react";
import type { DiffSide } from "../../shared/diff-split";
import { trackLines } from "../../shared/diff-split";
import type { Comparison, DiffLine, FileChangeTarget } from "../../shared/file-changes";
import type { NoteDraft, ReviewNote } from "../../shared/review";
import type { PlacedThreads } from "../review-comments-format";
import type { DragStop } from "../review-drag";
import { useStore } from "../store/react";
import type { ShownRange } from "./diff-view-parts";
import { NoteForm } from "./ReviewNotes";

/*
 * Taking notes on a diff's lines, for both of its drawings: the read-only
 * one (./DiffView.tsx) and the one with the text editor in it
 * (./DiffEditor.tsx). How notes mark a line, the names of its number button,
 * and the field of the note being written.
 */

/** How notes mark a line, which `lineTone` turns into its background. */
export interface LineMarks {
	/** The line can take a note. */
	notable: boolean;
	/** The line is in the range of the note being written, or being dragged over. */
	noting: boolean;
	/** The drag started on this line. */
	dragAnchor: boolean;
	/** The line is one of a chosen reference's, marked for a moment. */
	shown: boolean;
}

/** The class names of a line's row: its kind, which colors it, and how notes mark it. The one place a line's background is chosen. */
export function lineTone(line: Pick<DiffLine, "kind">, marks: LineMarks): string {
	return `diff-line ${line.kind}${marks.notable ? " notable" : ""}${marks.noting ? " noting" : ""}${marks.dragAnchor ? " drag-anchor" : ""}${marks.shown ? " shown" : ""}`;
}

/** What the diff of one file needs to take notes. */
export interface Noting {
	worktree: string;
	comparison: Comparison;
	file: FileChangeTarget;
	/** The kept notes on this file in this comparison. */
	notes: readonly ReviewNote[];
	/** The pull request's review threads on lines of this file, in Base only (issue 753). */
	comments: PlacedThreads["placed"];
	/** The note whose reference was just chosen: its lines are marked for a moment. */
	shown: ReviewNote | null;
	/** The new lines a review finding's `path:line` was chosen for: marked for a moment, as a note's are. */
	shownRange: ShownRange | null;
	draft: NoteDraft | null;
	/** The first line that can take a note, the one tab stop among the line numbers; the arrows reach the others. */
	tabStop: { section: number; hunk: number; line: number; side: DiffSide | null } | null;
	/** A line number was chosen, on a side of Split or in Unified (null): start a note there, or with `extend`, stretch the note being written to it. */
	choose(section: number, hunk: readonly DiffLine[], hunkIndex: number, line: number, extend: boolean, side: DiffSide | null): void;
	/** What is typed in the note being written, kept with the draft so that stretching it keeps the text. */
	type(text: string): void;
	/** Put the draft away, and give the keyboard back to the line it ended on. */
	close(): void;
	/** The range the `+` of a line is being dragged over, in this file and comparison, if it is. */
	drag: Drag | null;
	/** The `+` of a line was pressed: start dragging a range from it. */
	startDrag(event: DragPress, section: number, hunk: readonly DiffLine[], hunkIndex: number, line: number, side: DiffSide | null): void;
	/** The pointer moved while dragging. */
	moveDrag(event: PointerEvent<HTMLElement>): void;
	/** The pointer was let go: start the note on the line pressed, or on the range dragged over. */
	endDrag(event: PointerEvent<HTMLElement>): void;
	/** The drag was cut short: nothing starts. */
	cancelDrag(): void;
	/** Whether to ignore this click, since letting go of a drag already started the note. */
	afterDrag(): boolean;
	/** Show the unchanged lines from new line `from`, in the slot `hunk` of `section`, and give the keyboard to the first of them. */
	expand(from: number, section: number, hunk: number): void;
}

/** A range the `+` of a line is dragged over, in one hunk of one file and comparison, on one side in Split, with the label beside the pointer. */
export interface Drag {
	key: string;
	comparison: Comparison;
	section: number;
	hunk: number;
	anchor: number;
	end: number;
	side: DiffSide | null;
	stop: DragStop | null;
	/** Whether the range has reached another line yet. Until then a press is a click, and there is no label. */
	moved: boolean;
	label: string;
}

/** The press that starts a drag, and the element that takes the pointer for it. */
export interface DragPress {
	currentTarget: HTMLElement;
	pointerId: number;
	clientX: number;
	clientY: number;
	preventDefault(): void;
}

/** A drag as the pointer events follow it: the hunk's lines as they showed when it started, the button that holds the pointer, and where the pointer is. */
export interface LiveDrag {
	drag: Drag;
	lines: readonly DiffLine[];
	/** What holds the pointer: the button, or the editor around it. */
	button: HTMLElement;
	pointer: number;
	x: number;
	y: number;
}

/** The pointer must press the `+` itself to drag; the rest of the numbers button only clicks. */
export const onPlus = (target: EventTarget) => target instanceof Element && target.closest(".diff-note-plus") !== null;

/** Names a line number button, so the keyboard can be given back to it: in Split, also its side, since a kept line shows on both. */
export const lineTarget = (section: number, hunk: number, line: number, side: DiffSide | null) => `${section}-${hunk}-${line}${side === null ? "" : `-${side}`}`;

/** Words for a line, to say what a note goes on. */
export function lineWords(line: DiffLine): string {
	if (line.newLine !== null) return `line ${line.newLine}`;
	return `removed line ${line.oldLine}`;
}

/** Whether a key moves among the line number buttons: Up and Down do; Alt+Up and Alt+Down open the previous and next file instead. */
const stepsLines = (key: string, altKey: boolean) => (key === "ArrowDown" || key === "ArrowUp") && !altKey;

/** The line number buttons of the diff on the side of `from`: in Split, its column; in Unified, all of them. */
function sideTargets(from: HTMLElement): HTMLButtonElement[] {
	const side = from.getAttribute("data-side");
	return [...(from.closest(".diff-body")?.querySelectorAll<HTMLButtonElement>(".diff-note-target") ?? [])].filter(target => target.getAttribute("data-side") === side);
}

/** The next or previous line number button of the diff, for the arrows: in Split, on the same side. */
export function stepLineTarget(from: HTMLElement, key: string, altKey: boolean): boolean {
	if (!stepsLines(key, altKey)) return false;
	const all = sideTargets(from);
	const at = all.indexOf(from as HTMLButtonElement);
	const next = all[at + (key === "ArrowDown" ? 1 : -1)];
	next?.focus();
	return true;
}

/** Whether a line in a range on one side of Split is marked: a cell on that side is, and in Unified (null) a line of that side's track is. */
const onSideOf = (track: ReadonlySet<number>, side: DiffSide | null, index: number, cell: DiffSide | null) => cell === null ? track.has(index) : cell === side;

/**
 * How notes mark the lines of one hunk: the note being written there, and
 * whether a line, drawn on a side of Split or in Unified (null), is in its
 * range or the range being dragged over, or is where the drag started. A
 * range on a side takes only that side's lines; one started in Unified
 * takes every line between its ends, on both sides.
 */
export function hunkMarks(noting: Noting, section: number, hunkIndex: number, lines: readonly DiffLine[]) {
	const { draft } = noting;
	const drafting = draft !== null && draft.section === section && draft.hunk === hunkIndex ? draft : null;
	const drag = noting.drag !== null && noting.drag.section === section && noting.drag.hunk === hunkIndex ? noting.drag : null;
	const within = (range: { anchor: number; end: number; side: DiffSide | null }) => {
		const low = Math.min(range.anchor, range.end);
		const high = Math.max(range.anchor, range.end);
		const onSide = range.side === null ? null : new Set(trackLines(lines, range.side));
		return (index: number, cell: DiffSide | null) => {
			if (index < low || index > high) return false;
			return onSide === null || onSideOf(onSide, range.side, index, cell);
		};
	};
	const inDraft = drafting === null ? () => false : within(drafting);
	const inDrag = drag === null ? null : within(drag);
	return {
		drafting,
		/** The line is in the draft's range. */
		inDraft,
		/** The line shows the range's bar: while the `+` is dragged in this hunk, the bar follows the drag instead of the note being written. */
		chosen: (index: number, cell: DiffSide | null) => inDrag !== null ? inDrag(index, cell) : inDraft(index, cell),
		anchored: (index: number, cell: DiffSide | null) => drag !== null && drag.anchor === index && (drag.side === null || cell === null || cell === drag.side),
	};
}

/** The field of the note being written, under the last line of its range. */
export function DraftForm({ noting, draft, last }: { noting: Noting; draft: NoteDraft; last: DiffLine }) {
	const store = useStore();
	const count = draft.lines.length;
	return (
		<div className="diff-note">
			<NoteForm
				label={count > 1 ? `Note on ${count} lines, ending at ${lineWords(last)}` : `Note on ${lineWords(last)}`}
				initial={draft.text}
				onChange={noting.type}
				onSave={text => {
					// The lines as they showed when chosen, even when the diff was read again since.
					const problem = store.addReviewNote(noting.worktree, { comparison: noting.comparison, file: noting.file, lines: draft.lines, text });
					if (problem === null) noting.close();
					return problem;
				}}
				onCancel={noting.close}
			/>
		</div>
	);
}
