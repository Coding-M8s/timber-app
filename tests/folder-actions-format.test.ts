import { describe, expect, test } from "bun:test";
import { BEING_REMOVED_REASON } from "../src/mainview/done-format";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { folderActionChosen } from "../src/mainview/folder-actions";
import {
	FOLDER_MISSING_FOR_FILE_MANAGER, FOLDER_MISSING_FOR_PATH, describePathCopied, describePathNotCopied, fileManagerName, folderMenuEntries, isFolderActionId,
} from "../src/mainview/folder-actions-format";
import { FOLDER_MISSING_FOR_SESSION } from "../src/mainview/palette";
import { worktreeMenuChoice, worktreeMenuItems } from "../src/mainview/worktree-menu-format";
import type { Worktree } from "../src/shared/model";

const repository = sampleRepositories[0]!;
const linked = repository.worktrees.find(worktree => !worktree.primary && worktree.pathExists)!;
const missing: Worktree = { ...linked, pathExists: false };
const FOLDER_IDS = ["copy-path", "show-in-file-manager", "open-terminal"] as const;

describe("the file manager's name", () => {
	test("is Finder on macOS, Explorer on Windows, and Files elsewhere", () => {
		expect(fileManagerName("MacIntel")).toBe("Finder");
		expect(fileManagerName("Win32")).toBe("Explorer");
		expect(fileManagerName("Linux x86_64")).toBe("Files");
		expect(fileManagerName("")).toBe("Files");
	});
});

describe("a worktree's folder entries", () => {
	test("are Copy path, Show in the file manager by its name, and Open terminal here, each saying what it does", () => {
		const entries = folderMenuEntries(linked, false, "Finder");
		expect(entries.map(entry => [entry.id, entry.label, entry.disabled, entry.note])).toEqual([
			["copy-path", "Copy path", false, null],
			["show-in-file-manager", "Show in Finder", false, null],
			["open-terminal", "Open terminal here", false, null],
		]);
		expect(entries[0]!.description).toContain(linked.path);
		expect(entries[1]!.description).toContain("Finder");
		expect(entries[2]!.description).toBe(`Start a shell in ${linked.path} and show it on the Workspace tab`);
	});

	test("are each off with a reason while the folder is missing", () => {
		expect(folderMenuEntries(missing, false, "Files").map(entry => [entry.disabled, entry.note, entry.description])).toEqual([
			[true, FOLDER_MISSING_FOR_PATH, null],
			[true, FOLDER_MISSING_FOR_FILE_MANAGER, null],
			[true, FOLDER_MISSING_FOR_SESSION, null],
		]);
	});

	test("while Timber removes the worktree, only Copy path stays on", () => {
		expect(folderMenuEntries(linked, true, "Files").map(entry => [entry.id, entry.note])).toEqual([
			["copy-path", null],
			["show-in-file-manager", BEING_REMOVED_REASON],
			["open-terminal", BEING_REMOVED_REASON],
		]);
		// A missing folder is the reason first.
		expect(folderMenuEntries(missing, true, "Files")[1]!.note).toBe(FOLDER_MISSING_FOR_FILE_MANAGER);
	});

	test("are told apart from the menus' other entries", () => {
		for (const id of FOLDER_IDS) expect(isFolderActionId(id)).toBe(true);
		for (const id of ["done", "sync:pull", "rebase", "tag:work", "copy"]) expect(isFolderActionId(id)).toBe(false);
	});

	test("sit after the row's sync entries and before Run setup, Start workflow, and Done, and open no dialog", () => {
		const ids = worktreeMenuItems(linked).map(item => item.id);
		expect(ids.slice(-6)).toEqual([...FOLDER_IDS, "run-setup", "start-workflow", "done"]);
		for (const id of FOLDER_IDS) expect(worktreeMenuChoice(repository.path, linked, id)).toBeNull();
	});

	test("toasts name the worktree", () => {
		expect(describePathCopied(linked)).toMatch(/^Copied the path of .+\.$/);
		expect(describePathNotCopied(linked)).toMatch(/could not be put on the clipboard\.$/);
	});
});

describe("choosing a folder entry", () => {
	test("calls the store for the row's own worktree, and answers false for any other entry", () => {
		const calls: string[] = [];
		const store = {
			copyWorktreePath: async (repo: string, path: string) => void calls.push(`copy ${repo} ${path}`),
			showInFileManager: async (repo: string, path: string) => void calls.push(`show ${repo} ${path}`),
			openTerminalIn: (repo: string, path: string) => void calls.push(`terminal ${repo} ${path}`),
		};
		for (const id of FOLDER_IDS) expect(folderActionChosen(store, "/r", "/r-w/x", id)).toBe(true);
		expect(folderActionChosen(store, "/r", "/r-w/x", "done")).toBe(false);
		expect(calls).toEqual(["copy /r /r-w/x", "show /r /r-w/x", "terminal /r /r-w/x"]);
	});
});

describe("the mock engine's Show in the file manager", () => {
	test("shows a listed worktree whose folder is there, and refuses others as the main process does", async () => {
		const engine = createMockEngine(sampleRepositories);
		expect(await engine.showInFileManager({ repository: repository.path, worktree: linked.path })).toEqual({ outcome: "shown" });
		expect(await engine.showInFileManager({ repository: repository.path, worktree: "/nowhere" }))
			.toEqual({ outcome: "failed", message: `Timber lists no worktree at /nowhere in ${repository.path}. No file manager was opened. Refresh the list.` });
		expect(await engine.showInFileManager({ repository: "/not-listed", worktree: linked.path }))
			.toEqual({ outcome: "failed", message: "/not-listed is not a repository in this app's list. No file manager was opened." });
		const gone = sampleRepositories.flatMap(candidate => candidate.worktrees.map(worktree => ({ repository: candidate.path, worktree }))).find(({ worktree }) => !worktree.pathExists);
		expect(gone).toBeDefined();
		expect(await engine.showInFileManager({ repository: gone!.repository, worktree: gone!.worktree.path }))
			.toEqual({ outcome: "failed", message: `The folder ${gone!.worktree.path} is missing. No file manager was opened.` });
		expect(engine.shownFolders()).toEqual([linked.path]);
	});
});
