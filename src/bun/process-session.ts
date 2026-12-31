import { readFileSync, readdirSync } from "node:fs";

/**
 * Everything a terminal's shell started belongs to the shell's session,
 * because the shell leads it (its session id is its own process id). Jobs
 * run in process groups of their own, so ending the shell's group is not
 * enough. Only a program that starts a session of its own, as a daemon does
 * on purpose, leaves it.
 */

/** The session id in the text of `/proc/<pid>/stat`, or null when it cannot be read. */
export function sessionOfStat(stat: string): number | null {
	// The name in parentheses can hold spaces and parentheses itself, so read from the last one.
	const end = stat.lastIndexOf(")");
	if (end < 0) return null;
	const fields = stat.slice(end + 1).trim().split(/\s+/);
	// state, parent, process group, session
	const session = Number(fields[3]);
	return Number.isInteger(session) && session > 0 ? session : null;
}

/**
 * The processes in session `session`, on Linux. Null where /proc cannot be
 * read, such as on macOS, so a caller can tell "none" from "cannot know".
 */
export function sessionMembers(session: number, proc = "/proc"): number[] | null {
	let entries: string[];
	try {
		entries = readdirSync(proc);
	} catch {
		return null;
	}
	const members: number[] = [];
	for (const entry of entries) {
		if (!/^\d+$/.test(entry)) continue;
		try {
			if (sessionOfStat(readFileSync(`${proc}/${entry}/stat`, "utf8")) === session) members.push(Number(entry));
		} catch {
			// The process ended meanwhile.
		}
	}
	return members;
}

/** Send `signal` to each process. One that is gone already is skipped. */
export function signalEach(pids: readonly number[], signal: NodeJS.Signals): void {
	for (const pid of pids) {
		try {
			process.kill(pid, signal);
		} catch {
			// Gone already.
		}
	}
}

/**
 * The command that ends a process and everything it started, on Windows,
 * which has no sessions or process groups to signal. taskkill follows parent
 * process ids, so it reaches a process's children only while it still runs.
 * It is taken from the system folder, not looked for on the PATH.
 */
export function processTreeKillCommand(pid: number, environment: Record<string, string | undefined> = process.env): string[] {
	const systemRoot = environment.SystemRoot?.trim() || environment.SYSTEMROOT?.trim() || "C:\\Windows";
	return [`${systemRoot}\\System32\\taskkill.exe`, "/PID", String(pid), "/T", "/F"];
}

/** End a process and everything it started, on Windows. Waits for taskkill, which is quick. A process that is gone already is skipped. */
export function killProcessTree(pid: number, environment: Record<string, string | undefined> = process.env): void {
	try {
		Bun.spawnSync(processTreeKillCommand(pid, environment), { stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: 5000 });
	} catch {
		// taskkill could not run; the caller still kills the process itself.
	}
}

/** Send `signal` to a process group, for where the members of a session cannot be listed. */
export function signalGroup(leader: number, signal: NodeJS.Signals): void {
	try {
		process.kill(-leader, signal);
	} catch {
		// No such group.
	}
}

/**
 * The members of one process's session that may be signalled now, given what
 * was left when it ended (null while it runs): a process id that came after
 * is not one of them. Null when the members cannot be listed.
 */
export function membersOf(leader: { pid: number; leftovers: number[] | null }): number[] | null {
	const now = sessionMembers(leader.pid);
	if (now === null || leader.leftovers === null) return now;
	return now.filter(pid => leader.leftovers!.includes(pid));
}

/**
 * What the session host does to a kept session's processes, so one host runs
 * on each platform (issue 1589). On Linux these are the shell's process
 * session and signals; on Windows its process tree (./process-tree.ts).
 */
export interface SessionProcesses {
	/** What runs in the session of `leader` now; once it ended, only those of its leftovers. Null when they cannot be listed. */
	members(leader: { pid: number; leftovers: number[] | null }): number[] | null;
	/** What was left in the shell's session as it ended, to be ended later without signalling a reused process id. */
	leftAt(pid: number): number[];
	/** Ask these to end, as a terminal hanging up does. */
	hangUp(pids: readonly number[]): void;
	/** End these at once. */
	kill(pids: readonly number[]): void;
	/** Signal the process group of a shell that runs, where the members cannot be listed. */
	signalGroup(leader: number, signal: NodeJS.Signals): void;
	/** Called as a session is closed, before the hang-up: what it gives back, called after the wait, is ended too. Linux has none. */
	watchEnd?(leader: { pid: number; leftovers: number[] | null }): () => number[];
}

/** Linux: the shell's session, hung up with SIGHUP and killed with SIGKILL. */
export const linuxSessionProcesses: SessionProcesses = {
	members: membersOf,
	leftAt: pid => sessionMembers(pid) ?? [],
	hangUp: pids => signalEach(pids, "SIGHUP"),
	kill: pids => signalEach(pids, "SIGKILL"),
	signalGroup,
};
