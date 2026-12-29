// What a landing asks of Git (issue 1537): a program and its arguments, never a shell.
import { readGit } from "./read-git";

/** What Git prints for one merge is bounded by the files in it; this stops a runaway. */
const STDERR_BYTES = 4096;

export interface GitOptions {
	input?: string;
	environment?: Record<string, string>;
	timeoutMs?: number;
}

export interface Git {
	/** The answer, whatever the exit code. Throws only when Git did not run to an end. */
	attempt(cwd: string, args: readonly string[], options?: GitOptions): Promise<{ code: number; stdout: string; stderr: string }>;
	/** What a command that must succeed printed. */
	run(cwd: string, args: readonly string[], options?: GitOptions): Promise<string>;
	/** The bytes of blobs, by object id. */
	blobs(cwd: string, ids: readonly string[], options?: GitOptions): Promise<Map<string, Uint8Array>>;
}

const defined = (environment: Record<string, string | undefined>): Record<string, string> =>
	Object.fromEntries(Object.entries(environment).filter((entry): entry is [string, string] => entry[1] !== undefined));

/** `cat-file --batch -Z`: for each id a header line, then that many bytes. Read as bytes, since a file may not be text. */
function parseBlobs(out: Uint8Array, ids: readonly string[]): Map<string, Uint8Array> {
	const found = new Map<string, Uint8Array>();
	let at = 0;
	for (const id of ids) {
		const end = out.indexOf(0, at);
		const size = Number(new TextDecoder().decode(out.subarray(at, end)).split(" ")[2]);
		if (!Number.isInteger(size)) throw new Error(`Git has no object ${id}`);
		found.set(id, out.slice(end + 1, end + 1 + size));
		at = end + size + 2;
	}
	return found;
}

export function createGit(environment: Record<string, string | undefined> = process.env): Git {
	const base = defined(environment);
	const variables = (options: GitOptions) => ({ ...base, ...options.environment });

	const attempt: Git["attempt"] = async (cwd, args, options = {}) => {
		const ran = await readGit(args, {
			cwd,
			environment: variables(options),
			stderrBytes: STDERR_BYTES,
			...(options.input === undefined ? {} : { input: options.input }),
			...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
		});
		if (!ran.started) throw new Error(`Git could not be started: ${String(ran.error)}`);
		if (ran.timedOut || ran.exitCode === null) throw new Error(`git ${args[0]} did not finish`);
		return { code: ran.exitCode, stdout: ran.stdout, stderr: ran.stderr };
	};

	return {
		attempt,
		async run(cwd, args, options) {
			const { code, stdout, stderr } = await attempt(cwd, args, options);
			if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${stderr.trim()}`);
			return stdout;
		},
		async blobs(cwd, ids, options = {}) {
			const child = Bun.spawn(["git", "cat-file", "--batch", "-Z"], { cwd, stdin: new Blob([ids.map(id => `${id}\0`).join("")]), stdout: "pipe", stderr: "ignore", env: { ...process.env, ...variables(options) } });
			const [out, code] = await Promise.all([new Response(child.stdout).arrayBuffer(), child.exited]);
			if (code !== 0) throw new Error("git cat-file failed");
			return parseBlobs(new Uint8Array(out), ids);
		},
	};
}

/** One stage of a conflicted file, as merge-tree lists it: 1 the base, 2 ours, 3 theirs. */
export interface Stage {
	mode: string;
	id: string;
	stage: number;
	path: string;
}

export interface MergedTree {
	clean: boolean;
	tree: string;
	stages: Stage[];
	messages: { type: string; paths: string[] }[];
}

/** Reads the NUL-separated output of `merge-tree -z`, one token at a time. */
function reader(output: string): { next(): string; done(): boolean } {
	const tokens = output.split("\0");
	if (tokens.at(-1) === "") tokens.pop();
	let at = 0;
	return { next: () => tokens[at++] ?? "", done: () => at >= tokens.length };
}

/** The conflicted stages and the messages about them, up to the empty token that ends each part. */
function readConflicts(tokens: ReturnType<typeof reader>): Pick<MergedTree, "stages" | "messages"> {
	const stages: Stage[] = [];
	for (let entry = tokens.next(); entry !== ""; entry = tokens.next()) {
		const match = /^(\d+) ([0-9a-f]+) ([123])\t([\s\S]*)$/.exec(entry);
		if (match) stages.push({ mode: match[1]!, id: match[2]!, stage: Number(match[3]), path: match[4]! });
	}
	const messages: MergedTree["messages"] = [];
	for (let count = tokens.next(); count !== ""; count = tokens.next()) {
		const paths = Array.from({ length: Number(count) }, () => tokens.next());
		messages.push({ type: tokens.next(), paths });
		tokens.next();
	}
	return { stages, messages };
}

/** What `merge-tree --write-tree -z <ours> <theirs>` printed; `code` is its exit code. */
export function parseMerge(output: string, code: number): MergedTree {
	const tokens = reader(output);
	const tree = tokens.next();
	if (code === 0) return { clean: true, tree, stages: [], messages: [] };
	return { clean: false, tree, ...readConflicts(tokens) };
}

/** What `merge-tree --stdin -z` printed: for each line a status, the tree, and its conflicts. */
export function parseMerges(output: string): MergedTree[] {
	const tokens = reader(output);
	const merges: MergedTree[] = [];
	while (!tokens.done()) {
		const clean = tokens.next() === "1";
		const tree = tokens.next();
		if (clean) {
			tokens.next();
			merges.push({ clean, tree, stages: [], messages: [] });
		} else merges.push({ clean, tree, ...readConflicts(tokens) });
	}
	return merges;
}

/** The files a merge stopped on. */
export function conflictFiles({ stages, messages }: MergedTree): string[] {
	const named = stages.length > 0 ? stages.map(stage => stage.path) : messages.filter(message => message.type.startsWith("CONFLICT")).flatMap(message => message.paths);
	return [...new Set(named)].sort();
}

/** `git merge-tree` for many pairs at once. A line is `<ours> <theirs>`, or `<base> -- <ours> <theirs>`. */
export async function mergeMany(git: Git, cwd: string, lines: readonly string[], options: GitOptions = {}): Promise<MergedTree[]> {
	if (lines.length === 0) return [];
	const output = await git.run(cwd, ["merge-tree", "--write-tree", "-z", "--stdin"], { ...options, input: lines.map(line => `${line}\n`).join("") });
	const merges = parseMerges(output);
	if (merges.length !== lines.length) throw new Error("git merge-tree did not answer every merge");
	return merges;
}
