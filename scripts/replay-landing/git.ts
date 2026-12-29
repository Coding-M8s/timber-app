// What the replay asks Git (issue 1537): always a program and its arguments, in a clone of its own, and as bytes,
// since a file may not be text. The settings of whoever runs it must not change what a merge does.
const SETTINGS = [
	"-c", "core.attributesFile=/dev/null",
	"-c", "core.quotePath=false",
	"-c", "merge.conflictStyle=zdiff3",
	"-c", "gc.auto=0",
	"-c", "maintenance.auto=false",
];

/** Git processes at once, so that together they stay small. */
export const AT_ONCE = 4;

export async function run(cwd: string, command: string[], input?: string | Buffer): Promise<{ code: number; stdout: Buffer; stderr: string }> {
	const child = Bun.spawn(command, { cwd, stdin: input === undefined ? "ignore" : Buffer.from(input), stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).arrayBuffer(), new Response(child.stderr).text(), child.exited]);
	return { code, stdout: Buffer.from(stdout), stderr };
}

const gitCommand = (args: string[]) => ["git", "--no-optional-locks", ...SETTINGS, ...args];

export const tryGit = (cwd: string, args: string[], input?: string | Buffer) => run(cwd, gitCommand(args), input);

/** Git's answer, which must succeed. */
export async function git(cwd: string, args: string[], input?: string | Buffer): Promise<string> {
	const result = await tryGit(cwd, args, input);
	if (result.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
	return result.stdout.toString();
}

/** `work` over every item, a few at a time, the answers in the items' order. */
export async function inParallel<T, R>(items: T[], work: (item: T) => Promise<R>, atOnce = AT_ONCE): Promise<R[]> {
	const results: R[] = [];
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const at = next++;
			results[at] = await work(items[at]!);
		}
	};
	await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, worker));
	return results;
}

/** A Git process that stays, to be fed or read a part at a time. Whoever starts one ends it in a `finally`. */
export function startGit(cwd: string, args: string[]) {
	const child = Bun.spawn(gitCommand(args), { cwd, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
	const stderr = new Response(child.stderr).text();
	return {
		stdin: child.stdin,
		stdout: child.stdout,
		/** Waits for it to end, which must be a success. */
		done: async () => {
			if ((await child.exited) !== 0) throw new Error(`git ${args.join(" ")} failed: ${(await stderr).trim()}`);
		},
		stop: async () => {
			child.kill();
			await child.exited;
		},
	};
}

/**
 * What follows each `mark` at the start of a line of Git's output, one part at a time, so that the whole is never
 * held. Inside a line, as in a patch of a file that quotes a patch, the mark is only text.
 */
export async function* gitParts(cwd: string, args: string[], mark: string): AsyncGenerator<Buffer> {
	const child = startGit(cwd, args);
	const atLineStart = `\n${mark}`;
	try {
		void child.stdin.end();
		// The output's first line starts one too.
		let held: Buffer = Buffer.from("\n");
		let [from, marked] = [0, false];
		for await (const chunk of child.stdout) {
			held = Buffer.concat([held, chunk]);
			for (let at = held.indexOf(atLineStart, from); at >= 0; at = held.indexOf(atLineStart)) {
				if (marked) yield held.subarray(0, at);
				marked = true;
				held = held.subarray(at + atLineStart.length);
			}
			// A mark may be cut in two by the chunks.
			from = Math.max(0, held.length - atLineStart.length + 1);
		}
		await child.done();
		if (marked) yield held;
	} finally {
		await child.stop();
	}
}

export interface ObjectInfo {
	oid: string;
	type: string;
}

export interface Objects {
	/** By any name Git reads, such as an id or `commit:path`. null: there is none. */
	info(name: string): Promise<ObjectInfo | null>;
	read(name: string): Promise<(ObjectInfo & { data: Buffer }) | null>;
	close(): Promise<void>;
}

/** The bytes of a stream, taken up to a NUL or by their count. */
function byteReader(stream: ReadableStream<Uint8Array>) {
	const reader = stream.getReader();
	let held: Buffer = Buffer.alloc(0);
	const next = async () => {
		const { value, done } = await reader.read();
		if (done) throw new Error("git cat-file ended early");
		return Buffer.from(value);
	};
	const take = async (count: number): Promise<Buffer> => {
		const chunks = [held];
		for (let size = held.length; size < count; size += chunks.at(-1)!.length) chunks.push(await next());
		const all = chunks.length === 1 ? held : Buffer.concat(chunks);
		held = all.subarray(count);
		return all.subarray(0, count);
	};
	const field = async (): Promise<string> => {
		let end = held.indexOf(0);
		while (end < 0) {
			held = Buffer.concat([held, await next()]);
			end = held.indexOf(0);
		}
		return (await take(end + 1)).subarray(0, end).toString();
	};
	return { take, field };
}

/** Objects of the clone through one process, one request at a time. */
export function readObjects(clone: string): Objects {
	const child = startGit(clone, ["cat-file", "--batch-command", "-Z"]);
	const out = byteReader(child.stdout);
	let last: Promise<unknown> = Promise.resolve();
	const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
		const result = last.then(work);
		last = result.catch(() => {});
		return result;
	};
	const ask = async (command: "info" | "contents", name: string) => {
		child.stdin.write(`${command} ${name}\0`);
		await child.stdin.flush();
		const match = /^([0-9a-f]+) (\w+) (\d+)$/.exec(await out.field());
		return match ? { oid: match[1]!, type: match[2]!, size: Number(match[3]) } : null;
	};
	return {
		info: name => inTurn(async () => {
			const found = await ask("info", name);
			return found && { oid: found.oid, type: found.type };
		}),
		read: name => inTurn(async () => {
			const found = await ask("contents", name);
			// A NUL follows the contents.
			return found && { oid: found.oid, type: found.type, data: (await out.take(found.size + 1)).subarray(0, found.size) };
		}),
		close: child.stop,
	};
}
