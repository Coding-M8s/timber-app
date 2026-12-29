import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { PhoneBridge } from "../../src/bun/phone-bridge";
import { type TerminalSessions, type TerminalDependencies, createTerminalSessions } from "../../src/bun/terminals";
import type { Repository, Worktree } from "../../src/shared/model";
import { quietTable } from "./phone-page";

/*
 * What the phone's terminal tests over one plain folder share: the folder as a repository of one worktree, its
 * terminal sessions with a stand-in pseudo terminal, and what the bridge is given to serve them.
 */

/** How a stand-in terminal ends: when it is closed or killed. */
export function standInEnd() {
	let ended: { exitCode: number | null; signal: string | null } | null = null;
	let finish = () => {};
	const exited = new Promise<void>(done => void (finish = done));
	const end = () => {
		ended ??= { exitCode: 0, signal: null };
		finish();
	};
	return { ended: () => ended, exited, end };
}

/** Makes `root`/sample and answers it as a repository named sample, with that folder as its one worktree. */
export function sampleFolder(root: string): Repository {
	const primary = join(root, "sample");
	mkdirSync(primary);
	const worktree: Worktree = {
		id: `id:${primary}`, path: primary, canonicalPath: primary, branch: "main", head: "abc", primary: true, detached: false, locked: false, prunable: false, pathExists: true,
		changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
	};
	return { path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null, worktrees: [worktree] };
}

/** The terminal sessions of `repository`, whose output and changes go to the bridge of the moment. */
export function sampleSessions(repository: Repository, bridge: () => PhoneBridge | null, options: Pick<TerminalDependencies, "agents" | "startTerminal"> & Partial<Pick<TerminalDependencies, "environment">>): TerminalSessions {
	return createTerminalSessions({
		findRepository: async path => path === repository.path ? repository : null,
		onOutput: () => {},
		onPart: part => bridge()?.output(part),
		onChange: change => bridge()?.send("terminalChanged", change),
		environment: { ...process.env },
		closeMilliseconds: 100,
		flushMilliseconds: 5,
		...options,
	});
}

/** The bridge's handler table over `repository` and its sessions' own list, reads, typing, opening, and closing; what starts an agent stays the quiet one. */
export const sampleHandlers = (repository: Repository, terminals: TerminalSessions) => quietTable({
	shown: { list: async () => [repository], reload: async () => repository },
	repositories: { includes: async path => path === repository.path },
	terminals: { list: () => terminals.list(), read: id => terminals.read(id), write: (id, data) => terminals.write(id, data), open: request => terminals.open(request), close: id => terminals.close(id) },
});

/** What the bridge is given to serve `repository` and its sessions: its handler table, and the terminals a phone follows. */
export const sampleBridgeParts = (repository: Repository, terminals: TerminalSessions) => ({
	handlers: sampleHandlers(repository, terminals),
	terminals: { snapshot: (id: string) => terminals.read(id), size: (id: string) => terminals.size(id), redraw: (id: string) => terminals.redraw(id), unsupported: terminals.unsupported() },
});
