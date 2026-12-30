// The app's merge of one conflicted file (issue 1538): the merge by structure in a process of its own, so that the
// main process stays free while a large file is read, and a stop ends it at once.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { messageOf } from "../shared/error-message";
import type { MergeAnswer, MergeFileAside, MergeInput } from "../shared/landing";
import { isFields } from "../shared/timber-record";

/** Far longer than any file that merges needs: what takes this long is stuck. */
export const MERGE_TIME_LIMIT_MILLISECONDS = 60_000;
/** Of the answer, which is the merged text as JSON. An answer beyond it is refused, never cut. */
export const MERGE_OUTPUT_LIMIT_BYTES = 64 * 1024 * 1024;

export interface LandingMergeOptions {
	/** The program to run. Tests give their own. */
	script?: string;
	timeoutMilliseconds?: number;
	outputBytes?: number;
}

/** The script that merges, beside the main process's bundle, or from source its TypeScript. */
export function mergeWorkerPath(folder: string = import.meta.dir): string {
	const built = join(folder, "landing-merge-worker.js");
	return existsSync(built) ? built : join(folder, "landing-merge-worker.ts");
}

const refused = (reason: string): MergeAnswer => ({ ok: false, reason });

/** Everything a stream says, or null once it says more than `limit` bytes. */
async function readAll(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array | null> {
	const parts: Uint8Array[] = [];
	let size = 0;
	for await (const part of stream) {
		size += part.byteLength;
		if (size > limit) return null;
		parts.push(part);
	}
	return Buffer.concat(parts);
}

function isAnswer(value: unknown): value is MergeAnswer {
	if (!isFields(value)) return false;
	if (value.ok === false) return typeof value.reason === "string";
	return value.ok === true && (value.text === null || typeof value.text === "string") && Array.isArray(value.rules) && value.rules.every(rule => typeof rule === "string");
}

function parse(output: Uint8Array): MergeAnswer {
	try {
		const answer: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(output));
		if (isAnswer(answer)) return answer;
	} catch {
		// Said below.
	}
	return refused("The merge answered with something that is not a merge.");
}

export function createLandingMerge({ script = mergeWorkerPath(), timeoutMilliseconds = MERGE_TIME_LIMIT_MILLISECONDS, outputBytes = MERGE_OUTPUT_LIMIT_BYTES }: LandingMergeOptions = {}): MergeFileAside {
	return async (input: MergeInput, signal: AbortSignal): Promise<MergeAnswer> => {
		signal.throwIfAborted();
		let late = false;
		try {
			// In the script's own folder: Bun reads settings and `.env` files from where it starts, and a repository is not to give any.
			const child = Bun.spawn([process.execPath, script], { cwd: dirname(script), env: { ...process.env }, stdin: new Blob([JSON.stringify(input)]), stdout: "pipe", stderr: "ignore" });
			const kill = () => child.kill("SIGKILL");
			signal.addEventListener("abort", kill, { once: true });
			const timer = setTimeout(() => {
				late = true;
				kill();
			}, timeoutMilliseconds);
			try {
				const output = await readAll(child.stdout, outputBytes);
				if (output === null) kill();
				const code = await child.exited;
				signal.throwIfAborted();
				if (output === null) return refused("The merged file is too large.");
				if (late) return refused("The merge took too long, and was stopped.");
				return code === 0 ? parse(output) : refused("The merge ended without an answer.");
			} finally {
				clearTimeout(timer);
				signal.removeEventListener("abort", kill);
			}
		} catch (error) {
			signal.throwIfAborted();
			return refused(`The merge could not be run: ${messageOf(error)}`);
		}
	};
}
