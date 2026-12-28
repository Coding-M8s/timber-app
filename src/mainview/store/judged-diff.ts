import { type FileChange, type FileChangeTarget, type FileDiff, type FileDiffResult, sameFileChange, unchangedReadable, unstagedOver } from "../../shared/file-changes";
import type { WorktreeFileResult } from "../../shared/worktree-files";
import { fileLines, fillUnchanged, linesMatchDiff } from "../diff-unchanged";

/** A file's diff, the unchanged lines of its new side, and the diff its notes are judged against (see `readJudgedDiff` in ./changes-view.ts). */
export interface JudgedDiff {
	answer: FileDiffResult;
	unchanged: readonly string[] | null;
	judged: FileDiff | null;
}

/**
 * Whether to read the file from disk beside its diff, to fill in its
 * unchanged lines. `listed` is the file's comparison as listed, when the
 * window has it: without it, only a file whose diff compares with the disk
 * is read.
 */
export function mayReadUnchanged(file: FileChangeTarget, listed: readonly FileChange[] | null): boolean {
	const known = listed?.find(candidate => sameFileChange(candidate, file));
	return known ? unchangedReadable(known, listed!) : listed === null && (file.area === "unstaged" || file.area === "base");
}

/** Whether to ask for a staged file's diff with its unstaged edits: it has some as listed, or without a list, it may. */
export function mayHaveUnstaged(file: FileChangeTarget, listed: readonly FileChange[] | null): boolean {
	if (file.area !== "staged") return false;
	const known = listed?.find(candidate => sameFileChange(candidate, file));
	return listed === null || (known !== undefined && unstagedOver(known, listed) !== null);
}

/** What a diff and the file read beside it (null when not read) come to. */
export function judgeDiff(answer: FileDiffResult, read: WorktreeFileResult | null, mayRead: boolean, listed: readonly FileChange[] | null): JudgedDiff {
	if (answer.outcome !== "read") return { answer, unchanged: null, judged: null };
	// The kind as Git says it now: a file deleted since has nothing on disk to fill in.
	// With its unstaged edits, a staged file's diff has the disk as its new side too.
	const readable = mayRead && answer.file !== null && (answer.notStaged !== undefined || unchangedReadable(answer.file, listed ?? []));
	const lines = readable && read?.outcome === "read" && read.content.kind === "text" ? fileLines(read.content.text) : null;
	const unchanged = lines !== null && linesMatchDiff(answer.diff, lines) ? lines : null;
	// A text diff of a file that should have been read, and was not or changed between the two reads, says nothing of notes on its unchanged lines.
	const unsure = answer.diff.kind === "text" && readable && unchanged === null && !(read?.outcome === "read" && read.content.kind !== "text");
	return { answer, unchanged, judged: unsure ? null : fillUnchanged(answer.diff, unchanged) };
}
