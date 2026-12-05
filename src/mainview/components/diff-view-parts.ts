import { type DiffSide, splitRows } from "../../shared/diff-split";
import { type Comparison, type DiffHunk, type DiffLine, type FileChangeTarget, type FileDiffResult, sameFileChange } from "../../shared/file-changes";
import type { DiffLayout } from "../../shared/layout";
import { type ReviewNote, notableLine } from "../../shared/review";
import type { ShownSection } from "../diff-unchanged";
import type { ChangesView } from "../store/state";

/** The one line number button of a diff that is a tab stop: its section, hunk, line, and side in Split (null in Unified). */
export type TabStop = { section: number; hunk: number; line: number; side: DiffSide | null };

/** The first line of a hunk that can take a note, in the order the diff draws them: in Split, row by row, the left one first. */
export function hunkTabStop(lines: readonly DiffLine[], layout: DiffLayout): { line: number; side: DiffSide | null } | null {
	if (layout === "unified") {
		const line = lines.findIndex(notableLine);
		return line >= 0 ? { line, side: null } : null;
	}
	for (const row of splitRows(lines)) {
		const side = (["old", "new"] as const).find(side => row[side] !== null && notableLine(lines[row[side]]!));
		if (side !== undefined) return { line: row[side]!, side };
	}
	return null;
}

/** The first line number button in the order the diff draws them, or null when no line can take a note. */
export function firstTabStop(sections: readonly ShownSection[], layout: DiffLayout): TabStop | null {
	for (const [section, part] of sections.entries()) {
		for (const [hunk, { lines }] of part.hunks.entries()) {
			const stop = hunkTabStop(lines, layout);
			if (stop !== null) return { section, hunk, ...stop };
		}
	}
	return null;
}

/** A draft or a drag, when it is in this file and comparison, else null. */
export function forThisFile<T extends { key: string; comparison: Comparison }>(item: T | null, key: string, comparison: Comparison): T | null {
	return item !== null && item.key === key && item.comparison === comparison ? item : null;
}

/** The note whose reference was chosen in the Review section, when it is one of this worktree's. */
export function noteInView(noteAsked: { worktree: string; id: string } | null, reviews: Readonly<Record<string, readonly ReviewNote[]>>, worktree: string): ReviewNote | null {
	return noteAsked !== null && noteAsked.worktree === worktree
		? reviews[worktree]?.find(note => note.id === noteAsked.id) ?? null
		: null;
}

/**
 * Whether a reference chosen in the Review section comes into view now: it is
 * this worktree's, the diff was read, this reference has not come into view
 * yet, and its note, if it has one, is on the file selected.
 */
export function bringsNoteIntoView(inView: { worktree: string }, { worktree, diffRead, scrolled, note, selected }: {
	worktree: string;
	diffRead: boolean;
	/** The reference brought into view last. */
	scrolled: object | null;
	note: ReviewNote | null;
	selected: ChangesView["selected"];
}): boolean {
	if (inView.worktree !== worktree || !diffRead || scrolled === inView) return false;
	return note === null || (selected !== null && sameFileChange(selected, note.file));
}

/** That note, when it is on this file in this comparison, so its lines are marked for a moment. */
export function noteShownHere(note: ReviewNote | null, comparison: Comparison, file: FileChangeTarget): ReviewNote | null {
	return note !== null && note.comparison === comparison && sameFileChange(note.file, file) ? note : null;
}

/** The worktree's kept notes on this file in this comparison. */
export function fileNotesOf(notes: readonly ReviewNote[] | undefined, comparison: Comparison, file: FileChangeTarget): ReviewNote[] {
	return (notes ?? []).filter(note => note.comparison === comparison && sameFileChange(note.file, file));
}

/** The new line numbers notes are on, for the gaps of unchanged lines that hold one. */
export function notedNewLines(notes: readonly ReviewNote[]): number[] {
	return notes.flatMap(note => note.lines.map(line => line.newLine).filter((number): number is number => number !== null));
}

/** The hunks of a text diff that was read, which decide whether Split can show; none otherwise. */
export function layoutHunks(result: FileDiffResult | null): DiffHunk[] {
	return result?.outcome === "read" && result.diff.kind === "text" ? result.diff.sections.flatMap(part => part.hunks) : [];
}

/** Where the keyboard goes back once a note's form is gone: in Split, on its side, or either for a note started in Unified. */
export function closeTargets(layout: DiffLayout, side: DiffSide | null): readonly (DiffSide | null)[] {
	return layout === "unified" ? [null] : side === null ? ["new", "old"] as const : [side];
}

/** The base commit a diff against the base names in its notice, or null for any other comparison. */
export function baseCommit(view: Pick<ChangesView, "compared" | "base">): string | null {
	return view.compared === "base" && view.base?.usable ? view.base.commit : null;
}

/** New line numbers, from the first to the last, both included. */
export interface ShownRange {
	from: number;
	to: number;
}

/**
 * The lines a review finding's `path:line` was chosen for, when they are in
 * this worktree's file as compared with the base, which is what a review is
 * of. Null otherwise.
 */
export function lineShownHere(asked: { worktree: string; path: string; from: number; to: number } | null, worktree: string, comparison: Comparison, file: FileChangeTarget): ShownRange | null {
	return asked !== null && asked.worktree === worktree && comparison === "base" && file.path === asked.path ? { from: asked.from, to: asked.to } : null;
}

/** Whether a line of the new side is in the range. A removed line has no new number, so it never is. */
export function inShownRange(line: Pick<DiffLine, "newLine">, range: ShownRange | null): boolean {
	return range !== null && line.newLine !== null && line.newLine >= range.from && line.newLine <= range.to;
}
