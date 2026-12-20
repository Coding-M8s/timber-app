import { type FSWatcher, rmSync, watch, writeFileSync } from "node:fs";
import { chmod, lstat, mkdtemp, open, readdir, rm, unlink } from "node:fs/promises";
import { join } from "node:path";
import { STATUS_FILE_LIMIT } from "../shared/status-hooks";
import { STATUS_FILE_LINE_LIMIT, type StatusFileLine, parseStatusFileLine } from "../shared/task-lines";

/** How often the folder is looked at when it cannot be watched: the watch could not be set up, or stopped with an error. */
export const STATUS_POLL_MILLISECONDS = 2000;

/**
 * How long after the last change the watch saw the folder is looked at once
 * more. Bun's watch can drop a change that lands while the one before it is
 * being read (seen with OpenCode's plugin, which appends several lines in a
 * row), and nothing else would look until the next change.
 */
export const STATUS_SETTLE_MILLISECONDS = 250;

/** A session's file name: its id, which is only ever letters, digits, and `-`. */
const SESSION_NAME = /^[A-Za-z0-9-]{1,64}$/;

/**
 * The folder where status hooks leave what their agent did (see
 * ../shared/status-hooks.ts), and wrappers the tasks they run (see
 * ../shared/task-lines.ts). One private folder per run of the app, made
 * with `mkdtemp` and mode 0700, removed when the app quits, as the handoff
 * folder is (./handoffs.ts).
 *
 * - Each session gets a file of its own, named by its id, made empty when the
 *   session starts and deleted when it ends. Its path goes to the session as
 *   `TIMBER_APP_STATUS`.
 * - A file is read from where it was last read, a whole line at a time. A
 *   line over `STATUS_FILE_LINE_LIMIT` is dropped whole, as is a hook's line
 *   over `STATUS_LINE_LIMIT` or a task line over `TASK_LINE_LIMIT`; a file
 *   past `STATUS_FILE_LIMIT` is read no further, whichever lines filled it.
 *   A file that got shorter is read no further.
 * - A file the app does not know (written after its session ended) and
 *   anything that is not a regular file are deleted unread.
 * - A line is only a report: what comes of it is decided by the session
 *   (see ./terminals.ts).
 */
export interface StatusFolder {
	readonly path: string;
	/** Make a session's file, empty, and answer its path, or null when it could not be made. Waits for nothing, so a session can start in the same step. */
	add(session: string): string | null;
	/** Delete a session's file and forget it. */
	remove(session: string): void;
	/** Look at the folder now, as a change to it does. Answers once done. */
	scan(): Promise<void>;
	/** Stop watching and remove the folder, at once, so it works while the app quits. Safe to call again. */
	close(): void;
}

export interface StatusFolderDependencies {
	/** Where to make the folder: a private place of this user's. */
	parent: string;
	onLine: (session: string, line: StatusFileLine) => void;
	onProblem?: (message: string) => void;
	/** How often to look when the folder cannot be watched. Tests pass 0 to look only when asked. */
	pollMilliseconds?: number;
	/** Watches the folder; tests pass one that fails. */
	watchFolder?: (path: string, listener: () => void) => FSWatcher;
}

/** How far a session's file was read, and what is left of a line not ended yet. */
interface ReadState {
	offset: number;
	partial: string;
	done: boolean;
}

/** Read `length` more bytes of a file from where it was last read, moving `known.offset` past them. */
async function readMore(file: string, known: ReadState, length: number): Promise<string> {
	const handle = await open(file, "r");
	try {
		const buffer = new Uint8Array(length);
		const { bytesRead } = await handle.read(buffer, 0, length, known.offset);
		known.offset += bytesRead;
		return new TextDecoder().decode(buffer.subarray(0, bytesRead));
	} finally {
		await handle.close();
	}
}

/**
 * The whole lines in what was left of a line (`partial`) and the text read
 * after it, and what is left of the last line, not ended yet. A line left
 * over the limit becomes a NUL, so the rest of it is dropped with it.
 */
export function takeLines(partial: string, text: string): { lines: string[]; partial: string } {
	const lines = (partial + text).split("\n");
	let left = lines.pop() ?? "";
	if (left.length > STATUS_FILE_LINE_LIMIT) left = "\u0000";
	return { lines, partial: left };
}

export async function openStatusFolder({ parent, onLine, onProblem = () => {}, pollMilliseconds = STATUS_POLL_MILLISECONDS, watchFolder = watch }: StatusFolderDependencies): Promise<StatusFolder> {
	const path = await mkdtemp(join(parent, "timber-app-status-"));
	await chmod(path, 0o700);
	/** Each known session's file: how far it was read, and what is left of a line not ended yet. */
	const files = new Map<string, ReadState>();
	let watcher: FSWatcher | null = null;
	let timer: ReturnType<typeof setInterval> | null = null;
	let settle: ReturnType<typeof setTimeout> | null = null;
	let closed = false;
	let running: Promise<void> | null = null;
	let again = false;

	async function read(session: string): Promise<void> {
		const known = files.get(session);
		if (!known || known.done) return;
		const file = join(path, session);
		const info = await lstat(file).catch(() => null);
		if (info === null || !info.isFile()) {
			if (info !== null) await unlink(file).catch(() => undefined);
			return;
		}
		if (info.size < known.offset || known.offset >= STATUS_FILE_LIMIT) {
			known.done = true;
			return;
		}
		if (info.size === known.offset) return;
		const text = await readMore(file, known, Math.min(info.size, STATUS_FILE_LIMIT) - known.offset);
		const { lines, partial } = takeLines(known.partial, text);
		known.partial = partial;
		report(session, known, lines);
	}

	/** Pass on each line that is a report, while the folder is open and the session's file is still the one read. */
	function report(session: string, known: ReadState, lines: string[]): void {
		for (const line of lines) {
			if (closed || files.get(session) !== known) return;
			const parsed = line.includes("\u0000") ? null : parseStatusFileLine(line);
			if (parsed !== null) onLine(session, parsed);
		}
	}

	async function look(): Promise<void> {
		let names: string[];
		try {
			names = await readdir(path);
		} catch (error) {
			if (!closed) onProblem(`Could not read the status folder: ${error instanceof Error ? error.message : String(error)}`);
			return;
		}
		for (const name of names) {
			if (closed) return;
			if (!files.has(name)) {
				// A folder made there goes too: nothing but the sessions' files belongs here.
				await rm(join(path, name), { recursive: true, force: true }).catch(() => undefined);
				continue;
			}
			await read(name).catch(() => undefined);
		}
	}

	function scan(): Promise<void> {
		if (closed) return Promise.resolve();
		if (running) {
			again = true;
			return running;
		}
		running = (async () => {
			do {
				again = false;
				await look();
			} while (again && !closed);
		})().finally(() => {
			running = null;
		});
		return running;
	}

	/** Look every `pollMilliseconds` instead of watching, once the watch is gone. */
	function poll(): void {
		if (closed || timer !== null || pollMilliseconds <= 0) return;
		timer = setInterval(() => void scan(), pollMilliseconds);
		void scan();
	}

	/** Look now, as the watch saw a change, and once more when the changes have settled. */
	function changed(): void {
		if (closed) return;
		void scan();
		if (settle !== null) clearTimeout(settle);
		settle = setTimeout(() => {
			settle = null;
			void scan();
		}, STATUS_SETTLE_MILLISECONDS);
	}

	try {
		watcher = watchFolder(path, changed);
		watcher.on("error", error => {
			onProblem(`Stopped watching the status folder: ${error.message}`);
			watcher?.close();
			watcher = null;
			poll();
		});
	} catch (error) {
		onProblem(`Could not watch the status folder: ${error instanceof Error ? error.message : String(error)}`);
		poll();
	}

	return {
		path,
		add(session) {
			if (closed || !SESSION_NAME.test(session)) return null;
			const file = join(path, session);
			try {
				writeFileSync(file, "", { mode: 0o600, flag: "w" });
			} catch (error) {
				onProblem(`Could not make a status file: ${error instanceof Error ? error.message : String(error)}`);
				return null;
			}
			files.set(session, { offset: 0, partial: "", done: false });
			return file;
		},
		remove(session) {
			if (!files.delete(session)) return;
			void unlink(join(path, session)).catch(() => undefined);
		},
		scan,
		close() {
			if (closed) return;
			closed = true;
			watcher?.close();
			if (timer !== null) clearInterval(timer);
			if (settle !== null) clearTimeout(settle);
			files.clear();
			try {
				rmSync(path, { recursive: true, force: true });
			} catch {
				// A folder left behind is private, and the next run makes its own.
			}
		},
	};
}
