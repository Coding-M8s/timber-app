import { createHash } from "node:crypto";
import { cpSync, existsSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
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

/** What a host runs: its Bun and its script. */
interface HostProgram {
	execPath: string;
	script: string;
}

/** The install's folder that holds `bin` and `Resources`, when the host's script is the bundle's, with node-pty beside it; otherwise null. */
function bundleOf(program: HostProgram): string | null {
	const bundle = dirname(dirname(program.execPath));
	const bundled = basename(program.script) === "session-host.js" && !relative(bundle, program.script).startsWith("..");
	return bundled && existsSync(join(dirname(program.script), "node_modules", "node-pty")) ? bundle : null;
}

/** The same program in the folder `at`, laid out as the bundle is. */
function programIn(at: string, bundle: string, program: HostProgram): HostProgram {
	return { execPath: join(at, relative(bundle, program.execPath)), script: join(at, relative(bundle, program.script)) };
}

const isWhole = (program: HostProgram) => existsSync(program.execPath) && existsSync(program.script);

/** Copy the bundle's `parts` into `to`, made new. */
function copyParts(bundle: string, parts: readonly string[], to: string): void {
	rmSync(to, { recursive: true, force: true });
	for (const part of parts.filter(part => existsSync(join(bundle, part)))) cpSync(join(bundle, part), join(to, part), { recursive: true });
}

/**
 * Put the copy made at `partial` in its place, `copy`, and answer where it is.
 * When another start made it meanwhile, that one is used; when a host runs
 * from what is left of a broken one, the new copy is run where it was made.
 */
function placeCopy(partial: string, copy: string, made: HostProgram, aside: HostProgram): HostProgram {
	try {
		rmSync(copy, { recursive: true, force: true });
		renameSync(partial, copy);
		return made;
	} catch {
		if (!isWhole(made)) return aside;
		rmSync(partial, { recursive: true, force: true });
		return made;
	}
}

/**
 * The Bun and script to run the host with: the copy of this build's, made now
 * when it is not there yet, or again when it lost a file. A host run from
 * source, not from an install's bundle, runs where it is.
 */
export function prepareHostCopy(options: { execPath: string; script: string; root: string }): HostProgram {
	const program = { execPath: options.execPath, script: options.script };
	const bundle = bundleOf(program);
	if (bundle === null) return program;
	const name = copyName(program.execPath, program.script);
	const made = programIn(join(options.root, name), bundle, program);
	if (isWhole(made)) return made;
	// Made aside, then renamed: a copy under its own name is always whole.
	const partial = join(options.root, `${name}.partial-${process.pid}`);
	copyParts(bundle, partsOf(bundle, program.execPath, program.script), partial);
	return placeCopy(partial, join(options.root, name), made, programIn(partial, bundle, program));
}

/** How long a copy being made is left alone by a host cleaning up. */
const PARTIAL_MILLISECONDS = 60_000;

/**
 * Remove every copy in `root` but `keep`, unless a program still runs from
 * it: Windows refuses to delete a program's file while it runs, so its
 * `bun.exe` is tried first, and a copy whose `bun.exe` stays is left for later.
 * Answers how many were removed.
 */
export function removeOldHostCopies(root: string, keep: string | null, now = Date.now()): number {
	return namesIn(root).filter(name => name !== keep && removeCopy(join(root, name), now)).length;
}

function namesIn(folder: string): string[] {
	try {
		return readdirSync(folder);
	} catch {
		return [];
	}
}

/** Whether `copy` is being made now, by a start that is left to finish it. */
function beingMade(copy: string, now: number): boolean {
	return basename(copy).includes(".partial-") && now - statSync(copy).mtimeMs < PARTIAL_MILLISECONDS;
}

/** Remove one copy, its `bun.exe` first; false when a host runs from it still, or it is being made. */
function removeCopy(copy: string, now: number): boolean {
	try {
		if (beingMade(copy, now)) return false;
		rmSync(join(copy, "bin", "bun.exe"), { force: true });
		rmSync(copy, { recursive: true, force: true });
		return true;
	} catch {
		return false;
	}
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
