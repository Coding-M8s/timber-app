import { StyleModule } from "style-mod";
import type { DiffLine, DiffSection } from "../shared/file-changes";
import { colorHunk, diffLanguage } from "../mainview/diff-highlight";
import { codeHighlightStyle } from "../mainview/editor-language";
import type { Span } from "./diff-coloring";

/**
 * The phone's syntax colors for a diff (issue 816): the desktop's own highlighter, `DiffText`, `diffLanguage`,
 * `colorHunk`, and `codeHighlightStyle`, which pull in CodeMirror's packages. This is the one module that imports
 * them, and the page loads it with `import()` only when a diff shows, so the page's first bundle does not hold them
 * (see `use-diff-colors.ts`). Nothing else in `src/phone` may import what this does.
 */
export { DiffText } from "../mainview/components/DiffText";

/** Works out the colors of some lines of a hunk, in the language already loaded. */
export type HunkColorer = (lines: readonly DiffLine[]) => readonly (readonly Span[])[];

/**
 * The colorer for a file's diff, once its language's parser has loaded, or null when the file stays plain: a kind
 * the editor does not color, or one over its limits. The editor's colors are classes, which the page puts on
 * itself, as the desktop's diff does.
 */
export async function prepareColors(path: string, sections: readonly DiffSection[]): Promise<HunkColorer | null> {
	const picked = diffLanguage(path, sections);
	if (picked.kind !== "colored") return null;
	const { language } = await picked.description.load();
	if (codeHighlightStyle.module !== null) StyleModule.mount(document, codeHighlightStyle.module);
	return lines => colorHunk(language, lines);
}
