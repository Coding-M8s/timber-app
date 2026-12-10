/**
 * The session host as a program: `bun session-host.js --socket <path>` runs
 * one, which the app starts detached; `--stop-all` stops every kept session
 * of the person's hosts, with no app (see docs/decision-kept-sessions.md).
 * Nothing here loads Electrobun, so the installed app's own Bun runs it.
 */
import { dirname, join } from "node:path";
import { messageOf } from "../shared/error-message";
import type { HostLaunch } from "../shared/host-protocol";
import { createDesktopNotices } from "./desktop-notices";
import { connectNotificationServer } from "./notification-server";
import { sessionBusAddress } from "./dbus";
import { ensureHostFolder, hostParentFolders, hostSocketsIn, loadToken, readToken, socketPathProblem } from "./host-paths";
import { stopHostAt } from "./kept-sessions";
import { settingsFilePath } from "./settings";
import { startPseudoTerminal } from "./pseudo-terminal";
import { createAwayAlerts } from "./session-host-alerts";
import { type SessionHost, createSessionHost } from "./session-host-core";
import { bundledSoundsFolder, createSoundPlayer } from "./sounds";

export interface HostArguments {
	socket: string | null;
	stopAll: boolean;
}

/** Read `--socket <path>` and `--stop-all`. Null when anything else is given. */
export function parseHostArguments(argv: readonly string[]): HostArguments | null {
	const read: HostArguments = { socket: null, stopAll: false };
	for (let at = 0; at < argv.length; at += 1) {
		const word = argv[at]!;
		if (word === "--stop-all") read.stopAll = true;
		else if (word === "--socket" && argv[at + 1] !== undefined) {
			read.socket = argv[at + 1]!;
			at += 1;
		} else return null;
	}
	return read;
}

/** Every socket of the person's hosts, whatever the channel, under `$XDG_RUNTIME_DIR` and under the settings folder the app falls back to. */
export function socketsToStop(environment: Record<string, string | undefined>): string[] {
	return hostSocketsIn(hostParentFolders(environment, dirname(settingsFilePath(environment))));
}

/** `--stop-all`: stop every session of the hosts found, or of the one `--socket` names. Answers the exit code. */
async function stopAll(socket: string | null): Promise<number> {
	const sockets = socket === null ? socketsToStop(process.env) : [socket];
	let stopped = 0;
	let failed = false;
	for (const path of sockets) {
		const token = readToken(join(dirname(path), "token"));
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

async function runHost(socket: string): Promise<number> {
	const problem = socketPathProblem(socket);
	if (problem !== null) {
		console.error(problem);
		return 1;
	}
	const startTerminal = startPseudoTerminal();
	if (startTerminal === null) {
		console.error("This system has no pseudo terminal to keep sessions in.");
		return 1;
	}
	const folder = dirname(socket);
	ensureHostFolder(folder);
	const token = loadToken(join(folder, "token"));
	let host: SessionHost | null = null;
	const away = createAwayAlerts({
		createOutputs: ({ searchPath, cacheFolder }) => ({
			notices: createDesktopNotices({
				path: searchPath,
				connect: () => connectNotificationServer(sessionBusAddress(process.env)),
				fallback: () => {},
				onClick: id => host?.clicked(id),
			}),
			sounds: createSoundPlayer({ path: searchPath, cacheFolder, soundsFolder: bundledSoundsFolder() }),
		}),
	});
	host = createSessionHost({ socketPath: socket, token, folder, startTerminal, away, launchApp });
	try {
		await host.listen();
	} catch (error) {
		console.error(messageOf(error));
		return 1;
	}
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
		console.error("Usage: session-host --socket <path> | session-host --stop-all [--socket <path>]");
		return 2;
	}
	return read.stopAll ? stopAll(read.socket) : runHost(read.socket!);
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
