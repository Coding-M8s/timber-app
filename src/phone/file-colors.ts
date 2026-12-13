import { StyleModule } from "style-mod";
import type { DiffLine } from "../shared/file-changes";
import { type LineSegment, colorHunk, lineSegments } from "../mainview/diff-highlight";
import { codeHighlightStyle, pickLanguage } from "../mainview/editor-language";

/**
 * The colors of a file shown on the File screen (issue 822), from the same
 * language, parser, and colors the editor and the Changes tab use. This module
 * holds CodeMirror's packages, so the page loads it only through `import()`,
 * when a file with text is opened: the first load of the page does not carry
 * them, and a file shows plain at once and colored when they have loaded.
 * The colors are classes of `codeHighlightStyle`, which take the theme's
 * `--terminal-*` variables, so Light and Dark both follow.
 */

/** A line longer than this is not colored, so one minified line cannot hold the page. The file stays plain. */
export const MAX_COLORED_LINE_LENGTH = 5000;

/** The pieces of each line that have a color, or null for a line that has none. */
export type FileColors = (LineSegment[] | null)[];

/** The file's lines as one hunk of context lines, the way the Changes tab hands a hunk to the editor's colors. */
export function asHunk(lines: readonly string[]): DiffLine[] {
	return lines.map(text => ({ kind: "context", text, oldLine: null, newLine: null }));
}

/** Whether a file of these lines is colored at all: no line is over `MAX_COLORED_LINE_LENGTH`. */
export const colorsLines = (lines: readonly string[]): boolean => lines.every(line => line.length <= MAX_COLORED_LINE_LENGTH);

let mounted = false;

/** Puts the colors' classes on the page once. */
function mountColors(): void {
	if (mounted || codeHighlightStyle.module === null) return;
	StyleModule.mount(document, codeHighlightStyle.module);
	mounted = true;
}

/**
 * The colors of a file's lines, or null when it stays plain: a kind of file
 * with no coloring, a file over the editor's limits, or a line too long. A
 * parser that cannot load rejects.
 */
export async function colorLines(path: string, lines: readonly string[]): Promise<FileColors | null> {
	if (!colorsLines(lines)) return null;
	const length = lines.reduce((total, line) => total + line.length + 1, 0);
	const picked = pickLanguage(path, { lines: lines.length, length });
	if (picked.kind !== "colored") return null;
	const { language } = await picked.description.load();
	const spans = colorHunk(language, asHunk(lines));
	return lines.map((text, index) => {
		const own = spans[index] ?? [];
		return own.length === 0 ? null : lineSegments(text, own, null);
	});
}

/** The colors of a file's lines as `colorLines` makes them, with their classes put on the page. A parser that cannot load rejects, and the caller keeps the plain text. */
export async function colorFile(path: string, lines: readonly string[]): Promise<FileColors | null> {
	const colors = await colorLines(path, lines);
	if (colors !== null) mountColors();
	return colors;
}
