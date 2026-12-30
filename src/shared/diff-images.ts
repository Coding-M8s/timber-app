/**
 * The pictures of a changed image, shown in its diff before and after (issue
 * 1528). Pure: the main process and the mock engine decide with these what
 * may be answered for one side of a diff.
 */

import type { CommitFileDiffRequest } from "./commit-history";
import type { ChangeKind, FileDiffRequest } from "./file-changes";
import type { ImageType } from "./image-files";
import type { WorktreeFileResult } from "./worktree-files";

/** A side of a diff: the file as it was, or as it is now. */
export type DiffImageSide = "before" | "after";

/**
 * Ask for one side of a changed picture, naming the file and comparison as
 * its diff does, never a revision. `withUnstaged` is ignored: a staged
 * picture is always the one in the index. One side at a time, so an answer
 * to a phone holds at most one picture.
 */
export interface FileImageRequest extends FileDiffRequest {
	side: DiffImageSide;
}

/** As `FileImageRequest`, for a file of a commit, against its first parent. */
export interface CommitImageRequest extends CommitFileDiffRequest {
	side: DiffImageSide;
}

/** The pictures a diff shows: every image a file tab shows but SVG, which keeps its text diff. */
export type DiffImageType = Exclude<ImageType, "svg">;

export type DiffImageResult =
	/** The picture, with its bytes in base64, or null when it is too large to send. */
	| { outcome: "image"; type: DiffImageType; bytes: number; data: string | null }
	/** The file is there on that side, but its opening bytes are no picture. Its contents are not answered. */
	| { outcome: "not-image" }
	/** That side of the diff has no file, as before an added one. */
	| { outcome: "absent" }
	/** The repository is not in the app's list, Timber does not list the worktree, or its folder is gone. */
	| { outcome: "not-listed"; message: string }
	/** It could not be read, or the file is not on the list of changes. */
	| { outcome: "failed"; message: string };

/** Which sides a change has. None for a conflict, whose diff has no two sides to compare. */
export function diffImageSides(kind: ChangeKind): DiffImageSide[] {
	if (kind === "conflicted") return [];
	if (kind === "added" || kind === "untracked") return ["after"];
	return kind === "deleted" ? ["before"] : ["before", "after"];
}

/** A read of a file as a picture, narrowed to what a diff may be answered: only a picture's bytes are passed on. */
export function diffImageOf(read: WorktreeFileResult): DiffImageResult {
	if (read.outcome === "not-listed") return { outcome: "not-listed", message: read.message };
	if (read.outcome !== "read") return { outcome: "failed", message: read.message };
	const { content } = read;
	if (content.kind !== "image" || content.type === "svg") return { outcome: "not-image" };
	return { outcome: "image", type: content.type, bytes: content.bytes, data: content.data };
}
