/**
 * The programs behind Windows launchers of a known layout (issues 1368 and
 * 1597). Windows runs a `.cmd` or `.bat` file through cmd.exe, which reads
 * `&`, `%`, and `^` in the arguments again (see `isWindowsBatch`), so the
 * app never runs one. A launcher of a layout it knows only starts a program
 * with the arguments it was given, and then that program starts in its
 * place, with the same arguments, and cmd.exe never runs:
 *
 * - VS Code's `bin\code.cmd` runs `..\Code.exe`, and Cursor's
 *   `resources\app\bin\cursor.cmd` runs `..\..\..\Cursor.exe`, each with
 *   ELECTRON_RUN_AS_NODE set so that the executable runs its command line
 *   script. The executable given a folder, without that variable, opens the
 *   folder itself. These are known by where they are.
 * - npm's launchers, made by its cmd-shim for each command a package
 *   installs, such as `%APPDATA%\npm\claude.cmd`. These are known by their
 *   text, which must be one of cmd-shim's two forms exactly: one runs an
 *   executable in the package, as Claude Code's does, and one runs a script
 *   in the package with a program, Node.js for a script that starts with
 *   `#!/usr/bin/env node`, as Codex's and Gemini CLI's do. That program is
 *   the one next to the launcher, else the one on the PATH, as the launcher
 *   picks it. Anything else in the file, or a word with a variable in it,
 *   and it is not known.
 *
 * Pure: `LauncherFiles` asks the computer, so it can be tested on any system.
 */

/** What a launcher's program is looked for with. */
export interface LauncherFiles {
	isFile: (path: string) => boolean;
	/** The text of the file at `path`, or null when it cannot be read or is longer than any launcher. */
	readText: (path: string) => string | null;
	/** Where a program is found on the PATH the launch uses, or null. */
	which: (name: string) => string | null;
}

/** The program a launcher runs: the words that take the launcher's place, and the variables its program must not get. */
export type BehindLauncher = { ok: true; head: string[]; unset: readonly string[] } | { ok: false; message: string };

/** The most a launcher's text is read, in characters. npm's are under 400. */
export const LAUNCHER_TEXT_LIMIT = 4096;

interface KnownEditor {
	/** The launcher's own folders up to its name, from its install's top folder, in lower case. */
	folders: readonly string[];
	/** The launcher's file name, in lower case. */
	name: string;
	/** The editor's executable in the install's top folder. */
	executable: string;
}

const KNOWN_EDITORS: readonly KnownEditor[] = [
	{ folders: ["bin"], name: "code.cmd", executable: "Code.exe" },
	{ folders: ["resources", "app", "bin"], name: "cursor.cmd", executable: "Cursor.exe" },
];

/** Variables the editors' launchers set or clear for their script, which the editor's own executable must not get. */
const EDITOR_LAUNCHER_VARIABLES = ["ELECTRON_RUN_AS_NODE", "VSCODE_DEV"];

/** The separator `path` uses: a backslash if it has one. */
const separatorOf = (path: string) => (path.includes("\\") ? "\\" : "/");

/**
 * The editor's own executable behind the launcher at `path`, a full Windows
 * path, or null when `path` is no editor launcher in a known layout or there
 * is no executable file where its layout puts it. Either separator is read,
 * and the one in `path` is used for the answer.
 */
export function editorBehindLauncher(path: string, isFile: (path: string) => boolean): string | null {
	const parts = path.split(/[\\/]/);
	for (const launcher of KNOWN_EDITORS) {
		const tail = [...launcher.folders, launcher.name];
		if (parts.length <= tail.length) continue;
		const ending = parts.slice(-tail.length).map(part => part.toLowerCase());
		if (ending.some((part, index) => part !== tail[index])) continue;
		const executable = [...parts.slice(0, -tail.length), launcher.executable].join(separatorOf(path));
		if (isFile(executable)) return executable;
	}
	return null;
}

/**
 * The environment for a program started in place of its launcher: as it is,
 * less `unset`, the variables the launcher sets for its own use (the
 * editors' by default). Names are matched in any case, as Windows reads them.
 */
export function editorEnvironmentBehindLauncher(environment: Record<string, string | undefined>, unset: readonly string[] = EDITOR_LAUNCHER_VARIABLES): Record<string, string | undefined> {
	const left = unset.map(name => name.toUpperCase());
	return Object.fromEntries(Object.entries(environment).filter(([name]) => !left.includes(name.toUpperCase())));
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** What every npm launcher starts with: it sets `dp0` to its own folder, with a backslash at the end. */
const NPM_PREAMBLE = escapeRegExp("@ECHO off\nGOTO start\n:find_dp0\nSET dp0=%~dp0\nEXIT /b\n:start\nSETLOCAL\nCALL :find_dp0\n");

/** A path from the launcher's folder: no quote, no variable, and nothing cmd.exe reads as a command. */
const NPM_TARGET = String.raw`"%dp0%\\([^"%!^&|<>\n]+)"`;

/** cmd-shim's launcher of an executable: the target, then `%*`. */
const NPM_EXECUTABLE = new RegExp(`^${NPM_PREAMBLE}${NPM_TARGET} +%\\*$`);

/** cmd-shim's launcher of a script with a program: the program next to it, else on the PATH, then the script, then `%*`. */
const NPM_SCRIPT = new RegExp(
	`^${NPM_PREAMBLE}\\n${escapeRegExp('IF EXIST "%dp0%\\')}([A-Za-z0-9._-]+)${escapeRegExp('.exe" (\n  SET "_prog=%dp0%\\')}\\1${escapeRegExp('.exe"\n) ELSE (\n  SET "_prog=')}\\1`
	+ `${escapeRegExp('"\n  SET PATHEXT=%PATHEXT:;.JS;=;%\n)\n\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  ')}${NPM_TARGET} %\\*$`,
);

/** The folder of `path` joined with `relative`, `.` and `..` worked out, in the separator of `path`. */
function joinInFolder(path: string, relative: string): string {
	const parts = path.split(/[\\/]/).slice(0, -1);
	for (const part of relative.split(/[\\/]/)) {
		if (part === "" || part === ".") continue;
		if (part !== "..") parts.push(part);
		else if (parts.length > 1) parts.pop();
	}
	return parts.join(separatorOf(path));
}

const isBatch = (path: string) => /\.(cmd|bat)$/i.test(path);

/** The program an npm launcher's script runs with: the one next to the launcher, else the one on the PATH, never a batch file. */
function scriptProgram(path: string, name: string, files: LauncherFiles): BehindLauncher {
	const beside = joinInFolder(path, `${name}.exe`);
	if (files.isFile(beside)) return { ok: true, head: [beside], unset: [] };
	const found = files.which(name);
	const runs = `${path} is npm's launcher of a script that runs with ${name}`;
	if (found === null) return { ok: false, message: `${runs}, and there is no ${name}.exe next to it or on the PATH. Install ${name}, or use the program's own .exe.` };
	if (isBatch(found)) return { ok: false, message: `${runs}, and ${found} is a batch file, which the app does not start either. Put ${name}.exe on the PATH, or use the program's own .exe.` };
	return { ok: true, head: [found], unset: [] };
}

/** What npm's launcher at `path` runs, or null when its text is not one of cmd-shim's forms. */
function npmBehindLauncher(path: string, files: LauncherFiles): BehindLauncher | null {
	const read = files.readText(path);
	if (read === null || read.length > LAUNCHER_TEXT_LIMIT) return null;
	const text = read.replace(/\r\n/g, "\n").trimEnd();
	const gone = (target: string): BehindLauncher => ({ ok: false, message: `${path} is npm's launcher of ${target}, which is not there. Install the package again.` });
	const executable = NPM_EXECUTABLE.exec(text);
	if (executable !== null) {
		const target = joinInFolder(path, executable[1]!);
		if (!/\.exe$/i.test(target)) return null;
		return files.isFile(target) ? { ok: true, head: [target], unset: [] } : gone(target);
	}
	const script = NPM_SCRIPT.exec(text);
	if (script === null) return null;
	const target = joinInFolder(path, script[2]!);
	if (!files.isFile(target)) return gone(target);
	const program = scriptProgram(path, script[1]!, files);
	return program.ok ? { ok: true, head: [...program.head, target], unset: [] } : program;
}

/**
 * The layouts of launcher there are. An editor's is right only for opening
 * a folder or a file: what else its launcher runs, such as `code tunnel`,
 * is its script, which the executable alone does not run.
 */
export type LauncherLayout = "editor" | "npm";

/**
 * What runs in place of the Windows launcher at `path`, a full path, among
 * the `layouts` asked for: the words that take its place, with the
 * launcher's arguments after them, and the variables its program must not
 * get. A launcher that is known but cannot run, as one whose program is
 * gone, is refused with the reason. Null for any other file, which is not
 * run.
 */
export function programBehindLauncher(path: string, files: LauncherFiles, layouts: readonly LauncherLayout[] = ["editor", "npm"]): BehindLauncher | null {
	const editor = layouts.includes("editor") ? editorBehindLauncher(path, files.isFile) : null;
	if (editor !== null) return { ok: true, head: [editor], unset: EDITOR_LAUNCHER_VARIABLES };
	return layouts.includes("npm") ? npmBehindLauncher(path, files) : null;
}
