import { type FSWatcher, chmodSync, mkdirSync, rmSync, watch } from "node:fs";
import { chmod, lstat, mkdtemp, readFile, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { HANDOFF_SIZE_LIMIT, HANDOFF_VARIABLES, type WorktreeHandoff, isHandoffName, parseHandoff } from "../shared/handoff";
import { isSessionId } from "../shared/host-protocol";
import { oneLookAtATime } from "./one-look";

/**
 * The folder where `timber new` and `timber open`, typed in one of the app's
 * terminals, leave the worktrees they created (see ../shared/handoff.ts).
 * One private folder per run of the app, made with `mkdtemp` and mode 0700,
 * named to the terminals only, and removed when the app quits.
 *
 * - Each session gets a folder of its own in it, named by its id, so a record
 *   says which session it came from (issue 1475). It is kept until the folder
 *   itself closes, since a program that outlives its session, such as a
 *   multiplexer's server, still writes there. A record in the run's folder
 *   itself comes from no known session.
 * - Each finished record (`*.json`, a regular file under the size limit) is
 *   read once and deleted, whatever it holds. Dot-files are still being
 *   written; links are deleted unread, and other folders are left alone.
 * - A record is only a request: what comes of it is decided by the window,
 *   which opens a session only in a worktree the app lists, and runs nothing
 *   named in it.
 * - At most `BURST_LIMIT` records are passed on in any `BURST_WINDOW_MS`, so
 *   a flood of them cannot open a flood of sessions. The rest are deleted,
 *   and the problem is told.
 */
export interface HandoffFolder {
	readonly path: string;
	/**
	 * Make a session's folder and watch it, and answer its path. Null when the
	 * id cannot name one, it cannot be made or watched, or the folder is
	 * closed: the session then gets `path`. Waits for nothing, so a session
	 * can start in the same step, and may be asked again for the same one.
	 */
	add(session: string): string | null;
	/** Look at the folder now, as a change to it does. Answers once done. */
	scan(): Promise<void>;
	/** Stop watching and remove the folder, at once, so it works while the app quits. Safe to call again. */
	close(): void;
}

/**
 * Drop the handoff variables from the app's own environment, in place, as
 * when the app was started from one of its own terminals: they belong to
 * another run, and the Timber commands the app runs itself never get them.
 * Called once, at start, before anything is run.
 */
export function forgetInheritedHandoff(environment: Record<string, string | undefined>): void {
	for (const name of HANDOFF_VARIABLES) delete environment[name];
}

export const BURST_LIMIT = 4;
export const BURST_WINDOW_MS = 5000;

export interface HandoffDependencies {
	/** Where to make the folder: a private place of this user's, such as the runtime or temporary folder. */
	parent: string;
	onHandoff: (handoff: WorktreeHandoff) => void;
	/** Reading the folder failed. The message names no record's contents. */
	onProblem?: (message: string) => void;
	/** Tests pass a clock. */
	now?: () => number;
}

export async function openHandoffFolder({ parent, onHandoff, onProblem = () => {}, now = Date.now }: HandoffDependencies): Promise<HandoffFolder> {
	const path = await mkdtemp(join(parent, "timber-app-handoff-"));
	// mkdtemp makes it 0700 already; this says so where a umask or platform might not.
	await chmod(path, 0o700);
	/** The watches of the run's folder and of each session's, by session id, with "" for the run's. */
	const watchers = new Map<string, FSWatcher>();
	/** The sessions with a folder, and "" for the run's own. */
	const folders = new Set([""]);
	let closed = false;
	/** When each recent record was passed on, for the burst limit. */
	let passed: number[] = [];

	async function take(folder: string, name: string): Promise<WorktreeHandoff | null> {
		const file = join(folder, name);
		const info = await lstat(file).catch(() => null);
		if (info === null) return null;
		try {
			if (!info.isFile() || info.size > HANDOFF_SIZE_LIMIT) return null;
			return parseHandoff(await readFile(file, "utf8"));
		} finally {
			await unlink(file).catch(() => undefined);
		}
	}

	/** Pass on the records of the run's folder, or of a session's. */
	async function lookIn(session: string): Promise<void> {
		const folder = join(path, session);
		let names: string[];
		try {
			names = (await readdir(folder)).filter(isHandoffName).sort();
		} catch (error) {
			if (!closed) onProblem(`Could not read the handoff folder: ${error instanceof Error ? error.message : String(error)}`);
			return;
		}
		for (const name of names) {
			if (closed) return;
			const handoff = await take(folder, name).catch(() => null);
			if (handoff !== null) pass(session === "" ? handoff : { ...handoff, session });
		}
	}

	/** Pass on a record, unless too many came at once. The limit counts every folder together. */
	function pass(handoff: WorktreeHandoff): void {
		const at = now();
		passed = passed.filter(time => at - time < BURST_WINDOW_MS);
		if (passed.length >= BURST_LIMIT) {
			onProblem("Dropped a handed-off worktree: too many came at once.");
			return;
		}
		passed.push(at);
		onHandoff(handoff);
	}

	async function look(): Promise<void> {
		for (const session of folders) {
			if (closed) return;
			await lookIn(session);
		}
	}

	const scan = oneLookAtATime(look, () => closed);

	/** Watch the run's folder or a session's. False when it cannot be. */
	function watchFolder(session: string): boolean {
		try {
			const watcher = watch(join(path, session), () => void scan());
			watcher.on("error", error => onProblem(`Stopped watching the handoff folder: ${error.message}`));
			watchers.set(session, watcher);
			return true;
		} catch (error) {
			onProblem(`Could not watch the handoff folder: ${error instanceof Error ? error.message : String(error)}`);
			return false;
		}
	}

	function add(session: string): string | null {
		if (closed || !isSessionId(session)) return null;
		const folder = join(path, session);
		if (folders.has(session)) return folder;
		try {
			mkdirSync(folder, { mode: 0o700 });
			chmodSync(folder, 0o700);
		} catch (error) {
			onProblem(`Could not make a session's handoff folder: ${error instanceof Error ? error.message : String(error)}`);
			return null;
		}
		if (!watchFolder(session)) return null;
		folders.add(session);
		return folder;
	}

	watchFolder("");

	return {
		path,
		add,
		scan,
		close() {
			if (closed) return;
			closed = true;
			for (const watcher of watchers.values()) watcher.close();
			try {
				rmSync(path, { recursive: true, force: true });
			} catch {
				// A folder left behind is private and empty of anything that runs; the next run makes its own.
			}
		},
	};
}
