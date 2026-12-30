import type { DiffLine, FileDiff, FileDiffResult } from "../shared/file-changes";

/**
 * Whether a diff read again is the one already on screen, so the screen keeps its object (issue 816): what is kept
 * on it, the text read for its unchanged lines, which of them are open, and its syntax colors, belongs to that object,
 * and a read that changed nothing, as after every reconnect, must not draw it all again. Pure.
 */

const sameLine = (one: DiffLine, other: DiffLine) => one.kind === other.kind && one.text === other.text && one.oldLine === other.oldLine && one.newLine === other.newLine;

export function sameDiff(one: FileDiff, other: FileDiff): boolean {
	if (one.kind !== other.kind) return false;
	if (one.kind === "too-large") return one.lines === (other as typeof one).lines;
	if (one.kind !== "text") return true;
	const sections = (other as typeof one).sections;
	return one.sections.length === sections.length && one.sections.every((section, at) => {
		const same = sections[at]!;
		return section.header.length === same.header.length && section.header.every((line, each) => line === same.header[each])
			&& section.hunks.length === same.hunks.length && section.hunks.every((hunk, each) => {
				const again = same.hunks[each]!;
				return hunk.header === again.header && hunk.lines.length === again.lines.length && hunk.lines.every((line, index) => sameLine(line, again.lines[index]!));
			});
	});
}

/**
 * The answer to keep: `previous` when `next` says the same of the same file, else `next`. A file's version is no part of
 * it, since a touched file with the same diff is the same diff, except for a binary file: its diff says nothing of what
 * it holds, and a picture written over is read again with its new version (issue 1528).
 */
export function steadyResult(previous: FileDiffResult | null, next: FileDiffResult | null): FileDiffResult | null {
	if (previous === null || next === null || previous.outcome !== "read" || next.outcome !== "read") return next;
	const [one, other] = [previous.file, next.file];
	const sameFile = one === null || other === null
		? one === other
		: one.area === other.area && one.kind === other.kind && one.path === other.path && one.previousPath === other.previousPath && one.added === other.added && one.removed === other.removed;
	const rewritten = next.diff.kind === "binary" && one?.version !== other?.version;
	return sameFile && !rewritten && sameDiff(previous.diff, next.diff) ? previous : next;
}
