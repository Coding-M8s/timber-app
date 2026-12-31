import { FFIType, dlopen, ptr } from "bun:ffi";
import type { SessionProcesses } from "./process-session";

/*
 * The processes a Windows session started, for the session host, which ends
 * a kept session's whole process tree (issue 1589). Windows has no process
 * sessions or groups to signal; a process only names the one that started
 * it. So the tree is followed from a snapshot of every process, by those
 * names. A process whose parent ended before it was looked at falls out of
 * the tree, which is why the host takes the tree before it hangs up.
 */

/** One process of a snapshot: its id and the id of the process that started it. */
export interface ProcessEntry {
	pid: number;
	parent: number;
}

/** The processes each process started, by its id. */
function childrenOf(entries: readonly ProcessEntry[]): Map<number, number[]> {
	const children = new Map<number, number[]>();
	for (const entry of entries) {
		// The idle process names itself as its parent.
		if (entry.pid === entry.parent) continue;
		const list = children.get(entry.parent);
		if (list) list.push(entry.pid);
		else children.set(entry.parent, [entry.pid]);
	}
	return children;
}

/** `root` and every process it started, and they started, as the snapshot has them. `root` is in it only while it runs. */
export function treeOf(root: number, entries: readonly ProcessEntry[]): number[] {
	// The idle process and the system are no session's.
	if (!Number.isInteger(root) || root <= 4) return [];
	const children = childrenOf(entries);
	const found = new Set<number>();
	if (entries.some(entry => entry.pid === root)) found.add(root);
	const queue = [root];
	while (queue.length > 0) {
		for (const child of children.get(queue.shift()!) ?? []) {
			if (child === root || found.has(child)) continue;
			found.add(child);
			queue.push(child);
		}
	}
	return [...found];
}

const TH32CS_SNAPPROCESS = 0x2;
/** PROCESSENTRY32W on 64-bit Windows: its size, and where the two ids are. */
const ENTRY_SIZE = 568;
const PID_OFFSET = 8;
const PARENT_OFFSET = 32;

let calls: ReturnType<typeof load> | null = null;

function load() {
	return dlopen("kernel32.dll", {
		CreateToolhelp32Snapshot: { args: [FFIType.u32, FFIType.u32], returns: FFIType.i64 },
		Process32FirstW: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
		Process32NextW: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
		CloseHandle: { args: [FFIType.i64], returns: FFIType.i32 },
	}).symbols;
}

/** kernel32's calls, or null where there is none. */
function kernel(): ReturnType<typeof load> | null {
	try {
		calls ??= load();
		return calls;
	} catch {
		return null;
	}
}

/** Every entry of an open snapshot. */
function entriesOf(kernel32: ReturnType<typeof load>, snapshot: bigint): ProcessEntry[] {
	const entry = new Uint8Array(ENTRY_SIZE);
	const view = new DataView(entry.buffer);
	view.setUint32(0, ENTRY_SIZE, true);
	const entries: ProcessEntry[] = [];
	for (let more = kernel32.Process32FirstW(snapshot, ptr(entry)); more; more = kernel32.Process32NextW(snapshot, ptr(entry))) {
		entries.push({ pid: view.getUint32(PID_OFFSET, true), parent: view.getUint32(PARENT_OFFSET, true) });
	}
	return entries;
}

/** Every process running now, on Windows. Null when the snapshot cannot be taken, as anywhere else. */
export function processSnapshot(): ProcessEntry[] | null {
	const kernel32 = kernel();
	if (kernel32 === null) return null;
	const snapshot = kernel32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
	if (snapshot <= 0n) return null;
	try {
		return entriesOf(kernel32, snapshot);
	} finally {
		kernel32.CloseHandle(snapshot);
	}
}

/** `root`'s tree as it runs now, or null when the processes cannot be listed. */
export function processTree(root: number, snapshot: () => ProcessEntry[] | null = processSnapshot): number[] | null {
	const entries = snapshot();
	return entries === null ? null : treeOf(root, entries);
}

/** Which of `pids` still run, by a snapshot; all of them when none can be taken. */
export function stillRunning(pids: readonly number[], snapshot: () => ProcessEntry[] | null = processSnapshot): number[] {
	const entries = snapshot();
	if (entries === null) return [...pids];
	const running = new Set(entries.map(entry => entry.pid));
	return pids.filter(pid => running.has(pid));
}

/** End each of these processes at once. One that is gone already is skipped. */
function terminate(pids: readonly number[]): void {
	for (const pid of pids) {
		try {
			// On Windows any signal ends the process.
			process.kill(pid, "SIGKILL");
		} catch {
			// Gone already.
		}
	}
}

/**
 * Windows: a session's processes are the shell's tree. Closing the pseudo
 * console is the hang-up, so there is nothing to signal before the wait;
 * after it, the tree as it was when the session was closed is ended too, as
 * a process whose parent ended has left the tree by then.
 */
export function windowsSessionProcesses(snapshot: () => ProcessEntry[] | null = processSnapshot): SessionProcesses {
	const members = (leader: { pid: number; leftovers: number[] | null }): number[] | null => {
		const tree = processTree(leader.pid, snapshot);
		if (tree === null || leader.leftovers === null) return tree;
		return tree.filter(pid => leader.leftovers!.includes(pid));
	};
	return {
		members,
		leftAt: pid => (processTree(pid, snapshot) ?? []).filter(member => member !== pid),
		hangUp: () => {},
		kill: terminate,
		signalGroup: () => {},
		watchEnd(leader) {
			const before = members(leader) ?? [];
			return () => stillRunning(before, snapshot);
		},
	};
}
