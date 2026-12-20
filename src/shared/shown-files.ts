import type { OutsideFileRequest, WorktreeFileRequest } from "./worktree-files";

/*
 * The shown files (issue 923): the files of the file tabs in sight, whose
 * folders the main process watches and checks on disk so a change shows at
 * once. See src/bun/shown-files.ts and src/mainview/store/file-viewer.ts.
 */

/** A file a file tab shows: one of a worktree, or one outside every worktree, as a read names it. */
export type ShownFile = WorktreeFileRequest | OutsideFileRequest;

/** The files to watch now, and the window's number for this ask: news of an older ask is dropped. */
export interface ShownFileWatch {
	ask: number;
	files: ShownFile[];
}

/**
 * News that a shown file changed on disk, for the ask that named it. The main
 * process owns watching, coverage, and the timed check (issue 1041), so the
 * window only hears that the file changed.
 */
export interface ShownFileNews {
	ask: number;
	file: ShownFile;
}

/** The most folders watched for shown files at once. The files of the rest are unwatched and checked on disk. */
export const MAX_SHOWN_FOLDERS = 32;

/** A key that names a shown file, the same for two tabs of one file. */
export function shownFileKey(file: ShownFile): string {
	return "worktree" in file ? JSON.stringify([file.repository, file.worktree, file.path]) : JSON.stringify([file.path]);
}
