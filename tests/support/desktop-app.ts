import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEST_CONTROL_VARIABLE, type ControlState } from "../../src/bun/test-control";
import { killProcessesOf, processesOf } from "../../scripts/test";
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

/** A real repository with one commit, saved in the sandbox's settings as the one repository the app shows. Answers its path. */
export function createRepository(sandbox: Sandbox, name = "sample"): string {
	const path = join(sandbox.root, name);
	mkdirSync(path);
	git(path, "init", "--quiet", "--initial-branch=main");
	writeFileSync(join(path, "README.md"), "A repository for the desktop test.\n");
	git(path, "add", "README.md");
	git(path, "-c", "user.name=Desktop Test", "-c", "user.email=desktop-test@example.invalid", "commit", "--quiet", "-m", "First commit");
	const commonDir = git(path, "rev-parse", "--path-format=absolute", "--git-common-dir");
	mkdirSync(join(sandbox.root, "config", "timber-app"), { recursive: true });
	writeFileSync(sandbox.settingsFile, serializeSettings({ repositories: [{ path, commonDir }] }));
	return path;
}

/** The environment the app gets: only what it needs, every folder in the sandbox. */
function sandboxEnvironment(sandbox: Sandbox): Record<string, string> {
	const environment: Record<string, string> = {
		PATH: process.env.PATH ?? "/usr/bin:/bin",
		HOME: sandbox.home,
		XDG_CONFIG_HOME: join(sandbox.root, "config"),
		XDG_CACHE_HOME: join(sandbox.root, "cache"),
		XDG_DATA_HOME: join(sandbox.root, "data"),
		XDG_STATE_HOME: join(sandbox.root, "state"),
		XDG_RUNTIME_DIR: sandbox.runtime,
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
	const child: ChildProcess = spawn(launcher, [], { cwd: sandbox.home, env: sandboxEnvironment(sandbox), stdio: ["ignore", "pipe", "pipe"] });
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
			// started for kept sessions runs on by design, so only it may stay, with `stopKept` false.
			const quitted = () => gone && processesOf(sandbox.root).filter(pid => !isSessionHost(pid)).length === 0;
			await pollUntil(async () => quitted() || undefined, 20_000, () => new Error(`The app did not quit within 20 seconds.\n${output}`), 100);
		},
		exited,
	};
	return app;
}

function isSessionHost(pid: number): boolean {
	try {
		return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("session-host.js");
	} catch {
		return false;
	}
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
