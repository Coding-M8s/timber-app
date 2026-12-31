import { FFIType, dlopen, ptr } from "bun:ffi";
import type { ForegroundProcess } from "../shared/typed-agent";
import { pickEnvironment } from "./foreground";

/**
 * The processes of Windows, read-only and in this process, through the
 * system's own calls (`bun:ffi`), never by starting a program. Windows has
 * no /proc: one call (`NtQuerySystemInformation`) lists every process with
 * its parent and its start, and each process asked about in full is opened
 * for reading only, for the file it runs, its command line, and, from its
 * process parameters, its working folder and its environment.
 *
 * A process tree is built from a root process (a terminal's shell) with
 * `processTree`. Windows keeps a parent's id after the parent ended, and
 * gives the id to a new process later, so a child counts only when it did
 * not start before its parent.
 *
 * Used for the agents typed into a terminal (see ./windows-foreground.ts),
 * and meant for any other reading of a session's processes on Windows. A
 * process that cannot be opened, such as one run as administrator, gives
 * only what the list knows: its name, parent, and start.
 */

/** One process as the list gives it. */
export interface ProcessEntry {
	pid: number;
	/** The id of the process that started it, which may have ended since, and whose id may be another process's now. */
	parent: number;
	/** The name of the file it runs, such as `claude.exe`. */
	name: string;
	/** When it started, as a FILETIME (100 ns steps since 1601), or null when not known. */
	started: bigint | null;
}

/** What reads the processes: the system's own calls in the app, and a stand-in in tests. */
export interface ProcessSystem {
	/** Every process now, or null when they cannot be listed. */
	list(): ProcessEntry[] | null;
	/** One process in full, with only `variables` of its environment. What cannot be read of it is null, and its arguments are then just its name. */
	read(entry: ProcessEntry, variables: ReadonlySet<string>): ForegroundProcess;
}

/** The FILETIME of the Unix epoch: 100 ns steps from 1601 to 1970. */
const EPOCH_FILETIME = 116_444_736_000_000_000n;

/** A FILETIME in milliseconds since the Unix epoch. */
export function epochMillisecondsOf(fileTime: bigint): number {
	return Number((fileTime - EPOCH_FILETIME) / 10_000n);
}

/** The console hosts that ConPTY or Windows can start beside a shell: never a program the person ran. */
const CONSOLE_HOSTS = new Set(["conhost.exe", "openconsole.exe"]);

/**
 * The processes started by `root`, and by those, in any number of steps, in
 * process id order, without the root itself and without console hosts. A
 * process whose parent's id it holds is left out when it started before
 * that parent, as the id then was another process's. A start that is not
 * known is not checked.
 */
export function processTree(entries: readonly ProcessEntry[], root: number): ProcessEntry[] {
	const children = childrenOf(entries);
	const startOf = new Map(entries.map(entry => [entry.pid, entry.started]));
	const found: ProcessEntry[] = [];
	const seen = new Set<number>([root]);
	const waiting: number[] = [root];
	for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
		const parentStart = startOf.get(next) ?? null;
		for (const child of children.get(next) ?? []) {
			if (seen.has(child.pid) || !inTree(child, parentStart)) continue;
			seen.add(child.pid);
			found.push(child);
			waiting.push(child.pid);
		}
	}
	return found.sort((one, other) => one.pid - other.pid);
}

/** The processes listed under each parent's id. */
function childrenOf(entries: readonly ProcessEntry[]): Map<number, ProcessEntry[]> {
	const children = new Map<number, ProcessEntry[]>();
	for (const entry of entries) {
		if (entry.pid === entry.parent || entry.pid === 0) continue;
		const siblings = children.get(entry.parent);
		if (siblings === undefined) children.set(entry.parent, [entry]);
		else siblings.push(entry);
	}
	return children;
}

/** Whether a process listed under a parent that started at `parentStart` is that parent's: no console host, and not started before it. */
function inTree(child: ProcessEntry, parentStart: bigint | null): boolean {
	if (CONSOLE_HOSTS.has(child.name.toLowerCase())) return false;
	return child.started === null || parentStart === null || child.started >= parentStart;
}

/**
 * Backslashes from `at`, as the C runtime reads them: escapes only before a
 * quote, where two give one and an odd one makes the quote plain. Returns
 * what they give and where reading goes on: at a quote they leave to be
 * read as one, or after the plain quote.
 */
function backslashesAt(line: string, at: number): { text: string; end: number } {
	let end = at;
	while (line[end] === "\\") end += 1;
	const count = end - at;
	if (line[end] !== "\"") return { text: "\\".repeat(count), end };
	const plain = count % 2 === 1;
	return { text: "\\".repeat(Math.floor(count / 2)) + (plain ? "\"" : ""), end: plain ? end + 1 : end };
}

/** The first argument of a command line, which Windows reads without escapes: quoted up to the next quote, else up to a space or a tab. Returns it and where the rest begins. */
function firstArgument(line: string): [string, number] {
	if (line.startsWith("\"")) {
		const end = line.indexOf("\"", 1);
		return end < 0 ? [line.slice(1), line.length] : [line.slice(1, end), end + 1];
	}
	const end = line.search(/[ \t]/);
	return end < 0 ? [line, line.length] : [line.slice(0, end), end];
}

/** What reading one more character, or run of backslashes, of an argument gives: its text, where reading goes on, and whether a quote is open. */
interface ArgumentStep {
	text: string;
	end: number;
	quoted: boolean;
}

/** One step of reading an argument at `index`, or null at a space or tab outside quotes, which ends it. */
function argumentStep(line: string, index: number, quoted: boolean): ArgumentStep | null {
	const char = line[index]!;
	if (char === "\\") return { ...backslashesAt(line, index), quoted };
	// Inside quotes, two quotes give one quote.
	if (char === "\"") return quoted && line[index + 1] === "\"" ? { text: "\"", end: index + 2, quoted } : { text: "", end: index + 1, quoted: !quoted };
	if (!quoted && (char === " " || char === "\t")) return null;
	return { text: char, end: index + 1, quoted };
}

/** One argument after the first, from `at`, as Windows' C runtime reads it. Returns it and where it ended. */
function nextArgument(line: string, at: number): [string, number] {
	let argument = "";
	let quoted = false;
	let index = at;
	while (index < line.length) {
		const step = argumentStep(line, index, quoted);
		if (step === null) break;
		argument += step.text;
		index = step.end;
		quoted = step.quoted;
	}
	return [argument, index];
}

/** The arguments of a Windows command line, split as `CommandLineToArgvW` and the C runtime split it. */
export function commandLineArguments(line: string): string[] {
	if (line === "") return [];
	const [first, rest] = firstArgument(line);
	const argv = [first];
	let index = rest;
	for (;;) {
		while (line[index] === " " || line[index] === "\t") index += 1;
		if (index >= line.length) return argv;
		const [argument, end] = nextArgument(line, index);
		argv.push(argument);
		index = end;
	}
}

/** A process's working folder as Windows keeps it, which ends in a backslash, without it, except for a drive's root (`C:\`). */
export function folderWithoutSeparator(folder: string): string {
	return folder.length > 3 && folder.endsWith("\\") ? folder.slice(0, -1) : folder;
}

const PROCESS_VM_READ = 0x10;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const SYSTEM_PROCESS_INFORMATION = 5;
/** Where the fields are in a 64-bit SYSTEM_PROCESS_INFORMATION. */
const ENTRY_NEXT = 0x00;
const ENTRY_CREATED = 0x20;
const ENTRY_NAME = 0x38;
const ENTRY_PID = 0x50;
const ENTRY_PARENT = 0x58;
/** The list's first size, about what 400 processes take with their threads; it grows when the processes do. */
const FIRST_LIST_SIZE = 1024 * 1024;
const PROCESS_BASIC_INFORMATION = 0;
const PROCESS_COMMAND_LINE_INFORMATION = 60;
/** Where the process parameters are in a 64-bit PEB, and where the folder and environment are in them. */
const PEB_PARAMETERS = 0x20n;
const PARAMETERS_SIZE = 0x400;
const PARAMETERS_FOLDER = 0x38;
const PARAMETERS_ENVIRONMENT = 0x80;
const PARAMETERS_ENVIRONMENT_SIZE = 0x3f0;
/** The longest environment read: Windows lets one hold far less in practice. */
const ENVIRONMENT_LIMIT = 1024 * 1024;
const STATUS_INFO_LENGTH_MISMATCH = 0xc0000004 | 0;
const STATUS_BUFFER_TOO_SMALL = 0xc0000023 | 0;

function openCalls() {
	const kernel32 = dlopen("kernel32.dll", {
		OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.i64_fast },
		CloseHandle: { args: [FFIType.i64], returns: FFIType.i32 },
		QueryFullProcessImageNameW: { args: [FFIType.i64, FFIType.u32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
		ReadProcessMemory: { args: [FFIType.i64, FFIType.u64, FFIType.ptr, FFIType.u64, FFIType.ptr], returns: FFIType.i32 },
	});
	const ntdll = dlopen("ntdll.dll", {
		NtQueryInformationProcess: { args: [FFIType.i64, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
		NtQuerySystemInformation: { args: [FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
	});
	return { ...kernel32.symbols, ...ntdll.symbols };
}

type Calls = ReturnType<typeof openCalls>;

/** UTF-16 text in a buffer, up to its first NUL or its end. */
function wideText(bytes: Uint8Array, start: number, length: number): string {
	const text = Buffer.from(bytes.buffer, bytes.byteOffset + start, length).toString("utf16le");
	const end = text.indexOf("\0");
	return end < 0 ? text : text.slice(0, end);
}

/** What a list or a command line needs more room than it was given for, and the steps it grows by. */
const MORE_ROOM = 256 * 1024;

/**
 * A buffer `query` filled, growing it while the system says it is too small
 * (`returned` then holds the size it needs), or null when the system says
 * no. `query` gives the system's status, 0 for done.
 */
export function filledBuffer(first: Uint8Array, query: (buffer: Uint8Array, returned: Uint32Array) => number): Uint8Array | null {
	let buffer = first;
	for (let attempt = 0; attempt < 4; attempt += 1) {
		const returned = new Uint32Array(1);
		const status = query(buffer, returned);
		if (status === 0) return buffer;
		if (status !== STATUS_INFO_LENGTH_MISMATCH && status !== STATUS_BUFFER_TOO_SMALL) return null;
		// Room for what it said, and some for what starts meanwhile.
		buffer = new Uint8Array(Math.max(returned[0]!, buffer.length) + MORE_ROOM);
	}
	return null;
}

/** The text of the UNICODE_STRING at `at` of a buffer whose text it points to in the same buffer, which starts at address `base`; null when it points outside it. */
export function unicodeStringAt(buffer: Uint8Array, at: number, base: bigint): string | null {
	const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
	const length = view.getUint16(at, true);
	if (length === 0) return "";
	const start = Number(view.getBigUint64(at + 8, true) - base);
	return start < 0 || start + length > buffer.length ? null : wideText(buffer, start, length);
}

/** The processes in a list `NtQuerySystemInformation` filled at address `base`: entries chained by their offsets, each name pointing into the same buffer. The idle process, id 0, is left out. */
export function entriesOf(buffer: Uint8Array, base: bigint): ProcessEntry[] {
	const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
	const entries: ProcessEntry[] = [];
	for (let at = 0; ;) {
		const pid = Number(view.getBigUint64(at + ENTRY_PID, true));
		const created = view.getBigInt64(at + ENTRY_CREATED, true);
		if (pid !== 0) entries.push({ pid, parent: Number(view.getBigUint64(at + ENTRY_PARENT, true)), name: unicodeStringAt(buffer, at + ENTRY_NAME, base) ?? "", started: created > 0n ? created : null });
		const next = view.getUint32(at + ENTRY_NEXT, true);
		if (next === 0 || at + next >= buffer.length) return entries;
		at += next;
	}
}

/** Reads `size` bytes at `address` of a process, or gives null. */
export type MemoryReader = (address: bigint, size: number) => Uint8Array | null;

/** The working folder and the environment block of a 64-bit process whose PEB is at `peb`, from its process parameters; each null when it cannot be read. */
export function parametersWith(memory: MemoryReader, peb: bigint): { folder: string | null; environment: string | null } {
	const none = { folder: null, environment: null };
	const pointer = memory(peb + PEB_PARAMETERS, 8);
	const parameters = pointer === null ? null : memory(new DataView(pointer.buffer).getBigUint64(0, true), PARAMETERS_SIZE);
	if (parameters === null) return none;
	const view = new DataView(parameters.buffer);
	const folderBytes = memory(view.getBigUint64(PARAMETERS_FOLDER + 8, true), view.getUint16(PARAMETERS_FOLDER, true));
	const environmentSize = Math.min(Number(view.getBigUint64(PARAMETERS_ENVIRONMENT_SIZE, true)), ENVIRONMENT_LIMIT);
	const environmentBytes = memory(view.getBigUint64(PARAMETERS_ENVIRONMENT, true), environmentSize);
	return {
		folder: folderBytes === null ? null : folderWithoutSeparator(wideText(folderBytes, 0, folderBytes.length)),
		environment: environmentBytes === null ? null : Buffer.from(environmentBytes).toString("utf16le"),
	};
}

/** What was read of an opened process. */
export interface ProcessDetails {
	commandLine: string | null;
	realPath: string | null;
	folder: string | null;
	/** Its environment block as text, every entry ending in NUL. */
	environment: string | null;
}

/** A listed process as a program in front of a shell, from what was read of it, null when it could not be opened: then its arguments are just its name. */
export function processOf(entry: ProcessEntry, details: ProcessDetails | null, variables: ReadonlySet<string>): ForegroundProcess {
	const { started } = entry;
	const line = details?.commandLine ?? "";
	return {
		pid: entry.pid,
		parent: entry.parent,
		argv: line === "" ? [entry.name] : commandLineArguments(line),
		realPath: details?.realPath ?? null,
		cwd: details?.folder ?? null,
		environment: details?.environment == null ? null : pickEnvironment(details.environment, variables, true),
		startedAt: started === null ? null : epochMillisecondsOf(started),
		startTicks: started === null ? null : started.toString(),
	};
}

/** The buffer the list is read into, kept between lists, as one takes about a megabyte. */
let listBuffer: Uint8Array = new Uint8Array(FIRST_LIST_SIZE);

function listWith(calls: Calls): ProcessEntry[] | null {
	const filled = filledBuffer(listBuffer, (buffer, returned) => calls.NtQuerySystemInformation(SYSTEM_PROCESS_INFORMATION, buffer, buffer.length, returned));
	if (filled === null) return null;
	listBuffer = filled;
	return entriesOf(filled, BigInt(ptr(filled)));
}

/** Run `use` with a process opened with `access`, or give null when it cannot be opened. */
function withProcess<T>(calls: Calls, pid: number, access: number, use: (handle: number) => T): T | null {
	const handle = Number(calls.OpenProcess(access, 0, pid));
	if (handle === 0) return null;
	try {
		return use(handle);
	} finally {
		calls.CloseHandle(handle);
	}
}

function imagePathOf(calls: Calls, handle: number): string | null {
	const capacity = 32_768;
	const path = new Uint8Array(capacity * 2);
	const size = new Uint32Array([capacity]);
	return calls.QueryFullProcessImageNameW(handle, 0, path, size) === 0 ? null : wideText(path, 0, size[0]! * 2);
}

/** The command line of an opened process, a UNICODE_STRING whose text follows it in the same buffer. */
function commandLineOf(calls: Calls, handle: number): string | null {
	const filled = filledBuffer(new Uint8Array(4096), (buffer, returned) => calls.NtQueryInformationProcess(handle, PROCESS_COMMAND_LINE_INFORMATION, buffer, buffer.length, returned));
	return filled === null ? null : unicodeStringAt(filled, 0, BigInt(ptr(filled)));
}

/** Read `size` bytes at `address` of an opened process, or null. */
function memoryOf(calls: Calls, handle: number, address: bigint, size: number): Uint8Array | null {
	if (address === 0n || size <= 0) return null;
	const buffer = new Uint8Array(size);
	return calls.ReadProcessMemory(handle, address, buffer, BigInt(size), null) === 0 ? null : buffer;
}

/** The working folder and the environment of an opened process. */
function parametersOf(calls: Calls, handle: number): { folder: string | null; environment: string | null } {
	const basic = new Uint8Array(48);
	if (calls.NtQueryInformationProcess(handle, PROCESS_BASIC_INFORMATION, basic, basic.length, null) !== 0) return { folder: null, environment: null };
	return parametersWith((address, size) => memoryOf(calls, handle, address, size), new DataView(basic.buffer).getBigUint64(8, true));
}

function readWith(calls: Calls, entry: ProcessEntry, variables: ReadonlySet<string>): ForegroundProcess {
	const details = withProcess(calls, entry.pid, PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, (handle): ProcessDetails => ({
		commandLine: commandLineOf(calls, handle),
		realPath: imagePathOf(calls, handle),
		...parametersOf(calls, handle),
	}));
	return processOf(entry, details, variables);
}

let calls: Calls | null | undefined;

/** The system's calls, loaded at the first use, or null where they cannot be. */
function loadedCalls(): Calls | null {
	if (calls === undefined) {
		try {
			calls = openCalls();
		} catch {
			calls = null;
		}
	}
	return calls;
}

/**
 * The processes of this Windows machine, read with the system's own calls,
 * or null on any other system or where they cannot be loaded.
 */
export function windowsProcesses(platform: NodeJS.Platform = process.platform): ProcessSystem | null {
	const loaded = platform === "win32" ? loadedCalls() : null;
	return loaded === null ? null : { list: () => listWith(loaded), read: (entry, variables) => readWith(loaded, entry, variables) };
}
