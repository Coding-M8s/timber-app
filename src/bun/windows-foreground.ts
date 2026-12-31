import type { ForegroundProcess } from "../shared/typed-agent";
import { type ProcessEntry, type ProcessSystem, processTree, windowsProcesses } from "./windows-processes";

/**
 * The programs in front of a terminal's shell, on Windows, for the same
 * marks and restore rules as Linux's /proc (see ./foreground.ts). Windows
 * has no foreground process group: what a shell runs is what it started,
 * so the programs in front of a shell are its process tree (see
 * ./windows-processes.ts), and a shell that started nothing is at its
 * prompt. Read-only. Where the processes cannot be read, nothing is found,
 * and a Terminal chip comes back as a shell.
 */

/**
 * `readForeground` on Windows: for each shell in `leaders`, the programs it
 * started, in process id order, with only `variables` of their
 * environment; a shell that started nothing is left out. Each of `self`
 * gives just itself. One list of the processes for all of them.
 */
export function readWindowsForeground(leaders: readonly number[], variables: ReadonlySet<string>, self: readonly number[] = [], system: ProcessSystem | null = windowsProcesses()): Map<number, ForegroundProcess[]> {
	const found = new Map<number, ForegroundProcess[]>();
	const listed = system === null || (leaders.length === 0 && self.length === 0) ? null : listOf(system);
	if (listed === null) return found;
	const read = (entry: ProcessEntry) => system!.read(entry, variables);
	for (const pid of self) {
		const entry = listed.byPid.get(pid);
		if (entry !== undefined) found.set(pid, [read(entry)]);
	}
	addTrees(found, listed, leaders, read);
	return found;
}

/** Every process now, also by id, or null when they cannot be listed. */
function listOf(system: ProcessSystem): { entries: ProcessEntry[]; byPid: Map<number, ProcessEntry> } | null {
	const entries = system.list();
	return entries === null ? null : { entries, byPid: new Map(entries.map(entry => [entry.pid, entry])) };
}

/** Add to `found`, under each shell of `leaders` that is listed and started something, what `read` gives of each process of its tree. */
function addTrees(found: Map<number, ForegroundProcess[]>, listed: NonNullable<ReturnType<typeof listOf>>, leaders: readonly number[], read: (entry: ProcessEntry) => ForegroundProcess): void {
	for (const leader of leaders) {
		if (!listed.byPid.has(leader)) continue;
		const tree = processTree(listed.entries, leader);
		if (tree.length > 0) found.set(leader, tree.map(read));
	}
}

/** What a watch knows of one process: who it was listed as, and what was read of it. */
interface Known {
	entry: ProcessEntry;
	process: ForegroundProcess;
}

/**
 * `createForegroundWatch` on Windows, for a check that runs again and
 * again, with no environment variables: each call lists the processes
 * once, and opens only a program in front of a shell that it has not read
 * before, so a shell at its prompt costs nothing more than the list. A
 * process keeps what it runs and its command line while it runs, as Windows
 * has no exec, so what was read of it stands until its id leaves the list
 * or the list gives another process under that id. Not for the read at
 * quit, which reads the environment.
 */
export function createWindowsForegroundWatch(system: ProcessSystem | null = windowsProcesses()): (leaders: readonly number[]) => Map<number, ForegroundProcess[]> {
	const known = new Map<number, Known>();
	const none = new Set<string>();
	/** What was read of a listed process, reading it when it is new. */
	const readOf = (entry: ProcessEntry): ForegroundProcess => {
		const kept = known.get(entry.pid);
		if (kept !== undefined && kept.entry.parent === entry.parent && kept.entry.name === entry.name && kept.entry.started === entry.started) return kept.process;
		const process = system!.read(entry, none);
		known.set(entry.pid, { entry, process });
		return process;
	};
	return leaders => {
		const found = new Map<number, ForegroundProcess[]>();
		const listed = system === null || leaders.length === 0 ? null : listOf(system);
		if (listed === null) return found;
		for (const pid of known.keys()) if (!listed.byPid.has(pid)) known.delete(pid);
		addTrees(found, listed, leaders, readOf);
		return found;
	};
}
