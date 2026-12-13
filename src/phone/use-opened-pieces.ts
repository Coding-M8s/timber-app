import { useMemo, useRef } from "react";
import type { DiffHunk } from "../shared/file-changes";
import { type FoldGap, gapSlice, openedRanges } from "./diff-fold";

/**
 * The unchanged lines open now, as pieces that keep their object for as long as the text read does: a piece is made
 * once, so its colors and its drawing belong to it, and opening more adds a piece and leaves the others as they are.
 * `byGap` has each gap's pieces, in order; `list` is all of them, the same array until a piece is added.
 */
export function useOpenedPieces(gaps: readonly (FoldGap | null)[], lines: readonly string[] | null, opened: Readonly<Record<number, number>>): { list: DiffHunk[]; byGap: Map<number, DiffHunk[]> } {
	const made = useRef<{ lines: readonly string[] | null; pieces: Map<string, DiffHunk> }>({ lines: null, pieces: new Map() });
	if (made.current.lines !== lines) made.current = { lines, pieces: new Map() };
	const byGap = new Map<number, DiffHunk[]>();
	const keys: string[] = [];
	if (lines !== null) {
		for (const gap of gaps) {
			if (gap === null) continue;
			const pieces = openedRanges(opened[gap.id] ?? 0).map(({ from, to }) => {
				const key = `${gap.id}:${from}:${to}`;
				let piece = made.current.pieces.get(key);
				if (piece === undefined) made.current.pieces.set(key, piece = { header: "", lines: gapSlice(gap, lines, from, to) });
				keys.push(key);
				return piece;
			});
			if (pieces.length > 0) byGap.set(gap.id, pieces);
		}
	}
	const signature = keys.join(" ");
	// The same list while the pieces are the same ones.
	return useMemo(() => ({ list: [...byGap.values()].flat(), byGap }), [signature, lines]);
}
