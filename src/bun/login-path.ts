/**
 * On macOS an app opened from the Dock or Finder gets the PATH
 * `/usr/bin:/bin:/usr/sbin:/sbin`, not the one of the person's shell. This
 * asks the login shell for its PATH and puts those folders on the PATH the
 * app looks on, so agents and tools in folders such as `~/.local/bin` are
 * found. A shell that is slow or fails leaves the started PATH as it is.
 * Linux and Windows are left alone.
 */
import { accessSync, constants } from "node:fs";
import { basename } from "node:path";
import { searchPath, searchPathKey } from "./timber";

type Environment = Record<string, string | undefined>;

/** How long the login shell may take. The window still opens after that, on the PATH the app was started with. */
export const LOGIN_PATH_TIMEOUT_MS = 5_000;

const PATH_MARK = "__TIMBER_PATH__";
const PATH_END = "__END_TIMBER_PATH__";

/** The login shell to ask, or null when none can be run. */
export function loginShellOf(environment: Environment, isExecutable: (path: string) => boolean = executableFile): string | null {
	const named = environment.SHELL;
	if (typeof named === "string" && named.startsWith("/") && !named.includes("\0") && isExecutable(named)) return named;
	return isExecutable("/bin/zsh") ? "/bin/zsh" : null;
}

/**
 * The words the login shell is started with. `-l` reads the login files and
 * `-i` the interactive ones, as Terminal does, so a PATH set in `.zshrc` is
 * there. The command is a constant: nothing from the person is read by the
 * shell.
 */
export function loginPathArguments(shell: string): string[] {
	const print = basename(shell) === "fish"
		? `printf '\\n${PATH_MARK}%s${PATH_END}\\n' (string join : $PATH)`
		: `printf '\\n${PATH_MARK}%s${PATH_END}\\n' "$PATH"`;
	return [shell, "-l", "-i", "-c", print];
}

/** The PATH between the marks the shell was asked to print, or null when they are missing or empty. */
export function pathFromShellOutput(output: string): string | null {
	const start = output.indexOf(PATH_MARK);
	const end = output.indexOf(PATH_END, start + PATH_MARK.length);
	if (start === -1 || end === -1) return null;
	const path = output.slice(start + PATH_MARK.length, end).trim();
	return path === "" ? null : path;
}

/**
 * Folders of `primary`, then any of `extra` that were not already there.
 * Empty entries are dropped: on POSIX an empty entry means the current folder.
 */
export function mergeSearchPaths(primary: string, extra: string, delimiter = ":"): string {
	const seen = new Set<string>();
	const folders: string[] = [];
	for (const path of [primary, extra]) {
		for (const folder of path.split(delimiter)) {
			if (folder === "" || seen.has(folder)) continue;
			seen.add(folder);
			folders.push(folder);
		}
	}
	return folders.join(delimiter);
}

export interface LoginPathOptions {
	platform?: NodeJS.Platform;
	timeoutMs?: number;
	run?: (argv: string[], timeoutMs: number) => Promise<string | null>;
	isExecutable?: (path: string) => boolean;
	warn?: (message: string) => void;
}

/**
 * On macOS, add the login shell's PATH folders to `environment`. Other
 * systems are left as they are. A missing, slow, or failing shell does
 * nothing, so the app still starts.
 */
export async function applyLoginPath(environment: Environment = process.env, options: LoginPathOptions = {}): Promise<void> {
	const platform = options.platform ?? process.platform;
	if (platform !== "darwin") return;
	const warn = options.warn ?? (message => console.warn(message));
	const shell = loginShellOf(environment, options.isExecutable);
	if (shell === null) {
		warn("Could not read the login shell's PATH, so programs are looked for on the PATH the app was started with.");
		return;
	}
	const timeoutMs = options.timeoutMs ?? LOGIN_PATH_TIMEOUT_MS;
	const run = options.run ?? runLoginShell;
	const output = await run(loginPathArguments(shell), timeoutMs);
	const login = output === null ? null : pathFromShellOutput(output);
	if (login === null) {
		warn("Could not read the login shell's PATH, so programs are looked for on the PATH the app was started with.");
		return;
	}
	const key = searchPathKey(environment);
	environment[key] = mergeSearchPaths(login, searchPath(environment));
	console.log("PATH includes the login shell's folders.");
}

function executableFile(path: string): boolean {
	try {
		accessSync(path, constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

/** Run the login shell and return what it printed, or null when it fails or takes too long. */
async function runLoginShell(argv: string[], timeoutMs: number): Promise<string | null> {
	try {
		const child = Bun.spawn(argv, {
			stdin: "ignore",
			stdout: "pipe",
			stderr: "ignore",
		});
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			stopShell(child.pid);
		}, timeoutMs);
		try {
			// A killed shell can leave a child holding stdout, so the wait is raced, not only the process.
			const read = Promise.all([new Response(child.stdout).text(), child.exited]).then(([stdout, exitCode]) => (exitCode === 0 ? stdout : null));
			const timeout = new Promise<null>(resolve => {
				setTimeout(() => resolve(null), timeoutMs);
			});
			const output = await Promise.race([read, timeout]);
			return timedOut ? null : output;
		} finally {
			clearTimeout(timer);
			if (timedOut) stopShell(child.pid);
		}
	} catch {
		return null;
	}
}

/** Stop the login shell and anything it started, such as a sleep in a slow profile. */
function stopShell(pid: number): void {
	try {
		process.kill(-pid, "SIGKILL");
	} catch {
		try {
			process.kill(pid, "SIGKILL");
		} catch {
			// Already gone.
		}
	}
}
