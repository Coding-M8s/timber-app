/**
 * The session host: a small process of the app's own that owns kept
 * sessions' pseudo terminals while the app is away (see
 * docs/decision-kept-sessions.md). It passes output on unchanged, keeps the
 * last `SCROLLBACK_LIMIT` of it per session, reads status out of it
 * (../shared/status-tracker.ts), and speaks to one app at a time over a
 * private Unix socket, with the frames of ../shared/host-protocol.ts. On
 * Windows the socket is a named pipe made private right after it listens
 * (`secure`), the host answers `prove` before hello, and a session's
 * processes are its shell's process tree (`processes`, issue 1589).
 *
 * This module is importable, so a test runs it in process; the entry that
 * runs it as a program is ./session-host.ts. It loads no Electrobun.
 */
import { timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, renameSync, statSync, unlinkSync } from "node:fs";
import {
	type ClientMessage, type Frame, type HostExit, type HostLaunch, type HostMessage, type HostSession, type HostStatus, type KeptCarry, PROTOCOL_VERSION, type StartRequest,
	createFrameReader, encodeProtocolMessage, isClientMessageType, parseClientMessage,
} from "../shared/host-protocol";
import { HANDOFF_VARIABLE, type WorktreeHandoff } from "../shared/handoff";
import { PROBE_ANSWER } from "../shared/program-status";
import { type StatusTracker, createStatusTracker } from "../shared/status-tracker";
import { type PasteModeScanner, type Scrollback, type TerminalSession, SCROLLBACK_LIMIT, createPasteModeScanner, createScrollback, partsOf, sameTypedMark } from "../shared/terminal";
import { messageOf } from "../shared/error-message";
import { isTaskLine } from "../shared/task-lines";
import { recordsForWindow, withoutStaleSeen } from "../shared/session-status";
import { type HandoffFolder, openHandoffFolder } from "./handoffs";
import { type SessionProcesses, linuxSessionProcesses } from "./process-session";
import { isPipePath } from "./host-paths";
import { proofOf } from "./host-proof";
import type { PseudoTerminal, StartPseudoTerminal } from "./pseudo-terminal";
import type { AwayAlerts } from "./session-host-alerts";
import { type StatusFolder, openStatusFolder } from "./status-files";

/** How long a closed session's processes get to end after a hang-up, before they are killed. */
export const CLOSE_MILLISECONDS = 2000;
/** After the shell ended, how long to wait for the last output still in the terminal. */
const DRAIN_MILLISECONDS = 250;
/** How much may wait to be sent to the app. Beyond it, output is only kept, and the app gets what is kept in one part once it catches up. */
export const SEND_LIMIT = 1024 * 1024;
/** The most output one frame holds, in code units, so it stays within the body limit. */
const OUTPUT_PART_LIMIT = 256 * 1024;
/** A connection that has not said hello by now is dropped. */
const HELLO_MILLISECONDS = 5000;
/** A host that no app ever connects to ends after this long with no session. */
const IDLE_MILLISECONDS = 30_000;
/** The records kept for an app to read at its next attach. */
const HANDOFF_QUEUE_LIMIT = 64;

export interface SessionHostDependencies {
	socketPath: string;
	/** What a hello must carry, read from the token file. */
	token: string;
	/** A private folder (0700) the host's status and handoff folders are made in. */
	folder: string;
	startTerminal: StartPseudoTerminal;
	/** Alerts while no app is attached. Left out, the host only keeps sessions. */
	away?: AwayAlerts;
	/** Start the installed app, for a click on a notice while it is closed. */
	launchApp?: (launch: HostLaunch) => void;
	/** The host decided to end itself, or was told to. Its socket is closed already. */
	onEnd?: () => void;
	closeMilliseconds?: number;
	idleMilliseconds?: number;
	helloMilliseconds?: number;
	sendLimit?: number;
	now?: () => number;
	/** What a session's processes are, and how they end. Linux's by default. */
	processes?: SessionProcesses;
	/** What answers a status probe: on Windows as typed keys, since ConPTY drops an OSC written as it is. */
	probeAnswer?: string;
	/** Make the socket private, right after it listens: on Windows the pipe's access list. Throws when it cannot, and the host then does not run. */
	secure?: () => void;
}

export interface SessionHost {
	/** Start listening. Throws when another host already listens at the socket. */
	listen(): Promise<void>;
	/** How many sessions it holds, ended ones too. */
	count(): number;
	/** A notice of a session was clicked while no app is attached: start the app and show it. */
	clicked(id: string): void;
	/** End every session, then the host. */
	stopAll(): Promise<void>;
	/** Settles once the host ended. */
	readonly ended: Promise<void>;
}

interface Entry {
	id: string;
	process: PseudoTerminal;
	/** What the app last said about the session. */
	session: TerminalSession;
	/** What is read of its status (../shared/status-tracker.ts). */
	tracker: StatusTracker;
	/** Whether its program asked for bracketed paste (mode 2004), read from all of its output. */
	paste: PasteModeScanner;
	ring: Scrollback;
	cols: number;
	rows: number;
	/** What the app last said of the session beside its record. */
	carry: KeptCarry | null;
	exit: HostExit | null;
	/** The processes in the shell's session when it ended, or null while it runs. */
	leftovers: number[] | null;
	/** What an agent that ended left running, still signalled when the session closes. */
	former: { pid: number; leftovers: number[] } | null;
	closing: boolean;
	/** Settles after the current program's end was handled. */
	ended: Promise<void>;
	statusFile: boolean;
}

interface Connection {
	socket: Bun.Socket<Connection>;
	reader: ReturnType<typeof createFrameReader>;
	/** Said hello with the right token: a visitor, which may count and stop the sessions, until it asks to `attach` and becomes the host's `client`. */
	state: "new" | "client" | "visitor" | "closing" | "done";
	/** The version its hello named, or 0 before it said hello. */
	version: number;
	queue: Uint8Array[];
	queued: number;
	/** Sessions whose output was not sent because too much waited. */
	behind: Set<string>;
	timer: ReturnType<typeof setTimeout> | null;
}

/** A function, so a connection dropped meanwhile is seen as such. */
const isDone = (connection: Connection) => connection.state === "done";

const wait = (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds));

/** Which file a path is, as device and inode; null when it cannot be read. */
function fileKey(path: string): string | null {
	try {
		const info = statSync(path);
		return `${info.dev}:${info.ino}`;
	} catch {
		return null;
	}
}

/** Whether a host listens at this socket now. */
async function listening(path: string): Promise<boolean> {
	try {
		const socket = await Bun.connect({ unix: path, socket: { data() {}, error() {}, close() {} } });
		socket.end();
		return true;
	} catch {
		return false;
	}
}

function sameToken(given: string, expected: string): boolean {
	const one = Buffer.from(given);
	const other = Buffer.from(expected);
	return one.length === other.length && timingSafeEqual(one, other);
}

export function createSessionHost(dependencies: SessionHostDependencies): SessionHost {
	const { socketPath, token, startTerminal, away } = dependencies;
	const closeMilliseconds = dependencies.closeMilliseconds ?? CLOSE_MILLISECONDS;
	const idleMilliseconds = dependencies.idleMilliseconds ?? IDLE_MILLISECONDS;
	const helloMilliseconds = dependencies.helloMilliseconds ?? HELLO_MILLISECONDS;
	const sendLimit = dependencies.sendLimit ?? SEND_LIMIT;
	const processes = dependencies.processes ?? linuxSessionProcesses;
	const probeAnswer = dependencies.probeAnswer ?? PROBE_ANSWER;
	/** A Windows named pipe: there is no socket file to check, move, or remove. */
	const pipe = isPipePath(socketPath);
	const entries = new Map<string, Entry>();
	let client: Connection | null = null;
	const connections = new Set<Connection>();
	let listener: ReturnType<typeof Bun.listen> | null = null;
	let statusFolder: StatusFolder | null = null;
	let handoffFolder: HandoffFolder | null = null;
	const handoffs: WorktreeHandoff[] = [];
	let launch: HostLaunch | null = null;
	let show: string | null = null;
	let idleTimer: ReturnType<typeof setTimeout> | null = null;
	let finished = false;
	/** The socket file this host made, as `dev:ino`: it is the only one this host removes. */
	let boundSocket: string | null = null;
	let resolveEnded: () => void = () => {};
	const ended = new Promise<void>(resolve => {
		resolveEnded = resolve;
	});

	// Sending

	function flush(connection: Connection): void {
		while (connection.queue.length > 0) {
			const next = connection.queue[0]!;
			const written = connection.socket.write(next);
			if (written < 0) return;
			connection.queued -= written;
			if (written < next.length) {
				connection.queue[0] = next.subarray(written);
				return;
			}
			connection.queue.shift();
		}
	}

	function sendBytes(connection: Connection, bytes: Uint8Array): void {
		connection.queue.push(bytes);
		connection.queued += bytes.length;
		flush(connection);
	}

	function send(connection: Connection | null, message: HostMessage): void {
		if (connection !== null && connection.state !== "done") sendBytes(connection, encodeProtocolMessage(message));
	}

	/** Output of a session, unless the app has too much waiting already: then it is only kept, and the app gets it whole once it caught up. */
	function sendOutput(connection: Connection, id: string, text: string): void {
		if (connection.state === "done") return;
		if (connection.behind.has(id) || connection.queued > sendLimit) {
			connection.behind.add(id);
			return;
		}
		for (const data of partsOf(text, OUTPUT_PART_LIMIT)) send(connection, { type: "output", id, data });
	}

	/**
	 * What the host read of a session's status, for an app that fell behind:
	 * an agent says it works once, at the start of a turn, so that report can
	 * be older than the output kept (issue 897). The tasks' messages are cut
	 * as the window shows them, so the longest list fits a frame's header.
	 */
	const statusOf = (entry: Entry): HostStatus => ({ ...entry.tracker.status(), children: shown(entry).children ?? [] });

	/** The app caught up: each session it fell behind on is drawn afresh from what is kept. */
	function catchUp(connection: Connection): void {
		if (connection.behind.size === 0 || connection.queued > 0) return;
		const ids = [...connection.behind];
		connection.behind.clear();
		for (const id of ids) {
			const entry = entries.get(id);
			if (entry) send(connection, { type: "replay", id, data: entry.ring.snapshot().data, resync: true, status: statusOf(entry) });
		}
	}

	// Sessions

	/** The session as the host's tell of it: what the app said, with the status and state the host read. */
	const shown = (entry: Entry): TerminalSession => ({
		...entry.session, ...recordsForWindow(entry.tracker), state: entry.exit === null ? { kind: "running" } : { kind: "exited", ...entry.exit },
	});

	function aboutSession(entry: Entry): HostSession {
		const snapshot = entry.ring.snapshot();
		return {
			id: entry.id, pid: entry.process.pid, session: shown(entry), status: entry.tracker.status(), pasteMode: entry.paste.on(),
			exit: entry.exit, leftovers: entry.leftovers, bytes: snapshot.data.length, carry: entry.carry, cols: entry.cols, rows: entry.rows,
			...(entry.session.seen === undefined ? {} : { seen: entry.session.seen }),
		};
	}

	/**
	 * A seen mark the app sent lasts while the session stays in the state it was
	 * seen in, also with no app there to see it leave (issue 1206). The next
	 * app cannot tell that from the state it finds.
	 */
	function forgetStaleSeen(entry: Entry): void {
		if (entry.session.seen === undefined || withoutStaleSeen(shown(entry)).seen !== undefined) return;
		const { seen: _gone, ...rest } = entry.session;
		entry.session = rest;
	}

	/** Tell the alerts, which act only while no app is attached, that a session changed. */
	function changedWhileAway(entry: Entry): void {
		if (client === null) away?.changed(entry.id, shown(entry));
	}

	/** Signal everything in a session: the members of the shell's, and what an ended agent left. */
	function signalSession(entry: Entry, signal: "SIGHUP" | "SIGKILL"): void {
		const act = signal === "SIGHUP" ? processes.hangUp : processes.kill;
		if (entry.former !== null) act(processes.members(entry.former) ?? []);
		const now = processes.members({ pid: entry.process.pid, leftovers: entry.leftovers });
		if (now !== null) act(now);
		else if (entry.process.ended() === null) processes.signalGroup(entry.process.pid, signal);
	}

	const settled = (entry: Entry) => entry.process.ended() !== null && (processes.members({ pid: entry.process.pid, leftovers: entry.leftovers })?.length ?? 0) === 0
		&& (entry.former === null || (processes.members(entry.former)?.length ?? 0) === 0);

	function output(entry: Entry, child: PseudoTerminal, text: string): void {
		if (entries.get(entry.id) !== entry || entry.process !== child) return;
		entry.ring.append(text);
		entry.paste.scan(text);
		const changed = entry.tracker.take(text);
		if (client !== null) sendOutput(client, entry.id, text);
		else if (changed) changedWhileAway(entry);
	}

	/** Start a program for a session and watch it end. Throws when it cannot start. */
	function startChild(entry: () => Entry | undefined, request: StartRequest): { child: PseudoTerminal; ended: Promise<void> } {
		const child: PseudoTerminal = startTerminal({
			argv: request.argv, cwd: request.cwd, env: request.env, cols: request.cols, rows: request.rows,
			data: text => {
				const current = entry();
				if (current) output(current, child, text);
			},
		});
		const done = child.exited.then(async () => {
			// Output can still be on its way after the shell ended. A program left in the background can hold the terminal open, so do not wait for long.
			await Promise.race([child.drained, wait(DRAIN_MILLISECONDS)]);
			child.close();
			const current = entry();
			if (!current || current.process !== child || current.closing) return;
			// What the shell left running is hung up on, as when a terminal closes. A program started with nohup goes on.
			signalSession(current, "SIGHUP");
			current.leftovers = processes.leftAt(child.pid);
			current.exit = child.ended() ?? { exitCode: null, signal: null };
			current.tracker.exited();
			current.paste.reset();
			forgetStaleSeen(current);
			send(client, { type: "exit", id: current.id, exitCode: current.exit.exitCode, signal: current.exit.signal, leftovers: current.leftovers });
			changedWhileAway(current);
		});
		return { child, ended: done };
	}

	/** The session a start takes over from, or the reason it cannot: an ended one, and no other session already holding the id. */
	function takeOverFrom(request: StartRequest): { old: Entry | undefined } | { refusal: string } {
		const old = request.replaces === undefined ? undefined : entries.get(request.replaces);
		if (request.replaces !== undefined && (old === undefined || old.exit === null)) return { refusal: "There is no ended session to take over from." };
		if (entries.has(request.id) && request.replaces !== request.id) return { refusal: "A session with that id is already kept." };
		return { old };
	}

	/**
	 * A start as the program gets it: the app names the host's handoff folder,
	 * and the session gets one of its own in it (issue 1475). Done here, so an
	 * app that attaches to a host from before never names a folder nobody reads.
	 */
	function withHandoffFolder(request: StartRequest): StartRequest {
		if (handoffFolder === null || request.env[HANDOFF_VARIABLE] === undefined) return request;
		return { ...request, env: { ...request.env, [HANDOFF_VARIABLE]: handoffFolder.add(request.id) ?? handoffFolder.path } };
	}

	/** A shell takes over from an agent that ended, in the same session, with its output kept. */
	function resume(entry: Entry, request: StartRequest, started: { child: PseudoTerminal; ended: Promise<void> }, former: Entry["former"]): void {
		entry.process = started.child;
		entry.session = request.session;
		entry.carry = null;
		entry.cols = request.cols;
		entry.rows = request.rows;
		entry.exit = null;
		entry.leftovers = null;
		entry.former = former;
		entry.ended = started.ended;
		entry.tracker.reset();
		entry.paste.reset();
		forgetStaleSeen(entry);
	}

	function create(request: StartRequest, started: { child: PseudoTerminal; ended: Promise<void> }, old: Entry | undefined, former: Entry["former"]): Entry {
		if (old !== undefined) entries.delete(old.id);
		const created: Entry = {
			id: request.id, process: started.child, session: request.session, ring: old?.ring ?? createScrollback(SCROLLBACK_LIMIT), cols: request.cols, rows: request.rows, carry: null,
			exit: null, leftovers: null, former, closing: false, ended: started.ended, statusFile: request.statusFile,
			paste: createPasteModeScanner(),
			tracker: createStatusTracker({
				// The program the session runs now: a shell takes over from an agent that ended.
				answer: () => created.process.write(probeAnswer), answers: () => created.exit === null && created.process.ended() === null, changed: () => forgetStaleSeen(created),
				...(dependencies.now ? { now: dependencies.now } : {}),
			}),
		};
		entries.set(request.id, created);
		return created;
	}

	function start(connection: Connection, request: StartRequest): void {
		const { id } = request;
		const taken = takeOverFrom(request);
		if ("refusal" in taken) {
			send(connection, { type: "failed", id, message: taken.refusal });
			return;
		}
		const { old } = taken;
		let started: { child: PseudoTerminal; ended: Promise<void> };
		try {
			started = startChild(() => entries.get(id), withHandoffFolder(request));
		} catch (error) {
			send(connection, { type: "failed", id, message: messageOf(error) });
			return;
		}
		const former = old !== undefined && old.leftovers !== null && old.leftovers.length > 0 ? { pid: old.process.pid, leftovers: old.leftovers } : null;
		let entry: Entry;
		if (old !== undefined && old.id === id) {
			entry = old;
			resume(entry, request, started, former);
		} else entry = create(request, started, old, former);
		entry.statusFile = request.statusFile;
		if (request.statusFile) statusFolder?.add(id);
		send(connection, { type: "started", id, pid: started.child.pid });
	}

	/** Hang up on a session, give what it runs the time to end, then kill what is left. */
	async function end(entry: Entry): Promise<void> {
		if (entry.closing) return;
		entry.closing = true;
		entries.delete(entry.id);
		statusFolder?.remove(entry.id);
		// On Windows the tree is taken while every process in it still runs: one whose parent ended leaves it.
		const before = [entry.former, { pid: entry.process.pid, leftovers: entry.leftovers }].flatMap(leader => leader === null || processes.watchEnd === undefined ? [] : [processes.watchEnd(leader)]);
		entry.process.close();
		signalSession(entry, "SIGHUP");
		// Everything gets the same time to clean up, not only the shell.
		const deadline = Date.now() + closeMilliseconds;
		while (!settled(entry) && Date.now() < deadline) await wait(Math.min(50, closeMilliseconds));
		signalSession(entry, "SIGKILL");
		for (const left of before) processes.kill(left());
		if (entry.process.ended() === null) entry.process.kill();
		await entry.process.exited;
		await entry.ended;
		send(client, { type: "closed", id: entry.id });
		away?.changed(entry.id, null);
	}

	async function stopAll(): Promise<void> {
		await Promise.all([...entries.values()].map(end));
		await finish();
	}

	// Connections

	function hello(full: boolean): HostMessage {
		const taken = full ? handoffs.splice(0) : [];
		const pending = full ? show : null;
		if (full) show = null;
		return {
			type: "hello", version: PROTOCOL_VERSION, handoffFolder: handoffFolder?.path ?? null, statusFolder: statusFolder?.path ?? null,
			sessions: [...entries.values()].map(aboutSession), handoffs: taken, show: pending,
		};
	}

	function attach(connection: Connection): void {
		const old = client;
		client = connection;
		connection.state = "client";
		if (old !== null) {
			send(old, { type: "lost" });
			closeAfterFlush(old);
		}
		void away?.attached();
		clearIdle();
		send(connection, hello(true));
		for (const entry of entries.values()) send(connection, { type: "replay", id: entry.id, data: entry.ring.snapshot().data, resync: false });
	}

	function onHello(connection: Connection, message: Extract<ClientMessage, { type: "hello" }>): void {
		if (!sameToken(message.token, token)) {
			drop(connection);
			return;
		}
		if (connection.timer !== null) clearTimeout(connection.timer);
		connection.timer = null;
		// Every app is a visitor first: its hello takes nothing, so an app that will not use this host leaves it as it was.
		connection.state = "visitor";
		connection.version = message.version;
		send(connection, hello(false));
	}

	/**
	 * A visitor asks to be the client. A newer app speaks this host's version,
	 * as the host's hello named it. An app older than the host only counts the
	 * sessions and may stop them: it does not take over from the app that is
	 * connected.
	 */
	function onAttach(connection: Connection): void {
		if (connection.version >= PROTOCOL_VERSION) attach(connection);
	}

	function resizeEntry(entry: Entry | undefined, cols: number, rows: number): void {
		if (!entry || entry.exit !== null || cols <= 0 || rows <= 0) return;
		entry.cols = cols;
		entry.rows = rows;
		entry.process.resize(cols, rows);
	}

	function dismissEntry(entry: Entry | undefined): void {
		if (!entry || entry.exit === null) return;
		entries.delete(entry.id);
		statusFolder?.remove(entry.id);
		entry.process.close();
		maybeEnd();
	}

	function updateEntry(entry: Entry | undefined, message: Extract<ClientMessage, { type: "meta" }>): void {
		if (!entry) return;
		// The app tells a typed agent that left by the record alone. Without this the host would give its Working back, in a catch-up or after a restart (issue 897).
		if (!sameTypedMark(entry.session.typed, message.session.typed)) entry.tracker.frontChanged();
		entry.session = message.session;
		if (message.carry !== undefined) entry.carry = message.carry;
		// The app may tell a mark for a state the host has already read past.
		forgetStaleSeen(entry);
	}

	function writeEntry(entry: Entry | undefined, data: string): void {
		if (entry && entry.exit === null && data !== "") entry.process.write(data);
	}

	function closeEntry(connection: Connection, entry: Entry | undefined, id: string): void {
		if (entry) void end(entry).then(maybeEnd);
		else send(connection, { type: "closed", id });
	}

	/** What the app says of a session it holds: what it knows now, text to type, a size, an end. */
	function onSessionMessage(connection: Connection, entry: Entry | undefined, message: Extract<ClientMessage, { id: string }>): void {
		switch (message.type) {
			case "meta":
				return updateEntry(entry, message);
			case "write":
				return writeEntry(entry, message.data);
			case "resize":
				return resizeEntry(entry, message.cols, message.rows);
			case "close":
				return closeEntry(connection, entry, message.id);
			case "dismiss":
				return dismissEntry(entry);
			case "start":
				return start(connection, message);
		}
	}

	function onMessage(connection: Connection, message: Exclude<ClientMessage, { type: "prove" }>): void {
		if (connection.state === "visitor") {
			if (message.type === "stop-all") void stopAll();
			else if (message.type === "attach") onAttach(connection);
			return;
		}
		if (connection.state !== "client") return;
		switch (message.type) {
			case "settings":
				launch = message.launch;
				away?.settings(message);
				return;
			case "stop-all":
				void stopAll();
				return;
			case "hello":
			case "attach":
				return;
			default:
				onSessionMessage(connection, entries.get(message.id), message);
		}
	}

	function onFrame(connection: Connection, frame: Frame): void {
		const message = parseClientMessage(frame);
		if (message === null) {
			// A newer app may say what this host does not know: after hello it is ignored. A known message that is malformed is not.
			if (connection.state !== "new" && !isClientMessageType(frame.header.type)) return;
			drop(connection);
			return;
		}
		if (connection.state === "new") onFirst(connection, message);
		// Only a connection that has not said hello is answered a proof.
		else if (message.type !== "prove") onMessage(connection, message);
	}

	/** What a connection may say before hello: hello, or on Windows `prove` first, whose answer shows this host holds the token and gives it away to nobody. */
	function onFirst(connection: Connection, message: ClientMessage): void {
		if (message.type === "hello") onHello(connection, message);
		else if (message.type === "prove") send(connection, { type: "proof", proof: proofOf(token, message.nonce) });
		else drop(connection);
	}

	/** What a connection that is let go of gets to empty its queue, so `lost` reaches an app that was behind. */
	const FLUSH_MILLISECONDS = 2000;

	/** Stop talking to a connection once what is queued for it is written, at most `FLUSH_MILLISECONDS` from now. It is no longer the host's client or in its set. */
	function closeAfterFlush(connection: Connection): void {
		connection.state = "closing";
		connections.delete(connection);
		if (connection.timer !== null) clearTimeout(connection.timer);
		flush(connection);
		if (connection.queue.length === 0) {
			endClosing(connection);
			return;
		}
		connection.timer = setTimeout(() => endClosing(connection), FLUSH_MILLISECONDS);
	}

	function endClosing(connection: Connection): void {
		if (connection.timer !== null) clearTimeout(connection.timer);
		connection.timer = null;
		connection.state = "done";
		connection.queue.length = 0;
		connection.queued = 0;
		try {
			connection.socket.end();
		} catch {
			// Closed already.
		}
	}

	function drop(connection: Connection): void {
		if (connection.state === "done") return;
		const wasClient = connection.state === "client";
		connection.state = "done";
		connections.delete(connection);
		if (connection.timer !== null) clearTimeout(connection.timer);
		connection.timer = null;
		connection.queue.length = 0;
		connection.queued = 0;
		try {
			connection.socket.end();
		} catch {
			// Closed already.
		}
		if (wasClient && client === connection) {
			client = null;
			away?.detached([...entries.values()].map(shown));
			maybeEnd();
		}
	}

	// Ending

	function clearIdle(): void {
		if (idleTimer !== null) clearTimeout(idleTimer);
		idleTimer = null;
	}

	/** The host ends itself when it holds no session and no app is connected. */
	function maybeEnd(): void {
		if (finished || entries.size > 0 || client !== null) return;
		void finish();
	}

	/**
	 * Stop listening and remove the socket file, but only if this host bound it.
	 * Bun removes the path itself when a listener stops, so another host's
	 * socket there is moved aside meanwhile and put back.
	 */
	function stopListening(): void {
		if (pipe) {
			// A pipe goes when its listener stops, and no other host can hold its name meanwhile.
			listener?.stop(true);
			listener = null;
			return;
		}
		const foreign = existsSync(socketPath) && fileKey(socketPath) !== boundSocket;
		const aside = `${socketPath}.other`;
		try {
			if (foreign) renameSync(socketPath, aside);
		} catch {
			// Gone already.
		}
		listener?.stop(true);
		listener = null;
		try {
			if (foreign) renameSync(aside, socketPath);
			else if (existsSync(socketPath)) unlinkSync(socketPath);
		} catch {
			// Gone already.
		}
	}

	async function finish(): Promise<void> {
		if (finished) return;
		finished = true;
		clearIdle();
		stopListening();
		for (const connection of [...connections]) drop(connection);
		statusFolder?.close();
		handoffFolder?.close();
		await away?.close();
		resolveEnded();
		dependencies.onEnd?.();
	}

	return {
		async listen() {
			if (existsSync(socketPath)) {
				if (await listening(socketPath)) throw new Error("A session host already listens there.");
				// A pipe that is there but answers nothing is another program's: listening fails below.
				if (!pipe) unlinkSync(socketPath);
			}
			statusFolder = await openStatusFolder({
				parent: dependencies.folder,
				onLine: (id, line) => {
					const entry = entries.get(id);
					if (!entry || entry.exit !== null) return;
					if (entry.tracker.hook(line, entry.session.program ?? null)) {
						forgetStaleSeen(entry);
						changedWhileAway(entry);
					}
					send(client, isTaskLine(line) ? { type: "task", id, line: line.text } : { type: "hook", id, line });
				},
			});
			handoffFolder = await openHandoffFolder({
				parent: dependencies.folder,
				onHandoff: handoff => {
					if (client !== null) send(client, { type: "handoff", handoff });
					else if (handoffs.length < HANDOFF_QUEUE_LIMIT) handoffs.push(handoff);
				},
			});
			listener = Bun.listen<Connection | null>({
				unix: socketPath,
				socket: {
					open(socket) {
						const connection: Connection = {
							socket: socket as Bun.Socket<Connection>, reader: createFrameReader(), state: "new", version: 0, queue: [], queued: 0, behind: new Set(), timer: null,
						};
						socket.data = connection;
						connections.add(connection);
						connection.timer = setTimeout(() => drop(connection), helloMilliseconds);
					},
					data(socket, bytes) {
						const connection = socket.data;
						if (!connection || connection.state === "done") return;
						let frames: Frame[];
						try {
							frames = connection.reader.push(bytes);
						} catch {
							drop(connection);
							return;
						}
						for (const frame of frames) {
							if (isDone(connection)) return;
							onFrame(connection, frame);
						}
					},
					drain(socket) {
						const connection = socket.data;
						if (!connection || connection.state === "done") return;
						flush(connection);
						if (connection.state === "closing") {
							if (connection.queue.length === 0) endClosing(connection);
							return;
						}
						catchUp(connection);
					},
					close(socket) {
						if (socket.data) drop(socket.data);
					},
					error(socket) {
						if (socket.data) drop(socket.data);
					},
				},
			});
			try {
				dependencies.secure?.();
			} catch (error) {
				stopListening();
				statusFolder?.close();
				handoffFolder?.close();
				throw error;
			}
			if (!pipe) {
				boundSocket = fileKey(socketPath);
				try {
					chmodSync(socketPath, 0o600);
				} catch {
					// The folder is the person's alone already.
				}
			}
			// A host no app ever connects to does not wait for one without end.
			idleTimer = setTimeout(maybeEnd, idleMilliseconds);
		},
		count: () => entries.size,
		clicked(id) {
			if (client !== null || !entries.has(id)) return;
			show = id;
			if (launch !== null) dependencies.launchApp?.(launch);
		},
		stopAll,
		ended,
	};
}
