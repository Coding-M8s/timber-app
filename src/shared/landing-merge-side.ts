// One side of a merged file as Review shows it (issue 1538), from a patch against the base. Pure.
import { MAX_DIFF_BYTES, readDiffOutput, type FileDiff } from "./file-changes";
import type { LandingMergeSide } from "./landing";

/** A text longer than this is not sent to be shown around the changes. */
const LARGEST_TEXT_BYTES = 1024 * 1024;

/** The lines a patch adds and removes: those of its hunks, so that the file names above them are not counted. */
function counts(patch: string): { added: number; removed: number } {
	let added = 0;
	let removed = 0;
	let inHunk = false;
	for (const line of patch.split("\n")) {
		if (line.startsWith("@@")) inHunk = true;
		else if (line.startsWith("diff ")) inHunk = false;
		else if (inHunk && line.startsWith("+")) added += 1;
		else if (inHunk && line.startsWith("-")) removed += 1;
	}
	return { added, removed };
}

/** Git's header lines name the blobs or the temporary files compared, which tells a person nothing. */
const withoutHeaders = (diff: FileDiff): FileDiff => (diff.kind === "text" ? { ...diff, sections: diff.sections.map(section => ({ ...section, header: [] })) } : diff);

/** `patch` is what `git diff` printed from the base to this side, and `text` this side's whole text, null without a file. */
export function landingMergeSide(patch: string, text: string | null): LandingMergeSide {
	const shown = text !== null && new TextEncoder().encode(text).length <= LARGEST_TEXT_BYTES ? text : null;
	return { diff: withoutHeaders(readDiffOutput(patch, patch.length > MAX_DIFF_BYTES)), ...counts(patch), text: shown };
}
