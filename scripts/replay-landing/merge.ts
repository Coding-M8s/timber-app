// Asking a merge under test about files (issue 1537), in a child process with an empty folder and no
// environment to speak of. What it does wrong is a refusal of that file, and the rest go on.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { MergeAnswer, MergeInput } from "../../src/shared/landing";

const CHILD = fileURLToPath(new URL("./merge-child.ts", import.meta.url));
/** How long one file may take, and the module may take to load. */
const LIMIT_MS = 30_000;

export interface Merger {
	merge(input: MergeInput): Promise<MergeAnswer>;
	close(): void;
}

const broke = (what: string): MergeAnswer => ({ ok: false, reason: `The merge broke the interface: ${what.slice(0, 200)}` });

const isText = (value: unknown): boolean => value === null || typeof value === "string";
const isRules = (value: unknown): boolean => Array.isArray(value) && value.every(rule => typeof rule === "string");

/** What the child said, if it has the shape of an answer. */
function answerOf(said: { answer?: unknown; thrown?: string }): MergeAnswer {
	if (said.thrown !== undefined) return broke(`it threw ${said.thrown}`);
	const answer = (said.answer ?? {}) as Record<string, unknown>;
	if (answer.ok === true && isText(answer.text) && isRules(answer.rules)) return { ok: true, text: answer.text as string | null, rules: answer.rules as string[] };
	if (answer.ok === false && typeof answer.reason === "string") return { ok: false, reason: answer.reason };
	return broke("it answered in the wrong shape");
}

interface Child {
	/** The next message, or why there is none. */
	next(limitMs: number): Promise<string | Error>;
	send(line: string): void;
	stop(): void;
}

function start(module: string): Child {
	const folder = mkdtempSync(join(tmpdir(), "replay-merge-"));
	const messages: (string | Error)[] = [];
	let waiting: ((message: string | Error) => void) | null = null;
	const arrived = (message: string | Error) => {
		if (waiting) waiting(message);
		else messages.push(message);
		waiting = null;
	};
	const kept = Object.entries({ PATH: process.env.PATH, TMPDIR: process.env.TMPDIR }).filter((entry): entry is [string, string] => entry[1] !== undefined);
	const child = Bun.spawn([process.execPath, "--no-env-file", CHILD, module], {
		cwd: folder, env: Object.fromEntries(kept), stdin: "ignore", stdout: "ignore", stderr: "ignore",
		ipc: message => arrived(String(message)),
		onExit: () => arrived(new Error("its process ended")),
	});
	return {
		next: async limitMs => {
			const queued = messages.shift();
			if (queued !== undefined) return queued;
			const { promise, resolve: done } = Promise.withResolvers<string | Error>();
			waiting = done;
			const timer = setTimeout(() => arrived(new Error(`it took over ${limitMs / 1000} s`)), limitMs);
			const message = await promise;
			clearTimeout(timer);
			return message;
		},
		send: line => child.send(line),
		stop: () => {
			child.kill("SIGKILL");
			rmSync(folder, { recursive: true, force: true });
		},
	};
}

/** A merge run from `module`, started when first asked and again after it fails. */
export function startMerge(module: string, limitMs = LIMIT_MS): Merger {
	const path = resolve(module);
	let child: Child | null = null;
	let n = 0;
	const stop = () => {
		child?.stop();
		child = null;
	};
	const ready = async (): Promise<Child | Error> => {
		if (child) return child;
		const started = start(path);
		const hello = await started.next(LIMIT_MS);
		if (typeof hello === "string") return (child = started);
		started.stop();
		return hello;
	};
	return {
		merge: async ({ path: file, base, ours, theirs }) => {
			const running = await ready();
			if (running instanceof Error) return broke(running.message);
			running.send(JSON.stringify({ n: ++n, input: { path: file, base, ours, theirs } }));
			const said = await running.next(limitMs);
			if (typeof said === "string") return answerOf(JSON.parse(said) as { answer?: unknown; thrown?: string });
			stop();
			return broke(said.message);
		},
		close: stop,
	};
}
