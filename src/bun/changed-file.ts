import { realpath } from "node:fs/promises";
import { join } from "node:path";
import type { ChangedFileTextResult, FileDiffRequest } from "../shared/file-changes";
import { unchangedReadable } from "../shared/file-changes";
import { messageOf } from "../shared/error-message";
import type { FileChanges } from "./file-changes";
import type { FindRepository } from "./listed-worktree";
import { locate, readPlainFile } from "./worktree-files";

const NOT_READ = "The file was not read.";

export interface ChangedFileDependencies {
	/** The repository in the app's list, read again (see ./listed-worktree.ts). */
	findRepository: FindRepository;
	/** The status of the file, read again now (`listedFile` in ./file-changes.ts, which builds this). */
	fileChanges: Pick<FileChanges, "listedFile">;
}

/** The text of a changed file, for the unchanged lines of its diff. */
export interface ChangedFile {
	read(request: FileDiffRequest): Promise<ChangedFileTextResult>;
}

const unavailable = (message: string): ChangedFileTextResult => ({ outcome: "unavailable", message: `${message} ${NOT_READ}` });

/**
 * The text of one file of the changes list, which is all a paired phone can
 * read of a worktree's files (see `readChangedFile` in src/shared/engine.ts).
 *
 * - What is asked is only a name. Git's status is read again now, for that
 *   path, and the file is answered only when it is listed in the comparison
 *   and area asked and the window would fill in its unchanged lines
 *   (`unchangedReadable`): not an unchanged, untracked, deleted, conflicted,
 *   or type-changed file, and a staged file only without unstaged edits. With
 *   the base unusable, no file of the base area is listed, so none is read.
 * - The path goes through `locate`, then must be the file itself: its real
 *   path is the worktree's real root and the path asked, so no link, even
 *   one to another file of the worktree, gives text, and a link that appears
 *   after the check is not opened (`readPlainFile`). The path is looked at
 *   again after the read.
 * - A binary or too large file (`fileContentOf`) is not answered.
 * - Writes nothing: Git runs as in ./file-changes.ts.
 */
export function createChangedFile(dependencies: ChangedFileDependencies): ChangedFile {
	const { findRepository, fileChanges } = dependencies;
	return {
		async read(request) {
			const found = await fileChanges.listedFile(request);
			if (found.outcome !== "read") return found;
			const { file } = found;
			if (file === null) return unavailable(`${request.file.path} is not changed now in that comparison.`);
			if (!unchangedReadable(file, found.listed)) return unavailable(`The file on disk is not the new side of the diff of ${file.path}.`);

			const { repository, worktree } = request;
			const { path } = file;
			const located = await locate(findRepository, { repository, worktree, path }, NOT_READ);
			if (!located.ok) {
				const { refusal } = located;
				if (refusal.outcome === "not-listed" || refusal.outcome === "failed") return { outcome: refusal.outcome, message: refusal.message };
				return unavailable(refusal.message.replace(` ${NOT_READ}`, ""));
			}
			const expected = join(located.root, ...path.split("/"));
			if (located.real !== expected) return unavailable(`${path} is, or is inside, a link.`);

			const read = await readPlainFile(located.real, path, `${path} is not in this worktree. It may have been moved or deleted.`);
			if (read.outcome !== "read") return read.outcome === "failed" ? read : unavailable(read.message);
			const { content } = read;
			if (content.kind === "binary") return unavailable(`${path} is a binary file.`);
			if (content.kind !== "text") return unavailable(`${path} is too large to show in full.`);
			try {
				if ((await realpath(expected)) !== expected) return unavailable(`${path} changed while it was read.`);
			} catch (error) {
				return unavailable(`${path} could not be checked after the read: ${messageOf(error)}`);
			}
			return { outcome: "read", text: content.text };
		},
	};
}
