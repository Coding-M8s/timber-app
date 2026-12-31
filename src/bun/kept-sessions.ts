/**
 * The app's side of kept sessions: a client of the session host
 * (./session-host-core.ts, docs/decision-kept-sessions.md) that gives each
 * kept session as a `PseudoTerminal`-shaped proxy, so what reads a session's
 * output stays in the main process. It loads no Electrobun.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
	type ClientMessage, type HostExit, type HostLaunch, type HostMessage, type HostSession, type HostStatus, type KeptCarry, type StartRequest, PROTOCOL_VERSION,
	canSend, createFrameReader, encodeProtocolMessage, parseHostMessage,
} from "../shared/host-protocol";
import type { WorktreeHandoff } from "../shared/handoff";
import { type StatusFileLine, parseTaskLine } from "../shared/task-lines";
import type { AlertSettings } from "../shared/status-notices";
import type { TerminalSession } from "../shared/terminal";
import { messageOf } from "../shared/error-message";
import { ensureHostFolder, isPipePath, loadToken, readToken } from "./host-paths";
import { newNonce, provesToken } from "./host-proof";
import { hostCopiesFolder, prepareHostCopy } from "./windows-host";
import type { PseudoTerminal } from "./pseudo-terminal";

/** How long an attach to a host that is there waits for its hello and its replays. */
export const ATTACH_MILLISECONDS = 500;
/** How long a host that was slow to say hello is waited for in all, after the attach limit: it has taken the sessions over by then, so its answer is not given up lightly. */
export const LATE_MILLISECONDS = 5000;
/** How long a new host gets to listen. */
export const STARTUP_MILLISECONDS = 5000;
/** How long a new host gets on Windows, where its first start from a new copy took 2 seconds on the machine tried (issue 1589), as the system looks at the new `bun.exe`. */
export const WINDOWS_STARTUP_MILLISECONDS = 15_000;
/** How long stopping every session may take: each gets two seconds to end, all at once. */
export const STOP_MILLISECONDS = 10_000;
/** How long a host on a Windows pipe gets to answer `prove`. A host answers at once; what does not is not Timber's. */
export const PROOF_MILLISECONDS = 2000;

/** What the host holds, as the hello and the replays gave it. */
export interface KeptSession extends HostSession {
	/** What the host kept of the session's output, up to its last 512 KiB. */
	replay: string;
}

export interface Attached {
	sessions: KeptSession[];
	/** Handoff records that came while the app was away. */
	handoffs: WorktreeHandoff[];
	/** The session whose notice was clicked while the app was closed, or null. */
	show: string | null;
	handoffFolder: string | null;
	statusFolder: string | null;
}

/** A kept session's program, as `PseudoTerminal` is for one the app owns, with what only the host can do. */
export interface KeptTerminal extends PseudoTerminal {
	/** The processes left in the shell's session when it ended, or null while it runs. */
	leftovers(): number[] | null;
	/** Tell the host what the app knows about the session now, and what it carries beside the record. */
	meta(session: TerminalSession, carry: KeptCarry): void;
	/** End the session at the host, and settle once it said so. */
	closeAndWait(): Promise<void>;
	/** Let the host forget an ended session. */
	dismiss(): void;
}

/** Gets the output as text, in order. `resync` says the text replaces everything sent so far, after the app fell behind; `status` is then what the host read of the session, or undefined from a host before version 4. */
export type KeptData = (text: string, resync?: boolean, status?: HostStatus) => void;

/** What `terminals.ts` uses of the host. */
export interface HostPort {
	/** Attach, or start a host and attach to it. Throws with the reason when neither works. */
	ensure(): Promise<void>;
	/** The host's handoff folder and status folder, as its hello said, or null before one attached. */
	folders(): { handoff: string | null; status: string | null };
	/** Start a session at the host, and answer once it has a process id. Throws with the host's message when it cannot. */
	start(request: StartRequest, data: KeptData): Promise<KeptTerminal>;
	/** Take over a session the host held, and the output that came meanwhile. */
	adopt(session: KeptSession, data: KeptData): KeptTerminal;
	/** Tell the host the settings its alerts need while the app is away. */
	settings(message: { alerts: AlertSettings; searchPath: string; cacheFolder: string; launch: HostLaunch | null }): void;
	/** Look for a host that is there and attach to it, without starting one. Sessions it holds are given to `onAttached`. */
	look(): Promise<void>;
	/** Settles once an attach that missed its limit has ended, as the host's slow hello came or the longer bound passed. Settles at once when none waits. */
	slow(): Promise<void>;
	/** Hear what a host held when an attach other than the launch one found it, or a slow one finished: the sessions are to be taken over and shown, `show` is the session a click named. */
	onAttached(listener: (attached: Attached) => void): void;
	/** Let go of the host, which runs on with its sessions. */
	detach(): void;
	/** Every session at the host ends, and the host with them. */
	stopAll(): Promise<{ outcome: "stopped"; count: number } | { outcome: "failed"; message: string }>;
	/** How many sessions the attached host holds. */
	count(): number;
	/** How many sessions a host this app does not speak to holds: one newer than the app, or too old. */
	foreign(): number;
	/** Whether a host this app does not speak to answered the last connect, however many sessions it holds. It cannot be used, and new sessions run in the app. */
	otherVersion(): boolean;
	/** The host's link ended: `taken` when another app attached and took the sessions (they run on), `died` when the host went away. */
	onLost(listener: (reason: LostReason) => void): void;
	/** A status hook's line or a task line the host read from a session's file. */
	onHook(listener: (id: string, line: StatusFileLine) => void): void;
	onHandoff(listener: (handoff: WorktreeHandoff) => void): void;
}

/**
 * This run started no host: its folder cannot be used, or its process could not
 * be spawned. A new session may then run in the app, which one that was only
 * slow to answer does not allow.
 */
export class HostCannotStart extends Error {}

/** What answered at the host's pipe did not prove it holds the token: another program took the name (issue 1589). */
export class HostRefused extends Error {}

export type LostReason = "taken" | "died";

export interface HostClient extends HostPort {
	/** Connect to a host that is there. Null when none is, or this app does not speak to it. */
	attach(): Promise<Attached | null>;
	/** The version the attached host's hello named, which the app speaks to it, or null while none is attached. */
	hostVersion(): number | null;
}

export interface HostClientDependencies {
	socketPath: string;
	/** The host's folder. The socket's own folder by default; on Windows, where the socket is a pipe, it is given. */
	folder?: string;
	/** The file the token is in: made when the first host starts. */
	tokenFile: string;
	/** Start a host, detached, listening at the socket. The app's environment goes in as the host's own, never in its arguments. */
	spawnHost?: (socketPath: string, folder: string) => void;
	attachMilliseconds?: number;
	startupMilliseconds?: number;
	stopMilliseconds?: number;
	/** The protocol version the app speaks, so a test can play a newer app. */
	protocolVersion?: number;
}

/** The script that runs the host beside the main process's bundle, or from source its TypeScript. */
export function hostScriptPath(folder: string = import.meta.dir): string {
	const built = join(folder, "session-host.js");
	return existsSync(built) ? built : join(folder, "session-host.ts");
}

/** How `spawnHostProcess` starts a program. */
export type HostSpawn = (argv: string[], options: { env: Record<string, string | undefined>; cwd: string; detached: true; stdio: ["ignore", "ignore", "ignore"]; windowsHide?: true }) => { unref(): void };

/**
 * Start the host from this process's own Bun, detached, so it outlives the app.
 * It runs in the home folder: the app's own folder is deleted by a reinstall,
 * and a process left in a deleted folder cannot start what needs its cwd.
 * On Linux it runs in a systemd scope of its own when it can (`hostScope`).
 * On Windows (issue 1589) it opens no console window, and runs from a copy
 * outside the install (./windows-host.ts), whose open files would stop an
 * update; it is told its folder, as its socket is a pipe.
 */
export function spawnHostProcess(
	socketPath: string,
	environment: Record<string, string | undefined> = process.env,
	cwd: string = homedir(),
	spawn: HostSpawn = (argv, options) => Bun.spawn(argv, options),
	scope: (environment: Record<string, string | undefined>) => readonly string[] = hostScope,
	windows: { folder: string; copies: string } | null = null,
): void {
	if (windows !== null) {
		const copy = prepareHostCopy({ execPath: process.execPath, script: hostScriptPath(), root: windows.copies });
		const child = spawn([copy.execPath, copy.script, "--socket", socketPath, "--folder", windows.folder], { env: environment, cwd, detached: true, stdio: ["ignore", "ignore", "ignore"], windowsHide: true });
		child.unref();
		return;
	}
	const child = spawn([...scope(environment), process.execPath, hostScriptPath(), "--socket", socketPath], { env: environment, cwd, detached: true, stdio: ["ignore", "ignore", "ignore"] });
	child.unref();
}

/** Start the host as the app does: on Windows, where its socket is a pipe, from a copy beside its folder (./windows-host.ts). */
function startHostProcess(socketPath: string, folder: string): void {
	const windows = isPipePath(socketPath) ? { folder, copies: hostCopiesFolder(folder) } : null;
	spawnHostProcess(socketPath, process.env, homedir(), undefined, undefined, windows);
}

/** The `systemd-run` words that run a program in a user scope of its own, before its command (issue 953). */
export function scopeWords(systemdRun: string, description = "Timber session host"): string[] {
	return [systemdRun, "--user", "--scope", "--collect", "--quiet", "-p", "OOMPolicy=continue", `--description=${description}`, "--"];
}

/** Whether `systemd-run` could make such a scope with this environment, asked once with a program that does nothing. */
function scopeWorks(systemdRun: string, environment: Record<string, string | undefined>): boolean {
	try {
		const probe = Bun.spawnSync([...scopeWords(systemdRun), "true"], { env: environment, stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: 3000 });
		return probe.exitCode === 0;
	} catch {
		return false;
	}
}

/** What `hostScope` found, by the environment it asked with. */
const scopes = new Map<string, readonly string[]>();

/**
 * The words that start the host in a systemd user scope of its own, with
 * `OOMPolicy=continue` (issue 953), or none. In the scope of the app that
 * started it, one session's process killed for memory made systemd stop the
 * whole scope, the host and every session with it; in its own scope with
 * that policy, the kernel's kill ends that process alone, and a kill in a
 * session no longer stops the app either. Asked once per environment, and
 * only on Linux with `systemd-run` on the path and a user manager to reach;
 * anywhere else the host starts as before.
 */
export function hostScope(environment: Record<string, string | undefined>, platform: NodeJS.Platform = process.platform, check: (systemdRun: string, environment: Record<string, string | undefined>) => boolean = scopeWorks): readonly string[] {
	if (platform !== "linux") return [];
	const key = JSON.stringify([environment.PATH ?? null, environment.XDG_RUNTIME_DIR ?? null, environment.DBUS_SESSION_BUS_ADDRESS ?? null]);
	const known = scopes.get(key);
	if (known !== undefined) return known;
	const systemdRun = Bun.which("systemd-run", { PATH: environment.PATH ?? "" });
	const words = systemdRun !== null && check(systemdRun, environment) ? scopeWords(systemdRun) : [];
	scopes.set(key, words);
	return words;
}

/** What a start says when a host this app does not speak to is there: newer than the app or too old, and it holds sessions to stop, or ends by itself soon. */
function otherVersionMessage(sessions: number, hostVersion: number, speaks: number): string {
	const which = hostVersion > speaks ? "A session host newer than this Timber" : "A session host too old for this Timber";
	return sessions > 0
		? `${which} holds sessions. Stop them in Settings, Terminal first.`
		: `${which} is running. It ends by itself when it holds no session.`;
}

const wait = (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds));

/** One connection to a host: a way to answer, and to end it. */
interface Link {
	/** Sends only what the host reads, by the version its hello named. */
	send(message: ClientMessage): void;
	/** The version the host's hello named, or null before it came. */
	version(): number | null;
	end(): void;
	closed: Promise<void>;
}

/**
 * Connect and say hello in the version the app speaks. The host's messages go
 * to `onMessage`, and `onClose` hears the socket end. Until the host's hello
 * names its version, only the frozen messages go.
 */
async function connectHost(socketPath: string, token: string, onMessage: (message: HostMessage) => void, onClose: () => void, speaks: number = PROTOCOL_VERSION): Promise<Link> {
	const reader = createFrameReader();
	// On a Windows pipe the host proves it holds the token before the token is sent (issue 1589).
	const nonce = isPipePath(socketPath) ? newNonce() : null;
	let proved: ((answer: boolean) => void) | null = null;
	const proof = new Promise<boolean>(resolve => {
		proved = resolve;
	});
	let hostVersion: number | null = null;
	let queue: Uint8Array[] = [];
	let open = true;
	let resolveClosed: () => void = () => {};
	const closed = new Promise<void>(resolve => {
		resolveClosed = resolve;
	});
	/** Before the host proved itself, nothing else it says is read, and anything but the proof is a refusal. Whether the message was taken so. */
	function takeProof(message: HostMessage | null): boolean {
		if (nonce === null || proved === null) return false;
		const answer = message?.type === "proof" && provesToken(token, nonce, message.proof);
		proved(answer);
		proved = null;
		if (!answer) socket.end();
		return true;
	}
	const socket = await Bun.connect({
		unix: socketPath,
		socket: {
			data(_socket, bytes) {
				try {
					for (const frame of reader.push(bytes)) {
						const message = parseHostMessage(frame, speaks);
						if (takeProof(message)) continue;
						if (message?.type === "hello" || message?.type === "foreign") hostVersion = message.version;
						if (message !== null) onMessage(message);
					}
				} catch {
					socket.end();
				}
			},
			drain() {
				flush();
			},
			close() {
				open = false;
				proved?.(false);
				resolveClosed();
				onClose();
			},
			error() {
				open = false;
			},
		},
	});
	function flush(): void {
		while (queue.length > 0 && open) {
			const next = queue[0]!;
			const written = socket.write(next);
			if (written < 0) return;
			if (written < next.length) {
				queue[0] = next.subarray(written);
				return;
			}
			queue.shift();
		}
	}
	const link: Link = {
		send(message) {
			if (!open || !canSend(message.type, hostVersion)) return;
			queue.push(encodeProtocolMessage(message));
			flush();
		},
		version: () => hostVersion,
		end() {
			queue = [];
			if (open) socket.end();
		},
		closed,
	};
	if (nonce !== null) {
		socket.write(encodeProtocolMessage({ type: "prove", nonce }));
		const answer = await Promise.race([proof, wait(PROOF_MILLISECONDS).then(() => false)]);
		if (!answer) {
			proved = null;
			link.end();
			throw new HostRefused("What answers at the session host's pipe could not prove it is Timber's session host.");
		}
	}
	link.send({ type: "hello", version: speaks, token });
	return link;
}

/**
 * Stop every session of the host at this socket, whatever its version, and so
 * the host. Counts them from its hello, and settles once it ended. No socket
 * means nothing to stop.
 */
export async function stopHostAt(socketPath: string, token: string, milliseconds: number = STOP_MILLISECONDS): Promise<{ outcome: "stopped"; count: number } | { outcome: "failed"; message: string }> {
	if (!existsSync(socketPath)) return { outcome: "stopped", count: 0 };
	let count = 0;
	let said: () => void = () => {};
	const greeted = new Promise<void>(resolve => {
		said = resolve;
	});
	let link: Link;
	try {
		link = await connectHost(socketPath, token, message => {
			if (message.type === "hello") count = message.sessions.length;
			else if (message.type === "foreign") count = message.count;
			else return;
			said();
		}, () => said());
	} catch (error) {
		if (error instanceof HostRefused) return { outcome: "failed", message: error.message };
		// A socket nobody listens at: a host that crashed, or never was.
		return { outcome: "stopped", count: 0 };
	}
	try {
		await Promise.race([greeted, wait(milliseconds)]);
		link.send({ type: "stop-all" });
		const done = await Promise.race([link.closed.then(() => true), wait(milliseconds).then(() => false)]);
		return done ? { outcome: "stopped", count } : { outcome: "failed", message: "The host did not end its sessions in time." };
	} finally {
		link.end();
	}
}

interface Held {
	pid: number;
	exit: HostExit | null;
	leftovers: number[] | null;
	/** Output that came before anything took the session over. */
	early: string;
	data: KeptData | null;
	finish: () => void;
}

export function createHostClient(dependencies: HostClientDependencies): HostClient {
	const { socketPath, tokenFile } = dependencies;
	const folder = dependencies.folder ?? dirname(socketPath);
	const spawnHost = dependencies.spawnHost ?? startHostProcess;
	const attachMilliseconds = dependencies.attachMilliseconds ?? ATTACH_MILLISECONDS;
	const startupMilliseconds = dependencies.startupMilliseconds ?? (isPipePath(socketPath) ? WINDOWS_STARTUP_MILLISECONDS : STARTUP_MILLISECONDS);
	const stopMilliseconds = dependencies.stopMilliseconds ?? STOP_MILLISECONDS;
	const speaks = dependencies.protocolVersion ?? PROTOCOL_VERSION;
	let link: Link | null = null;
	let foreignCount = 0;
	/** The version of the host this app does not speak to, as its hello named it. */
	let foreignVersion = 0;
	let otherVersionSeen = false;
	/** Whether the last connect found another program at the host's pipe, which could not prove it is the host. */
	let refused = false;
	let hostFolders: { handoff: string | null; status: string | null } = { handoff: null, status: null };
	let lastSettings: Parameters<HostPort["settings"]>[0] | null = null;
	const held = new Map<string, Held>();
	const waiting = new Map<string, { resolve: (pid: number) => void; reject: (error: Error) => void }>();
	const closing = new Map<string, () => void>();
	const lostListeners: Array<(reason: LostReason) => void> = [];
	const attachedListeners: Array<(attached: Attached) => void> = [];
	/** An attach that missed its limit and still waits for the host's hello. */
	let late: Promise<void> | null = null;
	/** The connect under way, which every caller that needs one shares, so the app is never two clients of the host at once. */
	let connecting: Promise<Attached | null> | null = null;
	/** The attach or host start under way, which every start shares. */
	let ensuring: Promise<void> | null = null;
	/** A Stop all under way: a connect waits for it, so it never reaches the host that is ending. */
	let stopping: Promise<void> | null = null;
	const hookListeners: Array<(id: string, line: StatusFileLine) => void> = [];
	const handoffListeners: Array<(handoff: WorktreeHandoff) => void> = [];

	function lose(reason: LostReason): void {
		const was = link;
		link = null;
		if (was === null) return;
		was.end();
		for (const pending of waiting.values()) pending.reject(new Error("The session host went away."));
		waiting.clear();
		for (const finish of closing.values()) finish();
		closing.clear();
		for (const listener of lostListeners) listener(reason);
	}

	function proxyOf(id: string, record: Held, data: KeptData): KeptTerminal {
		record.data = data;
		const ended = new Promise<void>(resolve => {
			record.finish = resolve;
		});
		if (record.exit !== null) record.finish();
		if (record.early !== "") {
			const early = record.early;
			record.early = "";
			data(early);
		}
		const send = (message: ClientMessage) => link?.send(message);
		return {
			pid: record.pid,
			ended: () => record.exit,
			exited: ended,
			// The host waited for the output of an ended session itself.
			drained: ended,
			write: text => {
				if (record.exit === null && text !== "") send({ type: "write", id, data: text });
			},
			resize: (cols, rows) => {
				if (record.exit === null) send({ type: "resize", id, cols, rows });
			},
			close: () => send({ type: "close", id }),
			kill: () => send({ type: "close", id }),
			leftovers: () => record.leftovers,
			meta: (session, carry) => send({ type: "meta", id, session, carry }),
			closeAndWait: () => {
				if (link === null) return Promise.resolve();
				const closedAtHost = new Promise<void>(resolve => closing.set(id, resolve));
				send({ type: "close", id });
				return closedAtHost;
			},
			dismiss: () => {
				held.delete(id);
				send({ type: "dismiss", id });
			},
		};
	}

	/** The output of a session, or what the host kept of it in one part after the app fell behind. */
	function onOutput(message: Extract<HostMessage, { type: "output" | "replay" }>): void {
		const record = held.get(message.id);
		if (!record) return;
		const resync = message.type === "replay";
		if (record.data) record.data(message.data, resync, message.type === "replay" ? message.status : undefined);
		else record.early = resync ? message.data : record.early + message.data;
	}

	function onClosed(message: Extract<HostMessage, { type: "closed" }>): void {
		const record = held.get(message.id);
		held.delete(message.id);
		if (record && record.exit === null) {
			record.exit = { exitCode: null, signal: null };
			record.finish();
		}
		closing.get(message.id)?.();
		closing.delete(message.id);
	}

	function onStarted(message: Extract<HostMessage, { type: "started" }>): void {
		held.set(message.id, { pid: message.pid, exit: null, leftovers: null, early: "", data: null, finish: () => {} });
		waiting.get(message.id)?.resolve(message.pid);
		waiting.delete(message.id);
	}

	function onExit(message: Extract<HostMessage, { type: "exit" }>): void {
		const record = held.get(message.id);
		if (!record) return;
		record.exit = { exitCode: message.exitCode, signal: message.signal };
		record.leftovers = message.leftovers;
		record.finish();
	}

	function onFailed(message: Extract<HostMessage, { type: "failed" }>): void {
		waiting.get(message.id)?.reject(new Error(message.message));
		waiting.delete(message.id);
	}

	const handlers: { [K in HostMessage["type"]]: (message: Extract<HostMessage, { type: K }>) => void } = {
		started: onStarted,
		failed: onFailed,
		output: onOutput,
		replay: onOutput,
		exit: onExit,
		closed: onClosed,
		hook: tell,
		task: tell,
		handoff: tell,
		// Told apart by connection in `onHostMessage`.
		lost: () => {},
		hello: () => {},
		foreign: () => {},
		// Read before hello only, in `connectHost`.
		proof: () => {},
	};

	/** A message of a connection that is the app's link, or whose greeting is being read. `lost` counts only on the link: another app took the sessions from this one. */
	function onHostMessage(message: HostMessage, from: Link): void {
		if (message.type === "lost") {
			if (from === link) lose("taken");
			return;
		}
		(handlers[message.type] as (message: HostMessage) => void)(message);
	}

	/** A status line, a task line, or a handoff record goes to whoever listens for it. */
	function tell(message: Extract<HostMessage, { type: "hook" | "task" | "handoff" }>): void {
		if (message.type === "handoff") {
			for (const listener of handoffListeners) listener(message.handoff);
			return;
		}
		const line = message.type === "hook" ? message.line : parseTaskLine(message.line);
		if (line !== null) for (const listener of hookListeners) listener(message.id, line);
	}

	/** What a connect has read so far of the host's hello and the replays after it. */
	interface Greeting {
		/** The app asked to be the client, after the first hello named a version it uses. */
		asked: boolean;
		/** The full hello that came after `attach`. */
		hello: Extract<HostMessage, { type: "hello" }> | null;
		replays: Map<string, string>;
		/** The connect is done: its messages count only while it is the app's link. */
		over: boolean;
	}

	/** Settle the connect once the hello and every replay it promised are in. */
	function greeted(greeting: Greeting, settle: (result: Attached | null) => void): void {
		const { hello, replays } = greeting;
		if (hello === null || replays.size < hello.sessions.length) return;
		settle({
			sessions: hello.sessions.map(session => ({ ...session, replay: replays.get(session.id) ?? "" })),
			handoffs: hello.handoffs, show: hello.show, handoffFolder: hello.handoffFolder, statusFolder: hello.statusFolder,
		});
	}

	/**
	 * Take a message that is part of the greeting. False for any other, which
	 * the app's own handling gets. The first hello takes nothing at the host:
	 * only one of a version the app uses is answered with `ask`, the attach.
	 */
	function readGreeting(greeting: Greeting, message: HostMessage, settle: (result: Attached | null) => void, ask: () => void): boolean {
		if (message.type === "foreign") {
			foreignCount = message.count;
			foreignVersion = message.version;
			otherVersionSeen = true;
			settle(null);
		} else if (message.type === "hello" && !greeting.asked) {
			greeting.asked = true;
			ask();
		} else if (message.type === "hello" && greeting.hello === null) {
			greeting.hello = message;
			// Held at once, so output that follows a replay is not lost before something takes the session over.
			for (const session of message.sessions) held.set(session.id, { pid: session.pid, exit: session.exit, leftovers: session.leftovers, early: "", data: null, finish: () => {} });
			greeted(greeting, settle);
		} else if (message.type === "replay" && greeting.hello !== null && !greeting.replays.has(message.id) && greeting.hello.sessions.some(session => session.id === message.id)) {
			// Only the replays the hello promised, one for each session it lists. A session started later has none: its first replay is the host catching the app up.
			greeting.replays.set(message.id, message.data);
			greeted(greeting, settle);
		} else return false;
		return true;
	}

	/** Connect to the host at the socket and read its hello and the replays that follow it. Null when there is no host this app speaks to. */
	async function connect(milliseconds: number): Promise<Attached | null> {
		foreignCount = 0;
		otherVersionSeen = false;
		refused = false;
		const token = readToken(tokenFile);
		if (token === null || !existsSync(socketPath)) return null;
		const greeting: Greeting = { asked: false, hello: null, replays: new Map(), over: false };
		let settle: (result: Attached | null) => void = () => {};
		const settled = new Promise<Attached | null>(resolve => {
			settle = resolve;
		});
		let connected: Link;
		try {
			connected = await connectHost(socketPath, token, message => {
				if (readGreeting(greeting, message, settle, () => connected.send({ type: "attach" }))) return;
				if (link === connected || (!greeting.over && greeting.hello !== null)) onHostMessage(message, connected);
			}, () => {
				settle(null);
				if (link === connected) lose("died");
			}, speaks);
		} catch (error) {
			refused = error instanceof HostRefused;
			return null;
		}
		let timedOut = false;
		const result = await Promise.race([settled, wait(milliseconds).then(() => {
			timedOut = true;
			return null;
		})]);
		if (timedOut && result === null && greeting.asked) {
			// The host may have made this connection its client already, so it is kept and waited for longer, not dropped with everything the host handed over.
			late = waitForLate(connected, settled, greeting).finally(() => void (late = null));
			return null;
		}
		greeting.over = true;
		if (result === null) {
			// Not asked to attach, or the host went away: nothing was taken at the host.
			if (greeting.hello !== null) for (const session of greeting.hello.sessions) held.delete(session.id);
			connected.end();
			return null;
		}
		return take(connected, result);
	}

	function take(connected: Link, result: Attached): Attached {
		link = connected;
		hostFolders = { handoff: result.handoffFolder, status: result.statusFolder };
		if (lastSettings !== null) connected.send({ type: "settings", ...lastSettings });
		return result;
	}

	/** Records and sessions a connect found go to the listeners that take them over, as nothing else will. */
	function deliver(attached: Attached): void {
		// The sessions first: a record says which one it came from, and the window decides by it (issue 1475).
		for (const listener of attachedListeners) listener(attached);
		for (const handoff of attached.handoffs) for (const listener of handoffListeners) listener(handoff);
	}

	/** Wait for the hello of a connection whose attach missed its limit, and take it over when it comes. */
	async function waitForLate(connected: Link, settled: Promise<Attached | null>, greeting: Greeting): Promise<void> {
		const result = await Promise.race([settled, wait(LATE_MILLISECONDS).then(() => null)]);
		greeting.over = true;
		if (result === null || link !== null) {
			if (link !== connected) {
				if (greeting.hello !== null) for (const session of greeting.hello.sessions) held.delete(session.id);
				connected.end();
			}
			return;
		}
		deliver(take(connected, result));
	}

	async function start(request: StartRequest, data: KeptData): Promise<KeptTerminal> {
		await ensure();
		const started = new Promise<number>((resolve, reject) => waiting.set(request.id, { resolve, reject }));
		link?.send({ type: "start", ...request });
		await started;
		const record = held.get(request.id);
		if (!record) throw new Error("The session host went away.");
		return proxyOf(request.id, record, data);
	}

	/**
	 * The connect under way, or a new one. Only the caller that `started` it
	 * gets what it found; the others find the link it made. With `use`, what it
	 * found goes to the listeners before any caller goes on, so a start that
	 * waited for it sees the sessions taken over.
	 */
	function connectShared(use: boolean): { started: boolean; done: Promise<Attached | null> } {
		if (connecting !== null) return { started: false, done: connecting };
		const done = connect(attachMilliseconds).then(found => {
			if (use && found !== null) deliver(found);
			return found;
		}).finally(() => void (connecting = null));
		connecting = done;
		return { started: true, done };
	}

	/**
	 * Connect for use other than the launch attach: records that came while the
	 * app was away go to the handoff listeners, and the sessions the host holds
	 * to the attached listeners, which take them over, as there is nothing else to.
	 */
	async function connectForUse(): Promise<boolean> {
		await stopping;
		if (link !== null) return true;
		if (late === null) await connectShared(true).done;
		if (late !== null) await late;
		return link !== null;
	}

	/** Attach, or start a host and attach to it: one at a time, whoever asks. */
	function ensure(): Promise<void> {
		if (link !== null) return Promise.resolve();
		ensuring ??= reach().finally(() => void (ensuring = null));
		return ensuring;
	}

	async function reach(): Promise<void> {
		if (await connectForUse()) return;
		if (otherVersionSeen) throw new Error(otherVersionMessage(foreignCount, foreignVersion, speaks));
		if (refused) throw new HostCannotStart("Another program answers at the session host's pipe, and it could not prove it is Timber's, so nothing was sent to it.");
		try {
			ensureHostFolder(folder);
			loadToken(tokenFile);
		} catch (error) {
			throw new HostCannotStart(`The session host's folder cannot be used: ${messageOf(error)}`);
		}
		try {
			spawnHost(socketPath, folder);
		} catch (error) {
			throw new HostCannotStart(`The session host could not start: ${messageOf(error)}`);
		}
		const deadline = Date.now() + startupMilliseconds;
		while (Date.now() < deadline) {
			if (await connectForUse()) return;
			if (otherVersionSeen) throw new Error(otherVersionMessage(foreignCount, foreignVersion, speaks));
			await wait(50);
		}
		throw new Error('The session host did not start. To run sessions in Timber, turn off "Keep sessions running when Timber quits" in Settings, Terminal.');
	}

	/** Every session at the host ends, and the host with them. */
	async function stopEverything(): ReturnType<HostPort["stopAll"]> {
		const token = readToken(tokenFile);
		if (token === null) return { outcome: "stopped", count: 0 };
		const own = link;
		if (own === null) {
			const stopped = await stopHostAt(socketPath, token, stopMilliseconds);
			if (stopped.outcome === "stopped") foreignCount = 0;
			return stopped;
		}
		const count = held.size;
		// Let go first: the host hanging up is what was asked for, not a loss.
		link = null;
		own.send({ type: "stop-all" });
		const done = await Promise.race([own.closed.then(() => true), wait(stopMilliseconds).then(() => false)]);
		held.clear();
		if (!done) own.end();
		return done ? { outcome: "stopped", count } : { outcome: "failed", message: "The host did not end its sessions in time." };
	}

	return {
		async attach() {
			await stopping;
			if (link !== null) return null;
			const { started, done } = connectShared(false);
			const found = await done;
			return started ? found : null;
		},
		ensure,
		async look() {
			if (link === null) await connectForUse();
		},
		slow: async () => void (await late),
		onAttached: listener => void attachedListeners.push(listener),
		folders: () => ({ ...hostFolders }),
		start,
		adopt(session, data) {
			const record = held.get(session.id);
			if (!record) {
				// The host forgot it meanwhile: it is a session that ended.
				const gone: Held = { pid: session.pid, exit: session.exit ?? { exitCode: null, signal: null }, leftovers: session.leftovers, early: "", data: null, finish: () => {} };
				held.set(session.id, gone);
				return proxyOf(session.id, gone, data);
			}
			return proxyOf(session.id, record, data);
		},
		settings(message) {
			lastSettings = message;
			link?.send({ type: "settings", ...message });
		},
		detach() {
			const was = link;
			link = null;
			held.clear();
			waiting.clear();
			closing.clear();
			was?.end();
		},
		stopAll() {
			const run = stopEverything();
			const over = run.then(() => undefined, () => undefined);
			stopping = over;
			void over.then(() => {
				if (stopping === over) stopping = null;
			});
			return run;
		},
		count: () => link === null ? 0 : held.size,
		hostVersion: () => link?.version() ?? null,
		foreign: () => foreignCount,
		otherVersion: () => otherVersionSeen,
		onLost: listener => void lostListeners.push(listener),
		onHook: listener => void hookListeners.push(listener),
		onHandoff: listener => void handoffListeners.push(listener),
	};
}
