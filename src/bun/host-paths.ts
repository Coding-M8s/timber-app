import { createHash, randomBytes } from "node:crypto";
import { type Stats, chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, win32 } from "node:path";
import type { WindowsSecurity } from "./windows-security";

/**
 * Where the session host listens and keeps its token (see
 * docs/decision-kept-sessions.md). One folder per channel, mode 0700, under
 * `$XDG_RUNTIME_DIR` or, where there is none, the app's settings folder. A
 * copy run from source is channel `dev`, whose folder name also holds a short
 * hash of the checkout, so two worktrees keep apart.
 *
 * On Windows (issue 1589) the host listens on a named pipe, not a socket in
 * the folder. Pipe names are shared by every user of the machine, so the
 * pipe's name also holds a short hash of the person's SID. The folder is under
 * `%LOCALAPPDATA%\timber-app`, not the settings folder, which roams, and is
 * private by its access list (./windows-security.ts), as mode bits mean
 * nothing there.
 */

/** A Unix socket's path, with its closing NUL, fits in 108 bytes. */
export const SOCKET_PATH_LIMIT = 108;

export interface HostPaths {
	folder: string;
	socket: string;
	token: string;
}

export interface HostPathOptions {
	environment: Record<string, string | undefined>;
	/** As `process.platform` names it. */
	platform?: string;
	/** The person's SID, which names a Windows pipe. */
	user?: string;
	/** The app's channel: `stable`, `canary`, or `dev`. */
	channel: string;
	/** The folder of the checkout a `dev` copy runs from. */
	checkout?: string;
	/** Where the app keeps its settings, for where `XDG_RUNTIME_DIR` is not set. */
	settingsFolder: string;
}

/** The folder's name: the channel, and for `dev` a short hash of the checkout. */
export function hostFolderName(channel: string, checkout?: string): string {
	const safe = channel.replace(/[^A-Za-z0-9_-]/g, "_") || "unknown";
	if (channel !== "dev" || checkout === undefined) return `timber-app-host-${safe}`;
	return `timber-app-host-${safe}-${createHash("sha256").update(checkout).digest("hex").slice(0, 8)}`;
}

/** Where a Windows host's folder is: `%LOCALAPPDATA%\timber-app`, or the settings folder where that is not set. */
export function windowsHostParent(environment: Record<string, string | undefined>, settingsFolder: string): string {
	const local = environment.LOCALAPPDATA;
	return local !== undefined && win32.isAbsolute(local) ? win32.join(local, "timber-app") : settingsFolder;
}

/** The named pipe a Windows host of this folder name listens on, for this person. */
export function pipePath(name: string, user: string): string {
	return `\\\\.\\pipe\\${name}-${createHash("sha256").update(user).digest("hex").slice(0, 8)}`;
}

/** Whether a host's address is a Windows named pipe, not a socket file. */
export const isPipePath = (path: string) => path.startsWith("\\\\.\\pipe\\");

/** A host folder's paths, as each platform has them. */
function pathsIn(folder: string, name: string, options: Pick<HostPathOptions, "platform" | "user">): HostPaths {
	if ((options.platform ?? process.platform) === "win32") return { folder, socket: pipePath(name, options.user ?? ""), token: win32.join(folder, "token") };
	return { folder, socket: join(folder, "host.sock"), token: join(folder, "token") };
}

export function hostPaths(options: HostPathOptions): HostPaths {
	const name = hostFolderName(options.channel, options.checkout);
	if ((options.platform ?? process.platform) === "win32") return pathsIn(win32.join(windowsHostParent(options.environment, options.settingsFolder), name), name, options);
	const runtime = options.environment.XDG_RUNTIME_DIR;
	const parent = runtime !== undefined && runtime.startsWith("/") ? runtime : options.settingsFolder;
	return pathsIn(join(parent, name), name, options);
}

/**
 * Every folder a host's own folder can be in: `$XDG_RUNTIME_DIR` when it is set,
 * and the settings folder, where `hostPaths` falls back to. `--stop-all` looks
 * in both, as the variable may be set in one place and not in another.
 */
export function hostParentFolders(environment: Record<string, string | undefined>, settingsFolder: string, platform: string = process.platform): string[] {
	if (platform === "win32") return [windowsHostParent(environment, settingsFolder)];
	const runtime = environment.XDG_RUNTIME_DIR;
	return runtime !== undefined && runtime.startsWith("/") && runtime !== settingsFolder ? [runtime, settingsFolder] : [settingsFolder];
}

/** The paths of every host of any channel in these folders. */
export function hostsIn(folders: readonly string[], options: Pick<HostPathOptions, "platform" | "user"> = {}): HostPaths[] {
	const hosts: HostPaths[] = [];
	const windows = (options.platform ?? process.platform) === "win32";
	for (const parent of folders) {
		try {
			for (const name of readdirSync(parent)) if (name.startsWith("timber-app-host-")) hosts.push(pathsIn(windows ? win32.join(parent, name) : join(parent, name), name, options));
		} catch {
			// A folder that is not there holds no host.
		}
	}
	return hosts;
}

/** The socket of every host of any channel in these folders. */
export function hostSocketsIn(folders: readonly string[]): string[] {
	return hostsIn(folders, { platform: "linux" }).map(host => host.socket);
}

/**
 * Where to find a host that may already run: the paths `hostPaths` gives,
 * unless nothing listens there and a host's socket is in the other parent
 * folder (it was started where `XDG_RUNTIME_DIR` was, or was not, set). The
 * app then uses that host's folder, so its sessions are found and can be
 * stopped.
 */
export function findHostPaths(options: HostPathOptions, exists: (path: string) => boolean = existsSync): HostPaths {
	const primary = hostPaths(options);
	if (exists(primary.socket) || (options.platform ?? process.platform) === "win32") return primary;
	const name = hostFolderName(options.channel, options.checkout);
	for (const parent of hostParentFolders(options.environment, options.settingsFolder)) {
		const folder = join(parent, name);
		if (folder !== primary.folder && exists(join(folder, "host.sock"))) return { folder, socket: join(folder, "host.sock"), token: join(folder, "token") };
	}
	return primary;
}

/** Null when a socket can be made at this path, else why it cannot. */
export function socketPathProblem(path: string): string | null {
	const bytes = Buffer.byteLength(path);
	return bytes < SOCKET_PATH_LIMIT ? null : `The socket's path is ${bytes} bytes, and a Unix socket allows ${SOCKET_PATH_LIMIT - 1}: ${path}`;
}

/**
 * Why sessions cannot be kept running here, or null where they can: Linux and
 * Windows on x64 only so far, and on Linux a socket path a Unix socket can hold.
 */
export function keptSessionsUnavailable(options: { platform: string; arch: string; socket: string }): string | null {
	if ((options.platform !== "linux" && options.platform !== "win32") || options.arch !== "x64") return "Keeping sessions running after Timber quits is built for Linux and Windows on x64 only so far. Sessions run in Timber here.";
	if (options.platform === "win32") return null;
	const problem = socketPathProblem(options.socket);
	return problem === null ? null : `Keeping sessions running needs a socket, and ${problem}`;
}

/** The access lists of Windows, where mode bits mean nothing, or null elsewhere. Loaded on first use. */
function defaultSecurity(): WindowsSecurity | null {
	if (process.platform !== "win32") return null;
	// Required here, so nothing loads its system calls anywhere else.
	const { windowsSecurity } = require("./windows-security") as typeof import("./windows-security");
	return windowsSecurity();
}

/** Make the folder when it is not there (private), and refuse one that is not the person's own, or that others can open: whoever could open it could have read the token. */
export function ensureHostFolder(folder: string, uid: number | null = process.getuid?.() ?? null, windows: WindowsSecurity | null = defaultSecurity()): void {
	if (windows !== null) return ensureWindowsFolder(folder, windows);
	if (!existsSync(folder)) mkdirSync(folder, { recursive: true, mode: 0o700 });
	const info = folderInfo(folder);
	if (uid !== null && info.uid !== uid) throw new Error(`${folder} belongs to another user.`);
	if ((info.mode & 0o077) !== 0) throw new Error(`${folder} can be opened by others. Remove it, or make it private with chmod 700.`);
}

/** What the folder is, refused when it is not a real folder. */
function folderInfo(folder: string): Stats {
	const info = lstatSync(folder);
	if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`${folder} is not a folder.`);
	return info;
}

/** On Windows: make the folder private by its access list as it is made, and refuse one that others can open. */
export function ensureWindowsFolder(folder: string, windows: Pick<WindowsSecurity, "protect" | "isPrivate">): void {
	if (!existsSync(folder)) {
		mkdirSync(folder, { recursive: true });
		windows.protect(folder, true);
	}
	folderInfo(folder);
	if (!windows.isPrivate(folder)) throw new Error(`${folder} can be opened by others, or belongs to another user. Remove it.`);
}

/** The token in its file, or a new one made there, readable by the person only. */
export function loadToken(file: string, windows: WindowsSecurity | null = defaultSecurity()): string {
	let existing: string | null = null;
	try {
		existing = readFileSync(file, "utf8").trim();
	} catch {
		// Made below.
	}
	if (existing !== null && /^[0-9a-f]{64}$/.test(existing)) {
		if (readableByOthers(file, windows)) throw new Error(`${file} can be read by others, so its token is no secret. Remove it.`);
		return existing;
	}
	const token = randomBytes(32).toString("hex");
	writeFileSync(file, `${token}\n`, { mode: 0o600 });
	if (windows !== null) windows.protect(file, false);
	else chmodSync(file, 0o600);
	return token;
}

/** Whether others can read or write the file. */
function readableByOthers(file: string, windows: WindowsSecurity | null): boolean {
	if (windows !== null) return existsSync(file) && !windows.isPrivate(file);
	try {
		return (lstatSync(file).mode & 0o077) !== 0;
	} catch {
		return false;
	}
}

/** The token in its file, or null when there is none, it cannot be read, or others can read it. Nothing is made. */
export function readToken(file: string, windows: WindowsSecurity | null = defaultSecurity()): string | null {
	try {
		if (readableByOthers(file, windows)) return null;
		const token = readFileSync(file, "utf8").trim();
		return /^[0-9a-f]{64}$/.test(token) ? token : null;
	} catch {
		return null;
	}
}
