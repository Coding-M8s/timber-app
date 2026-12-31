import { readFileSync, readdirSync, readlinkSync } from "node:fs";
import { basename } from "node:path";
import type { ForegroundProcess } from "../shared/typed-agent";

/**
 * The programs in a terminal's foreground, on Linux, from /proc. A shell
 * hands the terminal to the process group of the job it runs in front, and
 * the terminal's foreground group (`tpgid` in the shell's
 * /proc/<pid>/stat) names it. While the shell waits at its prompt the
 * group is its own, and nothing is in front of it.
 *
 * Read-only and synchronous. It runs at quit (see ./session-layout.ts), and
 * for the Terminal chips' marks (see ./typed-watch.ts) through
 * `createForegroundWatch` whenever a shell printed or was typed into, which
 * reads only the shells' own stat files while nothing changed in front of
 * them.
 * Of a program's environment only the variables asked for are kept. Where
 * /proc cannot be read, such as on macOS, nothing is found, and a Terminal
 * chip comes back as a shell, as it did before. Windows reads the shell's
 * process tree instead (see ./windows-foreground.ts).
 */

/** The fields of /proc/<pid>/stat after the program's name, which may hold spaces and parentheses itself. */
function fieldsOfStat(stat: string): string[] | null {
	const end = stat.lastIndexOf(")");
	return end < 0 ? null : stat.slice(end + 1).trim().split(/\s+/);
}

/** What /proc/<pid>/stat says of a process: parent, process group, the terminal's foreground group, and its start in clock ticks after boot. */
export function readStat(stat: string): { parent: number; group: number; foreground: number; startTicks: string } | null {
	const fields = fieldsOfStat(stat);
	// state, parent, process group, session, terminal, foreground group, ... start time is the 20th.
	if (fields === null || fields.length < 20) return null;
	const [parent, group, foreground] = [Number(fields[1]), Number(fields[2]), Number(fields[5])];
	const startTicks = fields[19]!;
	if (![parent, group, foreground].every(Number.isInteger) || !/^\d+$/.test(startTicks)) return null;
	return { parent, group, foreground, startTicks };
}

/** The boot time in /proc/stat, in seconds since the epoch, or null. */
export function bootTimeOf(text: string): number | null {
	const match = /^btime (\d+)$/m.exec(text);
	return match === null ? null : Number(match[1]);
}

/**
 * Only the named variables of an environment whose entries end in NUL: the
 * text of /proc/<pid>/environ, or a Windows environment block. With
 * `ignoreCase`, as Windows reads names, a variable is kept under the name
 * asked for whatever its case.
 */
export function pickEnvironment(text: string, names: ReadonlySet<string>, ignoreCase = false): Record<string, string> {
	const picked: Record<string, string> = Object.create(null);
	const asked = new Map([...names].map(name => [ignoreCase ? name.toUpperCase() : name, name]));
	for (const entry of text.split("\0")) {
		const equals = entry.indexOf("=");
		if (equals <= 0) continue;
		const name = asked.get(ignoreCase ? entry.slice(0, equals).toUpperCase() : entry.slice(0, equals));
		if (name !== undefined) picked[name] = entry.slice(equals + 1);
	}
	return picked;
}

/** Clock ticks per second as /proc counts them: USER_HZ, 100 on every Linux the app runs on. */
const TICKS_PER_SECOND = 100;

function readText(path: string): string | null {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return null;
	}
}

function readLink(path: string): string | null {
	try {
		return readlinkSync(path);
	} catch {
		return null;
	}
}

/** One process in full, or null when it ended meanwhile. */
function readProcess(proc: string, pid: number, stat: NonNullable<ReturnType<typeof readStat>>, bootTime: number | null, variables: ReadonlySet<string>): ForegroundProcess | null {
	const cmdline = readText(`${proc}/${pid}/cmdline`);
	if (cmdline === null) return null;
	const argv = cmdline.split("\0");
	if (argv.at(-1) === "") argv.pop();
	const environ = readText(`${proc}/${pid}/environ`);
	return {
		pid,
		parent: stat.parent,
		argv,
		realPath: readLink(`${proc}/${pid}/exe`),
		cwd: readLink(`${proc}/${pid}/cwd`),
		environment: environ === null ? null : pickEnvironment(environ, variables),
		startedAt: bootTime === null ? null : bootTime * 1000 + Math.round(Number(stat.startTicks) * 1000 / TICKS_PER_SECOND),
		startTicks: stat.startTicks,
	};
}

/**
 * For each terminal's leading process (its shell), the programs of the
 * group in front of it, in process id order. A shell at its prompt, or one
 * that cannot be read, is left out. `self` lists leading processes that
 * are themselves the program to read (an agent the app started in place of
 * the shell): each gives just itself. One pass over /proc for all of them.
 */
export function readForeground(leaders: readonly number[], variables: ReadonlySet<string>, self: readonly number[] = [], proc = "/proc"): Map<number, ForegroundProcess[]> {
	const found = new Map<number, ForegroundProcess[]>();
	if (leaders.length === 0 && self.length === 0) return found;
	const read = { proc, bootTime: bootTimeOf(readText(`${proc}/stat`) ?? ""), variables };
	const groups = foregroundGroups(proc, leaders);
	for (const pid of self) {
		const stat = statAt(proc, pid);
		const process = stat === null ? null : readProcess(proc, pid, stat, read.bootTime, variables);
		if (process !== null) found.set(pid, [process]);
	}
	if (groups.size > 0) readGroups(read, groups, found);
	return found;
}

/** What /proc/<pid>/stat says of a process, or null when it cannot be read. */
function statAt(proc: string, pid: number | string): ReturnType<typeof readStat> {
	const text = readText(`${proc}/${pid}/stat`);
	return text === null ? null : readStat(text);
}

/**
 * Whether a shell itself has its terminal's foreground, so it runs nothing in
 * front of it, or null where that cannot be read, as on macOS and Windows.
 */
export function shellInFront(leader: number, proc = "/proc"): boolean | null {
	const stat = statAt(proc, leader);
	return stat === null || stat.foreground <= 0 ? null : stat.foreground === stat.group;
}

/**
 * Whether bash reads what is typed into a terminal: its leader is bash and
 * has the foreground. The leader's program is read from /proc, since a shell
 * can be bash under another name (`/bin/sh`), or have gone on as another one
 * (`exec fish` in a startup file). Where that cannot be read, as on macOS,
 * the name of the shell that was started tells.
 */
export function bashInFront(leader: number, shell: string, proc = "/proc"): boolean {
	return shellInFront(leader, proc) !== false && basename(readLink(`${proc}/${leader}/exe`) ?? shell) === "bash";
}

/** The leader that each foreground group is in front of. A shell at its prompt, or one that cannot be read, has none. */
function foregroundGroups(proc: string, leaders: readonly number[]): Map<number, number> {
	const groups = new Map<number, number>();
	for (const leader of leaders) {
		const stat = statAt(proc, leader);
		if (stat === null || stat.foreground <= 0 || stat.foreground === stat.group) continue;
		groups.set(stat.foreground, leader);
	}
	return groups;
}

/** Add to `found`, under its leader, each process of the foreground groups, in process id order: one pass over /proc. */
function readGroups(read: { proc: string; bootTime: number | null; variables: ReadonlySet<string> }, groups: ReadonlyMap<number, number>, found: Map<number, ForegroundProcess[]>): void {
	let entries: string[];
	try {
		entries = readdirSync(read.proc);
	} catch {
		return;
	}
	for (const entry of entries.filter(name => /^\d+$/.test(name)).sort((one, other) => Number(one) - Number(other))) {
		const stat = statAt(read.proc, entry);
		const leader = stat === null ? undefined : groups.get(stat.group);
		if (stat === null || leader === undefined) continue;
		const process = readProcess(read.proc, Number(entry), stat, read.bootTime, read.variables);
		if (process !== null) found.set(leader, [...found.get(leader) ?? [], process]);
	}
}

/**
 * How long after its first read a group that came in front of its shell is
 * read again, in milliseconds. A program can start or end inside a group
 * that stays (`npx claude` that first downloads, or a script that runs the
 * agent and then something else). The wait doubles after each read, up to
 * `FOREGROUND_REFRESH_MS`: a group is read when it came in front, then
 * 0.5, 1.5, 3.5, 7.5, and 15.5 s after, then every 15 s, at the first check
 * that falls after each of those times.
 */
export const FOREGROUND_FIRST_REREAD_MS = 500;

/** The longest wait, in milliseconds, between two reads of a group that stays in front of its shell. */
export const FOREGROUND_REFRESH_MS = 15_000;

/**
 * How much early a check may come and still read a group due again: a timer
 * set for the moment a group is due can fire a fraction of a millisecond
 * before it, and the reread would then wait for the check after.
 */
const DUE_EARLY_MS = 20;

/** How long a watch keeps what it read for a shell no check asked about, in milliseconds: longer than the typed watch's safety check, which asks every shell. */
const FORGET_UNASKED_MS = 60_000;

/** What a watch last read in front of one shell: the group, its programs, how often it was read, when it is due again, and when a check last asked for the shell. */
interface Fronted {
	group: number;
	processes: ForegroundProcess[];
	reads: number;
	dueAt: number;
	askedAt: number;
}

/**
 * `readForeground` for a check that runs again and again, with no
 * environment variables: each call reads the stat files of the shells it
 * is given, and lists /proc only for a group that is new in front of its
 * shell, or one whose time to be read again came. A new group is read again
 * soon, as its programs may still be starting (a shell gives the terminal
 * to the group before its program runs, and a script's interpreter can
 * stand where the program will be), then ever less often, up to every
 * `FOREGROUND_REFRESH_MS`. A call may ask for only some of the shells: it
 * returns only those, and keeps what it read for the others until no call
 * asked for them in a minute. Not for the read at quit, which must be
 * exact.
 */
export function createForegroundWatch(proc = "/proc", now: () => number = () => performance.now()): (leaders: readonly number[]) => Map<number, ForegroundProcess[]> {
	const fronted = new Map<number, Fronted>();
	return leaders => {
		const time = now();
		const groups = foregroundGroups(proc, leaders);
		const inFront = new Set(groups.values());
		// A shell asked for with nothing in front is forgotten at once; one not asked for, only once it was left out a while.
		for (const leader of leaders) if (!inFront.has(leader)) fronted.delete(leader);
		for (const [leader, known] of fronted) if (!inFront.has(leader) && time - known.askedAt > FORGET_UNASKED_MS) fronted.delete(leader);
		const due = dueGroups(fronted, groups, time);
		if (due.size > 0) readDue(proc, fronted, due, time);
		const found = new Map<number, ForegroundProcess[]>();
		for (const leader of inFront) {
			const known = fronted.get(leader)!;
			known.askedAt = time;
			if (known.processes.length > 0) found.set(leader, known.processes);
		}
		return found;
	};
}

/** The groups to read now: new in front of their shell, or due again. */
function dueGroups(fronted: Map<number, Fronted>, groups: ReadonlyMap<number, number>, time: number): Map<number, number> {
	const due = new Map<number, number>();
	for (const [group, leader] of groups) {
		const known = fronted.get(leader);
		if (known === undefined || known.group !== group || known.dueAt <= time + DUE_EARLY_MS) due.set(group, leader);
	}
	return due;
}

/** Read the due groups in one pass over /proc and keep what was found, an empty group too. */
function readDue(proc: string, fronted: Map<number, Fronted>, due: ReadonlyMap<number, number>, time: number): void {
	const found = new Map<number, ForegroundProcess[]>();
	readGroups({ proc, bootTime: bootTimeOf(readText(`${proc}/stat`) ?? ""), variables: new Set() }, due, found);
	for (const [group, leader] of due) {
		const known = fronted.get(leader);
		const reads = known?.group === group ? known.reads + 1 : 1;
		fronted.set(leader, { group, processes: found.get(leader) ?? [], reads, dueAt: time + waitAfter(reads), askedAt: time });
	}
}

/** How long after a group's `reads`th read it is read again: 0.5 s after the first, doubling, up to `FOREGROUND_REFRESH_MS`. */
function waitAfter(reads: number): number {
	return Math.min(FOREGROUND_FIRST_REREAD_MS * 2 ** (reads - 1), FOREGROUND_REFRESH_MS);
}
