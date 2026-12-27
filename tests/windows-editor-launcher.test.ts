import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEditorLauncher } from "../src/bun/editor";
import type { EditorSetting } from "../src/shared/editor";
import type { Repository } from "../src/shared/model";
import { defaultPreferences } from "../src/shared/preferences";
import { editorBehindLauncher, editorEnvironmentBehindLauncher } from "../src/shared/windows-editor-launcher";
import { windows } from "./support/runtime";

describe("the editor's own executable behind its Windows launcher", () => {
	const there = (...files: string[]) => (path: string) => files.includes(path);
	const vscode = String.raw`C:\Users\me\AppData\Local\Programs\Microsoft VS Code`;
	const cursor = String.raw`C:\Users\me\AppData\Local\Programs\cursor`;

	test("VS Code's bin\\code.cmd leads to the Code.exe of its install", () => {
		expect(editorBehindLauncher(`${vscode}\\bin\\code.cmd`, there(`${vscode}\\Code.exe`))).toBe(`${vscode}\\Code.exe`);
	});

	test("Cursor's resources\\app\\bin\\cursor.cmd leads to the Cursor.exe of its install", () => {
		expect(editorBehindLauncher(`${cursor}\\resources\\app\\bin\\cursor.cmd`, there(`${cursor}\\Cursor.exe`))).toBe(`${cursor}\\Cursor.exe`);
	});

	test("names are read in any case, and either separator, the answer keeping the one in the path", () => {
		expect(editorBehindLauncher(`${vscode}\\BIN\\Code.CMD`, there(`${vscode}\\Code.exe`))).toBe(`${vscode}\\Code.exe`);
		expect(editorBehindLauncher("C:/Tools/VS Code/bin/code.cmd", there("C:/Tools/VS Code/Code.exe"))).toBe("C:/Tools/VS Code/Code.exe");
	});

	test("no executable where the layout puts it, or another layout or name, is no editor", () => {
		expect(editorBehindLauncher(`${vscode}\\bin\\code.cmd`, there())).toBeNull();
		// A code.cmd somewhere else, such as one written by hand on the PATH.
		expect(editorBehindLauncher(String.raw`C:\scripts\code.cmd`, there(String.raw`C:\Code.exe`))).toBeNull();
		// Cursor's launcher in VS Code's layout.
		expect(editorBehindLauncher(`${cursor}\\bin\\cursor.cmd`, there(`${cursor}\\Cursor.exe`))).toBeNull();
		for (const name of ["code.bat", "code-insiders.cmd", "npm.cmd", "code"]) expect(editorBehindLauncher(`${vscode}\\bin\\${name}`, () => true)).toBeNull();
		expect(editorBehindLauncher(String.raw`bin\code.cmd`, () => true)).toBeNull();
	});

	test("the editor's environment leaves out the variables its launcher sets for its script, in any case", () => {
		const environment = { Path: String.raw`C:\Windows`, ELECTRON_RUN_AS_NODE: "1", Vscode_Dev: "1", HOME: "x", OTHER: undefined };
		expect(editorEnvironmentBehindLauncher(environment)).toEqual({ Path: String.raw`C:\Windows`, HOME: "x", OTHER: undefined });
		expect(environment.ELECTRON_RUN_AS_NODE).toBe("1");
	});
});

/*
 * Stand-in installs laid out like the real ones on Windows, with a copy of
 * whoami.exe as the editor, which exits with 1 when given a folder. So an
 * answer that the editor exited with code 1 shows that the executable ran,
 * and nothing else opens.
 */
describe.skipIf(!windows)("on Windows, the VS Code and Cursor launchers start the editor's own executable", () => {
	let root: string;
	let worktree: string;
	let vscodeBin: string;
	let cursorBin: string;
	let strayBin: string;
	const marker = () => join(root, "launcher-ran");

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-windows-editor-")));
		worktree = join(root, "my repo-worktrees", "feat login");
		const vscode = join(root, "Programs", "Microsoft VS Code");
		const cursor = join(root, "Programs", "cursor");
		vscodeBin = join(vscode, "bin");
		cursorBin = join(cursor, "resources", "app", "bin");
		strayBin = join(root, "scripts");
		for (const folder of [worktree, vscodeBin, cursorBin, strayBin]) mkdirSync(folder, { recursive: true });
		const whoami = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "whoami.exe");
		copyFileSync(whoami, join(vscode, "Code.exe"));
		copyFileSync(whoami, join(cursor, "Cursor.exe"));
		// Launchers that would leave a mark if cmd.exe ever ran them.
		for (const launcher of [join(vscodeBin, "code.cmd"), join(cursorBin, "cursor.cmd"), join(strayBin, "code.cmd"), join(strayBin, "edit.bat")]) {
			writeFileSync(launcher, `@echo off\r\necho ran> "${marker()}"\r\n`);
		}
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	});

	const listed = (): Repository => ({
		path: root, name: "repo", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [{
			id: worktree, path: worktree, canonicalPath: worktree, branch: "feat/login", head: null, primary: false, detached: false, locked: false, prunable: false,
			pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		}],
	});

	const open = (editor: EditorSetting, path: string) => createEditorLauncher({
		preferences: async () => ({ ...defaultPreferences(), editor }),
		findRepository: async () => listed(),
		environment: { Path: `${path};${process.env.SystemRoot ?? "C:\\Windows"}\\System32`, ELECTRON_RUN_AS_NODE: "1" },
		watchMilliseconds: 3000,
		platform: "win32",
	}).open({ repository: root, worktree });

	test("code on the PATH starts Code.exe with the worktree, and the answer shows that command", async () => {
		const result = await open({ command: "code", terminal: false }, vscodeBin);
		const exe = join(root, "Programs", "Microsoft VS Code", "Code.exe");
		expect(result).toEqual({
			outcome: "failed", command: `'${exe}' '${worktree}'`,
			message: "The editor exited with code 1 right after it started. Try the command in a terminal to see why.",
		});
		expect(existsSync(marker())).toBe(false);
	});

	test("cursor on the PATH, and its launcher as a full path, start Cursor.exe", async () => {
		const exe = join(root, "Programs", "cursor", "Cursor.exe");
		for (const command of ["cursor", `"${join(cursorBin, "cursor.cmd")}"`]) {
			const result = await open({ command, terminal: false }, cursorBin);
			expect(result.outcome === "failed" && result.command).toBe(`'${exe}' '${worktree}'`);
			expect(result.outcome === "failed" && result.message).toContain("exited with code 1");
		}
		expect(existsSync(marker())).toBe(false);
	});

	test("any other batch file is refused as before, and nothing runs", async () => {
		for (const [command, file] of [["code", join(strayBin, "code.cmd")], ["edit", join(strayBin, "edit.bat")]] as const) {
			const result = await open({ command, terminal: false }, strayBin);
			expect(result).toEqual({
				outcome: "failed", command: `${command} '${worktree}'`,
				message: `${file} is a batch file, which Windows runs through cmd.exe. Starting editors that way is not tested on Windows yet, so the app does not do it. Use the editor's own .exe as a full path in Settings, Editor.`,
			});
		}
		expect(existsSync(marker())).toBe(false);
	});
});
