import { relativePathProblem } from "../../shared/file-changes";
import { type FolderEntry, type WorktreeFolderResult, entryPath, folderPathProblem, listedEntries } from "../../shared/worktree-folders";
import { type WorktreeFilesResult, listedFiles } from "../../shared/worktree-file-list";
import { type WorktreeFileResult, type WorktreeFileWriteRequest, type WorktreeFileWriteResult, fileContentOf, imageContentOf, isCompletePath, normalCompletePath, changedOnDisk, readAnswer, textToSaveProblem } from "../../shared/worktree-files";
import type { MockFileChange } from "./mock-file-changes";
import { NOT_CREATED, type WorktreeFileCreateResult, newFilePathProblem } from "../../shared/new-file";

/**
 * A file on the pretend disk: its text, bytes that are not text, or a folder.
 * `null` in `setWorktreeFile` removes it.
 */
export type MockWorktreeFile = string | { kind: "bytes"; bytes: number[] } | { kind: "folder" } | MockLink;

/** A link to a file elsewhere on the pretend disk, by its complete path, as an agent may leave in a worktree. */
export interface MockLink {
	kind: "link";
	target: string;
}

/** Where the pretend files outside every worktree are, as an agent's scratch folder. */
export const MOCK_NOTES_FOLDER = "/tmp/timber-notes";

/** A screenshot an agent saved, at a path long enough to wrap in a terminal, as Claude Code's scratchpad paths do. */
export const MOCK_SCREENSHOT = `${MOCK_NOTES_FOLDER}/claude-1000/-home-me-project/0a1b2c3d-1e2f-4349-adfc-c1a2a631a6a7/scratchpad/shots/dark-AB.png`;

/** The bytes of a real 48 by 32 PNG: blue stripes on a transparent ground. */
const STRIPES_PNG = "iVBORw0KGgoAAAANSUhEUgAAADAAAAAgCAYAAABU1PscAAAAX0lEQVR42u3WMQrAIBREwX8jz+ipLROwCARjkc6FCVjFYrYQXrU+rq9Tm++0+5WMn/+S8cuANPxrQCL+GZCK//24Y8bCw8PDayEtpIW0kBaCh4eH10JaSAtpIS10Ov4GgCryagpqmDAAAAAASUVORK5CYII=";

/** A pretend file holding the bytes of a base64 text. */
const bytesOf = (base64: string): MockWorktreeFile => ({ kind: "bytes", bytes: [...atob(base64)].map(character => character.charCodeAt(0)) });

/** An SVG with a script and a picture from elsewhere: a file tab shows it, and neither runs nor loads. */
const SVG_WITH_SCRIPT = [
	`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">`,
	`  <script>window.timberSvgScriptRan = true;</script>`,
	`  <image href="https://example.invalid/tracker.png" width="1" height="1"/>`,
	`  <circle cx="32" cy="32" r="24" fill="#e5484d"/>`,
	`</svg>`,
	"",
].join("\n");

/**
 * The pretend disk outside every worktree, by complete path, read-only in
 * a file tab: type one of these paths in a pretend terminal and click it.
 */
export const MOCK_OUTSIDE_FILES: Record<string, MockWorktreeFile> = {
	[`${MOCK_NOTES_FOLDER}/plan.md`]: [
		"# Scratch plan",
		"",
		"Notes an agent keeps outside the worktree. They open read-only here.",
		"",
		"- See the [log](run.log) of the last run.",
		"",
	].join("\n"),
	[`${MOCK_NOTES_FOLDER}/run.log`]: "started\nchecked 120 lines\ndone\n",
	[`${MOCK_NOTES_FOLDER}/trace.bin`]: { kind: "bytes", bytes: [0x00, 0x01, 0x02] },
	[MOCK_SCREENSHOT]: bytesOf(STRIPES_PNG),
	[MOCK_NOTES_FOLDER]: { kind: "folder" },
};

/** What every pretend worktree holds, besides its changed files. */
const SAMPLE_FILES: Record<string, MockWorktreeFile> = {
	"README.md": "# Sample\n\nA pretend worktree for trying the app without Git.\n",
	"docs/plan.md": [
		"# Plan",
		"",
		"Written by an agent, to be read in the file viewer.",
		"",
		"1. Read the config with `readConfig`.",
		"2. Retry five times, 250 ms apart.",
		"3. Report what failed in `report.txt`.",
		"",
	].join("\n"),
	"report.txt": Array.from({ length: 120 }, (_, index) => `line ${index + 1}: checked`).join("\n") + "\n",
	// A long file, for trying the editor: typing in it should stay smooth.
	"src/long.ts": Array.from({ length: 10_000 }, (_, index) => `\tconst value${index + 1} = compute(${index + 1}, "a line of the long file");`).join("\n") + "\n",
	"logo.png": bytesOf(STRIPES_PNG),
	"badge.svg": SVG_WITH_SCRIPT,
	// A picture under a text file's name: it shows by what it holds.
	"docs/shot.txt": bytesOf(STRIPES_PNG),
	docs: { kind: "folder" },
	// Tests the mock shell's `tests` names by file name alone: one name is one file here, one is two (issue 535).
	"tests/feature/signup.test.ts": "test(\"signs up\", () => {\n\texpect(signUp()).toBe(true);\n});\n",
	"tests/feature/login.test.ts": "test(\"logs in\", () => {\n\texpect(login()).toBe(true);\n\texpect(session()).toBe(true);\n});\n",
	"tests/unit/login.test.ts": "test(\"checks the password\", () => {\n\texpect(check(\"x\")).toBe(false);\n\texpect(check(\"secret\")).toBe(true);\n});\n",
	".gitignore": "node_modules/\n*.log\n",
	"node_modules/left-pad/index.js": "module.exports = (text, width) => text.padStart(width);\n",
	"debug.log": "checked 120 lines\n",
};

/** Whether the pretend `.gitignore` ignores a path: anything in `node_modules`, and every `.log` file. */
export function mockIgnored(path: string): boolean {
	return path === "node_modules" || path.startsWith("node_modules/") || path.endsWith(".log");
}

/** The new side of a changed file, from the text `git diff` would print for it. Null for a deleted or binary one. */
export function newSideOf(change: MockFileChange): string | null {
	if (change.change.kind === "deleted" || change.patch.includes("Binary files")) return null;
	if (change.text !== undefined) return change.text;
	const lines = change.patch.split("\n");
	const start = lines.findIndex(line => line.startsWith("@@"));
	if (start === -1) return null;
	const kept = lines.slice(start).filter(line => !line.startsWith("@@") && !line.startsWith("-") && !line.startsWith("\\") && line !== "");
	return kept.map(line => line.slice(1)).join("\n") + "\n";
}

export interface MockWorktreeFiles {
	/** A file of a worktree as the main process reads one; with `image`, read whole as a picture (`readImageFile`). */
	read(worktree: string, path: string, changes: readonly MockFileChange[], image?: boolean): WorktreeFileResult;
	set(worktree: string, path: string, file: MockWorktreeFile | null): void;
	/** Save text over a file that is there, as the main process does, refusing as it does. */
	write(request: Pick<WorktreeFileWriteRequest, "path" | "text" | "expected">, worktree: string, changes: readonly MockFileChange[]): WorktreeFileWriteResult;
	/** Make a new, empty file and the folders missing on the way, refusing as the main process does (see src/bun/create-worktree-file.ts). */
	create(worktree: string, path: string, changes: readonly MockFileChange[]): WorktreeFileCreateResult;
	/** A file outside every worktree by its complete path, as the main process reads one (`readFileOutside`), or as a picture with `image`. */
	readOutside(path: string, image?: boolean): WorktreeFileResult;
	/** One folder of the pretend disk, as the main process lists one (see src/bun/worktree-folders.ts). */
	list(worktree: string, folder: string, changes: readonly MockFileChange[], ignored: boolean): WorktreeFolderResult;
	/** Every file of the pretend disk, as the main process lists them for quick open (see src/bun/worktree-file-list.ts). */
	files(worktree: string, changes: readonly MockFileChange[], ignored: boolean): WorktreeFilesResult;
	/** The text of every file Git would search for the search in files box: not ignored, and text, by path. */
	texts(worktree: string, changes: readonly MockFileChange[]): { path: string; text: string }[];
}

/** The files set or removed in each worktree, by worktree and then path; `null` is a file removed. */
type SetFiles = Map<string, Map<string, MockWorktreeFile | null>>;

function fileOf(set: SetFiles, worktree: string, path: string, changes: readonly MockFileChange[]): MockWorktreeFile | null {
	const own = set.get(worktree);
	if (own?.has(path)) return own.get(path)!;
	const changed = changes.find(change => change.change.path === path && change.change.kind !== "deleted");
	if (changed) return newSideOf(changed) ?? { kind: "bytes", bytes: [0, 1, 2] };
	return SAMPLE_FILES[path] ?? null;
}

/** A file's bytes read, as a read of its first bytes answers, or as `readImageFile` reads a picture whole. */
function readBytes(path: string, file: string | { bytes: number[] }, image: boolean): WorktreeFileResult {
	const bytes = typeof file === "string" ? new TextEncoder().encode(file) : new Uint8Array(file.bytes);
	return image ? { outcome: "read", path, content: imageContentOf(bytes, bytes.length) } : readAnswer(path, bytes, bytes.length);
}

function readFile(set: SetFiles, worktree: string, path: string, changes: readonly MockFileChange[], image = false): WorktreeFileResult {
	const problem = relativePathProblem(path);
	if (problem !== null) return { outcome: "outside", path, message: `${problem} The file was not read.` };
	const file = fileOf(set, worktree, path, changes);
	if (file === null) return { outcome: "missing", path, message: `${path} is not in this worktree. It may have been moved or deleted.` };
	if (typeof file !== "string" && file.kind === "folder") return { outcome: "not-a-file", path, message: `${path} is a folder, not a file.` };
	if (typeof file !== "string" && file.kind === "link") return { outcome: "outside", path, message: `${path} leads outside this worktree, to ${file.target}. The file was not read.`, target: file.target };
	return readBytes(path, file, image);
}

function readOutside(path: string, image = false): WorktreeFileResult {
	if (typeof path !== "string" || !isCompletePath(path) || path.includes("\0")) {
		return { outcome: "failed", message: `${typeof path === "string" && path !== "" ? path : "That"} is not a complete path, so it is not read outside the worktree. The file was not read.` };
	}
	const file = MOCK_OUTSIDE_FILES[normalCompletePath(path) ?? path];
	if (file === undefined) return { outcome: "missing", path, message: `${path} is not there. It may have been moved or deleted.` };
	if (typeof file !== "string" && file.kind === "folder") return { outcome: "not-a-file", path, message: `${path} is a folder, not a file.` };
	if (typeof file !== "string" && file.kind === "link") return readOutside(file.target, image);
	return readBytes(path, file, image);
}

function writeFile(set: SetFiles, { path, text, expected }: Pick<WorktreeFileWriteRequest, "path" | "text" | "expected">, worktree: string, changes: readonly MockFileChange[]): WorktreeFileWriteResult {
	const tooLarge = textToSaveProblem(text);
	if (tooLarge !== null) return { outcome: "too-large", path, message: `${tooLarge} Nothing was saved.` };
	const read = readFile(set, worktree, path, changes);
	if (read.outcome !== "read") return read.outcome === "outside" ? { ...read, message: read.message.replace("The file was not read.", "Nothing was saved.") } : read;
	const now = read.content;
	const changed = changedOnDisk(path, expected, now);
	if (changed !== null) return changed;
	setFile(set, worktree, path, text);
	const bytes = new TextEncoder().encode(text);
	return { outcome: "saved", path, content: fileContentOf(bytes, bytes.length) };
}

function setFile(set: SetFiles, worktree: string, path: string, file: MockWorktreeFile | null) {
	const own = set.get(worktree) ?? new Map<string, MockWorktreeFile | null>();
	own.set(path, file);
	set.set(worktree, own);
}

/** Every path that is in a worktree: the sample files and the changed ones, with those set added and those removed taken out. */
function presentPaths(set: SetFiles, worktree: string, changes: readonly MockFileChange[]): string[] {
	const paths = new Set<string>(Object.keys(SAMPLE_FILES));
	for (const change of changes) if (change.change.kind !== "deleted") paths.add(change.change.path);
	for (const [path, file] of set.get(worktree) ?? []) {
		if (file === null) paths.delete(path);
		else paths.add(path);
	}
	return [...paths].filter(path => fileOf(set, worktree, path, changes) !== null);
}

/** The folders among the paths there: each one named as a folder, and each folder something is in. */
export function foldersOf(present: readonly string[], isFolder: (path: string) => boolean): Set<string> {
	const folders = new Set(present.filter(isFolder));
	for (const path of present) {
		const parts = path.split("/");
		for (let length = 1; length < parts.length; length++) folders.add(parts.slice(0, length).join("/"));
	}
	return folders;
}

/** Why a folder cannot be listed, as it is not one, or null when it can. The worktree's own folder, "", always can. */
export function folderMissing(folder: string, folders: ReadonlySet<string>, present: readonly string[]): WorktreeFolderResult | null {
	if (folder === "" || folders.has(folder)) return null;
	return present.includes(folder)
		? { outcome: "missing", folder, message: `${folder} is a file, not a folder.` }
		: { outcome: "missing", folder, message: `${folder} is not in this worktree. It may have been moved or deleted.` };
}

/** What is right in a folder, each once, a folder marked as one. */
export function folderEntries(folder: string, present: readonly string[], folders: ReadonlySet<string>): FolderEntry[] {
	const prefix = folder === "" ? "" : `${folder}/`;
	const names = new Set<string>();
	for (const path of [...present, ...folders]) {
		if (!path.startsWith(prefix) || path === folder) continue;
		names.add(path.slice(prefix.length).split("/")[0]!);
	}
	return [...names].map(name => {
		const path = entryPath(folder, name);
		return { name, path, kind: folders.has(path) ? "folder" : "file", ignored: mockIgnored(path) };
	});
}

function listFolder(set: SetFiles, worktree: string, folder: string, changes: readonly MockFileChange[], ignored: boolean): WorktreeFolderResult {
	const problem = folderPathProblem(folder);
	if (problem !== null) return { outcome: "outside", folder, message: `${problem} The folder was not listed.` };
	const present = presentPaths(set, worktree, changes);
	// A folder is there when it is named as one, or when something is in it.
	const folders = foldersOf(present, path => {
		const file = fileOf(set, worktree, path, changes);
		return typeof file !== "string" && file?.kind === "folder";
	});
	const missing = folderMissing(folder, folders, present);
	if (missing !== null) return missing;
	return { outcome: "listed", folder, ...listedEntries(folderEntries(folder, present, folders), ignored) };
}

function createFile(set: SetFiles, worktree: string, path: string, changes: readonly MockFileChange[]): WorktreeFileCreateResult {
	const problem = newFilePathProblem(path);
	if (problem !== null) return { outcome: "invalid", path, message: `${problem} ${NOT_CREATED}` };
	const parts = path.split("/");
	for (let length = 1; length < parts.length; length++) {
		const refused = folderRefusal(fileOf(set, worktree, parts.slice(0, length).join("/"), changes), path, parts.slice(0, length).join("/"));
		if (refused !== null) return refused;
	}
	const there = fileOf(set, worktree, path, changes) !== null || presentPaths(set, worktree, changes).some(other => other.startsWith(`${path}/`));
	if (there) return { outcome: "exists", path, message: `${path} is there already. ${NOT_CREATED}` };
	setFile(set, worktree, path, "");
	return { outcome: "created", path };
}

/** Why nothing may go in the folder `shown` on the way to a new file, as it is a link or a file, or null when it is a folder or missing. */
function folderRefusal(file: MockWorktreeFile | null, path: string, shown: string): WorktreeFileCreateResult | null {
	if (file === null || (typeof file !== "string" && file.kind === "folder")) return null;
	if (typeof file !== "string" && file.kind === "link") return { outcome: "outside", path, message: `${shown} leads outside this worktree, to ${file.target}. ${NOT_CREATED}` };
	return { outcome: "not-a-file", path, message: `${shown} is a file, so nothing can go in it. ${NOT_CREATED}` };
}

/** Every file there, folders left out, the ignored ones after the others when asked. */
function listFiles(set: SetFiles, worktree: string, changes: readonly MockFileChange[], ignored: boolean): WorktreeFilesResult {
	const files = presentPaths(set, worktree, changes).filter(path => {
		const file = fileOf(set, worktree, path, changes);
		return typeof file === "string" || file?.kind !== "folder";
	});
	return { outcome: "listed", ...listedFiles(files.filter(path => !mockIgnored(path)), ignored ? files.filter(mockIgnored) : [], false) };
}

/** The files `git grep` searches: the ones not ignored that are text, as its `-I` skips binary files. */
function listTexts(set: SetFiles, worktree: string, changes: readonly MockFileChange[]): { path: string; text: string }[] {
	const listed = listFiles(set, worktree, changes, false);
	if (listed.outcome !== "listed") return [];
	return listed.files.flatMap(({ path }) => {
		const read = readFile(set, worktree, path, changes);
		return read.outcome === "read" && read.content.kind === "text" ? [{ path, text: read.content.text }] : [];
	});
}

/** The pretend disk of the file viewer, with the same refusals as the main process (see src/bun/worktree-files.ts). */
export function createMockWorktreeFiles(): MockWorktreeFiles {
	const set: SetFiles = new Map();
	return {
		read: (worktree, path, changes, image) => readFile(set, worktree, path, changes, image),
		readOutside,
		write: (request, worktree, changes) => writeFile(set, request, worktree, changes),
		create: (worktree, path, changes) => createFile(set, worktree, path, changes),
		list: (worktree, folder, changes, ignored) => listFolder(set, worktree, folder, changes, ignored),
		files: (worktree, changes, ignored) => listFiles(set, worktree, changes, ignored),
		texts: (worktree, changes) => listTexts(set, worktree, changes),
		set: (worktree, path, file) => setFile(set, worktree, path, file),
	};
}
