// What the replay asks Git (issue 1537): always a program and its arguments, in a clone of its own, and as bytes,
// since a file may not be text. The settings of whoever runs it must not change what a merge does.
const SETTINGS = [
	"-c", "core.attributesFile=/dev/null",
	"-c", "core.quotePath=false",
	"-c", "merge.conflictStyle=zdiff3",
	"-c", "gc.auto=0",
	"-c", "maintenance.auto=false",
];

/** Processes at once. */
const AT_ONCE = 8;

export async function run(cwd: string, command: string[], input?: string | Buffer): Promise<{ code: number; stdout: Buffer; stderr: string }> {
	const child = Bun.spawn(command, { cwd, stdin: input === undefined ? "ignore" : Buffer.from(input), stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).arrayBuffer(), new Response(child.stderr).text(), child.exited]);
	return { code, stdout: Buffer.from(stdout), stderr };
}

export const tryGit = (cwd: string, args: string[], input?: string | Buffer) => run(cwd, ["git", "--no-optional-locks", ...SETTINGS, ...args], input);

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

interface Found {
	oid: string;
	type: string;
	data: Buffer;
}

/** Objects by any name Git reads, such as an id or `commit:path`, through one process. null: there is none. */
export async function readObjects(clone: string, names: string[]): Promise<Map<string, Found | null>> {
	const unique = [...new Set(names)];
	const found = new Map<string, Found | null>();
	if (unique.length === 0) return found;
	const result = await tryGit(clone, ["cat-file", "--batch", "-Z"], unique.map(name => `${name}\0`).join(""));
	if (result.code !== 0) throw new Error(`git cat-file failed: ${result.stderr.trim()}`);
	const out = result.stdout;
	let at = 0;
	for (const name of unique) {
		const end = out.indexOf(0, at);
		const header = out.subarray(at, end).toString();
		at = end + 1;
		const match = /^([0-9a-f]+) (\w+) (\d+)$/.exec(header);
		if (!match) {
			found.set(name, null);
			continue;
		}
		const size = Number(match[3]);
		found.set(name, { oid: match[1]!, type: match[2]!, data: out.subarray(at, at + size) });
		at += size + 1;
	}
	return found;
}
