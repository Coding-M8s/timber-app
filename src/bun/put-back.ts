import type { Stats } from "node:fs";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { messageOf } from "../shared/error-message";
import { NOT_DISCARDED } from "../shared/change-writes";
import type { PutBack } from "../shared/discard-files";

/**
 * What stands where a discard puts a file back (issue 458). `git restore` clears the way for a file it writes: a folder
 * now at its path goes with everything in it, ignored files and a nested repository included, and so does a file or a
 * link that took the place of its path or of one of its folders. The list does not name those as lost, so such a
 * discard is refused.
 */

type Standing = "folder" | "link" | "file" | null;

/** What is at a path itself, a link not followed, or null for nothing. */
async function standing(path: string): Promise<Standing> {
	const stats: Stats | null = await lstat(path).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return null;
		throw error;
	});
	if (stats === null) return null;
	return stats.isDirectory() ? "folder" : stats.isSymbolicLink() ? "link" : "file";
}

/** The first thing on the way to `path` that is no folder, or what is at `path`: from the worktree down, so nothing is looked at through a link. */
export async function firstOnTheWay(worktree: string, path: string): Promise<{ at: string; what: Standing }> {
	const parts = path.split("/");
	for (let depth = 1; depth < parts.length; depth += 1) {
		const at = parts.slice(0, depth).join("/");
		const what = await standing(join(worktree, at));
		if (what !== "folder") return { at, what };
	}
	return { at: path, what: await standing(join(worktree, path)) };
}

/** What a write that puts files back names, and what its refusal ends with. */
export interface PutBackRules {
	consequence: string;
	/** Whether a file or link at a named path is kept first, as a stash keeps it, so it may go. A folder never may. */
	kept: boolean;
}

const DISCARDING: PutBackRules = { consequence: NOT_DISCARDED, kept: false };

/** Whether what stands there is named: the file itself with another type, or a file that this write names too. */
const isNamed = (file: PutBack, at: string, what: Standing, named: ReadonlySet<string>, kept: boolean): boolean =>
	at === file.path ? (file.named || kept) && what !== "folder" : what === "file" && named.has(at);

/** Why these files cannot be put back, or null when nothing unnamed stands where any of them goes. `named` are the paths the command names. */
export async function putBackProblem(worktree: string, files: readonly PutBack[], named: ReadonlySet<string>, { consequence, kept }: PutBackRules = DISCARDING): Promise<string | null> {
	try {
		for (const file of files) {
			const { at, what } = await firstOnTheWay(worktree, file.path);
			if (what !== null && !isNamed(file, at, what, named, kept)) return `A ${what} now stands at ${at}, and putting ${file.path} back would remove it. Move or remove it first. ${consequence}`;
		}
		return null;
	} catch (error) {
		return `Could not look at what stands where a file goes back: ${messageOf(error)}. ${consequence}`;
	}
}
