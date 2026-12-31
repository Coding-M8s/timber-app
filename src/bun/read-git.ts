/**
 * Running Git for a read-only query, and for the app's own writes (see
 * ./git-writes.ts), which add what they need with `environment`, and a
 * commit, which runs as from a terminal (`asTerminal`). Git is run as an executable plus an
 * argument array, never through a shell, with standard input closed unless
 * the query is given `input`, and:
 *
 * - `GIT_OPTIONAL_LOCKS=0`, so a query never rewrites the index to refresh
 *   it, and never takes its lock from under a command the person runs;
 * - `LC_ALL=C`, so Git's own words are English, which some readers rely on
 *   (such as "Binary files ... differ").
 *
 * Fetching is not run here: it needs its own process handling (see ./fetch-git.ts).
 */

import { messageOf } from "../shared/error-message";

export interface ReadGitOptions {
	/** The Git executable. Tests may pass another. */
	git?: string;
	cwd?: string;
	/** Git is stopped after this long. No limit by default. */
	timeoutMs?: number;
	/** Standard output is kept up to this many bytes, and Git is stopped beyond it. No limit by default. */
	limitBytes?: number;
	/** Standard output is kept up to this many line feeds, and Git is stopped beyond it, as `limitBytes`. No limit by default. */
	limitLines?: number;
	/** Git is stopped when this aborts, as for `timeoutMs`, and the run answers with what it printed by then. */
	signal?: AbortSignal;
	/** Standard error is kept up to this many bytes, for a failure's message. Not read by default. */
	stderrBytes?: number;
	/** Standard output is answered as `bytes`, undecoded, for what is no text, such as a picture. `stdout` is then empty. */
	binary?: boolean;
	/** Given to Git on standard input, such as the paths for `--stdin`. Standard input is closed without it. */
	input?: string;
	/** Variables set on top of the usual ones, such as `GIT_LITERAL_PATHSPECS`. */
	environment?: Record<string, string>;
	/**
	 * Run as Git would from a terminal: without `GIT_OPTIONAL_LOCKS=0` and
	 * `LC_ALL=C`, which hooks would otherwise inherit, and with both streams
	 * read to the end, so a hook that prints a lot never meets a closed pipe.
	 * Only the last `tailBytes` of each are kept. For a commit.
	 */
	asTerminal?: { tailBytes: number };
}

export type ReadGitRun =
	| { started: false; error: unknown }
	| {
		started: true;
		/** Null when Git did not exit by itself. */
		exitCode: number | null;
		/** Git was stopped because it took longer than `timeoutMs`. */
		timedOut: boolean;
		stdout: string;
		/** What Git printed, undecoded, only with `binary`. */
		bytes?: Uint8Array;
		/** Git printed more than `limitBytes`, and only the start is kept. */
		truncated: boolean;
		/** The start of what Git wrote on standard error, or nothing without `stderrBytes`. */
		stderr: string;
	};

/** How much of a chunk fits in `room` more line feeds: all of it (-1), or this many bytes, up to and with the last one that fits. Also how many line feeds that keeps. */
function linesFit(chunk: Uint8Array, room: number): { keep: number; feeds: number } {
	let feeds = 0;
	for (let index = 0; index < chunk.byteLength; index++) {
		if (chunk[index] !== 0x0a) continue;
		feeds++;
		if (feeds === room && index + 1 < chunk.byteLength) return { keep: index + 1, feeds };
	}
	if (room === 0 && chunk.byteLength > 0) return { keep: 0, feeds: 0 };
	return { keep: -1, feeds };
}

/**
 * Read a stream up to `limit` bytes and `lines` line feeds. Returns what was
 * read and whether there was more. `stops` gets a function that ends the
 * reading early, for when Git is stopped: a process Git started could
 * otherwise hold the stream open.
 */
async function readUpTo(stream: ReadableStream<Uint8Array>, limit: number, onOver: () => void, stops: (() => void)[], lines = Number.POSITIVE_INFINITY): Promise<{ bytes: Uint8Array; over: boolean }> {
	const chunks: Uint8Array[] = [];
	let size = 0;
	let feeds = 0;
	let over = false;
	const reader = stream.getReader();
	stops.push(() => void reader.cancel().catch(() => {}));
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			const room = limit - size;
			const fit = Number.isFinite(lines) ? linesFit(value, lines - feeds) : { keep: -1, feeds: 0 };
			const keep = Math.min(room, fit.keep < 0 ? value.byteLength : fit.keep);
			if (keep < value.byteLength) {
				chunks.push(value.subarray(0, keep));
				size += keep;
				over = true;
				onOver();
				break;
			}
			chunks.push(value);
			size += value.byteLength;
			feeds += fit.feeds;
		}
	} finally {
		await reader.cancel().catch(() => {});
	}
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { bytes, over };
}

/** Read a stream to its end, keeping only its last `limit` bytes. `stops` is as for `readUpTo`. */
async function readTail(stream: ReadableStream<Uint8Array>, limit: number, stops: (() => void)[]): Promise<Uint8Array> {
	let kept = new Uint8Array(0);
	const reader = stream.getReader();
	stops.push(() => void reader.cancel().catch(() => {}));
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			const joined = new Uint8Array(kept.byteLength + value.byteLength);
			joined.set(kept);
			joined.set(value, kept.byteLength);
			kept = joined.byteLength > limit ? joined.slice(joined.byteLength - limit) : joined;
		}
	} finally {
		await reader.cancel().catch(() => {});
	}
	return kept;
}

/** Run one read-only Git query. Nothing it printed is logged here. */
export async function readGit(args: readonly string[], options: ReadGitOptions = {}): Promise<ReadGitRun> {
	const { git = "git", cwd, timeoutMs, limitBytes = Number.POSITIVE_INFINITY, limitLines, stderrBytes, input, environment, asTerminal, signal, binary = false } = options;
	let child: Bun.Subprocess<"ignore" | Blob, "pipe", "pipe" | "ignore">;
	try {
		child = Bun.spawn([git, ...args], {
			...(cwd === undefined ? {} : { cwd }),
			stdin: input === undefined ? "ignore" : new Blob([input]),
			stdout: "pipe",
			stderr: stderrBytes === undefined && asTerminal === undefined ? "ignore" : "pipe",
			env: asTerminal === undefined ? { ...process.env, ...environment, GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" } : { ...process.env, ...environment },
			// Bun stops Git itself once it takes too long.
			...(timeoutMs === undefined ? {} : { timeout: timeoutMs }),
		});
	} catch (error) {
		return { started: false, error };
	}
	let timedOut = false;
	const stops: (() => void)[] = [];
	// A process Git started can hold the streams open after Git is stopped, so reading ends at the same time.
	const deadline = timeoutMs === undefined ? undefined : setTimeout(() => {
		timedOut = true;
		for (const stop of stops) stop();
	}, timeoutMs);
	const stop = () => {
		child.kill();
		for (const each of stops) each();
	};
	signal?.addEventListener("abort", stop, { once: true });
	if (signal?.aborted) stop();
	try {
		const { stderr } = child;
		const decoder = new TextDecoder();
		if (asTerminal !== undefined && stderr instanceof ReadableStream) {
			const [out, err] = await Promise.all([readTail(child.stdout, asTerminal.tailBytes, stops), readTail(stderr, asTerminal.tailBytes, stops), child.exited]);
			// A cut can fall inside a character: the decoder shows it as one replacement mark at the start.
			return { started: true, exitCode: child.exitCode, timedOut, stdout: decoder.decode(out), truncated: false, stderr: decoder.decode(err) };
		}
		const [out, err] = await Promise.all([
			readUpTo(child.stdout, limitBytes, () => child.kill(), stops, limitLines),
			stderr instanceof ReadableStream ? readUpTo(stderr, stderrBytes ?? 0, () => {}, stops) : null,
			child.exited,
		]);
		const printed = binary ? { stdout: "", bytes: out.bytes } : { stdout: decoder.decode(out.bytes) };
		return { started: true, exitCode: child.exitCode, timedOut, ...printed, truncated: out.over, stderr: err === null ? "" : decoder.decode(err.bytes) };
	} finally {
		clearTimeout(deadline);
		signal?.removeEventListener("abort", stop);
	}
}

/**
 * Whether Git says a rebase is paused in a worktree now, waiting for the
 * person: `REBASE_HEAD` is there only then. Read only. False when Git cannot
 * say in time.
 */
export async function rebasePausedIn(worktree: string): Promise<boolean> {
	const run = await readGit(["rev-parse", "--quiet", "--verify", "REBASE_HEAD"], { cwd: worktree, timeoutMs: 10_000, limitBytes: 4096 });
	return run.started && !run.timedOut && run.exitCode === 0;
}

/** What `gitRunner` runs Git with: each run's time, and the most standard output it takes. */
export interface GitRunnerOptions {
	git: string;
	cwd: string;
	timeoutMs: number;
	limitBytes: number;
}

/**
 * Git with paths taken literally, answering what it printed and its exit
 * code, and throwing its own message when it fails or prints more than can
 * be read whole.
 */
export function gitRunner({ git, cwd, timeoutMs, limitBytes }: GitRunnerOptions) {
	return async (args: readonly string[], { input, environment, okExits = [0] }: { input?: string; environment?: Record<string, string>; okExits?: readonly number[] } = {}): Promise<{ text: string; exit: number }> => {
		const answer = await readGit(args, { git, cwd, timeoutMs, limitBytes, stderrBytes: 4096, environment: { ...environment, GIT_LITERAL_PATHSPECS: "1" }, ...(input === undefined ? {} : { input }) });
		if (!answer.started) throw new Error(`Could not start Git: ${messageOf(answer.error)}`);
		if (answer.timedOut) throw new Error(`Git took too long to run git ${args.join(" ")}`);
		if (answer.truncated) throw new Error("Git printed more than can be read whole");
		if (!okExits.includes(answer.exitCode ?? -1)) throw new Error(answer.stderr.trim() || `Git ended with exit code ${answer.exitCode}`);
		return { text: answer.stdout, exit: answer.exitCode! };
	};
}
