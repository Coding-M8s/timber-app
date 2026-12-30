/**
 * One side of a changed picture, for its diff (issue 1528): as Git holds it,
 * or as it is on disk. Read-only. Which file, and which side is where, is
 * decided by ./file-changes.ts and ./commit-history.ts from what Git lists,
 * never from a revision the interface sent.
 */

import { type DiffImageResult, diffImageOf } from "../shared/diff-images";
import { messageOf } from "../shared/error-message";
import { MAX_IMAGE_BYTES } from "../shared/image-files";
import { MAX_FILE_BYTES, type WorktreeFileRequest, imageContentOf } from "../shared/worktree-files";
import type { FindRepository, LaunchFinders } from "./listed-worktree";
import { type ReadGitOptions, type ReadGitRun, readGit } from "./read-git";
import { readItself } from "./worktree-files";

/** The size of an object is far shorter than this. */
const SIZE_BYTES = 64;

type BlobOptions = Pick<ReadGitOptions, "git" | "cwd" | "timeoutMs">;

function failureOf(run: ReadGitRun): string | null {
	if (!run.started) return `Could not start Git: ${messageOf(run.error)}`;
	if (run.timedOut) return "Git took too long.";
	// Git stopped at the byte limit answered what was asked for.
	if (run.truncated || run.exitCode === 0) return null;
	return run.stderr.trim() || "Git failed.";
}

/** A picture Git holds. `object` is `<revision>:<path>`, made from what Git listed, and `path` names it for the person. */
export async function readBlobImage(object: string, path: string, options: BlobOptions): Promise<DiffImageResult> {
	const run = (args: string[], limitBytes: number, binary: boolean) => readGit(args, { ...options, limitBytes, binary, stderrBytes: 2000 });
	const failed = (message: string): DiffImageResult => ({ outcome: "failed", message: `Git could not read ${path}: ${message}` });
	const sized = await run(["cat-file", "-s", object], SIZE_BYTES, false);
	const unsized = failureOf(sized);
	if (unsized !== null || !sized.started) return failed(unsized ?? "Git failed.");
	const size = Number(sized.stdout.trim());
	// A picture over the limit is not read past its opening bytes, which say what it is.
	const read = await run(["cat-file", "blob", object], size > MAX_IMAGE_BYTES ? MAX_FILE_BYTES : MAX_IMAGE_BYTES, true);
	const unread = failureOf(read);
	if (unread !== null || !read.started) return failed(unread ?? "Git failed.");
	const bytes = read.bytes ?? new Uint8Array(0);
	return diffImageOf({ outcome: "read", path, content: imageContentOf(bytes, Math.max(size, bytes.length)) });
}

/** The picture on disk, only the file itself, never through a link. */
export async function readDiskImage(findRepository: FindRepository | LaunchFinders, request: WorktreeFileRequest): Promise<DiffImageResult> {
	return diffImageOf(await readItself(findRepository, request, true));
}
