import { createHash } from "node:crypto";
import { cpSync, existsSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unlinkSync } from "node:fs";
import { basename, dirname, join, relative, win32 } from "node:path";
import type { HostLaunch } from "../shared/host-protocol";

/*
 * The session host on Windows runs from a copy of what it needs, outside the
 * install (issue 1589). Windows does not let a file that a running program has
 * open be replaced, so a host running from the install's own `bun.exe`,
 * node-pty, and ConPTY would stop an update while sessions are kept. Each
 * build's copy is made once, in a folder named for what it holds, and laid out
 * as the install is, so the host finds node-pty, the sounds, and the icon
 * where it would there. The copies are in the host's own private folder, so
 * each channel and checkout keeps its own. A host that starts removes every
 * other copy no program runs from.
 */

/** Where the copies are: in the host's own folder. */
export function hostCopiesFolder(hostFolder: string): string {
	return join(hostFolder, "copies");
}

/** What a copy holds, relative to the install's folder that holds `bin` and `Resources`. */
function partsOf(bundle: string, execPath: string, script: string): string[] {
	const scripts = dirname(script);
	return [
		relative(bundle, execPath),
		relative(bundle, script),
		relative(bundle, join(scripts, "node_modules", "node-pty")),
		relative(bundle, join(scripts, "..", "sounds")),
		join("Resources", "app.ico"),
	];
}

/** A copy's name: a hash of the host's script, its Bun, and node-pty, so a new build gets a new copy. */
export function copyName(execPath: string, script: string): string {
	const hash = createHash("sha256");
	hash.update(readFileSync(script));
	const bun = statSync(execPath);
	hash.update(`\n${bun.size}:${Math.trunc(bun.mtimeMs)}\n`);
	const pty = join(dirname(script), "node_modules", "node-pty", "package.json");
	if (existsSync(pty)) hash.update(readFileSync(pty));
	return hash.digest("hex").slice(0, 16);
}

/**
 * The Bun and script to run the host with: the copy of this build's, made now
 * when it is not there yet. A host run from source, not from an install's
 * bundle, runs where it is.
 */
export function prepareHostCopy(options: { execPath: string; script: string; root: string }): { execPath: string; script: string } {
	const { execPath, script, root } = options;
	const bundle = dirname(dirname(execPath));
	if (basename(script) !== "session-host.js" || relative(bundle, script).startsWith("..") || !existsSync(join(dirname(script), "node_modules", "node-pty"))) return { execPath, script };
	const name = copyName(execPath, script);
	const copy = join(root, name);
	const parts = partsOf(bundle, execPath, script);
	const made = { execPath: join(copy, "bin", basename(execPath)), script: join(copy, relative(bundle, script)) };
	if (existsSync(made.execPath) && existsSync(made.script)) return made;
	// Made aside, then renamed: a copy under its own name is always whole. One that lost a file is made again.
	const partial = join(root, `${name}.partial-${process.pid}`);
	rmSync(partial, { recursive: true, force: true });
	for (const part of parts) {
		const from = join(bundle, part);
		if (existsSync(from)) cpSync(from, join(partial, part), { recursive: true });
	}
	try {
		rmSync(copy, { recursive: true, force: true });
		renameSync(partial, copy);
	} catch {
		// Another start made it meanwhile, or a host runs from what is left of it: the new one is run where it was made.
		if (!existsSync(made.execPath) || !existsSync(made.script)) return { execPath: join(partial, relative(bundle, execPath)), script: join(partial, relative(bundle, script)) };
		rmSync(partial, { recursive: true, force: true });
	}
	return made;
}

/** How long a copy being made is left alone by a host cleaning up. */
const PARTIAL_MILLISECONDS = 60_000;

/**
 * Remove every copy in `root` but `keep`, unless a program still runs from
 * it: Windows refuses to delete a program's file while it runs, so its
 * `bun.exe` is tried first, and a copy whose `bun.exe` stays is left for later.
 * Answers how many were removed.
 */
export function removeOldHostCopies(root: string, keep: string | null): number {
	let removed = 0;
	let names: string[];
	try {
		names = readdirSync(root);
	} catch {
		return 0;
	}
	for (const name of names) {
		if (name === keep) continue;
		const copy = join(root, name);
		try {
			// A copy being made now is left to the start making it.
			if (name.includes(".partial-") && Date.now() - statSync(copy).mtimeMs < PARTIAL_MILLISECONDS) continue;
			const bun = join(copy, "bin", "bun.exe");
			if (existsSync(bun)) unlinkSync(bun);
			rmSync(copy, { recursive: true, force: true });
			removed += 1;
		} catch {
			// A host runs from it still.
		}
	}
	return removed;
}

/** The name of the copy a host runs from, when its Bun is one in `root`; otherwise null. */
export function copyOf(execPath: string, root: string): string | null {
	const copy = dirname(dirname(execPath));
	return dirname(copy) === root ? basename(copy) : null;
}

const wait = (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds));

/**
 * Remove the host's folder and its copies, as an uninstall does once the kept
 * sessions ended. The host may still be ending, holding its copy's files, so
 * this tries again for a few seconds. Answers what could not be removed.
 */
export async function removeHostFiles(paths: readonly string[], milliseconds = 5000): Promise<string[]> {
	const deadline = Date.now() + milliseconds;
	let left = [...paths];
	while (true) {
		left = left.filter(path => {
			try {
				rmSync(path, { recursive: true, force: true });
				return existsSync(path);
			} catch {
				return true;
			}
		});
		if (left.length === 0 || Date.now() >= deadline) return left;
		await wait(200);
	}
}

/**
 * How a click on a notice starts the installed app on Windows while it is
 * closed: the install's launcher. Null for a copy run from source.
 */
export function windowsLaunch(execPath: string, environment: Record<string, string | undefined>, exists: (path: string) => boolean = existsSync): HostLaunch | null {
	// An install runs `<install>\app\bin\bun.exe`.
	const bin = win32.dirname(execPath);
	const app = win32.dirname(bin);
	if (win32.basename(bin) !== "bin" || win32.basename(app) !== "app") return null;
	const root = win32.dirname(app);
	const launcher = win32.join(root, "app", "bin", "launcher.exe");
	if (!exists(launcher)) return null;
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(environment)) if (value !== undefined) env[key] = value;
	return { executable: launcher, args: [], env, cwd: root };
}
