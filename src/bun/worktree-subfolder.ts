import { realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { isSubfolder } from "../shared/saved-sessions";

/**
 * The subfolder of a worktree an agent typed into a Terminal chip ran in
 * (issue 953), so it comes back there: Claude Code and others keep a
 * conversation by the folder it began in. Read from the program's working
 * folder while it runs, and checked again on disk before it starts there.
 */

/** The real path of a folder, or the folder itself when it cannot be read. */
function real(folder: string): string {
	try {
		return realpathSync(folder);
	} catch {
		return folder;
	}
}

/** Where `folder` is inside `worktree`, as a relative path with `/` between its parts, "" for the worktree itself, or null when it is outside. Both are followed through links. */
export function subfolderOf(worktree: string, folder: string): string | null {
	const path = relative(real(worktree), real(folder));
	if (path === "") return "";
	if (isAbsolute(path) || path === ".." || path.startsWith(`..${sep}`)) return null;
	const parts = path.split(sep).join("/");
	return isSubfolder(parts) ? parts : null;
}

/** The full path of a saved subfolder of the worktree, when it is still a folder inside it, links followed; else null. */
export function subfolderIn(worktree: string, subfolder: string): string | null {
	if (!isSubfolder(subfolder)) return null;
	const path = join(worktree, ...subfolder.split("/"));
	try {
		if (!statSync(path).isDirectory()) return null;
	} catch {
		return null;
	}
	return subfolderOf(worktree, path) === null ? null : path;
}
