import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEST_CONTROL_VARIABLE, type ControlSession, type ControlState } from "../../src/bun/test-control";
import { killProcessesOf, processesOf } from "../../scripts/test";
import { type Preferences, defaultPreferences } from "../../src/shared/preferences";
import { serializeSettings } from "../../src/shared/settings";

/**
 * Starts the built app for the desktop tests (issue 926; docs/architecture.md,
 * "The desktop test"), and drives it through its test control channel
 * (src/bun/test-control.ts).
 *
 * The app runs in a sandbox: HOME, every XDG folder, and TMPDIR are folders of
 * a temporary one, so nothing of the person's own is read or written. A
 * development build is needed, as only that has the control channel:
 * `bun run test:desktop` builds one and names its launcher in
 * TIMBER_APP_DESKTOP_LAUNCHER. Without the variable the tests are skipped, as
 * the browser tests are without Chrome; with it set to a file that is not
 * there, they fail, so a broken build never passes as skipped.
 */
export const DESKTOP_LAUNCHER_VARIABLE = "TIMBER_APP_DESKTOP_LAUNCHER";

export const desktopLauncher: string | null = (() => {
	const named = process.env[DESKTOP_LAUNCHER_VARIABLE];
	if (!named) return null;
	if (!existsSync(named)) throw new Error(`${DESKTOP_LAUNCHER_VARIABLE} names ${named}, which is not there. Run bun run test:desktop.`);
	return named;
})();

/** A Unix socket's path, with its closing NUL, fits in 108 bytes; the session host's socket is the deepest one. */
const SOCKET_PATH_LIMIT = 108;

export interface Sandbox {
	root: string;
	home: string;
	runtime: string;
	settingsFile: string;
	socket: string;
}

/** A temporary folder that stands for the person's home and every place the app keeps something. */
export function createSandbox(): Sandbox {
	const root = mkdtempSync(join(tmpdir(), "timber-desktop-"));
	const home = join(root, "home");
	const runtime = join(root, "run");
	for (const folder of [home, join(root, "config"), join(root, "cache"), join(root, "data"), join(root, "state"), join(root, "tmp")]) mkdirSync(folder);
	// Private, as XDG_RUNTIME_DIR must be; the control socket and the session host's are in it.
	mkdirSync(runtime, { mode: 0o700 });
	const socket = join(runtime, "control.sock");
	const deepest = join(runtime, "timber-app-host-dev-00000000", "host.sock");
	if (deepest.length >= SOCKET_PATH_LIMIT) throw new Error(`The sandbox's sockets would not fit in a Unix socket path: ${deepest}`);
	return { root, home, runtime, settingsFile: join(root, "config", "timber-app", "settings.json"), socket };
}

function git(cwd: string, ...args: string[]): string {
	const result = spawnSync("git", args, { cwd, encoding: "utf8" });
	if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
	return result.stdout.trim();
}

export interface RepositoryOptions {
	name?: string;
	/** Preferences saved with it, on top of the defaults, such as `keepSessions: true`. None are saved when left out. */
	preferences?: Partial<Preferences>;
}

/**
 * A real repository with one commit, saved in the sandbox's settings as the one repository the app shows, with the
 * preferences given. Answers its path.
 */
export function createRepository(sandbox: Sandbox, { name = "sample", preferences }: RepositoryOptions = {}): string {
	const path = join(sandbox.root, name);
	mkdirSync(path);
	git(path, "init", "--quiet", "--initial-branch=main");
	writeFileSync(join(path, "README.md"), "A repository for the desktop test.\n");
	git(path, "add", "README.md");
	git(path, "-c", "user.name=Desktop Test", "-c", "user.email=desktop-test@example.invalid", "commit", "--quiet", "-m", "First commit");
	const commonDir = git(path, "rev-parse", "--path-format=absolute", "--git-common-dir");
	mkdirSync(join(sandbox.root, "config", "timber-app"), { recursive: true });
	const saved = preferences === undefined ? {} : { preferences: { ...defaultPreferences(), ...preferences } };
	writeFileSync(sandbox.settingsFile, serializeSettings({ repositories: [{ path, commonDir }], ...saved }));
	return path;
}

/** The environment the app gets: only what it needs, every folder in the sandbox. */
function sandboxEnvironment(sandbox: Sandbox): Record<string, string> {
	const environment: Record<string, string> = {
		// A test may put a stand-in for a program in the sandbox's own bin.
		PATH: `${join(sandbox.root, "bin")}:${process.env.PATH ?? "/usr/bin:/bin"}`,
		HOME: sandbox.home,
		XDG_CONFIG_HOME: join(sandbox.root, "config"),
		XDG_CACHE_HOME: join(sandbox.root, "cache"),
		XDG_DATA_HOME: join(sandbox.root, "data"),
		XDG_STATE_HOME: join(sandbox.root, "state"),
		XDG_RUNTIME_DIR: sandbox.runtime,
		// A socket that is not there, so nothing starts a bus of its own or finds the person's, and their keyring with it.
		DBUS_SESSION_BUS_ADDRESS: `unix:path=${join(sandbox.runtime, "no-bus")}`,
		// Also what scripts/test.ts looks for to stop what a killed run left.
		TMPDIR: join(sandbox.root, "tmp"),
		SHELL: "/bin/sh",
		LANG: "C.UTF-8",
		[TEST_CONTROL_VARIABLE]: sandbox.socket,
	};
	if (process.env.DISPLAY) environment.DISPLAY = process.env.DISPLAY;
	if (process.env.XAUTHORITY) environment.XAUTHORITY = process.env.XAUTHORITY;
	return environment;
}

export interface RunningApp {
	/** What the app said on its output and error, for a failure's message. */
	log(): string;
	state(): Promise<ControlState>;
	/** Wait until the state passes `check`, asking every 250 ms; fails with the last state after `timeout`. */
	waitFor(what: string, check: (state: ControlState) => boolean, timeout?: number): Promise<ControlState>;
	/** Run one of the control's page actions (`PAGE_ACTIONS` in src/bun/test-control.ts). Answers whether it found what it clicks. */
	page(action: string): Promise<boolean>;
	write(id: string, data: string): Promise<void>;
	/** Quit as the person's Quit answer does, and wait for the app to be gone. */
	quit(options?: { stopKept?: boolean }): Promise<void>;
	/** Resolves with the exit code when the app is gone. */
	exited: Promise<number | null>;
}

async function control(sandbox: Sandbox, method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
	const response = await fetch(`http://localhost${path}`, {
		method,
		unix: sandbox.socket,
		// A main process that hangs fails the wait with its message, not the test's own time limit.
		signal: AbortSignal.timeout(5000),
		...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
	});
	const answer: unknown = await response.json();
	if (!response.ok) throw new Error(`${method} ${path}: ${JSON.stringify(answer)}`);
	return answer;
}

/** Ask `attempt` every `every` milliseconds until it answers something other than undefined; after `timeout`, throw `failure()`. */
export async function pollUntil<T>(attempt: () => Promise<T | undefined>, timeout: number, failure: () => Error, every = 250): Promise<T> {
	const until = Date.now() + timeout;
	while (Date.now() < until) {
		const found = await attempt();
		if (found !== undefined) return found;
		await Bun.sleep(every);
	}
	throw failure();
}

/** Start the built app in the sandbox. The control channel answers once its window is made. */
export function launchApp(sandbox: Sandbox, launcher: string): RunningApp {
	let output = "";
	// With no core dumps. Without a GPU, WebKit's web process compiles shaders on its main thread, and can still be at it
	// when the app quits. WebKit then crashes it after 10 seconds, and Ubuntu's crash reporter took 10 to 25 more to read
	// its memory, so it outlived the wait in `quit`. Linux takes a limit of 1 byte as "do not start the crash reporter".
	const child: ChildProcess = spawn("prlimit", ["--core=1", launcher], { cwd: sandbox.home, env: sandboxEnvironment(sandbox), stdio: ["ignore", "pipe", "pipe"] });
	child.stdout?.on("data", chunk => (output += String(chunk)));
	child.stderr?.on("data", chunk => (output += String(chunk)));
	const exited = new Promise<number | null>(resolve => child.on("exit", code => resolve(code)));
	let gone = false;
	void exited.then(() => (gone = true));

	const app: RunningApp = {
		log: () => output,
		state: async () => (await control(sandbox, "GET", "/state")) as ControlState,
		async waitFor(what, check, timeout = 30_000) {
			let last: ControlState | string = "no answer yet";
			return pollUntil(async () => {
				if (gone) throw new Error(`The app quit while waiting for ${what}.\n${output}`);
				last = await app.state().catch(error => String(error));
				return typeof last !== "string" && check(last) ? last : undefined;
			}, timeout, () => new Error(`Timed out waiting for ${what}. Last state: ${JSON.stringify(last, null, 2)}\nApp output:\n${output}`));
		},
		page: async action => ((await control(sandbox, "POST", "/page", { action })) as { done: boolean }).done,
		write: async (id, data) => void await control(sandbox, "POST", "/write", { id, data }),
		async quit(options) {
			await control(sandbox, "POST", "/quit", { stopKept: options?.stopKept === true });
			// The launcher, and the main process and its helpers, which have TMPDIR in the sandbox. A session host
			// started for kept sessions runs on by design with its sessions, so only they may stay, with `stopKept` false.
			const staying = () => options?.stopKept === true ? new Set<number>() : new Set(sessionHosts(sandbox).flatMap(host => [host.pid, ...host.descendants]));
			let left: number[] = [];
			const quitted = () => {
				const kept = staying();
				left = processesOf(sandbox.root).filter(pid => !kept.has(pid));
				return gone && left.length === 0;
			};
			const failure = () => new Error(gone
				? `The app quit, but these processes of the sandbox were still running after 20 seconds: ${left.map(describeLeftProcess).join(", ")}.\n${output}`
				: `The app did not quit within 20 seconds.\n${output}`);
			await pollUntil(async () => quitted() || undefined, 20_000, failure, 100);
		},
		exited,
	};
	return app;
}

/** The running shells in a worktree's folder. */
export const shellsIn = (state: ControlState, path: string): ControlSession[] =>
	state.sessions.filter(session => session.kind === "terminal" && session.path === path && session.running);

/** What `tty` answers in a real pseudo terminal. */
export const tty = /\/dev\/pts\/\d+/;

/** Open a shell as a person does: wait for the repository's row, select the worktree, then Open terminal. Answers the shell once it answers `tty`. */
export async function openShell(app: RunningApp, repository: string): Promise<ControlSession> {
	await app.waitFor("the page and the repository's row", state => state.page.loaded && state.page.rows.length > 0, 60_000);
	if (!await app.page("select-first-worktree")) throw new Error("The sidebar has no worktree to select.");
	await app.waitFor("the worktree to be selected", state => state.page.selected !== null);
	if (!await app.page("open-terminal")) throw new Error("The worktree has no Open terminal to click.");
	const opened = await app.waitFor("a shell in the repository", state => shellsIn(state, repository).length === 1);
	const shell = shellsIn(opened, repository)[0]!;
	// It runs in a real pseudo terminal: tty names one.
	await app.write(shell.id, "tty\r");
	await app.waitFor("tty's answer", state => tty.test(shellsIn(state, repository)[0]?.output ?? ""));
	await app.waitFor("the shell's chip", state => state.page.chips.some(chip => chip.id === shell.id && !chip.sleeping));
	return shell;
}

/** The end of what a session printed. */
export const outputOf = (state: ControlState, id: string): string => state.sessions.find(session => session.id === id)?.output ?? "";

/** A session host that runs from the sandbox: its process, the socket it listens at, and the processes under it (its sessions). */
export interface SessionHostProcess {
	pid: number;
	socket: string | null;
	descendants: number[];
}

function commandLine(pid: number): string[] {
	try {
		return readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0");
	} catch {
		return [];
	}
}

/** The parent of a process, from /proc/<pid>/stat, whose second field (the name, in parentheses) may hold spaces. */
function parentOf(pid: number): number | null {
	try {
		const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
		const parent = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
		return Number.isInteger(parent) && parent > 0 ? parent : null;
	} catch {
		return null;
	}
}

/** Whether `ancestor` is `pid`'s parent, or its parent's, and so on. */
function descendsFrom(pid: number, ancestor: number): boolean {
	for (let at = parentOf(pid); at !== null && at !== 1; at = parentOf(at)) if (at === ancestor) return true;
	return false;
}

/** Every session host (`session-host.js`) running from the sandbox, with the processes under it. Linux only, as `processesOf` is. */
export function sessionHosts(sandbox: Sandbox): SessionHostProcess[] {
	const running = processesOf(sandbox.root);
	return running.filter(pid => commandLine(pid).some(part => part.endsWith("session-host.js"))).map(pid => {
		const words = commandLine(pid);
		const at = words.indexOf("--socket");
		return { pid, socket: at >= 0 ? words[at + 1] ?? null : null, descendants: running.filter(other => descendsFrom(other, pid)) };
	});
}

/** A process by its id and command line, for a failure's message. */
function describeProcess(pid: number): string {
	return `${pid} (${commandLine(pid).join(" ").trim()})`;
}

/** A file of a process in /proc, or "?" once it is gone. */
function procText(pid: number, file: string): string {
	try {
		return readFileSync(`/proc/${pid}/${file}`, "utf8").trim();
	} catch {
		return "?";
	}
}

function threadsOf(pid: number): string[] {
	try {
		return readdirSync(`/proc/${pid}/task`);
	} catch {
		return [];
	}
}

/**
 * The same, with what each of its threads waits in, for a process that should have ended. That told why WebKit's
 * web process outlived the app: one thread was writing a core dump (see `launchApp`).
 */
function describeLeftProcess(pid: number): string {
	const waits = threadsOf(pid).map(id => `${procText(pid, `task/${id}/comm`)} in ${procText(pid, `task/${id}/wchan`)}`);
	return `${describeProcess(pid)}, threads: ${waits.join("; ")}`;
}

/** Whether a process still runs. */
export function isRunning(pid: number): boolean {
	return existsSync(`/proc/${pid}`);
}

/**
 * Stop whatever still runs from the sandbox, then remove it. The app is found by its TMPDIR: the launcher starts it
 * in its own folder, not in the sandbox (`processesOf` in scripts/test.ts).
 */
export function removeSandbox(sandbox: Sandbox): void {
	killProcessesOf(sandbox.root);
	// A process that was dying may still have been writing.
	rmSync(sandbox.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
