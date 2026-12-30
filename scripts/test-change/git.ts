// What choosing asks Git (issue 1509): reading, with no lock taken and no file of the tree or ref written. A
// commit that is missing is fetched, which adds its objects.
import { existsSync, lstatSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import type { Change } from "./choice";
import type { Tree } from "./project";

/** A program's answer. One that cannot be started, or runs past `timeout` milliseconds, fails as any other does. */
export function run(cwd: string, command: string[], timeout?: number): { code: number; stdout: string; stderr: string } {
	try {
		const result = Bun.spawnSync(command, { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe", ...(timeout === undefined ? {} : { timeout }) });
		const stderr = result.exitedDueToTimeout ? `${command[0]} timed out after ${timeout} ms` : result.stderr.toString();
		// A program that was stopped has no exit code.
		return { code: result.exitCode ?? 1, stdout: result.stdout.toString(), stderr };
	} catch (error) {
		return { code: 127, stdout: "", stderr: String(error) };
	}
}

/** Git's answer, which must succeed. */
export function git(cwd: string, ...args: string[]): string {
	const result = run(cwd, ["git", "--no-optional-locks", ...args]);
	if (result.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
	return result.stdout;
}

const FETCH_MS = 120_000;
const zeroed = (text: string): string[] => text.split("\0").filter(Boolean);
const succeeds = (cwd: string, ...args: string[]): boolean => run(cwd, ["git", "--no-optional-locks", ...args]).code === 0;

/** Whether the commit is here, fetching it when it is not. */
export function haveCommit(cwd: string, sha: string): boolean {
	const here = () => succeeds(cwd, "cat-file", "-e", `${sha}^{commit}`);
	return here() || (run(cwd, ["git", "--no-optional-locks", "fetch", "--quiet", "--no-write-fetch-head", "--no-tags", "origin", sha], FETCH_MS).code === 0 && here());
}

/** The file at a path, a link's target for a link, or null when there is none. */
function onDisk(root: string, path: string): string | null {
	const full = join(root, path);
	try {
		const found = lstatSync(full);
		if (found.isSymbolicLink()) return readlinkSync(full);
		return found.isFile() ? readFileSync(full, "utf8") : null;
	} catch {
		return null;
	}
}

/** The paths that differ between a commit and the working tree, untracked files among them. */
export function changesSince(root: string, from: string): Change[] {
	const held = new Set(zeroed(git(root, "ls-tree", "-r", "-z", "--name-only", from)));
	const differ = zeroed(git(root, "diff", "--no-renames", "--no-ext-diff", "--name-only", "-z", from, "--"));
	const untracked = zeroed(git(root, "ls-files", "--others", "--exclude-standard", "-z"));
	return [...new Set([...differ, ...untracked])].sort().flatMap((path): Change[] => {
		const there = onDisk(root, path) !== null;
		if (!held.has(path)) return there ? [{ path, status: "added" }] : [];
		if (!there) return [{ path, status: "removed" }];
		// Dropped from the index alone, which Git names twice, and the file as it was: nothing differs.
		if (untracked.includes(path) && git(root, "cat-file", "blob", `${from}:${path}`) === onDisk(root, path)) return [];
		return [{ path, status: "changed" }];
	});
}

/** The files of a commit as they are read, each once. */
function filesOf(root: string, commit: string): (path: string) => string | null {
	const held = new Set(zeroed(git(root, "ls-tree", "-r", "-z", "--name-only", commit)));
	const read = new Map<string, string | null>();
	return path => {
		if (!read.has(path)) read.set(path, held.has(path) ? git(root, "cat-file", "blob", `${commit}:${path}`) : null);
		return read.get(path)!;
	};
}

/** The working tree, and the commits where the change starts and where the map was recorded. */
export function treeOf(root: string, from: string, recorded: string, changes: Change[]): Tree {
	const [before, then] = [filesOf(root, from), filesOf(root, recorded)];
	const differ = new Set(changes.map(change => change.path));
	const listed = zeroed(git(root, "ls-files", "--cached", "--others", "--exclude-standard", "-z")).filter(path => existsSync(join(root, path)));
	return {
		// What did not change is read from disk, which starts no Git.
		before: path => (differ.has(path) ? before(path) : onDisk(root, path)),
		after: path => onDisk(root, path),
		recorded: then,
		files: () => listed,
	};
}
