// Reads what strace (`TRACE_ARGS`) wrote, one file for each process and thread: the files read or looked for, the
// folders opened, the programs started, and the network reached (docs/test-records.md).

/** What strace is asked to write, one file for each process and thread. */
export const TRACE_ARGS = ["-ff", "-qq", "-s", "1024", "--seccomp-bpf", "-yy", "-e", "trace=%file,execve,chdir,fchdir,connect,clone,clone3,fork,vfork,io_uring_setup", "-e", "signal=none"];

export type TraceEvent =
	/** A file opened to be read, or one looked at, and so there, without being opened. */
	| { kind: "read" | "check"; path: string }
	| { kind: "missing"; path: string }
	/** A folder that was opened, as listing it does. */
	| { kind: "list"; path: string }
	| { kind: "run"; path: string; args: string[] }
	/** A process or thread started, by its id, in the folder `cwd`. */
	| { kind: "start"; pid: number; cwd: string }
	/** A socket that leaves this machine or looks a name up, or a local socket by its path. */
	/** `probe`: a UDP connect to a name server elsewhere, which Chrome also makes only to ask which route it would take. */
	| { kind: "connect"; address: string; probe?: true; by?: string }
	| { kind: "socket"; path: string }
	/** Files were opened in a way strace does not see. */
	| { kind: "unseen"; call: string };

const ESCAPES: Record<string, number> = { n: 10, t: 9, r: 13, v: 11, f: 12, "\"": 34, "\\": 92 };

/** A string as strace prints it, with its C escapes, as the text it stands for. */
export function unescapeTraced(text: string): string {
	if (!text.includes("\\")) return text;
	const bytes: number[] = [];
	for (const [, octal, escaped, plain] of text.matchAll(/\\([0-7]{1,3})|\\(.)|([^\\]+)/g)) {
		if (octal !== undefined) bytes.push(parseInt(octal, 8));
		else if (escaped !== undefined) bytes.push(ESCAPES[escaped] ?? escaped.charCodeAt(0));
		else bytes.push(...Buffer.from(plain!));
	}
	return Buffer.from(bytes).toString();
}

const QUOTED = /"((?:[^"\\]|\\.)*)"/;
/** A call's name, the folder its path is relative to when it names one, and the rest of the line. */
const CALL = /^(\w+)\((?:(?:AT_FDCWD|-?\d+)<((?:[^<>\\]|\\.)*)>(?:\(deleted\))?, )?(.*)$/;
/** The result strace gives after the last `) = `: a number, then an error's name when it failed. */
const RESULT = /\)\s+= (-?\d+)(?:<[^\n]*>)?(?: (E[A-Z]+))?[^=]*$/;

function joined(folder: string, path: string): string {
	const parts: string[] = [];
	for (const part of (path.startsWith("/") ? path : `${folder}/${path}`).split("/")) {
		if (part === "..") parts.pop();
		else if (part !== "" && part !== ".") parts.push(part);
	}
	return `/${parts.join("/")}`;
}

/**
 * What a `connect` call reached: a TCP address beyond this machine, a name
 * server (port 53, also on this machine, which looks a name up elsewhere), or
 * the path of a local socket. A UDP connect to anything else sends nothing.
 */
function connected(line: string): TraceEvent | null {
	const local = /sa_family=AF_UNIX, sun_path="((?:[^"\\]|\\.)*)"/.exec(line);
	if (local) return { kind: "socket", path: unescapeTraced(local[1]!) };
	const address = /inet_addr\("([^"]+)"\)|inet_pton\(AF_INET6, "([^"]+)"/.exec(line);
	const host = address?.[1] ?? address?.[2];
	return host === undefined ? null : reached(host, /htons\(53\)/.test(line), /^connect\(\d+<TCP/.test(line));
}

function reached(address: string, nameServer: boolean, tcp: boolean): TraceEvent | null {
	const loopback = /^(127\.|::1$|::ffff:127\.|0\.0\.0\.0$|::$)/.test(address);
	if (loopback) return nameServer ? { kind: "connect", address } : null;
	if (tcp) return { kind: "connect", address };
	return nameServer ? { kind: "connect", address, probe: true } : null;
}

const OPENED = /\)\s+= \d+<(\/(?:[^<>\\]|\\.)*)>$/;
const STARTED = /^(?:clone3?|v?fork)\(.*\)\s+= (\d+)/;

const LOOKS = new Set(["stat", "lstat", "newfstatat", "statx", "access", "faccessat", "faccessat2", "readlink", "readlinkat", "statfs"]);

/** What a call that opened `path` says, when it opened it to read. */
function opened(path: string, flags: string): TraceEvent | null {
	if (flags.includes("O_DIRECTORY")) return { kind: "list", path };
	return flags.includes("O_WRONLY") ? null : { kind: "read", path };
}

/** The path a call was about, made absolute, or null. */
function pathOf(folder: string, rest: string): { path: string; after: string } | null {
	const quoted = QUOTED.exec(rest);
	// An empty path is about the file a number stands for, which was opened by name before.
	if (!quoted || quoted[1] === "") return null;
	return { path: joined(folder, unescapeTraced(quoted[1]!)), after: rest.slice(quoted.index + quoted[0].length) };
}

/** The arguments in what follows a program's path in an `execve` line. */
function argsOf(after: string): string[] {
	const list = /^, \[(.*?)\](?:\.\.\.)?, /.exec(after)?.[1] ?? "";
	return [...list.matchAll(new RegExp(QUOTED, "g"))].map(match => unescapeTraced(match[1]!));
}

function event(name: string, path: string, after: string, failed: string | undefined): TraceEvent | null {
	if (failed !== undefined) return failed === "ENOENT" ? { kind: "missing", path } : null;
	if (name === "execve") return { kind: "run", path, args: argsOf(after) };
	if (name === "openat" || name === "openat2" || name === "open") return opened(path, after);
	// Looking at a folder says it is there, which the files in it say too.
	return LOOKS.has(name) && !after.includes("S_IFDIR") ? { kind: "check", path } : null;
}

/** A process or thread as its trace goes: the folder it is in, and what it has done. */
interface Traced {
	cwd: string;
	events: TraceEvent[];
}

/** What an open reached: where the file really is, when a link led there. -yy gives it with the number the open answers. */
function behindLink(line: string, found: TraceEvent): TraceEvent | null {
	const real = OPENED.exec(line)?.[1];
	if (real === undefined || (found.kind !== "read" && found.kind !== "list")) return null;
	const path = unescapeTraced(real);
	return path === found.path ? null : { kind: found.kind, path };
}

/** A call about a path, relative to `folder` when it names one. */
function aboutPath(line: string, name: string, folder: string | undefined, rest: string, traced: Traced): void {
	if (line.startsWith(`${name}(AT_FDCWD<`)) traced.cwd = unescapeTraced(folder!);
	const about = pathOf(folder === undefined ? traced.cwd : unescapeTraced(folder), rest);
	const result = RESULT.exec(line);
	if (!about || !result) return;
	if (name === "chdir") {
		if (result[1] === "0") traced.cwd = about.path;
		return;
	}
	const found = event(name, about.path, about.after, result[2]);
	if (found) traced.events.push(...[found, behindLink(line, found)].filter(each => each !== null));
}

/** A call that names a path or an address. */
function called(line: string, traced: Traced): void {
	const call = CALL.exec(line);
	if (!call) return;
	const [, name, folder, rest] = call as unknown as [string, string, string | undefined, string];
	if (name !== "connect") return aboutPath(line, name, folder, rest, traced);
	const reached = connected(line);
	if (reached) traced.events.push(reached);
}

/** One line: a process or thread started, a folder taken by a number, which -yy names, or another call. */
function lineOf(line: string, traced: Traced): void {
	const started = STARTED.exec(line);
	const moved = /^fchdir\(\d+<((?:[^<>\\]|\\.)*)>.*= 0$/.exec(line);
	if (started) traced.events.push({ kind: "start", pid: Number(started[1]), cwd: traced.cwd });
	else if (moved) traced.cwd = unescapeTraced(moved[1]!);
	else if (line.startsWith("io_uring_setup(")) traced.events.push({ kind: "unseen", call: "io_uring" });
	else called(line, traced);
}

/** The events of one process's or thread's trace, which started in the folder `cwd`. */
export function traceEvents(text: string, cwd: string): TraceEvent[] {
	const traced: Traced = { cwd, events: [] };
	for (const line of text.split("\n")) lineOf(line, traced);
	return traced.events;
}

/** Whether a program is Bun, or Chrome. */
const isBun = (program: string): boolean => /(^|\/)bunx?$/.test(program);
const isChrome = (program: string): boolean => /(^|\/)[^/]*(chrome|chromium|headless_shell)[^/]*$/.test(program);

/** Whether an event of a process running `program` says something of the test. */
function kept(event: TraceEvent, program: string, quiet: boolean): boolean {
	if (event.kind === "connect") return !(event.probe && isChrome(program));
	return event.kind !== "list" || !quiet || !isBun(program);
}

/**
 * The events of a whole run, from the trace of each process and thread by its
 * id, `cwd` being where the run started. A thread, and a process until it
 * starts a program, is its parent's program, and starts in its parent's folder.
 *
 * Folders opened by a Bun process that told of its own listings (`told`, by
 * process id) are left out: Bun's module resolver reads every folder it
 * imports from, so what such a process lists is told by the preload instead.
 */
export function runEvents(traces: Map<number, string>, cwd: string, told: ReadonlySet<number>): TraceEvent[] {
	const left = new Map(traces);
	const children = new Set([...traces.values()].flatMap(text => text.split("\n").flatMap(line => STARTED.exec(line)?.[1] ?? [])).map(Number));
	const events: TraceEvent[] = [];
	const visit = (pid: number, inherited: string, folder: string, silent: boolean) => {
		let program = inherited;
		let quiet = silent;
		const text = left.get(pid);
		if (text === undefined) return;
		left.delete(pid);
		for (const event of traceEvents(text, folder)) {
			if (event.kind === "start") visit(event.pid, program, event.cwd, quiet);
			// A connection is named with its program, to say in the record who made it.
			else if (kept(event, program, quiet)) events.push(event.kind === "connect" ? { ...event, by: program.slice(program.lastIndexOf("/") + 1) || "a test process" } : event);
			if (event.kind === "run") {
				// Chrome starts its helpers as /proc/self/exe: still the same program.
				if (event.path !== "/proc/self/exe") program = event.path;
				quiet = told.has(pid);
			}
		}
	};
	for (const pid of [...left.keys()]) if (!children.has(pid)) visit(pid, "", cwd, false);
	// A process whose start was not written, as when its parent was killed during it.
	for (const pid of [...left.keys()]) visit(pid, "", cwd, false);
	return events;
}
