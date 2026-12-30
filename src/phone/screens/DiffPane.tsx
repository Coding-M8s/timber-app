import { type CSSProperties, Fragment, memo, useEffect, useMemo, useRef } from "react";
import type { DiffHunk, DiffSection } from "../../shared/file-changes";
import { type FoldGap, READING_FILE, foldGaps, gapRowText, roomLeft } from "../diff-fold";
import { widestColumns } from "../diff-width";
import type { SpotKeeper } from "../places";
import { useSpot } from "../use-spot";
import { DIFF_PLACES, useHoldPlace } from "../use-hold-place";
import { useKeepPlace } from "../use-keep-place";
import { useDiffColors } from "../use-diff-colors";
import { useOpenedPieces } from "../use-opened-pieces";
import type { UnchangedLines } from "../use-unchanged-lines";
import { Hunk } from "./DiffLines";

export interface DiffPaneProps {
	path: string;
	sections: DiffSection[];
	/** Whether rows for the unchanged lines may show: the file on disk is the diff's new side and the list says so. */
	foldable: boolean;
	unchanged: UnchangedLines;
	/** Where the diff is scrolled to (issue 911). Absent means not kept. */
	spot?: SpotKeeper | undefined;
	/** A line of the new file to show when the diff is first drawn, as a review's finding names one. */
	line?: number | null | undefined;
}

/** The diff as lines in the pane, with a row for each stretch of unchanged lines, plain at first and then in color. */
export function DiffPane({ path, sections, foldable, unchanged, spot, line }: DiffPaneProps) {
	const pane = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (line != null) pane.current?.querySelector(`[data-new-line="${line}"]`)?.scrollIntoView({ block: "center" });
	}, []);
	useSpot(pane, spot ?? null, true, DIFF_PLACES);
	// The diff is read again as the file is edited: the line at the top stays there, held by its old line number.
	useHoldPlace(pane, DIFF_PLACES);
	useKeepPlace(pane);
	const folded = foldable && sections.length === 1 ? sections[0]! : null;
	const { lines, opened } = unchanged;
	const gaps = useMemo(() => folded === null ? [] : foldGaps(folded, lines === null ? null : lines.length), [folded, lines]);
	const pieces = useOpenedPieces(gaps, lines, opened);
	const { Text, colors } = useDiffColors(path, sections, pieces.list);
	const columns = useMemo(() => widestColumns([...sections.flatMap(section => section.hunks), ...pieces.list]), [sections, pieces.list]);
	return (
		<div ref={pane} className="diff-pane" data-diff="text">
			<div className="diff-inner">
				{/* The widest line's width, so the pane scrolls the same whichever blocks are drawn. */}
				<div className="diff-width" aria-hidden="true" style={{ "--columns": columns } as CSSProperties} />
				{sections.map((section, index) => (
					<div key={index} className="diff-section">
						{section.header.map((line, each) => <div key={each} className="diff-hunk">{line}</div>)}
						{folded === section
							? <FoldedHunks section={section} gaps={gaps} pieces={pieces.byGap} unchanged={unchanged} colors={colors} Text={Text} />
							: section.hunks.map((hunk, each) => <Hunk key={each} section={index} hunk={hunk} colors={colors.get(hunk)} Text={Text} />)}
					</div>
				))}
			</div>
		</div>
	);
}

type Coloring = Pick<ReturnType<typeof useDiffColors>, "colors" | "Text">;

/** Each hunk with the gap before it, and the rest of the file after the last. */
function FoldedHunks({ section, gaps, pieces, unchanged, colors, Text }: { section: DiffSection; gaps: readonly (FoldGap | null)[]; pieces: ReadonlyMap<number, DiffHunk[]>; unchanged: UnchangedLines } & Coloring) {
	const { opened, reading, open } = unchanged;
	const room = roomLeft(section, opened);
	const gap = (id: number) => <Gap gap={gaps[id] ?? null} pieces={pieces.get(id)} opened={opened[id] ?? 0} room={room} reading={reading} onOpen={open} colors={colors} Text={Text} />;
	return (
		<>
			{section.hunks.map((hunk, index) => (
				<Fragment key={index}>
					{gap(index)}
					<Hunk section={0} hunk={hunk} colors={colors.get(hunk)} Text={Text} />
				</Fragment>
			))}
			{gap(section.hunks.length)}
		</>
	);
}

/** What is open of one gap, a piece at a time, then its row if lines are left. Opening adds a piece and leaves the others as drawn. */
const Gap = memo(function Gap({ gap, pieces, opened, room, reading, onOpen, colors, Text }: { gap: FoldGap | null; pieces: readonly DiffHunk[] | undefined; opened: number; room: number; reading: number | null; onOpen: (gap: FoldGap) => void } & Coloring) {
	if (gap === null) return null;
	const row = gapRowText(gap, opened, room);
	return (
		<>
			{pieces?.map((piece, index) => <Hunk key={index} section={0} hunk={piece} colors={colors.get(piece)} Text={Text} />)}
			{row !== null && (
				<button type="button" className="diff-gap" data-gap={gap.id} disabled={row.disabled || reading !== null} onClick={() => onOpen(gap)}>
					<span className="diff-gap-label">{reading === gap.id ? READING_FILE : row.text}</span>
				</button>
			)}
		</>
	);
});
