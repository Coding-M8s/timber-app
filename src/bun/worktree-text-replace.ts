import { join } from "node:path";
import { messageOf } from "../shared/error-message";
import { CHANGED_SINCE, NOT_REPLACED, type ReplaceFile, type Replacement, type SkippedFile, type WorktreeTextReplaceRequest, type WorktreeTextReplaceResult, replaceRequestProblem, replacedText } from "../shared/worktree-text-replace";
import type { WorktreeFileWriteResult } from "../shared/worktree-files";
import type { Change, WorktreeFiles } from "./worktree-files";
import { versionOf } from "./worktree-text-search";

/** The Search view's replace in the main process. */
export interface WorktreeTextReplace {
	replace(request: WorktreeTextReplaceRequest): Promise<WorktreeTextReplaceResult>;
}

/** The answer of a `change` that leaves the file alone, saying why. */
const leftAlone = (reason: string): WorktreeFileWriteResult => ({ outcome: "failed", message: reason });

/** One file's new text: only when it is the file the search read, not a link, and each listed match is where it was. */
function changeOf(replacement: Replacement, { path, version, matches }: ReplaceFile, replaced: { count: number }): Change {
	return (now, { real, root }) => {
		if (real !== join(root, ...path.split("/"))) return leftAlone("a link, or inside one");
		if (now.kind !== "text" || versionOf(now.text) !== version) return leftAlone(CHANGED_SINCE);
		const next = replacedText(now.text, replacement, matches);
		if (next === null) return leftAlone(CHANGED_SINCE);
		replaced.count = next.count;
		return { text: next.text };
	};
}

/**
 * Replaces listed matches in files of a worktree, one file at a time, each
 * saved as a file tab's save is (see ./worktree-files.ts): in place, keeping
 * a byte order mark and line endings, in turn with other saves of the file,
 * and only inside a worktree Timber lists. A file that holds anything other
 * than what the search read is left alone and named. Git is not run, so
 * refs and the index stay as they are.
 */
export function createWorktreeTextReplace({ files }: { files: Pick<WorktreeFiles, "batch"> }): WorktreeTextReplace {
	return {
		async replace(request) {
			const problem = replaceRequestProblem(request);
			if (problem !== null) return { outcome: "failed", message: `${problem} ${NOT_REPLACED}` };
			const { repository, worktree } = request;
			const edit = files.batch();
			const written: { path: string; count: number }[] = [];
			const skipped: SkippedFile[] = [];
			for (const file of request.files) {
				const { path } = file;
				const replaced = { count: 0 };
				const saved = await edit({ repository, worktree, path }, changeOf(request, file, replaced))
					.catch((error: unknown): WorktreeFileWriteResult => ({ outcome: "failed", message: messageOf(error) }));
				if (saved.outcome === "saved") written.push({ path, count: replaced.count });
				// The worktree is no longer listed: nothing was written yet for the first file, and the rest would fail alike.
				else if (saved.outcome === "not-listed" && written.length === 0) return { outcome: "not-listed", message: saved.message };
				else skipped.push({ path, reason: "message" in saved ? saved.message : CHANGED_SINCE });
			}
			return { outcome: "replaced", files: written, skipped };
		},
	};
}
