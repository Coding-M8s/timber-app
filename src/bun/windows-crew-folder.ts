/**
 * Where the crew folders are made on Windows (issue 1591), and how that place
 * is kept to the person. Windows has no `/tmp` and no file modes: its
 * temporary folder lets other accounts in (Codex's sandbox users, for one),
 * and a folder's privacy is its access list. So the folders go under
 * `%LOCALAPPDATA%\timber-app\crew`, one `mkdtemp` folder each, and that
 * parent is given an access list of its own, inherited by nothing above it:
 * full control for the person, SYSTEM, and Administrators, as Timber's own
 * private storage has it. Every folder and file made in it inherits that.
 *
 * Timber's `timber crew` checks no owner or mode on Windows; it only needs
 * an absolute path to a folder that is not a link.
 */
import { lstatSync, mkdirSync } from "node:fs";
import { win32 } from "node:path";

/** Runs a program, by its path and arguments, and gives its exit code and output; null when it could not start. */
export type RunProgram = (argv: readonly string[]) => { code: number; stdout: string } | null;

/** SYSTEM and Administrators, which Windows lets in everywhere anyway. */
const SERVICE_SIDS = ["S-1-5-18", "S-1-5-32-544"];
const SID = /^S-1-\d+(?:-\d+)+$/;

/** The crew folders' parent on Windows, or null without %LOCALAPPDATA%. */
export function windowsCrewRoot(environment: Record<string, string | undefined> = process.env): string | null {
	const local = environment.LOCALAPPDATA;
	return local && win32.isAbsolute(local) ? win32.join(local, "timber-app", "crew") : null;
}

/** The user's SID from `whoami /user /fo csv /nh`, whose one line is `"name","S-1-..."`; null when it says something else. */
export function sidOfWhoami(output: string): string | null {
	const sid = /"(S-1-[^"]+)"\s*$/.exec(output.trim())?.[1];
	return sid !== undefined && SID.test(sid) ? sid : null;
}

/**
 * The `icacls` runs that leave `folder` with only the person, SYSTEM, and
 * Administrators: back to what it inherits, which drops any entry given to
 * it alone, then without what it inherits, and with full control for the
 * three, passed on to everything in it.
 */
export function lockCommands(icacls: string, folder: string, sid: string): string[][] {
	const grants = [sid, ...SERVICE_SIDS].flatMap(each => ["/grant:r", `*${each}:(OI)(CI)F`]);
	return [[icacls, folder, "/reset", "/Q"], [icacls, folder, "/inheritance:r", ...grants, "/Q"]];
}

function systemProgram(environment: Record<string, string | undefined>, name: string): string {
	return win32.join(environment.SystemRoot || "C:\\Windows", "System32", name);
}

function defaultRun(argv: readonly string[]): { code: number; stdout: string } | null {
	try {
		const run = Bun.spawnSync([...argv], { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 10_000 });
		return { code: run.exitCode ?? -1, stdout: run.stdout.toString() };
	} catch {
		return null;
	}
}

/**
 * Make the crew folders' parent and keep it to the person. Answers why it
 * cannot be used, or null once it can. A link or a file in its place is not
 * used: the folders would then be somewhere else.
 */
export function lockWindowsCrewRoot(root: string, run: RunProgram = defaultRun, environment: Record<string, string | undefined> = process.env): string | null {
	try {
		mkdirSync(root, { recursive: true });
		const info = lstatSync(root);
		if (info.isSymbolicLink() || !info.isDirectory()) return `${root} is not a folder`;
	} catch (error) {
		return `${root} could not be made: ${(error as Error).message}`;
	}
	const who = run([systemProgram(environment, "whoami.exe"), "/user", "/fo", "csv", "/nh"]);
	const sid = who === null || who.code !== 0 ? null : sidOfWhoami(who.stdout);
	if (sid === null) return "whoami did not say who this user is";
	for (const argv of lockCommands(systemProgram(environment, "icacls.exe"), root, sid)) {
		const done = run(argv);
		if (done === null || done.code !== 0) return `icacls could not keep ${root} to this user`;
	}
	return null;
}
