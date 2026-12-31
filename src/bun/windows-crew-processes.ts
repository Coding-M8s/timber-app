/**
 * The `timber crew ask` commands running on Windows (issue 1591), read-only
 * and in this process through the system's own calls (`bun:ffi`), never by
 * starting a program. Windows has no /proc: each process is opened for its
 * command line only, and one whose arguments are `crew ask` is opened again
 * to read its working folder and environment from its process parameters.
 *
 * GH-1592 brings a fuller reader of Windows processes
 * (src/bun/windows-processes.ts); once both are in, this one should use it.
 */
import { FFIType, dlopen, ptr } from "bun:ffi";

/** One running command whose arguments hold `crew ask`. */
export interface AskProcess {
	/** Its process id and start, which tell it apart from a later process given the same id. */
	key: string;
	argv: readonly string[];
	/** Its working folder, or null when it cannot be read. */
	cwd: string | null;
	/** Its environment as `NAME=value` entries, or null when it cannot be read. */
	environment: readonly string[] | null;
}

/** The running `crew ask` commands, or null when the processes cannot be listed. */
export type ListAskProcesses = () => Promise<AskProcess[] | null>;

/**
 * A command line's arguments, as Windows' C runtime splits them: spaces and
 * tabs outside quotes part them, a quote opens or closes, two quotes inside
 * quotes give one, and backslashes are plain except before a quote, where
 * two give one and an odd one makes the quote plain. The first argument
 * takes no escapes: it runs to its closing quote, or to a space or tab.
 */
export function commandLineArguments(line: string): string[] {
	const first = line.startsWith("\"") ? /^"([^"]*)"?/.exec(line)! : /^[^ \t]*/.exec(line)!;
	const argv = [first[1] ?? first[0]];
	let at = first[0].length;
	for (;;) {
		while (line[at] === " " || line[at] === "\t") at += 1;
		if (at >= line.length) return argv;
		const [argument, end] = argumentAt(line, at);
		argv.push(argument);
		at = end;
	}
}

/** One argument after the first, from `at`: its text and where it ends. */
function argumentAt(line: string, start: number): [string, number] {
	let argument = "";
	let quoted = false;
	let at = start;
	while (at < line.length && (quoted || (line[at] !== " " && line[at] !== "\t"))) {
		const step = stepAt(line, at, quoted);
		argument += step.text;
		at = step.end;
		quoted = step.quoted;
	}
	return [argument, at];
}

/** What a run of backslashes, a quote, or one other character at `at` gives, where reading goes on, and whether a quote is then open. */
function stepAt(line: string, at: number, quoted: boolean): { text: string; end: number; quoted: boolean } {
	const slashes = /^\\*/.exec(line.slice(at))![0].length;
	if (slashes > 0) {
		const end = at + slashes;
		if (line[end] !== "\"") return { text: "\\".repeat(slashes), end, quoted };
		const plainQuote = slashes % 2 === 1;
		return { text: "\\".repeat(Math.floor(slashes / 2)) + (plainQuote ? "\"" : ""), end: plainQuote ? end + 1 : end, quoted };
	}
	if (line[at] !== "\"") return { text: line[at]!, end: at + 1, quoted };
	// Inside quotes, two quotes give one.
	return quoted && line[at + 1] === "\"" ? { text: "\"", end: at + 2, quoted } : { text: "", end: at + 1, quoted: !quoted };
}

/** Whether a command line may be a `crew ask`, before it is split. */
const mayAsk = (line: string) => /\bcrew\b/.test(line) && /\bask\b/.test(line);

/** Whether arguments are a `crew ask`, as Timber reads its own. */
const asks = (argv: readonly string[]) => argv.some((each, at) => each === "crew" && argv[at + 1] === "ask");

const TH32CS_SNAPPROCESS = 2;
/** Where the process id is in a PROCESSENTRY32W, and how large one is. */
const ENTRY_PID = 8;
const ENTRY_SIZE = 568;
const PROCESS_VM_READ = 0x10;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const PROCESS_BASIC_INFORMATION = 0;
const PROCESS_COMMAND_LINE_INFORMATION = 60;
/** Where the process parameters are in a 64-bit PEB, and where the folder and environment are in them. */
const PEB_PARAMETERS = 0x20n;
const PARAMETERS_SIZE = 0x400;
const PARAMETERS_FOLDER = 0x38;
const PARAMETERS_ENVIRONMENT = 0x80;
const PARAMETERS_ENVIRONMENT_SIZE = 0x3f0;
const ENVIRONMENT_LIMIT = 1024 * 1024;
/** Room for the longest command line Windows allows (32,767 characters) after its UNICODE_STRING, read into one buffer kept for every process. */
const commandLineBuffer = new Uint8Array(16 + 65_536);
/** How many processes are read between two turns of the main thread: a busy system takes some milliseconds for each. */
const PROCESSES_AT_ONCE = 16;

function openCalls() {
	const kernel32 = dlopen("kernel32.dll", {
		CreateToolhelp32Snapshot: { args: [FFIType.u32, FFIType.u32], returns: FFIType.i64_fast },
		Process32FirstW: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
		Process32NextW: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
		OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.i64_fast },
		CloseHandle: { args: [FFIType.i64], returns: FFIType.i32 },
		GetProcessTimes: { args: [FFIType.i64, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
		ReadProcessMemory: { args: [FFIType.i64, FFIType.u64, FFIType.ptr, FFIType.u64, FFIType.ptr], returns: FFIType.i32 },
	});
	const ntdll = dlopen("ntdll.dll", {
		NtQueryInformationProcess: { args: [FFIType.i64, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
	});
	return { ...kernel32.symbols, ...ntdll.symbols };
}

type Calls = ReturnType<typeof openCalls>;

const wide = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("utf16le");

function withProcess<T>(calls: Calls, pid: number, access: number, use: (handle: number) => T): T | null {
	const handle = Number(calls.OpenProcess(access, 0, pid));
	if (handle === 0) return null;
	try {
		return use(handle);
	} finally {
		calls.CloseHandle(handle);
	}
}

/** The ids of every process now, or null. */
function pidsWith(calls: Calls): number[] | null {
	const snapshot = Number(calls.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0));
	if (snapshot === 0 || snapshot === -1) return null;
	try {
		const entry = new Uint8Array(ENTRY_SIZE);
		const view = new DataView(entry.buffer);
		view.setUint32(0, ENTRY_SIZE, true);
		const pids: number[] = [];
		for (let more = calls.Process32FirstW(snapshot, entry); more !== 0; more = calls.Process32NextW(snapshot, entry)) pids.push(view.getUint32(ENTRY_PID, true));
		return pids;
	} finally {
		calls.CloseHandle(snapshot);
	}
}

/** The command line of an opened process: a UNICODE_STRING whose text follows it in the same buffer. */
function commandLineOf(calls: Calls, handle: number): string | null {
	const buffer = commandLineBuffer;
	if (calls.NtQueryInformationProcess(handle, PROCESS_COMMAND_LINE_INFORMATION, buffer, buffer.length, null) !== 0) return null;
	const view = new DataView(buffer.buffer);
	const start = Number(view.getBigUint64(8, true) - BigInt(ptr(buffer)));
	const length = view.getUint16(0, true);
	return start < 0 || start + length > buffer.length ? null : wide(buffer.subarray(start, start + length));
}

function startOf(calls: Calls, handle: number): string {
	const times = new BigUint64Array(4);
	return calls.GetProcessTimes(handle, ptr(times), ptr(times, 8), ptr(times, 16), ptr(times, 24)) === 0 ? "" : String(times[0]);
}

function memoryOf(calls: Calls, handle: number, address: bigint, size: number): Uint8Array | null {
	if (address === 0n || size <= 0) return null;
	const buffer = new Uint8Array(size);
	return calls.ReadProcessMemory(handle, address, buffer, BigInt(size), null) === 0 ? null : buffer;
}

/** Where an opened process's PEB is, or null. */
function pebOf(calls: Calls, handle: number): bigint | null {
	const basic = new Uint8Array(48);
	return calls.NtQueryInformationProcess(handle, PROCESS_BASIC_INFORMATION, basic, basic.length, null) === 0 ? new DataView(basic.buffer).getBigUint64(8, true) : null;
}

/** Reads `size` bytes at `address` of a process, or gives null. */
export type MemoryReader = (address: bigint, size: number) => Uint8Array | null;

/** What the reader asks of the system: the real calls on Windows, and a stand-in in tests. */
export interface ProcessCalls {
	/** The ids of every process now, or null. */
	pids(): number[] | null;
	/** A process's command line, or null when it cannot be opened or read. */
	commandLine(pid: number): string | null;
	/** Runs `use` while the process is open for reading, with its memory, its PEB's address, and its start; null when it cannot be opened. */
	readMemory<T>(pid: number, use: (memory: MemoryReader, peb: bigint | null, started: string) => T): T | null;
}

const NOTHING_READ = { cwd: null, environment: null };

/** A 64-bit address read from memory, or null. */
function addressAt(memory: MemoryReader, at: bigint): bigint | null {
	const bytes = memory(at, 8);
	return bytes === null ? null : new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(0, true);
}

/** The UNICODE_STRING at `at` of the process parameters, read from memory, or null. */
function textAt(memory: MemoryReader, view: DataView, at: number, length: number): string | null {
	const bytes = memory(view.getBigUint64(at, true), length);
	return bytes === null ? null : wide(bytes);
}

/** The working folder and environment entries of a 64-bit process whose PEB is at `peb`, from its process parameters; each null when it cannot be read. */
export function parametersWith(memory: MemoryReader, peb: bigint | null): { cwd: string | null; environment: string[] | null } {
	const at = peb === null ? null : addressAt(memory, peb + PEB_PARAMETERS);
	const parameters = at === null ? null : memory(at, PARAMETERS_SIZE);
	if (parameters === null) return NOTHING_READ;
	const view = new DataView(parameters.buffer, parameters.byteOffset);
	const environment = textAt(memory, view, PARAMETERS_ENVIRONMENT, Math.min(Number(view.getBigUint64(PARAMETERS_ENVIRONMENT_SIZE, true)), ENVIRONMENT_LIMIT));
	return {
		cwd: textAt(memory, view, PARAMETERS_FOLDER + 8, view.getUint16(PARAMETERS_FOLDER, true)),
		environment: environment === null ? null : environment.split("\0").filter(each => each !== ""),
	};
}

/** One process, when its command line is a `crew ask`; its folder and environment stay null when it lets this user read no more than that. */
export function askOf(calls: ProcessCalls, pid: number): AskProcess | null {
	const line = calls.commandLine(pid);
	if (line === null || !mayAsk(line)) return null;
	const argv = commandLineArguments(line);
	if (!asks(argv)) return null;
	const read = calls.readMemory(pid, (memory, peb, started) => ({ key: `${pid}:${started}`, ...parametersWith(memory, peb) }));
	return { argv, ...(read ?? { key: `${pid}:`, ...NOTHING_READ }) };
}

/** The running `crew ask` commands, read with `calls`, letting the main thread run between every few processes, as a busy system takes some milliseconds for each. */
export function askProcessesWith(calls: ProcessCalls): ListAskProcesses {
	return async () => {
		const pids = calls.pids();
		if (pids === null) return null;
		const found: AskProcess[] = [];
		for (const [at, pid] of pids.entries()) {
			if (at % PROCESSES_AT_ONCE === PROCESSES_AT_ONCE - 1) await new Promise(resolve => setImmediate(resolve));
			const ask = askOf(calls, pid);
			if (ask !== null) found.push(ask);
		}
		return found;
	};
}

/** The system's own calls behind `ProcessCalls`. */
function systemCalls(calls: Calls): ProcessCalls {
	return {
		pids: () => pidsWith(calls),
		commandLine: pid => withProcess(calls, pid, PROCESS_QUERY_LIMITED_INFORMATION, handle => commandLineOf(calls, handle)),
		readMemory: (pid, use) => withProcess(calls, pid, PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, handle =>
			use((address, size) => memoryOf(calls, handle, address, size), pebOf(calls, handle), startOf(calls, handle))),
	};
}

let calls: Calls | null | undefined;

/** The running `crew ask` commands of this Windows machine, or null where the system's calls cannot be loaded. */
export function windowsAskProcesses(): ListAskProcesses | null {
	if (calls === undefined) {
		try {
			calls = openCalls();
		} catch {
			calls = null;
		}
	}
	return calls === null ? null : askProcessesWith(systemCalls(calls));
}
