import type { FileChanges } from "../../src/bun/file-changes";
import type { TerminalSessions } from "../../src/bun/terminals";
import type { PhoneHandlers } from "../../src/bun/phone-bridge";
import { defaultPullConfirmSetting } from "../../src/shared/pull-confirm-setting";
import { DEFAULT_TAGS, emptySidebarTags } from "../../src/shared/worktree-tags";

/**
 * Stand-ins for the phone's calls a test does not look at: no tags of worktrees, the default tags, no repository to
 * read again, Changes reads that fail, no terminal to read, typing that goes nowhere, and Commit, Pull, and Push
 * that are never used.
 */
export const otherReads: Pick<PhoneHandlers, "listSidebarTags" | "listTags" | "loadRepository" | "readFileChanges" | "readFileDiff" | "readTerminal" | "writeTerminal" | "readPullSetting" | "stageFiles" | "unstageFiles" | "commitStaged" | "runSyncAction"> = {
	listSidebarTags: async () => emptySidebarTags(),
	listTags: async () => [...DEFAULT_TAGS],
	loadRepository: async () => null,
	readFileChanges: async () => ({ outcome: "failed", message: "not used" }),
	readFileDiff: async () => ({ outcome: "failed", message: "not used" }),
	readTerminal: async () => null,
	writeTerminal: async () => undefined,
	readPullSetting: async () => defaultPullConfirmSetting(),
	stageFiles: async () => ({ outcome: "refused", message: "not used" }),
	unstageFiles: async () => ({ outcome: "refused", message: "not used" }),
	commitStaged: async () => ({ outcome: "refused", message: "not used" }),
	runSyncAction: async () => ({ outcome: "failed", action: "pull", ran: false, failure: { command: null, diagnostic: "not used", output: null } }),
};

/** A stand-in for the window's Changes reads, for a test that never opens the Changes tab. */
export const noFileChanges: Pick<FileChanges, "read" | "diff" | "stage" | "unstage" | "commit"> = {
	read: async () => ({ outcome: "failed", message: "not used" }),
	diff: async () => ({ outcome: "failed", message: "not used" }),
	stage: async () => ({ outcome: "refused", message: "not used" }),
	unstage: async () => ({ outcome: "refused", message: "not used" }),
	commit: async () => ({ outcome: "refused", message: "not used" }),
};

/** A stand-in for the terminal sessions, for a test that never opens a terminal: none to read, and typing goes nowhere. */
export const noTerminals: Pick<TerminalSessions, "read" | "write"> = {
	read: () => null,
	write: () => undefined,
};

/** Stand-ins for the window's Pull, Push, and Pull setting, for a test that never uses them. */
export const noSyncSources = { runSyncAction: otherReads.runSyncAction, readPullSetting: async () => defaultPullConfirmSetting() };
