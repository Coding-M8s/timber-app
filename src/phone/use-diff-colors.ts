import { useEffect, useState } from "react";
import type { DiffHunk, DiffSection } from "../shared/file-changes";
import { type HunkColors, blockCount, colorInTasks } from "./diff-coloring";
import type { HunkColorer } from "./diff-color-chunk";

/** What the lazy module gives the rows: the desktop's line text, which draws the colors. */
export type ColorText = typeof import("./diff-color-chunk").DiffText;

/** The colors of every hunk or opened piece that has them, by its own object, which a diff read again with nothing changed keeps. */
export type DiffColors = ReadonlyMap<DiffHunk, HunkColors>;

const NONE: DiffColors = new Map();

export interface DiffColoring {
	/** The component that draws a colored line, once the chunk has loaded. Null while plain, and for good if it did not load. */
	Text: ColorText | null;
	colors: DiffColors;
}

/** The colors of `hunks`, in tasks, put into `setColors` for the diff `sections` they belong to. */
function colorPieces(color: HunkColorer, hunks: readonly DiffHunk[], of: readonly DiffSection[], setColors: (change: (before: ColorsOf) => ColorsOf) => void, alive: () => boolean): Promise<void> {
	return colorInTasks({
		hunks,
		color,
		alive,
		put: (index, hunkColors) => setColors(before => ({ of, map: new Map(before.of === of ? before.map : NONE).set(hunks[index]!, hunkColors) })),
	});
}

interface ColorsOf {
	of: readonly DiffSection[];
	map: DiffColors;
}

/**
 * The syntax colors of a diff, which come after the plain text (issue 816). The editor's packages are loaded by
 * `import()` when a diff shows, so they stay out of the page's first bundle; a chunk that fails to load leaves the
 * diff plain. Then one hunk at a time is colored in tasks of its own, and its colors reach the rows a block at a
 * time (see `colorInTasks`). The unchanged lines the person opens, `opened`, are pieces of their own, colored with
 * the same colorer as they come, without coloring the hunks again. It stops when the screen goes or the diff is another.
 */
export function useDiffColors(path: string, sections: readonly DiffSection[], opened: readonly DiffHunk[]): DiffColoring {
	const [chunk, setChunk] = useState<typeof import("./diff-color-chunk") | null>(null);
	const [colorer, setColorer] = useState<{ of: readonly DiffSection[]; color: HunkColorer } | null>(null);
	const [colors, setColors] = useState<ColorsOf>({ of: sections, map: NONE });
	useEffect(() => {
		let live = true;
		import("./diff-color-chunk").then(loaded => {
			if (live) setChunk(loaded);
		}, () => {});
		return () => {
			live = false;
		};
	}, []);
	useEffect(() => {
		if (chunk === null || sections.length === 0) return;
		let live = true;
		chunk.prepareColors(path, sections).then(color => {
			if (color === null || !live) return;
			setColorer({ of: sections, color });
			return colorPieces(color, sections.flatMap(section => section.hunks), sections, setColors, () => live);
		}, () => {});
		return () => {
			live = false;
		};
	}, [chunk, path, sections]);
	const ready = colorer !== null && colorer.of === sections ? colorer.color : null;
	useEffect(() => {
		if (ready === null || opened.length === 0) return;
		let live = true;
		// A piece already colored, all its blocks, is left as it is.
		const todo = opened.filter(piece => (colors.of === sections ? colors.map.get(piece)?.blocks.length ?? 0 : 0) < blockCount(piece.lines.length));
		if (todo.length > 0) void colorPieces(ready, todo, sections, setColors, () => live);
		return () => {
			live = false;
		};
		// `colors` is read for what is done, not a reason to start again.
	}, [ready, opened, sections]);
	return { Text: chunk === null ? null : chunk.DiffText, colors: colors.of === sections ? colors.map : NONE };
}
