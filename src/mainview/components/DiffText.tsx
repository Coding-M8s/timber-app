import type { LanguageDescription } from "@codemirror/language";
import { memo, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { StyleModule } from "style-mod";
import type { DiffLineKind, DiffSection } from "../../shared/file-changes";
import { type CodeSpan, type DiffColors, type LineSegment, colorDiff, diffLanguage, lineSegments } from "../diff-highlight";
import { type WordRange, changedWords } from "../diff-words";
import { codeHighlightStyle } from "../editor-language";
import { afterSelecting } from "../selection-hold";

/** What colors a diff: its code's spans, null while plain, and the changed words of each line. */
export interface DiffMarks {
	colors: DiffColors | null;
	words: (WordRange | null)[][][];
}

/**
 * The colors and changed words of a diff's sections. The language's parser
 * loads once; after that a diff read again is colored at once, so a refresh
 * does not flash plain text. Lines that showed plain are not colored while a
 * selection is being made or is made in a diff (issue 1377): coloring
 * replaces their text, which drops the selection.
 */
export function useDiffMarks(path: string, sections: readonly DiffSection[]): DiffMarks {
	const picked = useMemo(() => diffLanguage(path, sections), [path, sections]);
	const description = picked.kind === "colored" ? picked.description : null;
	// Asked once per language: its parser may arrive, from here or elsewhere, while the lines still show plain.
	const late = useMemo(() => description !== null && description.support === undefined, [description]);
	// The late language whose colors may go on now.
	const [released, setReleased] = useState<LanguageDescription | null>(null);
	const support = late && released !== description ? undefined : description?.support;
	// Keyed on the language, not on `picked`: a diff read again during a drag must not forget the button is held.
	useEffect(() => {
		if (description === null || !late) return;
		// Drawn at once (issue 1435): left to React's next task, a press could get in between and select text about to be replaced.
		return afterSelecting(description.load(), () => flushSync(() => setReleased(description)));
	}, [description, late]);
	useEffect(() => {
		// The editor's colors are classes; the diff can show before any editor put them on the page.
		if (codeHighlightStyle.module !== null) StyleModule.mount(document, codeHighlightStyle.module);
	}, []);
	const colors = useMemo(() => support === undefined ? null : colorDiff(support.language, sections), [support, sections]);
	const words = useMemo(() => sections.map(section => section.hunks.map(hunk => changedWords(hunk.lines))), [sections]);
	return { colors, words };
}

const NOT_FOUND: readonly { from: number; to: number }[] = [];

/** The classes of a piece of a line: its color, and a changed word. */
function segmentClass(segment: LineSegment): string | null {
	if (!segment.word) return segment.className;
	return segment.className === null ? "diff-word" : `diff-word ${segment.className}`;
}

function Segment({ segment }: { segment: LineSegment }) {
	const className = segmentClass(segment);
	return className === null ? <>{segment.text}</> : <span className={className}>{segment.text}</span>;
}

/** The pieces of a line, the pieces of each match of the search together in one mark. */
function grouped(segments: readonly LineSegment[]): (LineSegment | { found: number; pieces: LineSegment[] })[] {
	const groups: (LineSegment | { found: number; pieces: LineSegment[] })[] = [];
	for (const segment of segments) {
		const last = groups[groups.length - 1];
		if (segment.found === null) groups.push(segment);
		else if (last !== undefined && "pieces" in last && last.found === segment.found) last.pieces.push(segment);
		else groups.push({ found: segment.found, pieces: [segment] });
	}
	return groups;
}

/**
 * A diff line's text, colored as code, with its changed words and the
 * matches of the diff's search (`found`) marked. `current` is where the
 * match stepped to starts, when it is in this line, so stepping draws again
 * only the lines it leaves and reaches.
 */
export const DiffText = memo(function DiffText({ text, kind, spans, word, found = NOT_FOUND, current = null }: {
	text: string;
	kind: DiffLineKind;
	spans: readonly CodeSpan[] | undefined;
	word: WordRange | null;
	found?: readonly { from: number; to: number }[] | undefined;
	current?: number | null;
}) {
	const plain = kind === "note" || spans === undefined || spans.length === 0;
	if (found.length === 0 && plain && (kind === "note" || word === null)) return <span className="diff-text">{text}</span>;
	const segments = lineSegments(text, kind === "note" ? [] : spans ?? [], kind === "note" ? null : word, found);
	return (
		<span className="diff-text">
			{grouped(segments).map((group, index) => {
				if (!("pieces" in group)) return <Segment key={index} segment={group} />;
				const className = found[group.found]!.from === current ? "diff-match current" : "diff-match";
				return <mark key={index} className={className}>{group.pieces.map((piece, at) => <Segment key={at} segment={piece} />)}</mark>;
			})}
		</span>
	);
});

/** The lines Git prints before a file's hunks, such as a mode change, one per row. */
export function DiffSectionHeader({ lines }: { lines: readonly string[] }) {
	if (lines.length === 0) return null;
	return (
		<div className="diff-header">
			{lines.map((line, index) => <div key={index}>{line}</div>)}
		</div>
	);
}

/** The sign before a line: + added, - removed, nothing otherwise. */
export const markerOf = (line: { kind: DiffLineKind }) => line.kind === "added" ? "+" : line.kind === "removed" ? "-" : "";
