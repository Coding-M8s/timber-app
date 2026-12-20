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
 * - watched: its folder's watch runs, but may miss a change to it: the file
 *   system is not known to report every local change, or the file is reached
 *   through a link or has another name. Asking again would answer the same, so
 *   a change the timed check finds does not ask again (issue 1016); a folder
 *   above it renamed away and made again, which no event tells of, is
 *   watched again only at the next ask the shown files make.
 * - unwatched: no watch runs for it: its folder is missing, past
 *   `MAX_SHOWN_FOLDERS`, or could not be watched, or its watch was lost. A
 *   change the timed check finds asks again, since its folder may be back.
 * - changed: something happened to it on disk.
 *
 * A file watched or unwatched is uncovered: the timed check of it runs every
 * 2 seconds.
 */
export interface ShownFileNews {
	ask: number;
	file: ShownFile;
	news: ShownFileCover | "changed";
}

/** How well a watch covers a shown file, as `ShownFileNews` says. */
export type ShownFileCover = "covered" | "watched" | "unwatched";

/** How often a covered shown file is checked on disk anyway, in case a watch missed something, as a covered worktree is. */
export const COVERED_FILE_CHECK_MILLISECONDS = 30_000;

/** The most folders watched for shown files at once. The files of the rest are unwatched. */
export const MAX_SHOWN_FOLDERS = 32;

/** A key that names a shown file, the same for two tabs of one file. */
export function shownFileKey(file: ShownFile): string {
	return "worktree" in file ? JSON.stringify([file.repository, file.worktree, file.path]) : JSON.stringify([file.path]);
}
