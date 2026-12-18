import type { OutsideFileRequest, WorktreeFileRequest } from "./worktree-files";

/*
 * The shown files (issue 923): the files of the file tabs in sight, whose
 * folders the main process watches so a change shows at once. See
 * src/bun/shown-files.ts and `checkOpenFiles` in
 * src/mainview/store/file-viewer.ts.
 */

/** A file a file tab shows: one of a worktree, or one outside every worktree, as a read names it. */
export type ShownFile = WorktreeFileRequest | OutsideFileRequest;

/** The files to watch now, and the window's number for this ask: news of an older ask is dropped. */
export interface ShownFileWatch {
	ask: number;
	files: ShownFile[];
}

/**
 * News of a shown file, for the ask that named it.
 *
 * - covered: its folder is watched, the file system reports every local
 *   change there, and nothing in its path is a link: a change is heard, so
 *   the timed check of it slows down.
 * - uncovered: it is not, or no longer: the timed check of it runs every 2
 *   seconds again.
 * - changed: something happened to it on disk.
 */
export interface ShownFileNews {
	ask: number;
	file: ShownFile;
	news: "covered" | "uncovered" | "changed";
}

/** How often a covered shown file is checked on disk anyway, in case a watch missed something, as a covered worktree is. */
export const COVERED_FILE_CHECK_MILLISECONDS = 30_000;

/** The most folders watched for shown files at once. The files of the rest are uncovered. */
export const MAX_SHOWN_FOLDERS = 32;

/** A key that names a shown file, the same for two tabs of one file. */
export function shownFileKey(file: ShownFile): string {
	return "worktree" in file ? JSON.stringify([file.repository, file.worktree, file.path]) : JSON.stringify([file.path]);
}
