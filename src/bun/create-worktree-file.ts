import { lstat, mkdir, open, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { messageOf } from "../shared/error-message";
import { NOT_CREATED, type WorktreeFileCreateRequest, type WorktreeFileCreateResult, newFilePathProblem } from "../shared/new-file";
import { type FindRepository, findListedWorktree } from "./listed-worktree";

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code;

/** Where the folders that are there already lead, or why nothing may go in them. */
type Walked = { ok: true; real: string; missing: number } | { ok: false; refusal: WorktreeFileCreateResult };

const stop = (refusal: WorktreeFileCreateResult): Walked => ({ ok: false, refusal });

/**
 * Follow the folders of `parts` that are there, from the worktree's real
 * folder `root`, links included. Each must be a folder whose real path is
 * inside the worktree and not in Git's own `.git`. Answers the real path of
 * the deepest one and the index of the first that is missing, or why nothing
 * may go there. Touches nothing.
 */
async function walkFolders(root: string, path: string, parts: readonly string[]): Promise<Walked> {
	let real = root;
	for (let index = 0; index < parts.length; index++) {
		const step = await folderStep(root, join(real, parts[index]!), path, parts.slice(0, index + 1).join("/"));
		if (step === "missing") return { ok: true, real, missing: index };
		if (typeof step !== "string") return stop(step);
		real = step;
	}
	return { ok: true, real, missing: parts.length };
}

/**
 * One folder on the way, at `full`: its real path when it is a folder
 * inside the worktree and not in `.git`, "missing" when nothing is there,
 * or why nothing may go in it. `shown` is its path as typed.
 */
async function folderStep(root: string, full: string, path: string, shown: string): Promise<string | "missing" | WorktreeFileCreateResult> {
	let found: string;
	try {
		found = await realpath(full);
	} catch (error) {
		if (codeOf(error) !== "ENOENT") return { outcome: "failed", message: `Could not look at ${shown}: ${messageOf(error)}` };
		// A link whose target is gone is there, but leads nowhere.
		const link = await lstat(full).then(() => true, () => false);
		return link ? { outcome: "exists", path, message: `${shown} is a link to something that is not there. ${NOT_CREATED}` } : "missing";
	}
	const between = relative(root, found);
	if (between.startsWith(`..${sep}`) || between === ".." || isAbsolute(between)) return { outcome: "outside", path, message: `${shown} leads outside this worktree, to ${found}. ${NOT_CREATED}` };
	if (between.split(sep).some(part => part.toLowerCase() === ".git")) return { outcome: "outside", path, message: `${shown} leads into .git, which is Git's own. ${NOT_CREATED}` };
	if (!(await stat(found)).isDirectory()) return { outcome: "not-a-file", path, message: `${shown} is a file, so nothing can go in it. ${NOT_CREATED}` };
	return found;
}

/** Whether anything, a link to nowhere included, is at `full`. */
const isThere = (full: string) => lstat(full).then(() => true, error => {
	if (codeOf(error) === "ENOENT") return false;
	throw error;
});

/**
 * Make one new, empty file in a worktree, with the folders missing on the
 * way (`createWorktreeFile` in src/shared/engine.ts).
 *
 * - The name must pass `newFilePathProblem`, and the worktree must be one
 *   Timber lists in a repository in the app's list.
 * - Every check is made before anything is written: each folder that is
 *   there must really be a folder inside the worktree, links followed, and
 *   not in `.git`, and nothing may be at the file's own path. A refusal
 *   leaves the disk as it was.
 * - Only then the missing folders are made, one by one, and the file is
 *   opened with O_CREAT and O_EXCL, so it never writes over anything that
 *   appeared meanwhile.
 * - Git is not run.
 */
export async function createWorktreeFile(findRepository: FindRepository, request: WorktreeFileCreateRequest): Promise<WorktreeFileCreateResult> {
	const { path } = request;
	const problem = typeof path === "string" ? newFilePathProblem(path) : "That is not a file name.";
	if (problem !== null) return { outcome: "invalid", path, message: `${problem} ${NOT_CREATED}` };
	const listed = await findListedWorktree(findRepository, request.repository, request.worktree, NOT_CREATED);
	if (!listed.ok) return { outcome: "not-listed", message: listed.message };
	try {
		const root = await realpath(request.worktree);
		const parts = path.split("/");
		const folders = parts.slice(0, -1);
		const walked = await walkFolders(root, path, folders);
		if (!walked.ok) return walked.refusal;
		let real = walked.real;
		const name = parts.at(-1)!;
		if (walked.missing === folders.length && await isThere(join(real, name))) return { outcome: "exists", path, message: `${path} is there already. ${NOT_CREATED}` };
		for (const folder of folders.slice(walked.missing)) {
			real = join(real, folder);
			await mkdir(real);
		}
		const handle = await open(join(real, name), "wx");
		await handle.close();
		return { outcome: "created", path };
	} catch (error) {
		const code = codeOf(error);
		if (code === "EEXIST") return { outcome: "exists", path, message: `${path} is there already. ${NOT_CREATED}` };
		if (code === "EACCES" || code === "EPERM" || code === "EROFS") return { outcome: "failed", message: `This app may not make ${path}. ${NOT_CREATED}` };
		return { outcome: "failed", message: `Could not make ${path}: ${messageOf(error)}` };
	}
}
