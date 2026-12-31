/**
 * What the app and the session host say to each other over the host's local
 * socket (see docs/decision-kept-sessions.md). Everything here is pure.
 *
 * A frame is two 4-byte big-endian lengths, the header's and the body's, then
 * the header, a JSON object with a `type`, then the body, raw bytes. Output
 * and typed text are the body, so they need no escaping. One app is the host's
 * client at a time. The app speaks first with `hello`. On Windows it first
 * asks the host to `prove` that it holds the token, and says `hello` only
 * once the host's `proof` matched (issue 1589): a pipe's name is anyone's who
 * takes it first, and the token must never reach whoever did.
 *
 * Client and host builds need not match. Every app with the token gets a
 * hello that takes nothing: the sessions counted, no replay, no queued
 * handoff, no click. The app reads its version first, and only then asks to
 * be the client with `attach`; the host attaches an app that speaks its
 * version or a newer one, which tells the client before it the sessions were
 * taken (`lost`), and sends the full hello and the replays. So an app that
 * finds a host it will not use (`MIN_HOST_VERSION`) leaves it as it was. An
 * app speaks the version of the host it attached to: it reads a host hello
 * from `MIN_HOST_VERSION` up to its own `PROTOCOL_VERSION`, and sends only
 * what that host reads (`canSend`). An app older than the host is a visitor,
 * and a host outside the app's range is foreign: both can still count the
 * sessions and stop them. Each side ignores a message type it does not know.
 *
 * Changes are additive only: a new optional field or a new message type,
 * never a rename, a removal, or a new meaning for a field, and every change
 * bumps `PROTOCOL_VERSION`, adds tests/fixtures/host-protocol/v<N>.json, and
 * fills `CLIENT_MESSAGE_SINCE`. The rule holds for the types the frames
 * carry too: `AlertSettings`, `KeptCarry`, and `TerminalSession` (with what
 * it holds) only ever gain optional fields. Their readers take the fields
 * they know, pass on or ignore the rest, and read a field added later that
 * is absent as its default, so either side reads the other's newer payload.
 * Frozen for good: the framing, both hellos' `version`, the app's `token`,
 * the session list in the host's hello, `attach`, `stop-all`, and `lost`;
 * and since version 7 `prove`, `proof`, and how a proof is made
 * (../bun/host-proof.ts), as every Windows app proves its host first.
 * Frames carry nothing tied to one platform: a signal is its name as text,
 * leftovers a list of process ids or null, and paths are opaque text.
 */
import type { ChildStatus, ProgramStatus } from "./program-status";
import type { StatusLine } from "./status-hooks";
import { parseTaskLine } from "./task-lines";
import { type AlertSettings, type AlertState, ALERT_STATES } from "./status-notices";
import { readSoundChoice } from "./sound-setting";
import type { TerminalSession } from "./terminal";
import type { WorktreeHandoff } from "./handoff";
import { isWorkflowName } from "./workflows";
import type { AgentId } from "./agent-registry";
import { type ShownStatusKind, canBeSeen } from "./session-status";

/** The version this build speaks. */
export const PROTOCOL_VERSION = 7;
/** The oldest host this build attaches to. It rises only on purpose: an old host lives on until it holds no session. */
export const MIN_HOST_VERSION = 2;

/** The most a header may hold, in bytes: a session's record and a list of them fit well within it. */
export const HEADER_LIMIT = 1024 * 1024;
/** The most a body may hold, in bytes: a replay of a session's whole buffer is at most 1.5 MiB. */
export const BODY_LIMIT = 4 * 1024 * 1024;

/** How to start the installed app again, for a click on a notice while it is closed. */
export interface HostLaunch {
	executable: string;
	args: string[];
	env: Record<string, string>;
	cwd: string;
}

/** What the host knows of a session's status, as the app would have read it from the output. */
export interface HostStatus {
	root: ProgramStatus | null;
	children: ChildStatus[];
	/** Whether the program reports natively, so status hook lines are ignored. Task lines are taken all the same. */
	native: boolean;
}

export interface HostExit {
	exitCode: number | null;
	signal: string | null;
}

/**
 * What the app knows of a session that the host does not read: kept for the
 * app that takes the session over, so its next quit save keeps the agent and
 * the after-crash match by conversation works.
 */
export interface KeptCarry {
	/** The agent's name in Settings, for an agent. */
	agent: string | null;
	resumable: AgentId | null;
	conversation: string | null;
	conversationFolder: string | null;
	/** The agent typed into a Terminal chip, as the app started it again. */
	typed: { program: AgentId; row: string | null; executable: string; folder?: string } | null;
	startedAt: number;
	/** It runs an arena attempt's agent. Absent reads as false. */
	attempt?: boolean;
	/** The workflow whose own agent command it runs. Absent reads as null. */
	workflow?: string | null;
	/** What a terminal of its worktree is called before it is numbered, for the name its chip takes once an agent ended and a shell went on. Absent reads as "Terminal". */
	terminalBase?: string;
	/** Whether the person named the session, so its name is kept (issue 1151). Absent: an older app did not say, so the saved file decides. Since version 5. */
	renamed?: boolean;
	/** What was typed into it and what its agent did since (issue 1239). Absent: an older app did not say. */
	input?: { draft: boolean; touched: boolean; awaiting: boolean; worked: boolean };
}

/** One session in the host's hello. */
export interface HostSession {
	id: string;
	pid: number;
	session: TerminalSession;
	status: HostStatus;
	pasteMode: boolean;
	exit: HostExit | null;
	/** The processes left in the shell's session when it ended, or null while it runs or when they could not be listed. */
	leftovers: number[] | null;
	/** How much the replay frame that follows holds, in UTF-16 code units. */
	bytes: number;
	/** What the app last said of the session beside its record, or null when it said nothing. */
	carry: KeptCarry | null;
	/** The size the program was last given. */
	cols: number;
	rows: number;
	/**
	 * The state the person saw the session in (`TerminalSession.seen`), while it
	 * still holds: the host drops it when the session leaves that state (issue
	 * 1206). The app reads this and never the record's copy, which a host before
	 * version 6 gives back as it was sent. Since version 6.
	 */
	seen?: TerminalSession["seen"];
}

export interface StartRequest {
	id: string;
	argv: string[];
	cwd: string;
	env: Record<string, string>;
	cols: number;
	rows: number;
	session: TerminalSession;
	/** Whether the host makes the session's status file, named by `TIMBER_APP_STATUS` in `env`. */
	statusFile: boolean;
	/** An ended session this one takes over from, keeping its output. */
	replaces?: string;
}

export type ClientMessage =
	| { type: "hello"; version: number; token: string }
	/** Before hello, on Windows: the host answers `proof` of this nonce, so the app knows the host holds the token before it sends it. Since version 7. */
	| { type: "prove"; nonce: string }
	/** Sent once the host's hello named a version the app uses: the host makes the app its client only now. */
	| { type: "attach" }
	| { type: "settings"; alerts: AlertSettings; searchPath: string; cacheFolder: string; launch: HostLaunch | null }
	| ({ type: "start" } & StartRequest)
	| { type: "meta"; id: string; session: TerminalSession; carry?: KeptCarry | null }
	| { type: "write"; id: string; data: string }
	| { type: "resize"; id: string; cols: number; rows: number }
	| { type: "close"; id: string }
	| { type: "dismiss"; id: string }
	| { type: "stop-all" };

/**
 * The first host version that reads each message the app sends. `hello` and
 * `stop-all` are frozen, so every host reads them, whatever version it names,
 * even one too old to attach.
 */
const CLIENT_MESSAGE_SINCE: Record<ClientMessage["type"], number> = {
	hello: 0,
	"stop-all": 0,
	attach: 2,
	settings: 2,
	start: 2,
	meta: 2,
	write: 2,
	resize: 2,
	close: 2,
	dismiss: 2,
	prove: 7,
};

/**
 * Whether a host of `hostVersion` reads a message of this type. With the
 * version not known yet, only the frozen ones go.
 */
export function canSend(type: ClientMessage["type"], hostVersion: number | null): boolean {
	return CLIENT_MESSAGE_SINCE[type] <= (hostVersion ?? 0);
}

/** Whether the host knows a message of this type, however its fields are. */
export function isClientMessageType(type: unknown): type is ClientMessage["type"] {
	return typeof type === "string" && Object.hasOwn(CLIENT_MESSAGE_SINCE, type);
}

export type HostMessage =
	| { type: "hello"; version: number; handoffFolder: string | null; statusFolder: string | null; sessions: HostSession[]; handoffs: WorktreeHandoff[]; show: string | null }
	/** A host this app does not speak to, newer than it or too old: only its version and how many sessions it holds can be told. */
	| { type: "foreign"; version: number; count: number }
	/** What the host kept of a session. With `resync`, the app fell behind, and `status` is what the host read of the session meanwhile. `status` since version 4; an older host leaves it out. */
	| { type: "replay"; id: string; data: string; resync: boolean; status?: HostStatus }
	| { type: "started"; id: string; pid: number }
	| { type: "failed"; id: string; message: string }
	| { type: "output"; id: string; data: string }
	| ({ type: "exit"; id: string } & HostExit & { leftovers: number[] | null })
	| { type: "closed"; id: string }
	| { type: "hook"; id: string; line: StatusLine }
	/** A task line, as written (../shared/task-lines.ts). Since version 3. */
	| { type: "task"; id: string; line: string }
	| { type: "handoff"; handoff: WorktreeHandoff }
	| { type: "lost" }
	/** The answer to `prove`: an HMAC of its nonce under the token (../bun/host-proof.ts). Since version 7. */
	| { type: "proof"; proof: string };

export interface Frame {
	header: Record<string, unknown>;
	body: Uint8Array;
}

/** A frame that breaks the rules: too large, or not a JSON object. The connection is dropped. */
export class FrameError extends Error {}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** One frame as bytes. Throws `FrameError` for a part over its limit. */
export function encodeFrame(header: Record<string, unknown>, body: Uint8Array | string = new Uint8Array()): Uint8Array {
	const head = encoder.encode(JSON.stringify(header));
	const bytes = typeof body === "string" ? encoder.encode(body) : body;
	if (head.length > HEADER_LIMIT || bytes.length > BODY_LIMIT) throw new FrameError("The frame is too large.");
	const out = new Uint8Array(8 + head.length + bytes.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, head.length);
	view.setUint32(4, bytes.length);
	out.set(head, 8);
	out.set(bytes, 8 + head.length);
	return out;
}

export interface FrameReader {
	/** Take the next bytes from the socket and give each frame they complete, in order. Throws `FrameError` and stays failed. */
	push(chunk: Uint8Array): Frame[];
}

/** A frame's header: a JSON object with a text `type`. Throws `FrameError` for anything else. */
function readHeader(bytes: Uint8Array): Record<string, unknown> {
	let header: unknown;
	try {
		header = JSON.parse(decoder.decode(bytes));
	} catch {
		throw new FrameError("The frame's header is not JSON.");
	}
	if (typeof header !== "object" || header === null || Array.isArray(header) || typeof (header as { type?: unknown }).type !== "string") {
		throw new FrameError("The frame's header is not a message.");
	}
	return header as Record<string, unknown>;
}

/** The frame that starts at `at`, and where it ends, or null while its bytes are not all there. Throws `FrameError` for one that breaks the rules. */
function readFrame(joined: Uint8Array, at: number): { frame: Frame; end: number } | null {
	if (joined.length - at < 8) return null;
	const view = new DataView(joined.buffer, joined.byteOffset + at, 8);
	const headLength = view.getUint32(0);
	const bodyLength = view.getUint32(4);
	if (headLength === 0 || headLength > HEADER_LIMIT || bodyLength > BODY_LIMIT) throw new FrameError("The frame is too large.");
	const end = at + 8 + headLength + bodyLength;
	if (joined.length < end) return null;
	return { frame: { header: readHeader(joined.subarray(at + 8, at + 8 + headLength)), body: joined.slice(at + 8 + headLength, end) }, end };
}

export function createFrameReader(): FrameReader {
	let held = new Uint8Array();
	let failed: FrameError | null = null;
	return {
		push(chunk) {
			if (failed) throw failed;
			const joined = new Uint8Array(held.length + chunk.length);
			joined.set(held);
			joined.set(chunk, held.length);
			const frames: Frame[] = [];
			let at = 0;
			try {
				for (let read = readFrame(joined, at); read !== null; read = readFrame(joined, at)) {
					frames.push(read.frame);
					at = read.end;
				}
			} catch (error) {
				failed = error instanceof FrameError ? error : new FrameError(String(error));
				held = new Uint8Array();
				throw failed;
			}
			held = joined.slice(at);
			return frames;
		},
	};
}

/** A message as a frame: the text in it (`data`) is the body. */
export function encodeProtocolMessage(message: ClientMessage | HostMessage): Uint8Array {
	if ("data" in message) {
		const { data, ...header } = message;
		return encodeFrame(header, data);
	}
	return encodeFrame({ ...message });
}

type Fields = Record<string, unknown>;

const isText = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const isTextRecord = (value: unknown): value is Record<string, string> => isObject(value) && Object.values(value).every(isText);
/** A `prove` nonce or a `proof`: 32 bytes as lowercase hex. */
const isProofText = (value: unknown): value is string => isText(value) && /^[0-9a-f]{64}$/.test(value);
/** A session id is the app's UUID, or any name made of letters, digits, and `-`, as a status file's name must be. */
export const isSessionId = (value: unknown): value is string => isText(value) && /^[A-Za-z0-9-]{1,64}$/.test(value);

function isLaunch(value: unknown): value is HostLaunch {
	return isObject(value) && isText(value.executable) && isTexts(value.args) && isTextRecord(value.env) && isText(value.cwd);
}

const isAlertState = (value: unknown): value is AlertState => (ALERT_STATES as readonly unknown[]).includes(value);

/**
 * The alert settings as the host uses them: a field, status, or sound it
 * does not know is left out, and one that is absent or not of its kind reads
 * as off, so a newer app is never dropped for them. Null when they are not
 * an object.
 */
function readAlertSettings(value: unknown): AlertSettings | null {
	if (!isObject(value)) return null;
	const sounds = isObject(value.sounds) ? value.sounds : {};
	return {
		notify: value.notify === true,
		notifyStates: Array.isArray(value.notifyStates) ? value.notifyStates.filter(isAlertState) : [],
		sounds: Object.fromEntries(ALERT_STATES.map(state => [state, readSoundChoice(sounds[state]) ?? null])) as AlertSettings["sounds"],
	};
}

/**
 * A session's record: the host stores it and gives it back, and reads only
 * what a notice needs. What it does not know is kept as it came, for the app
 * that reads it back; the status and its children read as none when absent.
 * Null without what names and places the session.
 */
function readSessionRecord(value: unknown): TerminalSession | null {
	if (!isObject(value) || !isSessionId(value.id) || !isText(value.path) || !isText(value.name) || !isText(value.kind) || !isObject(value.state)) return null;
	return { ...value, status: isObject(value.status) ? value.status : null, children: Array.isArray(value.children) ? value.children.filter(isObject) : [] } as unknown as TerminalSession;
}

/** A check that also lets `null` through. */
const orNull = <T>(check: (value: unknown) => value is T) => (value: unknown): value is T | null => value === null || check(value);
const isTextOrNull = orNull(isText);
const isCounts = (value: unknown): value is number[] => Array.isArray(value) && value.every(isCount);

function isTypedRun(value: unknown): value is Fields {
	return isObject(value) && isText(value.program) && isTextOrNull(value.row) && isText(value.executable) && (value.folder === undefined || isText(value.folder));
}

/** What a carry's field reads as: its value when it is of its kind, else `fallback`. */
const kindOr = <T>(check: (value: unknown) => value is T, value: unknown, fallback: T): T => check(value) ? value : fallback;

const isInputMarks = (value: unknown) => isObject(value) && ["draft", "touched", "awaiting", "worked"].every(name => typeof value[name] === "boolean");

/**
 * A carry as either side reads it: a field it does not know is kept as it
 * came, for the app that reads it back, and one that is absent or not of its
 * kind reads as none. Null when it is not an object with a start time.
 */
function readCarry(value: unknown): KeptCarry | null {
	if (!isObject(value) || !isNumber(value.startedAt)) return null;
	const carry: KeptCarry = {
		...value, startedAt: value.startedAt,
		agent: kindOr(isTextOrNull, value.agent, null), resumable: kindOr(isTextOrNull, value.resumable, null) as AgentId | null,
		conversation: kindOr(isTextOrNull, value.conversation, null), conversationFolder: kindOr(isTextOrNull, value.conversationFolder, null),
		typed: isTypedRun(value.typed) ? value.typed as KeptCarry["typed"] : null,
	};
	// Fields added later stay absent unless they are of their kind, so they read as their defaults.
	if (value.attempt !== undefined && typeof value.attempt !== "boolean") delete carry.attempt;
	if (value.workflow !== undefined && !isTextOrNull(value.workflow)) delete carry.workflow;
	if (value.terminalBase !== undefined && !isText(value.terminalBase)) delete carry.terminalBase;
	if (value.renamed !== undefined && typeof value.renamed !== "boolean") delete carry.renamed;
	if (value.input !== undefined && !isInputMarks(value.input)) delete carry.input;
	return carry;
}

const isHandoff = (value: unknown): value is WorktreeHandoff => isObject(value) && isText(value.repository) && isText(value.worktree) && typeof value.agent === "boolean";
/**
 * A handoff as the host passed it on, without a `workflow` (issue 1106) that
 * is not a name Timber would accept, as `parseHandoff` reads it, or a
 * `session` (issue 1475) that is not a session's id.
 */
function readHandoff(value: WorktreeHandoff): WorktreeHandoff {
	const { workflow, session, ...rest } = value;
	return { ...rest, ...(isWorkflowName(workflow) ? { workflow } : {}), ...(isSessionId(session) ? { session } : {}) };
}
const isStatusLine = (value: unknown): value is StatusLine => isObject(value) && isText(value.agent) && isText(value.event);
const isSignal = (value: unknown): value is string | null => isTextOrNull(value);
const isCode = (value: unknown): value is number | null => orNull(isNumber)(value);

/** Reads a frame as a message of its type, or null. */
type Reader<M> = (frame: Frame) => M | null;

/** A message that is its type and a session id alone. */
const idOnly = <T extends "close" | "dismiss" | "closed">(type: T): Reader<{ type: T; id: string }> => ({ header }) => isSessionId(header.id) ? { type, id: header.id } : null;

/** Whether a start's program, folder, and environment can be run. */
function isProgram(h: Fields): h is Fields & { argv: string[]; cwd: string; env: Record<string, string> } {
	return isTexts(h.argv) && h.argv.length > 0 && isText(h.cwd) && isTextRecord(h.env);
}

/** Whether a start's size and status file can be kept. */
function isKeeping(h: Fields): h is Fields & { cols: number; rows: number; statusFile: boolean } {
	return isCount(h.cols) && isCount(h.rows) && typeof h.statusFile === "boolean";
}

function readStart({ header: h }: Frame): ClientMessage | null {
	const id = h.id;
	const session = readSessionRecord(h.session);
	if (!isSessionId(id) || !isProgram(h) || !isKeeping(h) || session === null) return null;
	if (h.replaces !== undefined && !isSessionId(h.replaces)) return null;
	const start: StartRequest = { id, argv: h.argv, cwd: h.cwd, env: h.env, cols: h.cols, rows: h.rows, session, statusFile: h.statusFile };
	if (h.replaces !== undefined) start.replaces = h.replaces;
	return { type: "start", ...start };
}

function readMeta({ header: h }: Frame): ClientMessage | null {
	const session = readSessionRecord(h.session);
	if (!isSessionId(h.id) || session === null) return null;
	// A carry that cannot be read leaves the one kept as it was, and the record is still taken.
	const carry = h.carry === null ? null : readCarry(h.carry);
	if (h.carry === undefined || (carry === null && h.carry !== null)) return { type: "meta", id: h.id, session };
	return { type: "meta", id: h.id, session, carry };
}

function readSettings({ header: h }: Frame): ClientMessage | null {
	const alerts = readAlertSettings(h.alerts);
	return alerts !== null && isText(h.searchPath) && isText(h.cacheFolder) && orNull(isLaunch)(h.launch)
		? { type: "settings", alerts, searchPath: h.searchPath, cacheFolder: h.cacheFolder, launch: h.launch }
		: null;
}

const clientReaders: Record<ClientMessage["type"], Reader<ClientMessage>> = {
	hello: ({ header: h }) => isNumber(h.version) && isText(h.token) ? { type: "hello", version: h.version, token: h.token } : null,
	attach: () => ({ type: "attach" }),
	settings: readSettings,
	start: readStart,
	meta: readMeta,
	write: frame => isSessionId(frame.header.id) ? { type: "write", id: frame.header.id, data: decoder.decode(frame.body) } : null,
	resize: ({ header: h }) => isSessionId(h.id) && isCount(h.cols) && isCount(h.rows) ? { type: "resize", id: h.id, cols: h.cols, rows: h.rows } : null,
	close: idOnly("close"),
	dismiss: idOnly("dismiss"),
	"stop-all": () => ({ type: "stop-all" }),
	prove: ({ header: h }) => isProofText(h.nonce) ? { type: "prove", nonce: h.nonce } : null,
};

/** The reader for a frame's type, which must be one of the table's own. */
function readerFor<M>(readers: Record<string, Reader<M>>, frame: Frame): Reader<M> | null {
	const type = frame.header.type;
	return typeof type === "string" && Object.hasOwn(readers, type) ? readers[type]! : null;
}

/** The app's message in a frame, or null when it is not one the host knows, or has a field of the wrong kind. */
export function parseClientMessage(frame: Frame): ClientMessage | null {
	return readerFor(clientReaders, frame)?.(frame) ?? null;
}

function isHelloBody(h: Fields): boolean {
	return isTextOrNull(h.handoffFolder) && isTextOrNull(h.statusFolder) && isTextOrNull(h.show) && Array.isArray(h.handoffs) && h.handoffs.every(isHandoff);
}

function readHello({ header: h }: Frame, speaks: number): HostMessage | null {
	if (!isNumber(h.version) || !Array.isArray(h.sessions)) return null;
	if (h.version < MIN_HOST_VERSION || h.version > speaks) return { type: "foreign", version: h.version, count: h.sessions.length };
	const sessions = h.sessions.map(readHostSession);
	if (!isHelloBody(h) || !sessions.every(session => session !== null)) return null;
	return {
		type: "hello", version: h.version, handoffFolder: h.handoffFolder as string | null, statusFolder: h.statusFolder as string | null,
		sessions: sessions as HostSession[], handoffs: (h.handoffs as WorktreeHandoff[]).map(readHandoff), show: h.show as string | null,
	};
}

function readExit({ header: h }: Frame): HostMessage | null {
	return isSessionId(h.id) && isCode(h.exitCode) && isSignal(h.signal) && orNull(isCounts)(h.leftovers)
		? { type: "exit", id: h.id, exitCode: h.exitCode, signal: h.signal, leftovers: h.leftovers }
		: null;
}

/** A replay. A status that is absent, or not one, is left out: the app then reads what it can from the text. */
function readReplay({ header: h, body }: Frame): HostMessage | null {
	if (!isSessionId(h.id)) return null;
	const status = isHostStatus(h.status) ? { status: h.status } : {};
	return { type: "replay", id: h.id, data: decoder.decode(body), resync: h.resync === true, ...status };
}

const hostReaders: Record<string, Reader<HostMessage>> = {
	replay: readReplay,
	output: frame => isSessionId(frame.header.id) ? { type: "output", id: frame.header.id, data: decoder.decode(frame.body) } : null,
	started: ({ header: h }) => isSessionId(h.id) && isCount(h.pid) ? { type: "started", id: h.id, pid: h.pid } : null,
	failed: ({ header: h }) => isSessionId(h.id) && isText(h.message) ? { type: "failed", id: h.id, message: h.message } : null,
	exit: readExit,
	closed: idOnly("closed"),
	hook: ({ header: h }) => isSessionId(h.id) && isStatusLine(h.line) ? { type: "hook", id: h.id, line: h.line } : null,
	task: ({ header: h }) => isSessionId(h.id) && isText(h.line) && parseTaskLine(h.line) !== null ? { type: "task", id: h.id, line: h.line } : null,
	handoff: ({ header: h }) => isHandoff(h.handoff) ? { type: "handoff", handoff: readHandoff(h.handoff) } : null,
	lost: () => ({ type: "lost" }),
	proof: ({ header: h }) => isProofText(h.proof) ? { type: "proof", proof: h.proof } : null,
};

/**
 * What the host said, or null when it cannot be read or is of a type this app
 * does not know. A hello of a version outside `MIN_HOST_VERSION` to `speaks`
 * comes back as `foreign`, from the frozen part of it alone.
 */
export function parseHostMessage(frame: Frame, speaks: number = PROTOCOL_VERSION): HostMessage | null {
	if (frame.header.type === "hello") return readHello(frame, speaks);
	return readerFor(hostReaders, frame)?.(frame) ?? null;
}

function isHostStatus(status: unknown): status is HostStatus {
	return isObject(status) && (status.root === null || isObject(status.root)) && Array.isArray(status.children) && status.children.every(isObject) && typeof status.native === "boolean";
}

function isHostExit(value: unknown): value is Fields {
	return isObject(value) && isCode(value.exitCode) && isSignal(value.signal);
}

/** The hello's `seen`, when it is a state that can be seen. */
function readSeen(value: unknown): Pick<HostSession, "seen"> {
	const kind = value as ShownStatusKind;
	return canBeSeen(kind) ? { seen: kind } : {};
}

/** A session in the host's hello, with its record and carry read as `readSessionRecord` and `readCarry` read them: a carry that cannot be read is none, as is a seen state that cannot be seen. Null without what the app needs to take it over. */
function readHostSession(value: unknown): HostSession | null {
	if (!isObject(value) || !isSessionId(value.id) || typeof value.pasteMode !== "boolean") return null;
	const session = readSessionRecord(value.session);
	if (session === null || ![value.pid, value.bytes, value.cols, value.rows].every(isCount)) return null;
	if (!orNull(isCounts)(value.leftovers) || !orNull(isHostExit)(value.exit) || !isHostStatus(value.status)) return null;
	const { seen, ...rest } = value;
	return { ...rest, session, carry: readCarry(value.carry), ...readSeen(seen) } as unknown as HostSession;
}
