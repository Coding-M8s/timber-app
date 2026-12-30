import { constants } from "node:fs";
import { type FileHandle, lstat, open, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { relativePathProblem } from "../shared/file-changes";
import { messageOf } from "../shared/error-message";
import { MAX_IMAGE_BYTES } from "../shared/image-files";
import { type FileContent, MAX_FILE_BYTES, type OutsideFileRequest, type WorktreeFileRequest, type WorktreeFileResult, type WorktreeFileWriteRequest, type WorktreeFileWriteResult, fileContentOf, imageContentOf, isCompletePath, NOT_SAVED, changedOnDisk, readAnswer, textToSaveProblem } from "../shared/worktree-files";
import type { WorktreeFileCreateRequest, WorktreeFileCreateResult } from "../shared/new-file";
import { createWorktreeFile } from "./create-worktree-file";
import { type FindRepository, type LaunchFinders, findListedWorktree } from "./listed-worktree";

const NOT_READ = "The file was not read.";

export interface WorktreeFilesDependencies {
	/** The repository in the app's list, read again (see ./listed-worktree.ts). */
	findRepository: FindRepository;
}

/** The file viewer's side in the main process. */
export interface WorktreeFiles {
	read(request: WorktreeFileRequest): Promise<WorktreeFileResult>;
	/** A file anywhere on disk, by its complete path, read-only (see `readFileOutside` in src/shared/engine.ts). */
	readOutside(request: OutsideFileRequest): Promise<WorktreeFileResult>;
	write(request: WorktreeFileWriteRequest): Promise<WorktreeFileWriteResult>;
	/**
	 * As `write`, with the caller's own check in place of `expected`: `refusal` is asked what the file holds, and
	 * where it really is (`real`, inside the worktree's real path `root`), with the file open and nothing awaited
	 * between it and the write, and its answer, if any, is the save's.
	 */
	writeIf(request: Omit<WorktreeFileWriteRequest, "expected">, refusal: (now: FileContent, where: { real: string; root: string }) => WorktreeFileWriteResult | null): Promise<WorktreeFileWriteResult>;
	/** As `writeIf`, with the text to save made from what the file holds, by `change`, which refuses by answering the save's result. */
	edit(request: WorktreeFileRequest, change: Change): Promise<WorktreeFileWriteResult>;
	/** `edit` for the many files of one request, all of one repository, whose listing is read once. */
	batch(): WorktreeFiles["edit"];
	/** A new, empty file, with the folders missing on the way (see `createWorktreeFile` in src/shared/engine.ts). */
	create(request: WorktreeFileCreateRequest): Promise<WorktreeFileCreateResult>;
	/** The picture a read found the file to be, read whole (see `readImageFile` in src/shared/engine.ts). */
	readImage(request: WorktreeFileRequest | OutsideFileRequest): Promise<WorktreeFileResult>;
	/** What the file is on disk now, as a short text that changes with it (see `readFileStamp` in src/shared/engine.ts). */
	stamp(request: WorktreeFileRequest | OutsideFileRequest): Promise<string>;
}

/** The text to save over what the file holds now, or why it is not saved (see `WorktreeFiles.edit`). */
export type Change = (now: FileContent, where: { real: string; root: string }) => { text: string } | WorktreeFileWriteResult;

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code;

/** Whether `inner` is `outer` or inside it, both already real paths. */
function inside(outer: string, inner: string): boolean {
	const between = relative(outer, inner);
	return between === "" || (!between.startsWith(`..${sep}`) && between !== ".." && !isAbsolute(between));
}

type Refusal = Exclude<WorktreeFileResult, { outcome: "read" }>;

/** The byte order mark some editors put at the start of a UTF-8 file. Reading drops it, and saving keeps it. */
export const BOM = [0xef, 0xbb, 0xbf];
export const startsWithBom = (bytes: Uint8Array) => bytes.length >= 3 && BOM.every((byte, index) => bytes[index] === byte);

/** Where a file really is, or why it may not be touched. */
type Located = { ok: true; real: string } | { ok: false; refusal: Refusal };
/** As `Located`, with the real path of the worktree the file is in. */
type LocatedInside = { ok: true; real: string; root: string } | { ok: false; refusal: Refusal };

const refused = (refusal: Refusal) => ({ ok: false as const, refusal });

/**
 * The real path of `full`, every link followed, or why it cannot be found.
 * `missing` is what to say when nothing is there, and with `denied` a path
 * this app may not read says so.
 */
async function realPathOf(full: string, path: string, missing: string, denied: boolean): Promise<Located> {
	try {
		return { ok: true, real: await realpath(full) };
	} catch (error) {
		const code = codeOf(error);
		if (code === "ENOENT" || code === "ENOTDIR") {
			// A link whose target is gone is there, but leads nowhere.
			const link = await lstat(full).then(found => found.isSymbolicLink(), () => false);
			return refused({ outcome: "missing", path, message: link ? `${path} is a link to a file that is not there.` : missing });
		}
		if (denied && (code === "EACCES" || code === "EPERM")) return refused({ outcome: "failed", message: `This app may not read ${path}.` });
		return refused({ outcome: "failed", message: `Could not find ${path}: ${messageOf(error)}` });
	}
}

/**
 * Why the file at its real path is not a plain file that is there, or null
 * when it is. `missing` is what to say when it is gone, and `verb` what is
 * not done to anything else.
 */
async function plainFileProblem(real: string, path: string, missing: string, verb: "read" | "saved"): Promise<Refusal | null> {
	try {
		const found = await stat(real);
		if (found.isDirectory()) return { outcome: "not-a-file", path, message: `${path} is a folder, not a file.` };
		if (!found.isFile()) return { outcome: "not-a-file", path, message: `${path} is not a plain file, so it is not ${verb}.` };
	} catch (error) {
		if (codeOf(error) === "ENOENT") return { outcome: "missing", path, message: missing };
		return { outcome: "failed", message: `Could not find ${path}: ${messageOf(error)}` };
	}
	return null;
}

/**
 * Where a file of a worktree really is, or why it may not be touched.
 *
 * - Only a worktree that Timber lists, in a repository in the app's list,
 *   whose folder is there (`findListedWorktree`), as the Changes view.
 * - The path must be relative and stay inside the worktree as written
 *   (`relativePathProblem`), and the real path of the file, every link
 *   followed, must still be inside the real path of the worktree, so a link
 *   cannot lead out of it.
 * - Only a plain file that is there already.
 *
 * Also used by ./line-blame.ts, which runs Git on the file.
 */
export async function locate(findRepository: FindRepository | LaunchFinders, request: WorktreeFileRequest, untouched: string): Promise<LocatedInside> {
	const { path } = request;
	const problem = relativePathProblem(path);
	if (problem !== null) return refused({ outcome: "outside", path, message: `${problem} ${untouched}` });
	const listed = await findListedWorktree(findRepository, request.repository, request.worktree, untouched);
	if (!listed.ok) return refused({ outcome: "not-listed", message: listed.message });

	const full = `${request.worktree}${request.worktree.endsWith(sep) ? "" : sep}${path.split("/").join(sep)}`;
	const missing = `${path} is not in this worktree. It may have been moved or deleted.`;
	const found = await realPathOf(full, path, missing, false);
	if (!found.ok) return found;
	const { real } = found;
	let root: string;
	try {
		root = await realpath(request.worktree);
	} catch (error) {
		return refused({ outcome: "failed", message: `Could not find the worktree folder ${request.worktree}: ${messageOf(error)}` });
	}
	if (!inside(root, real)) return refused({ outcome: "outside", path, message: `${path} leads outside this worktree, to ${real}. ${untouched}`, target: real });
	if (real === root) return refused({ outcome: "outside", path, message: `${path} leads to the worktree folder itself. ${untouched}` });
	const notPlain = await plainFileProblem(real, path, missing, untouched === NOT_READ ? "read" : "saved");
	return notPlain === null ? { ok: true, real, root } : refused(notPlain);
}

/**
 * Where a file outside every worktree really is, or why it is not read: the
 * path must be complete, and only a plain file that is there is read.
 */
async function locateOutside(path: unknown): Promise<Located> {
	if (typeof path !== "string" || path.includes("\0") || !isCompletePath(path) || !isAbsolute(path)) {
		return refused({ outcome: "failed", message: `${typeof path === "string" && path !== "" ? path.replaceAll("\0", "") : "That"} is not a complete path, so it is not read outside the worktree. ${NOT_READ}` });
	}
	const missing = `${path} is not there. It may have been moved or deleted.`;
	const found = await realPathOf(path, path, missing, true);
	if (!found.ok) return found;
	const notPlain = await plainFileProblem(found.real, path, missing, "read");
	return notPlain === null ? { ok: true, real: found.real } : refused(notPlain);
}

/**
 * The bytes of an open file, at most `limit` and one more, whatever size it
 * claimed. The buffer grows with what is there, a mebibyte at a time, so a
 * small file takes little memory under a large limit.
 */
async function readStart(handle: FileHandle, limit = MAX_FILE_BYTES): Promise<Uint8Array> {
	let buffer = new Uint8Array(Math.min(limit + 1, 1024 * 1024));
	let length = 0;
	for (;;) {
		if (length === buffer.length) {
			if (buffer.length > limit) break;
			const grown = new Uint8Array(Math.min(limit + 1, buffer.length * 2));
			grown.set(buffer);
			buffer = grown;
		}
		const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
		if (bytesRead === 0) break;
		length += bytesRead;
	}
	return buffer.subarray(0, length);
}

/**
 * A plain file at its real path, read, answered for `path` as it was asked
 * for. Opened without blocking, in case the file turned into a pipe since it
 * was looked at, and at most `MAX_FILE_BYTES` and one more byte are read;
 * as an `image`, at most `MAX_IMAGE_BYTES` and one more.
 */
export async function readPlainFile(real: string, path: string, gone: string, image = false): Promise<WorktreeFileResult> {
	try {
		// Never through a link: `real` has none left, so one that appeared since is refused.
		const handle = await open(real, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0));
		try {
			const opened = await handle.stat();
			if (!opened.isFile()) return { outcome: "not-a-file", path, message: `${path} is not a plain file, so it is not read.` };
			if (!image) {
				const bytes = await readStart(handle);
				return readAnswer(path, bytes, Math.max(opened.size, bytes.length));
			}
			// An image over the limit is not read past its opening bytes, which say what it is.
			const bytes = await readStart(handle, opened.size > MAX_IMAGE_BYTES ? MAX_FILE_BYTES : MAX_IMAGE_BYTES);
			return { outcome: "read", path, content: imageContentOf(bytes, Math.max(opened.size, bytes.length)) };
		} finally {
			await handle.close();
		}
	} catch (error) {
		const code = codeOf(error);
		if (code === "ENOENT") return { outcome: "missing", path, message: gone };
		if (code === "EACCES" || code === "EPERM") return { outcome: "failed", message: `This app may not read ${path}.` };
		return { outcome: "failed", message: `Could not read ${path}: ${messageOf(error)}` };
	}
}

/**
 * The plain file at exactly the path asked, read, as an `image` when told:
 * never through a link, even one to another file of the worktree, since what
 * is asked is a name Git listed, and Git compares a link's target, not the
 * file it leads to. The real path is looked at again after the read.
 */
export async function readItself(findRepository: FindRepository | LaunchFinders, request: WorktreeFileRequest, image = false): Promise<WorktreeFileResult> {
	const { path } = request;
	const located = await locate(findRepository, request, NOT_READ);
	if (!located.ok) return located.refusal;
	const expected = join(located.root, ...path.split("/"));
	if (located.real !== expected) return { outcome: "outside", path, message: `${path} is, or is inside, a link.` };
	const read = await readPlainFile(located.real, path, `${path} is not in this worktree. It may have been moved or deleted.`, image);
	if (read.outcome !== "read") return read;
	try {
		if ((await realpath(expected)) !== expected) return { outcome: "outside", path, message: `${path} changed while it was read.` };
	} catch (error) {
		return { outcome: "outside", path, message: `${path} could not be checked after the read: ${messageOf(error)}` };
	}
	return read;
}

/**
 * The stamp of a file at `full`, links followed: its device, inode, size,
 * and modification and change times in nanoseconds, or the kind of refusal
 * a read would get. With `root`, a real path outside it is "outside", with
 * that path, as a read answers a link that leads out.
 */
async function stampOf(full: string, root: string | null): Promise<string> {
	let real: string;
	try {
		real = await realpath(full);
	} catch (error) {
		const code = codeOf(error);
		return code === "ENOENT" || code === "ENOTDIR" ? "missing" : "failed";
	}
	if (root !== null && (!inside(root, real) || real === root)) return `outside:${real}`;
	try {
		const found = await stat(real, { bigint: true });
		if (!found.isFile()) return "not-a-file";
		return `file:${found.dev}:${found.ino}:${found.size}:${found.mtimeNs}:${found.ctimeNs}`;
	} catch (error) {
		return codeOf(error) === "ENOENT" ? "missing" : "failed";
	}
}

/**
 * The stamp of the file a read would read. It runs every few seconds while
 * a file shows, so it does not ask Timber whether the worktree is listed,
 * as a read does: it keeps to the path rules (relative, never stepping
 * out, complete for a file outside) and only looks at the file's metadata.
 * The read a new stamp leads to goes through `locate` as always.
 */
async function stampFile(request: WorktreeFileRequest | OutsideFileRequest): Promise<string> {
	const asked = request as Partial<WorktreeFileRequest> | null;
	if (typeof asked?.path !== "string" || asked.path.includes("\0")) return "failed";
	if (!("worktree" in request)) return isCompletePath(asked.path) && isAbsolute(asked.path) ? stampOf(asked.path, null) : "failed";
	const { worktree, path } = request;
	if (typeof worktree !== "string" || !isAbsolute(worktree) || relativePathProblem(path) !== null) return "failed";
	let root: string;
	try {
		root = await realpath(worktree);
	} catch {
		return "failed";
	}
	return stampOf(`${worktree}${worktree.endsWith(sep) ? "" : sep}${path.split("/").join(sep)}`, root);
}

/** A save of a file `locate` found, run in its turn: opened, its new text made or refused by `change`, and written in place. */
async function writeLocated(path: string, located: { real: string; root: string }, change: Change): Promise<WorktreeFileWriteResult> {
	try {
		// Never O_CREAT: only a file that is there is written. O_NOFOLLOW, as a read has: a link put in place of the
		// checked real path after the check is not followed.
		const handle = await open(located.real, constants.O_RDWR | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0));
		try {
			const opened = await handle.stat();
			if (!opened.isFile()) return { outcome: "not-a-file", path, message: `${path} is not a plain file, so it is not saved.` };
			const before = await readStart(handle);
			const now: FileContent = fileContentOf(before, Math.max(opened.size, before.length));
			const next = change(now, located);
			if ("outcome" in next) return next;
			const tooLarge = textToSaveProblem(next.text);
			if (tooLarge !== null) return { outcome: "too-large", path, message: `${tooLarge} ${NOT_SAVED}` };
			const encoded = new TextEncoder().encode(next.text);
			const bytes = startsWithBom(before) ? new Uint8Array([...BOM, ...encoded]) : encoded;
			await handle.truncate(0);
			let written = 0;
			while (written < bytes.length) {
				const { bytesWritten } = await handle.write(bytes, written, bytes.length - written, written);
				written += bytesWritten;
			}
			return { outcome: "saved", path, content: fileContentOf(bytes, bytes.length) };
		} finally {
			await handle.close();
		}
	} catch (error) {
		const code = codeOf(error);
		if (code === "ENOENT") return { outcome: "missing", path, message: `${path} is not in this worktree. It may have been moved or deleted. ${NOT_SAVED}` };
		if (code === "EACCES" || code === "EPERM" || code === "EROFS") return { outcome: "failed", message: `This app may not write ${path}. ${NOT_SAVED}` };
		return { outcome: "failed", message: `Could not save ${path}: ${messageOf(error)}` };
	}
}

/**
 * Work for one key run one at a time, in the order it was asked for, and the key forgotten once nothing waits on it.
 * Saves go through it by the file's real path, so two saves of one file (two phones, or a phone and a file tab) never
 * mix their texts: the second is checked against what the first wrote (issue 823).
 */
export function createTurns() {
	const last = new Map<string, Promise<void>>();
	return {
		run<T>(key: string, work: () => Promise<T>): Promise<T> {
			const turn = (last.get(key) ?? Promise.resolve()).then(work);
			const ended = turn.then(() => undefined, () => undefined);
			last.set(key, ended);
			void ended.then(() => {
				if (last.get(key) === ended) last.delete(key);
			});
			return turn;
		},
		/** How many keys have work running or waiting. */
		waiting: () => last.size,
	};
}

/**
 * One file of a worktree, read from disk, or saved there.
 *
 * - Both go through `locate`, so only a plain file inside a listed worktree,
 *   links included, is touched. A link that leads out is answered with its
 *   real target, unread.
 * - `readOutside` reads any plain file by its complete path, and nothing can
 *   save it: `write` takes only files inside a listed worktree.
 * - Only a plain file is opened, without blocking, so a pipe or a device
 *   cannot hold the read.
 * - At most `MAX_FILE_BYTES` and one more byte are read, whatever size the
 *   file claimed, so a file that grows while it is read is still refused.
 * - A read writes nothing. A save writes only that file, in place: no new
 *   file, no temporary file beside it, and its mode and links stay as they
 *   are. It never creates a file, and it writes nothing when the file holds
 *   something other than the text the window edited.
 * - Two saves of one file take turns, by its real path (`createTurns`), so the
 *   second is checked against what the first wrote.
 * - `create` is the only way a file is made: a new, empty one that was not
 *   there, never over anything (see ./create-worktree-file.ts).
 * - Git is not run.
 */
export function createWorktreeFiles(dependencies: WorktreeFilesDependencies): WorktreeFiles {
	const { findRepository } = dependencies;
	const saves = createTurns();

	const editWith = async (find: FindRepository, request: WorktreeFileRequest, change: Change): Promise<WorktreeFileWriteResult> => {
		const located = await locate(find, request, NOT_SAVED);
		if (!located.ok) return located.refusal;
		return saves.run(located.real, () => writeLocated(request.path, located, change));
	};

	const writeIf: WorktreeFiles["writeIf"] = async (request, refusal) => {
		const { path, text } = request;
		const tooLarge = textToSaveProblem(text);
		if (tooLarge !== null) return { outcome: "too-large", path, message: `${tooLarge} ${NOT_SAVED}` };
		return editWith(findRepository, request, (now, where) => refusal(now, where) ?? { text });
	};

	return {
		writeIf,

		edit: (request, change) => editWith(findRepository, request, change),

		batch() {
			let listing: ReturnType<FindRepository> | undefined;
			return (request, change) => editWith(path => (listing ??= findRepository(path)), request, change);
		},

		write: request => writeIf(request, now => changedOnDisk(request.path, request.expected, now)),

		async read(request) {
			const located = await locate(findRepository, request, NOT_READ);
			if (!located.ok) return located.refusal;
			return readPlainFile(located.real, request.path, `${request.path} is not in this worktree. It may have been moved or deleted.`);
		},

		stamp: stampFile,

		create: request => createWorktreeFile(findRepository, request),

		async readImage(request) {
			const asked = request as Partial<WorktreeFileRequest> | null;
			if (asked === null || typeof asked !== "object" || typeof asked.path !== "string") return { outcome: "failed", message: `That is not a file to read. ${NOT_READ}` };
			if (!("worktree" in asked)) {
				const located = await locateOutside(asked.path);
				if (!located.ok) return located.refusal;
				return readPlainFile(located.real, asked.path, `${asked.path} is not there. It may have been moved or deleted.`, true);
			}
			const located = await locate(findRepository, request as WorktreeFileRequest, NOT_READ);
			if (!located.ok) return located.refusal;
			return readPlainFile(located.real, asked.path, `${asked.path} is not in this worktree. It may have been moved or deleted.`, true);
		},

		async readOutside(request) {
			const located = await locateOutside((request as Partial<OutsideFileRequest> | null)?.path);
			if (!located.ok) return located.refusal;
			return readPlainFile(located.real, request.path, `${request.path} is not there. It may have been moved or deleted.`);
		},
	};
}
