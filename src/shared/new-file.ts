/**
 * Making a new, empty file in a worktree, from the Files panel's New file
 * box (issue 755). Pure: the name box checks the name with these functions
 * as it is typed, and the main process (src/bun/worktree-files.ts) and the
 * mock engine check it again before anything is made.
 */

import type { WorktreeFileRequest, WorktreeFileResult } from "./worktree-files";

/** Make one new, empty file in a worktree, with any folders missing on the way. */
export type WorktreeFileCreateRequest = WorktreeFileRequest;

export type WorktreeFileCreateResult =
	/** The empty file is there now, with any folders that were missing. */
	| { outcome: "created"; path: string }
	/** A file, folder, or link of that name is there already. Nothing was made. */
	| { outcome: "exists"; path: string; message: string }
	/** The name is not one a file may have here (`newFilePathProblem`). Nothing was made. */
	| { outcome: "invalid"; path: string; message: string }
	/** A folder on the way is a file, so nothing can go in it. Nothing was made. */
	| { outcome: "not-a-file"; path: string; message: string }
	| Extract<WorktreeFileResult, { outcome: "outside" | "not-listed" | "failed" }>;

/** What ends a refused New file. */
export const NOT_CREATED = "Nothing was made.";

/** Names Windows keeps for devices, with or without an extension. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const WINDOWS_CHARACTERS = /[<>:"|?*]/;
const CONTROL = /[\u0000-\u001f]/;

/** The path the box makes: its folder, relative to the worktree ("" for the top), and the typed name, without spaces around it. */
export function newFilePath(folder: string, typed: string): string {
	const name = typed.trim();
	return folder === "" ? name : `${folder}/${name}`;
}

/**
 * Why a path relative to the worktree may not be made as a new file, or null
 * when it may. Folders are split by `/`. Refused: an empty name or part,
 * an absolute path, a backslash, a `.` or `..` part, Git's own `.git`, and
 * any name Windows cannot use, so the file can be checked out there too.
 */
export function newFilePathProblem(path: string): string | null {
	if (path.trim() === "") return "Type a name for the new file.";
	if (CONTROL.test(path)) return "The name has a control character, which Windows does not allow in a name.";
	if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) return `${path} is not a path inside the worktree.`;
	if (path.includes("\\")) return `${path} has a backslash. Use / between folders.`;
	const parts = path.split("/");
	if (parts.some(part => part === "")) return `${path} has an empty part between slashes.`;
	if (parts.some(part => part === "." || part === "..")) return `${path} has a . or .. part, which is not a file name.`;
	if (parts.some(part => part.toLowerCase() === ".git")) return "Files inside .git are Git's own, so none is made there.";
	for (const part of parts) {
		const character = WINDOWS_CHARACTERS.exec(part)?.[0];
		if (character !== undefined) return `${path} has ${character}, which Windows does not allow in a name.`;
		const reserved = RESERVED.exec(part);
		if (reserved) return `${reserved[1]} is a name Windows keeps for itself.`;
		if (/[. ]$/.test(part)) return `${part} ends in a dot or a space, which Windows drops.`;
	}
	return null;
}
