import type { Engine } from "../shared/engine";
import type { Repository } from "../shared/model";
import type { FileChanges } from "./file-changes";
import type { PhoneHandlers } from "./phone-bridge";
import type { TerminalSessions } from "./terminals";

/**
 * The phone's handlers (see docs/phone.md), from the main process's own: the
 * same functions the window's calls run. Kept apart from src/bun/index.ts so
 * the tests build the table the app builds.
 */
export interface PhoneHandlerSources extends Pick<Engine, "listRepositories" | "listSidebarTags" | "listTags"> {
	listTerminals(): ReturnType<Engine["listTerminals"]> | Awaited<ReturnType<Engine["listTerminals"]>>;
	/** Whether `path` is the primary checkout of a repository in the app's list. */
	includes(path: string): Promise<boolean>;
	/** The window's own `loadRepository`. */
	loadRepository(path: string): Promise<Repository | null>;
	/** The window's own Changes reads. */
	fileChanges: Pick<FileChanges, "read" | "diff">;
	/** The terminal sessions' own read and write, the ones the window's `readTerminal` and `writeTerminal` call. */
	terminals: Pick<TerminalSessions, "read" | "write">;
}

export function phoneHandlers(sources: PhoneHandlerSources): PhoneHandlers {
	return {
		listRepositories: () => sources.listRepositories(),
		listTerminals: async () => sources.listTerminals(),
		listSidebarTags: () => sources.listSidebarTags(),
		listTags: () => sources.listTags(),
		// Only a repository in the app's list, so a phone never makes Timber or Git read any other folder.
		loadRepository: async path => await sources.includes(path) ? sources.loadRepository(path) : null,
		// The bridge checked the request already (readChangesParams, readDiffParams): uncommitted only.
		readFileChanges: request => sources.fileChanges.read(request),
		readFileDiff: request => sources.fileChanges.diff(request),
		readTerminal: async id => sources.terminals.read(id),
		// Written before anything is awaited, so two writes in one tick reach the session in order. A session that is
		// not running takes nothing, as from the window (see ./terminals.ts).
		writeTerminal: async ({ id, data }) => sources.terminals.write(id, data),
	};
}
