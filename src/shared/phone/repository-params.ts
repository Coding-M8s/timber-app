import { MAX_PATH_LENGTH } from "./action-params";
import { isRecord, text } from "./changes-params";

/**
 * Reads what a phone sent to browse folders, and to add and remove a
 * repository (issue 914). Each reader answers a fresh value of exactly the
 * shape it knows. A path is checked by its words here (no NUL or line break,
 * no `..` segment); the main process checks it again against the disk, links
 * included (src/bun/host-folders.ts). Pure; a bad shape throws an Error, which
 * the bridge answers as an error without calling the handler.
 */

/** A non-empty path of at most `MAX_PATH_LENGTH` code units without a NUL, a line break, or a `..` segment. */
function hostPath(value: string, what: string): string {
	if (value === "") throw new Error(`The request needs ${what} as text that is not empty.`);
	if (value.length > MAX_PATH_LENGTH) throw new Error(`The request needs ${what} of at most ${MAX_PATH_LENGTH} characters.`);
	if (/[\0\r\n]/.test(value)) throw new Error(`The request needs ${what} without a line break or a null character.`);
	if (value.split(/[\\/]/).includes("..")) throw new Error(`The request needs ${what} without "..".`);
	return value;
}

function exactly(params: unknown, keys: readonly string[], what: string): Record<string, unknown> {
	if (!isRecord(params) || Object.keys(params).length !== keys.length || !keys.every(key => Object.hasOwn(params, key))) throw new Error(`The request for ${what} needs ${keys.join(", ")} and nothing else.`);
	return params;
}

/** The folder to list: a path, or null for the home folder. Throws when it is not exactly that. */
export function readHostFoldersParams(params: unknown): { path: string | null } {
	const record = exactly(params, ["path"], "the folders");
	return { path: record.path === null ? null : hostPath(text(record, "path"), "path") };
}

/** The folder to add. Throws when it is not exactly that. */
export function readAddFolderParams(params: unknown): { folder: string } {
	return { folder: hostPath(text(exactly(params, ["folder"], "adding a repository"), "folder"), "folder") };
}

/** The path of the repository to remove, which is the request itself. Throws when it is not a path. */
export function readRemovePathParams(params: unknown): string {
	if (typeof params !== "string") throw new Error("The request needs the path of a repository as text.");
	return hostPath(params, "the path");
}
