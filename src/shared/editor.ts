import { describeCommandLine, splitCommandLine } from "./command-line";
import { filePathIn, relativePathProblem } from "./file-changes";
import type { OpenInEditorResult } from "./model";
import { type OpenTerminalResult, cleanSessionName } from "./terminal";

/**
 * The editor that "Open in editor" starts, and how its command is built. Pure:
 * the main process runs the command (see src/bun/editor.ts), and the
 * interface shows it before it runs.
 */

/** The editor setting: one command line, and whether the editor runs in a terminal. */
export interface EditorSetting {
	/**
	 * What to run, as typed in Settings, for example `code` or
	 * `zed --new`. Split by `splitCommandLine`, never by a shell.
	 */
	command: string;
	/**
	 * True for an editor that runs in a terminal, such as Neovim. Those open in
	 * a new session of the worktree, so they have a terminal to run in.
	 */
	terminal: boolean;
}

/** Stands for the worktree's folder in a command. Without it, the folder is the last argument. */
export const PATH_TOKEN = "{path}";

export interface EditorPreset {
	id: "vscode" | "zed" | "neovim";
	label: string;
	setting: EditorSetting;
}

/** Editors offered as a starting point. Any command can be typed instead. */
export const EDITOR_PRESETS: readonly EditorPreset[] = [
	{ id: "vscode", label: "VS Code", setting: { command: "code", terminal: false } },
	{ id: "zed", label: "Zed", setting: { command: "zed", terminal: false } },
	{ id: "neovim", label: "Neovim", setting: { command: "nvim", terminal: true } },
];

/**
 * Other names an editor's executable is installed under, by the name its
 * command usually starts with. Arch's package installs Zed as `zeditor`.
 */
const OTHER_EXECUTABLE_NAMES: Readonly<Record<string, readonly string[]>> = {
	zed: ["zeditor"],
};

/**
 * The other names to look for when `executable` is not on the PATH, in order.
 * Empty for most commands, and for a path, which names one file.
 */
export function otherExecutableNames(executable: string): readonly string[] {
	return Object.hasOwn(OTHER_EXECUTABLE_NAMES, executable) ? OTHER_EXECUTABLE_NAMES[executable]! : [];
}

/** What to say in Settings about a command whose executable has other names, or null. */
export function describeOtherExecutableNames(executable: string): string | null {
	const names = otherExecutableNames(executable);
	if (names.length === 0) return null;
	const quoted = names.map(name => `"${name}"`).join(", then ");
	return `Where "${executable}" is not on the PATH, ${quoted} is tried, the name some Linux packages install it under. The command that ran is shown once the editor is started.`;
}

/** The preset that a setting is, or null for any other command. Spaces around the command do not count. */
export function presetOf(setting: EditorSetting | null): EditorPreset | null {
	if (setting === null) return null;
	const command = setting.command.trim();
	return EDITOR_PRESETS.find(preset => preset.setting.command === command && preset.setting.terminal === setting.terminal) ?? null;
}

/**
 * The base name of the session a terminal editor starts: its executable's
 * name, without folders or a Windows `.exe`, such as "nvim" for
 * `/usr/bin/nvim`. "Editor" when that leaves nothing.
 */
export function editorSessionName(executable: string): string {
	const base = executable.split(/[\\/]/).pop() ?? "";
	return cleanSessionName(base.replace(/\.exe$/i, "")) ?? "Editor";
}

export type EditorCommand =
	| { ok: true; executable: string; arguments: string[] }
	| { ok: false; message: string };

/**
 * The command that opens `path` in the editor: the executable, then its
 * arguments. The path is always exactly one argument, whatever it holds. It
 * takes the place of `{path}` where the command has it, also inside a word
 * such as `--folder={path}`, and is otherwise added as the last argument.
 */
export function editorCommand(setting: EditorSetting, path: string): EditorCommand {
	const reading = splitCommandLine(setting.command);
	if (!reading.ok) return { ok: false, message: `The editor command cannot be read: ${reading.message}` };
	const [executable, ...given] = reading.words;
	if (executable === undefined || executable === "") return { ok: false, message: "The editor command is empty." };
	const placed = given.some(word => word.includes(PATH_TOKEN));
	// Split and joined, not `replaceAll`, which would read `$&` and the like in the path as patterns.
	const args = placed ? given.map(word => word.split(PATH_TOKEN).join(path)) : [...given, path];
	return { ok: true, executable, arguments: args };
}

/**
 * What the editor is given: the worktree's folder, or the full path of one
 * file in it. `file` is relative to the worktree, as Git reports it, and may
 * not step out of it.
 */
export function editorTarget(worktree: string, file: string | undefined): { ok: true; path: string } | { ok: false; message: string } {
	if (file === undefined) return { ok: true, path: worktree };
	const problem = relativePathProblem(file);
	return problem === null ? { ok: true, path: filePathIn(worktree, file) } : { ok: false, message: problem };
}

/** The command that opens `path`, as one line for showing, or null when the setting cannot be read. */
export function describeEditorCommand(setting: EditorSetting, path: string): string | null {
	const command = editorCommand(setting, path);
	return command.ok ? describeCommandLine([command.executable, ...command.arguments]) : null;
}

/** Whether a setting can be read and run: its command splits into at least an executable. */
export function readableEditorSetting(setting: EditorSetting): boolean {
	return editorCommand(setting, "").ok;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The editor preference from outside, such as the settings file or a save
 * from the interface: null for "no editor", undefined when the value is not
 * one. A command that cannot be split into an executable is not one.
 */
export function readEditorSetting(value: unknown): EditorSetting | null | undefined {
	if (value === null) return null;
	if (!isRecord(value)) return undefined;
	const { command, terminal } = value;
	if (typeof command !== "string" || typeof terminal !== "boolean") return undefined;
	const setting = { command, terminal };
	return readableEditorSetting(setting) ? setting : undefined;
}

/** The editor preference as it is written to the settings file. */
export function writeEditorSetting(setting: EditorSetting | null): { command: string; terminal: boolean } | null {
	return setting && { command: setting.command, terminal: setting.terminal };
}

export function sameEditorSetting(one: EditorSetting | null, other: EditorSetting | null): boolean {
	if (one === null || other === null) return one === other;
	return one.command === other.command && one.terminal === other.terminal;
}

/** "Open in editor" answered from the session a terminal editor was started in. `command` is the editor's, for when the session gives none. */
export function editorStartedResult(started: OpenTerminalResult, command: string): OpenInEditorResult {
	switch (started.outcome) {
		case "opened": return { outcome: "opened", command: started.session.command, session: started.session };
		case "not-listed": return { outcome: "not-listed", message: started.message };
		case "not-found": return { outcome: "not-found", command: started.command, executable: started.executable, message: started.message };
		case "failed": return { outcome: "failed", command: started.command ?? command, message: started.message };
		default: return { outcome: "failed", command, message: started.message };
	}
}
