import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";
import type { DiffSide } from "../../shared/diff-split";
import type { DiffLine } from "../../shared/file-changes";
import { type ReviewNote, sameNotedLine } from "../../shared/review";
import { type PlanPlace, lineKey } from "../diff-plan";
import type { ShownSection } from "../diff-unchanged";
import { rowAtY } from "../review-drag";
import { type Drag, type Noting, onPlus, stepLineTarget } from "./DiffNoting";

/*
 * The notes of a diff that is edited (./DiffEditor.tsx): what a click, a
 * drag, or a key on a line's number does, and under which line each note
 * goes. The editor draws the numbers as plain elements, so what they are is
 * read back from their attributes.
 */

/** The line a number button names. */
function targetPlace({ dataset }: Pick<HTMLElement, "dataset">) {
	const [section, hunk, line] = dataset.line!.split("-").map(Number) as [number, number, number];
	return { section, hunk, line, side: (dataset.side ?? null) as DiffSide | null };
}

const within = (target: EventTarget, selector: string) => target instanceof Element ? target.closest<HTMLElement>(selector) : null;

/** The clicks, drags, and keys of the line numbers and the rows of unchanged lines, heard around the editor. */
export function hostHandlers({ noting, sections }: { noting: Noting; sections: readonly ShownSection[] }) {
	const linesOf = ({ section, hunk }: { section: number; hunk: number }) => sections[section]!.hunks[hunk]!.lines;
	const choose = (button: HTMLElement, extend: boolean) => {
		const place = targetPlace(button);
		noting.choose(place.section, linesOf(place), place.hunk, place.line, extend, place.side);
	};
	const showGap = (row: HTMLElement) => {
		const from = Number(row.dataset.gap);
		noting.expand(from, 0, sections[0]!.hunks.findIndex(({ unchanged }) => unchanged?.from === from));
	};
	/** Whether the key was one of a line number's. */
	const onNumberKey = (button: HTMLElement, { key, shiftKey, altKey }: Pick<KeyboardEvent, "key" | "shiftKey" | "altKey">): boolean => {
		if (stepLineTarget(button, key, altKey)) return true;
		if (key !== "Enter" || !shiftKey) return false;
		choose(button, true);
		return true;
	};
	return {
		onPointerDown(event: PointerEvent<HTMLElement>) {
			const button = onPlus(event.target) ? within(event.target, ".diff-note-target") : null;
			if (button === null || event.button !== 0 || event.shiftKey) return;
			const place = targetPlace(button);
			noting.startDrag(event, place.section, linesOf(place), place.hunk, place.line, place.side);
		},
		onPointerMove: noting.moveDrag,
		onPointerUp: noting.endDrag,
		onPointerCancel: noting.cancelDrag,
		onLostPointerCapture: noting.cancelDrag,
		onClick(event: MouseEvent<HTMLElement>) {
			const gap = within(event.target, ".diff-gap");
			if (gap !== null) return showGap(gap);
			const button = within(event.target, ".diff-note-target");
			if (button !== null && !noting.afterDrag()) choose(button, event.shiftKey);
		},
		onKeyDown(event: KeyboardEvent<HTMLElement>) {
			const button = within(event.target, ".diff-note-target");
			if (button !== null && onNumberKey(button, event)) event.preventDefault();
		},
	};
}

type DraggedOver = Pick<Drag, "section" | "hunk" | "side">;

/** The place in the drag's track of the line a number button names, or -1 for a line that is not in it. */
function placeInTrack(button: HTMLElement, drag: DraggedOver, track: readonly number[]): number {
	const place = targetPlace(button);
	return place.section === drag.section && place.hunk === drag.hunk && place.side === drag.side ? track.indexOf(place.line) : -1;
}

/** Finds the place in a track of the line at a height on screen, from the rows drawn, in order: one before the first above them, and one after the last below. */
export function drawnRowAt(rows: readonly { at: number; box: { top: number; bottom: number } }[], y: number): number {
	const row = rowAtY(rows.map(({ box }) => box), y);
	if (rows.length === 0 || row < 0) return (rows[0]?.at ?? 0) - 1;
	return rows[row]?.at ?? rows.at(-1)!.at + 1;
}

/**
 * Finds the place in a drag's track of the line at a height on screen, from
 * the rows the editor draws: those of the drag's hunk and side, in order.
 * Null when no editor draws the diff.
 */
export function editorRowAt(body: HTMLElement | null, drag: DraggedOver, track: readonly number[]): ((y: number) => number) | null {
	const editor = body?.querySelector(".diff-text-editor");
	if (!editor) return null;
	const rows = [...editor.querySelectorAll<HTMLElement>(".diff-note-target")]
		.map(button => ({ at: placeInTrack(button, drag, track), button }))
		.filter(({ at }) => at >= 0)
		.map(({ at, button }) => ({ at, box: button.closest(".diff-line")!.getBoundingClientRect() }));
	return y => drawnRowAt(rows, y);
}

/** Something the window draws under a line of the diff: a note, or with none, the field of the one being written. */
interface UnderLine {
	/** Names the place it is drawn in. */
	host: string;
	key: string;
	line: DiffLine;
	note: ReviewNote | null;
}

const lastLine = (note: ReviewNote) => note.lines[note.lines.length - 1]!;

/** What goes under each line of the diff: the notes that end there, then the field of the one being written. */
export function underLines(sections: readonly ShownSection[], notes: readonly ReviewNote[], draft: { section: number; hunk: number; anchor: number; end: number } | null): UnderLine[] {
	const all = sections.flatMap((section, s) => section.hunks.flatMap((hunk, h) => hunk.lines.map((line, index) => ({ key: lineKey(s, h, index), line }))));
	const under = notes.length === 0 ? [] : all.flatMap(({ key, line }) => notes
		.filter(note => sameNotedLine(lastLine(note), line))
		.map((note): UnderLine => ({ host: `note-${note.id}`, key, line, note })));
	const field = draft === null ? null : lineKey(draft.section, draft.hunk, Math.max(draft.anchor, draft.end));
	const written = all.find(({ key }) => key === field);
	return written === undefined ? under : [...under, { host: "draft", ...written, note: null }];
}

/** The places under each line, by the line's key. */
export function hostsByLine(under: readonly UnderLine[]): [string, string[]][] {
	const lines = new Map<string, string[]>();
	for (const { key, host } of under) lines.set(key, [...lines.get(key) ?? [], host]);
	return [...lines];
}

/** Where a note's last line is in the diff, or null when it is not there. */
export function notedPlace(sections: readonly ShownSection[], note: ReviewNote): PlanPlace | null {
	const [under] = underLines(sections, [note], null);
	if (under === undefined) return null;
	const [section, hunk, index] = under.key.split("-").map(Number) as [number, number, number];
	return { section, hunk, index };
}
