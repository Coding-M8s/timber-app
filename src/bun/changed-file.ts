import type { ChangedFileTextResult, FileDiffRequest } from "../shared/file-changes";
import { unchangedReadable } from "../shared/file-changes";
import type { FileChanges } from "./file-changes";
import type { FindRepository } from "./listed-worktree";
import { readItself } from "./worktree-files";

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
 * - Only the file itself is read, never through a link (`readItself`).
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
			const read = await readItself(findRepository, { repository, worktree, path });
			if (read.outcome === "not-listed" || read.outcome === "failed") return { outcome: read.outcome, message: read.message };
			if (read.outcome !== "read") return unavailable(read.message.replace(` ${NOT_READ}`, ""));
			const { content } = read;
			if (content.kind === "binary") return unavailable(`${path} is a binary file.`);
			if (content.kind !== "text") return unavailable(`${path} is too large to show in full.`);
			return { outcome: "read", text: content.text };
		},
	};
}
