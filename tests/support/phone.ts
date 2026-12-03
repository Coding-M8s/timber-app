import type { FileChanges } from "../../src/bun/file-changes";
import type { TerminalSessions } from "../../src/bun/terminals";
import type { PhoneHandlers } from "../../src/bun/phone-bridge";
import { DEFAULT_TAGS, emptySidebarTags } from "../../src/shared/worktree-tags";

/**
 * Stand-ins for the phone's calls a test does not look at: no tags of worktrees, the default tags, no repository to
 * read again, Changes reads that fail, no terminal to read, and typing that goes nowhere.
 */
export const otherReads: Pick<PhoneHandlers, "listSidebarTags" | "listTags" | "loadRepository" | "readFileChanges" | "readFileDiff" | "readTerminal" | "writeTerminal"> = {
	listSidebarTags: async () => emptySidebarTags(),
	listTags: async () => [...DEFAULT_TAGS],
	loadRepository: async () => null,
	readFileChanges: async () => ({ outcome: "failed", message: "not used" }),
	readFileDiff: async () => ({ outcome: "failed", message: "not used" }),
	readTerminal: async () => null,
	writeTerminal: async () => undefined,
};

/** A stand-in for the window's Changes reads, for a test that never opens the Changes tab. */
export const noFileChanges: Pick<FileChanges, "read" | "diff"> = {
	read: async () => ({ outcome: "failed", message: "not used" }),
	diff: async () => ({ outcome: "failed", message: "not used" }),
};

/** A stand-in for the terminal sessions, for a test that never opens a terminal: none to read, and typing goes nowhere. */
export const noTerminals: Pick<TerminalSessions, "read" | "write"> = {
	read: () => null,
	write: () => undefined,
};
