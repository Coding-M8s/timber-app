/**
 * The session host as a program: `bun session-host.js --socket <path>` runs
 * one, which the app starts detached; `--stop-all` stops every kept session
 * of the person's hosts, with no app (see docs/decision-kept-sessions.md).
 * Nothing here loads Electrobun, so the installed app's own Bun runs it.
 * On Windows (issue 1589) the socket is a named pipe, so `--folder <path>`
 * names the host's folder; the host makes the pipe private as it listens,
 * ends whole process trees, shows toasts, and removes copies of older builds
 * it no longer runs from (./windows-host.ts).
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { messageOf } from "../shared/error-message";
import type { HostLaunch } from "../shared/host-protocol";
import { createDesktopNotices } from "./desktop-notices";
import { connectNotificationServer } from "./notification-server";
import { sessionBusAddress } from "./dbus";
import { APP_IDENTIFIER, APP_NAME } from "../shared/app-info";
import { PROBE_ANSWER } from "../shared/program-status";
import { asWin32KeyEvents } from "../shared/win32-input";
import { type HostPaths, ensureHostFolder, hostParentFolders, hostsIn, isPipePath, loadToken, readToken, socketPathProblem } from "./host-paths";
import { windowsSessionProcesses } from "./process-tree";
import { connectToastHost } from "./windows-toasts";
import { windowIconFile } from "./window-icon";
import { copyOf, hostCopiesFolder, removeOldHostCopies } from "./windows-host";
import { stopHostAt } from "./kept-sessions";
import { settingsFilePath } from "./settings";
import { startPseudoTerminal } from "./pseudo-terminal";
import { createAwayAlerts } from "./session-host-alerts";
import { type SessionHost, type SessionHostDependencies, createSessionHost } from "./session-host-core";
import { bundledSoundsFolder, createSoundPlayer } from "./sounds";

export interface HostArguments {
	socket: string | null;
	/** The host's folder, where the socket is a pipe and has none. */
	folder: string | null;
	stopAll: boolean;
}

/** Read `--socket <path>`, `--folder <path>`, and `--stop-all`. Null when anything else is given. */
export function parseHostArguments(argv: readonly string[]): HostArguments | null {
	const read: HostArguments = { socket: null, folder: null, stopAll: false };
	for (let at = 0; at < argv.length; at += 1) {
		const word = argv[at]!;
		const next = argv[at + 1];
		if (word === "--stop-all") read.stopAll = true;
		else if ((word === "--socket" || word === "--folder") && next !== undefined) {
			read[word === "--socket" ? "socket" : "folder"] = next;
			at += 1;
		} else return null;
	}
	return read;
}

/** Every socket of the person's hosts, whatever the channel, under `$XDG_RUNTIME_DIR` and under the settings folder the app falls back to. */
export function socketsToStop(environment: Record<string, string | undefined>): string[] {
	return hostsToStop(environment).map(host => host.socket);
}

/** Every host of the person, whatever the channel: on Windows each folder's pipe, named for the person. */
export function hostsToStop(environment: Record<string, string | undefined>, platform: string = process.platform, user: () => string = windowsUser): HostPaths[] {
	const folders = hostParentFolders(environment, dirname(settingsFilePath(environment, platform)), platform);
	return hostsIn(folders, platform === "win32" ? { platform, user: user() } : { platform });
}

/** The person's SID, which names their hosts' pipes. */
function windowsUser(): string {
	const { windowsSecurity } = require("./windows-security") as typeof import("./windows-security");
	return windowsSecurity().user;
}

/** `--stop-all`: stop every session of the hosts found, or of the one `--socket` names. Answers the exit code. */
async function stopAll(socket: string | null, folder: string | null): Promise<number> {
	const hosts = socket === null ? hostsToStop(process.env) : [{ socket, token: join(folder ?? dirname(socket), "token") }];
	let stopped = 0;
	let failed = false;
	for (const { socket: path, token: tokenFile } of hosts) {
		const token = readToken(tokenFile);
		if (token === null) continue;
		const result = await stopHostAt(path, token);
		if (result.outcome === "stopped") stopped += result.count;
		else if (result.outcome === "failed") {
			failed = true;
			console.error(result.message);
		}
	}
	console.log(`Stopped ${stopped} kept ${stopped === 1 ? "session" : "sessions"}.`);
	return failed ? 1 : 0;
}

/** Start the app again, detached, as a click on a notice asks while it is closed. */
function launchApp(launch: HostLaunch): void {
	try {
		const child = Bun.spawn([launch.executable, ...launch.args], { env: launch.env, cwd: launch.cwd, detached: true, stdio: ["ignore", "ignore", "ignore"] });
		child.unref();
	} catch {
		// The notice stays; nothing else to do.
	}
}

/** Windows: the app's toasts, from a Windows PowerShell the host keeps, as the app shows them while it runs. */
async function connectHostToasts(searchPath: string) {
	const powershell = Bun.which("powershell.exe", { PATH: searchPath });
	if (powershell === null) throw new Error("Windows PowerShell was not found");
	const icon = windowIconFile(process.execPath);
	return connectToastHost({ powershell, aumid: APP_IDENTIFIER, displayName: APP_NAME, iconFile: existsSync(icon) ? icon : null, onProblem: () => {} });
}

/** What differs for a host on a Windows pipe: its processes, its probe answer, and making the pipe private. */
function windowsParts(socket: string): Pick<SessionHostDependencies, "processes" | "probeAnswer" | "secure"> {
	const { windowsSecurity } = require("./windows-security") as typeof import("./windows-security");
	return { processes: windowsSessionProcesses(), probeAnswer: asWin32KeyEvents(PROBE_ANSWER), secure: () => windowsSecurity().protectPipe(socket) };
}

/** What stops a host from starting at `socket`, or the terminals it starts sessions with. */
function hostStart(socket: string): { problem: string } | { startTerminal: NonNullable<ReturnType<typeof startPseudoTerminal>> } {
	const problem = isPipePath(socket) ? null : socketPathProblem(socket);
	if (problem !== null) return { problem };
	const startTerminal = startPseudoTerminal();
	return startTerminal === null ? { problem: "This system has no pseudo terminal to keep sessions in." } : { startTerminal };
}

/** The host's notices and sounds while no app is attached: toasts on a Windows pipe, the notification server elsewhere. */
function hostAlerts(pipe: boolean, clicked: (id: string) => void) {
	return createAwayAlerts({
		createOutputs: ({ searchPath, cacheFolder }) => ({
			notices: createDesktopNotices({
				path: searchPath,
				connect: () => (pipe ? connectHostToasts(searchPath) : connectNotificationServer(sessionBusAddress(process.env))),
				fallback: () => {},
				onClick: clicked,
			}),
			sounds: createSoundPlayer({ path: searchPath, cacheFolder, soundsFolder: bundledSoundsFolder() }),
		}),
	});
}

/** On a Windows pipe, copies of older builds that no host runs from any more go (./windows-host.ts). */
function removeOtherCopies(socket: string, folder: string): void {
	if (!isPipePath(socket)) return;
	const copies = hostCopiesFolder(folder);
	removeOldHostCopies(copies, copyOf(process.execPath, copies));
}

/** What differs for a host on a Windows pipe, and nothing elsewhere. */
function platformParts(socket: string): Partial<SessionHostDependencies> {
	return isPipePath(socket) ? windowsParts(socket) : {};
}

async function runHost(socket: string, folder: string): Promise<number> {
	const start = hostStart(socket);
	if ("problem" in start) {
		console.error(start.problem);
		return 1;
	}
	ensureHostFolder(folder);
	let host: SessionHost | null = null;
	const away = hostAlerts(isPipePath(socket), id => host?.clicked(id));
	host = createSessionHost({ socketPath: socket, token: loadToken(join(folder, "token")), folder, startTerminal: start.startTerminal, away, launchApp, ...platformParts(socket) });
	const listening = await host.listen().then(() => true, (error: unknown) => (console.error(messageOf(error)), false));
	if (!listening) return 1;
	removeOtherCopies(socket, folder);
	// The system asks the host to end, as when the person logs out: the sessions are ended as the app ends them.
	process.on("SIGTERM", () => void host?.stopAll());
	process.on("SIGINT", () => void host?.stopAll());
	process.on("SIGHUP", () => {});
	await host.ended;
	return 0;
}

export async function main(argv: readonly string[]): Promise<number> {
	const read = parseHostArguments(argv);
	if (read === null || (!read.stopAll && read.socket === null)) {
		console.error("Usage: session-host --socket <path> [--folder <path>] | session-host --stop-all [--socket <path> [--folder <path>]]");
		return 2;
	}
	return read.stopAll ? stopAll(read.socket, read.folder) : runHost(read.socket!, read.folder ?? dirname(read.socket!));
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
