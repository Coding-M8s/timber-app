/**
 * Which questions have a `timber crew ask` waiting for them now (issue 1235).
 * Timber leaves its request behind however the command ends, so only the
 * processes can tell. On Linux from /proc, and on Windows from the system's
 * own calls (issue 1591): the caller's own processes whose arguments are
 * `crew ask <file>` and whose environment names a crew folder. Reads only.
 */
import { constants } from "node:fs";
import { open, readFile, readdir, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { CREW_TEXT_LIMIT, CREW_VARIABLE } from "../shared/crew";
import { type AskProcess, type ListAskProcesses, windowsAskProcesses } from "./windows-crew-processes";

/**
 * For each of the folders, the questions its waiting commands were given; a
 * folder with none is left out, and one with a command whose question cannot
 * be read is null. The whole answer is null when nothing can be told: another
 * system, or a command whose folder cannot be read.
 */
export type FindWaitingAsks = (folders: ReadonlySet<string>) => Promise<Map<string, string[] | null> | null>;

/** The file a `crew ask` was given, or null for any other command. */
function askedFile(args: readonly string[]): string | null {
	const at = args.indexOf("crew");
	if (at < 0 || args[at + 1] !== "ask") return null;
	return args.slice(at + 2).find(arg => arg !== "" && !arg.startsWith("-")) ?? null;
}

/** A regular file's text, up to the limit of a question, or null. Never waits on a pipe. */
async function questionText(path: string): Promise<string | null> {
	const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK).catch(() => null);
	if (file === null) return null;
	try {
		const info = await file.stat();
		if (!info.isFile() || info.size > CREW_TEXT_LIMIT) return null;
		return new TextDecoder().decode(await file.readFile());
	} catch {
		return null;
	} finally {
		await file.close();
	}
}

/** Put one waiting command's question under its folder; one that cannot be read leaves the folder's unknown. */
function add(found: Map<string, string[] | null>, { folder, text }: { folder: string; text: string | null }): void {
	const known = found.has(folder) ? found.get(folder)! : [];
	found.set(folder, known === null || text === null ? null : [...known, text]);
}

/** The folder a command's environment names, or undefined when it names none. */
const folderIn = (environment: readonly string[]) => environment.find(line => line.startsWith(`${CREW_VARIABLE}=`))?.slice(CREW_VARIABLE.length + 1);

/**
 * On Windows, from the running `crew ask` commands the system lists (issue
 * 1591). One whose folder or environment cannot be read, such as one run as
 * administrator, makes the whole answer unknown, as a session's command it
 * is may be any. A process whose command line cannot be read either is left
 * out, as on Linux another user's is.
 */
function windowsWaitingAsks(list: ListAskProcesses | null): FindWaitingAsks {
	let read = new Map<string, string>();

	async function look({ key, argv, cwd, environment }: AskProcess, folders: ReadonlySet<string>, kept: Map<string, string>): Promise<Seen> {
		const file = askedFile(argv);
		if (file === null) return "none";
		if (environment === null || cwd === null) return "unreadable";
		const folder = folderIn(environment);
		if (folder === undefined || !folders.has(folder)) return "none";
		// By this system's path rules, which are Windows' wherever real Windows processes are read.
		const text = read.get(key) ?? await questionText(resolve(cwd, file));
		if (text !== null) kept.set(key, text);
		return { folder, text };
	}

	return async folders => {
		const processes = list === null ? null : await list();
		if (processes === null) return null;
		const kept = new Map<string, string>();
		const seen = await Promise.all(processes.map(each => look(each, folders, kept)));
		read = kept;
		return gathered(seen);
	};
}

/** What one command was seen to wait for: its folder and question, nothing of this app's, or something that cannot be read. */
type Seen = { folder: string; text: string | null } | "none" | "unreadable";

/** The questions each folder's commands wait for, or null when one of them could not be read. */
function gathered(seen: readonly Seen[]): Map<string, string[] | null> | null {
	if (seen.includes("unreadable")) return null;
	const found = new Map<string, string[] | null>();
	for (const each of seen) if (each !== "none" && each !== "unreadable") add(found, each);
	return found;
}

export function createWaitingAsks({ proc = "/proc", platform = process.platform, windows }: { proc?: string; platform?: NodeJS.Platform; windows?: ListAskProcesses | null } = {}): FindWaitingAsks {
	if (platform === "win32") return windowsWaitingAsks(windows === undefined ? windowsAskProcesses() : windows);
	/** What each command seen was asked, by process and start time: the file may be written over while it waits. */
	let read = new Map<string, string>();

	async function look(pid: string, folders: ReadonlySet<string>, kept: Map<string, string>): Promise<{ folder: string; text: string | null } | "none" | "unreadable"> {
		const at = `${proc}/${pid}`;
		const args = (await readFile(`${at}/cmdline`, "utf8").catch(() => "")).split("\0");
		const file = askedFile(args);
		if (file === null) return "none";
		const owner = await stat(at).catch(() => null);
		// Gone meanwhile, or another user's, who cannot have one of this app's folders.
		if (owner === null || owner.uid !== process.getuid?.()) return "none";
		const environment = await readFile(`${at}/environ`, "utf8").catch(() => null);
		const started = (await readFile(`${at}/stat`, "utf8").catch(() => "")).split(") ").at(-1)?.split(" ")[19];
		if (environment === null) return "unreadable";
		const folder = folderIn(environment.split("\0"));
		if (folder === undefined || !folders.has(folder)) return "none";
		const key = `${pid}:${started}`;
		// Through the process's own root and folder, which a sandbox may have changed.
		const text = read.get(key) ?? await questionText(isAbsolute(file) ? `${at}/root${file}` : `${at}/cwd/${file}`);
		if (text !== null) kept.set(key, text);
		return { folder, text };
	}

	return async folders => {
		if (platform !== "linux") return null;
		const names = await readdir(proc).catch(() => null);
		if (names === null) return null;
		const found = new Map<string, string[] | null>();
		const kept = new Map<string, string>();
		let unreadable = false;
		for (const pid of names.filter(name => /^\d+$/.test(name))) {
			const seen = await look(pid, folders, kept);
			if (seen === "unreadable") unreadable = true;
			else if (seen !== "none") add(found, seen);
		}
		read = kept;
		return unreadable ? null : found;
	};
}
