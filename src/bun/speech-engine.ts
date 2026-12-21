import { existsSync } from "node:fs";
import { availableParallelism, homedir } from "node:os";
import { join } from "node:path";
import { type After, type SpeechEngine, SpeechNotLoadedError, afterTimeout } from "../shared/speech-service";
import { scopeWords } from "./kept-sessions";
import { speechEnginePackage } from "./speech-engine-package";
import type { SpeechAnswer } from "./speech-worker";

/**
 * The speech engine in a process of its own (issue 922; see
 * docs/decisions/0004-microphone-and-speech-to-text.md). Reading a clip is
 * one long native call, so it would freeze the terminals here, and only
 * ending its process stops it. The process keeps the model loaded, about 1
 * GB, for a while after a clip, since loading it takes seconds.
 *
 * A clip goes to it through its standard input and is never written to disk.
 * What it prints on its error output is not read or logged. When the app goes
 * away without ending it, its input ends and it stops after the clip it reads.
 */

/** How long the process is kept after a clip. */
export const IDLE_MILLISECONDS = 5 * 60_000;

/** The script that runs the engine beside the main process's bundle, or from source its TypeScript. */
export function speechWorkerPath(folder: string = import.meta.dir): string {
	const built = join(folder, "speech-worker.js");
	return existsSync(built) ? built : join(folder, "speech-worker.ts");
}

/** Four threads were measured; a small machine keeps half its processors for the rest. */
export function speechThreads(processors: number): number {
	return Math.max(1, Math.min(4, Math.floor(processors / 2)));
}

/**
 * The words that start the engine in a systemd scope of its own, or none, as
 * the session host's are (`hostScope` in ./kept-sessions.ts, issue 953): when
 * the kernel ends it for memory, systemd would otherwise stop the app's whole
 * scope, with every terminal. Asked without holding up the main process.
 */
export async function speechScope(environment: Record<string, string | undefined> = process.env, platform: string = process.platform): Promise<readonly string[]> {
	const systemdRun = platform === "linux" ? Bun.which("systemd-run", { PATH: environment.PATH ?? "" }) : null;
	if (systemdRun === null) return [];
	const words = scopeWords(systemdRun, "Timber speech engine");
	try {
		const probe = Bun.spawn([...words, "true"], { env: environment, stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: 3000 });
		return await probe.exited === 0 ? words : [];
	} catch {
		return [];
	}
}

/**
 * The command that starts the engine. Outside Windows a fixed script first
 * turns core dumps off: one of an engine that crashed would hold the audio.
 */
export function speechCommand(program: readonly string[], platform: string = process.platform): string[] {
	return platform === "win32" ? [...program] : ["/bin/sh", "-c", 'ulimit -c 0; exec "$@"', "sh", ...program];
}

/** Why this build has no engine for the machine, or null. */
export function speechEngineProblem(folder: string = import.meta.dir, platform: string = process.platform, arch: string = process.arch): string | null {
	try {
		Bun.resolveSync(speechEnginePackage(platform, arch), folder);
		return null;
	} catch {
		return `This build of Timber has no speech engine for ${platform} on ${arch}.`;
	}
}

/** The lines of a stream of text, as each is whole. */
async function* linesOf(stream: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
	const decoder = new TextDecoder();
	let held = "";
	for await (const part of stream) {
		const lines = (held + decoder.decode(part, { stream: true })).split("\n");
		held = lines.pop() ?? "";
		yield* lines;
	}
}

/** One line of the worker, or null when it is something else a library printed. */
function readAnswer(line: string): SpeechAnswer | null {
	try {
		const read: unknown = JSON.parse(line);
		return typeof read === "object" && read !== null ? read as SpeechAnswer : null;
	} catch {
		return null;
	}
}

export interface SpeechEngineOptions {
	/** The model's folder. */
	model: string;
	problem?: () => string | null;
	/** The program and its arguments, which a test gives its own. */
	program?: readonly string[];
	/** The words that start it in a scope of its own (`speechScope`), asked once. */
	scope?: () => Promise<readonly string[]>;
	after?: After;
}

interface Worker {
	/** Whether it said that the model is loaded. */
	ready: boolean;
	send(clip: Buffer): void;
	/** The next line, or none once it ended. */
	lines: AsyncGenerator<string>;
	/** End it now, and wait until it is gone. */
	end(): Promise<void>;
	/** How it ended, in words. */
	ending(): Promise<string>;
}

function startWorker(command: readonly string[]): Worker {
	const child = Bun.spawn([...command], {
		stdin: "pipe", stdout: "pipe", stderr: "ignore", cwd: homedir(), windowsHide: true,
		// Bun's own crash reports go to an online service.
		env: { ...process.env, DO_NOT_TRACK: "1", BUN_ENABLE_CRASH_REPORTING: "0" },
	});
	return {
		ready: false,
		send(clip) {
			const size = Buffer.alloc(4);
			size.writeUInt32LE(clip.length);
			child.stdin.write(size);
			child.stdin.write(clip);
			// One that ended says so through its output.
			void Promise.resolve(child.stdin.flush()).catch(() => undefined);
		},
		lines: linesOf(child.stdout as unknown as AsyncIterable<Uint8Array>),
		async end() {
			child.kill("SIGKILL");
			await child.exited;
		},
		async ending() {
			await child.exited;
			return child.signalCode === null ? `exit code ${child.exitCode}` : String(child.signalCode);
		},
	};
}

/** Why a worker that ended gave no answer: the model never loaded, or the clip stopped it. */
async function endedError(worker: Worker): Promise<Error> {
	const reason = `Its process stopped (${await worker.ending()}).`;
	return worker.ready ? new Error(reason) : new SpeechNotLoadedError(reason);
}

/** Read the worker's lines up to the answer for the clip it was sent. */
async function answerOf(worker: Worker): Promise<string> {
	for (;;) {
		const { done, value } = await worker.lines.next();
		if (done) throw await endedError(worker);
		const answer = readAnswer(value);
		if (answer === null) continue;
		if ("ready" in answer) {
			worker.ready = true;
			continue;
		}
		if ("failed" in answer) throw new Error("It could not read the clip.");
		return answer.text;
	}
}

export function createSpeechEngine(options: SpeechEngineOptions): SpeechEngine {
	const { model, problem = () => speechEngineProblem(), scope = () => speechScope(), after = afterTimeout } = options;
	const program = options.program ?? [process.execPath, speechWorkerPath(), model, String(speechThreads(availableParallelism()))];
	let worker: Worker | null = null;
	let scopeAsked: Promise<readonly string[]> | null = null;
	/** Settles once every process that was told to end is gone. */
	let ended: Promise<unknown> = Promise.resolve();
	let callOffIdle = () => {};

	async function stop(): Promise<void> {
		callOffIdle();
		if (worker !== null) ended = Promise.all([ended, worker.end()]);
		worker = null;
		await ended;
	}

	return {
		problem,
		async transcribe(audio, signal) {
			callOffIdle();
			const scopeOf = await (scopeAsked ??= scope());
			signal.throwIfAborted();
			const mine = worker ??= startWorker([...scopeOf, ...speechCommand(program)]);
			const abort = () => void stop();
			signal.addEventListener("abort", abort, { once: true });
			try {
				mine.send(Buffer.from(audio, "base64"));
				const text = await answerOf(mine);
				callOffIdle = after(IDLE_MILLISECONDS, () => void stop());
				return text;
			} catch (error) {
				// Whatever went wrong, the next clip gets a new process.
				if (worker === mine) await stop();
				throw error;
			} finally {
				signal.removeEventListener("abort", abort);
			}
		},
		stop,
	};
}
