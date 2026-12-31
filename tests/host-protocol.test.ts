import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	BODY_LIMIT, FrameError, HEADER_LIMIT, MIN_HOST_VERSION, PROTOCOL_VERSION, type ClientMessage, type Frame, type HostMessage,
	canSend, createFrameReader, encodeFrame, encodeProtocolMessage, isClientMessageType, parseClientMessage, parseHostMessage,
} from "../src/shared/host-protocol";
import type { TerminalSession } from "../src/shared/terminal";

const id = "6f1c2a3e-1111-4222-8333-444455556666";

const record = (extra: Partial<TerminalSession> = {}): TerminalSession => ({
	id, kind: "terminal", name: "Terminal 1", repository: "/repo", worktree: "wt", path: "/repo", shell: "/bin/sh", command: "/bin/sh",
	state: { kind: "running" }, status: null, children: [], ...extra,
});

/** Send one message through the wire and read it back. */
function across(message: ClientMessage | HostMessage, parse: typeof parseClientMessage | typeof parseHostMessage) {
	const frames = createFrameReader().push(encodeProtocolMessage(message));
	expect(frames).toHaveLength(1);
	return parse(frames[0]!);
}

const alerts = { notify: true, notifyStates: ["done"], sounds: { "needs-you": null, done: null, error: null, crashed: null } } as const;
/** Every message the app sends at `PROTOCOL_VERSION`. */
const clientMessages: ClientMessage[] = [
	{ type: "hello", version: PROTOCOL_VERSION, token: "abc" },
	{ type: "attach" },
	{ type: "settings", alerts: { ...alerts, notifyStates: ["done"] }, searchPath: "/usr/bin", cacheFolder: "/tmp/c", launch: null },
	{ type: "settings", alerts: { ...alerts, notifyStates: [] }, searchPath: "", cacheFolder: "", launch: { executable: "/x/launcher", args: ["a"], env: { A: "b" }, cwd: "/" } },
	{ type: "start", id, argv: ["/bin/sh"], cwd: "/repo", env: { TERM: "xterm" }, cols: 80, rows: 24, session: record(), statusFile: true, replaces: id },
	{ type: "meta", id, session: record({ name: "Renamed" }) },
	{ type: "meta", id, session: record(), carry: { agent: null, resumable: null, conversation: null, conversationFolder: null, typed: null, startedAt: 1 } },
	{ type: "meta", id, session: record(), carry: null },
	{ type: "meta", id, session: record({ kind: "agent" }), carry: { agent: null, resumable: null, conversation: null, conversationFolder: null, typed: null, startedAt: 2, attempt: true, workflow: "review", terminalBase: "feature-login", renamed: false } },
	{ type: "write", id, data: "ls\ré\u{1f333}" },
	{ type: "resize", id, cols: 100, rows: 30 },
	{ type: "close", id },
	{ type: "dismiss", id },
	{ type: "stop-all" },
	{ type: "prove", nonce: "0123456789abcdef".repeat(4) },
];

const status = { root: null, children: [], native: false };
const kept = { id, pid: 42, session: record(), status, pasteMode: true, exit: null, leftovers: null, bytes: 5, carry: null, cols: 80, rows: 24 };
/** Every message the host sends at `PROTOCOL_VERSION`, a hello with a carried agent session among them. */
const hostMessages: HostMessage[] = [
	{ type: "hello", version: PROTOCOL_VERSION, handoffFolder: "/h", statusFolder: "/s", sessions: [kept, { ...kept, exit: { exitCode: 1, signal: null }, leftovers: [7], cols: 132, rows: 40, carry: { agent: "Claude", resumable: "claude", conversation: "c-1", conversationFolder: "/h/.claude", typed: { program: "claude", row: null, executable: "claude", folder: "/f" }, startedAt: 5, renamed: true }, seen: "crashed" }], handoffs: [{ repository: "/r", worktree: "/r-w", agent: true }], show: id },
	{ type: "hello", version: PROTOCOL_VERSION, handoffFolder: null, statusFolder: null, sessions: [], handoffs: [], show: null },
	{ type: "replay", id, data: "past\r\n", resync: false },
	{ type: "replay", id, data: "", resync: true, status: { root: { state: "working", kind: null, progress: 40, app: "codex", title: null, message: null }, children: [{ id: "lint", state: "working", kind: null, progress: null, app: null, title: "Lint", message: null }], native: true } },
	{ type: "started", id, pid: 9 },
	{ type: "failed", id, message: "no shell" },
	{ type: "output", id, data: "\u001b]7501;state=done\u001b\\" },
	{ type: "exit", id, exitCode: null, signal: "SIGKILL", leftovers: [3, 4] },
	{ type: "exit", id, exitCode: 0, signal: null, leftovers: null },
	{ type: "closed", id },
	{ type: "hook", id, line: { agent: "cursor", event: "stop" } },
	{ type: "task", id, line: "id=advisor-review:state=working" },
	{ type: "handoff", handoff: { repository: "/r", worktree: "/r-w", agent: false } },
	{ type: "lost" },
	{ type: "proof", proof: "fedcba9876543210".repeat(4) },
];

describe("frames", () => {
	test("carry a header and a raw body, which needs no escaping", () => {
		const body = new Uint8Array([0, 1, 2, 255, 10, 13, 27]);
		const frames = createFrameReader().push(encodeFrame({ type: "x", id }, body));
		expect(frames).toHaveLength(1);
		expect(frames[0]!.header).toEqual({ type: "x", id });
		expect(frames[0]!.body).toEqual(body);
	});

	test("come out whole however the bytes are cut, and several in one chunk come out in order", () => {
		const bytes = new Uint8Array([...encodeFrame({ type: "a" }, "one"), ...encodeFrame({ type: "b" }, "two"), ...encodeFrame({ type: "c" })]);
		for (const size of [1, 2, 7, 9, 1000]) {
			const reader = createFrameReader();
			const types: string[] = [];
			for (let at = 0; at < bytes.length; at += size) types.push(...reader.push(bytes.slice(at, at + size)).map(frame => String(frame.header.type)));
			expect(types).toEqual(["a", "b", "c"]);
		}
	});

	test("a part over its limit is refused when written and when read, and the reader stays failed", () => {
		expect(() => encodeFrame({ type: "x" }, new Uint8Array(BODY_LIMIT + 1))).toThrow(FrameError);
		expect(() => encodeFrame({ type: "x", pad: "a".repeat(HEADER_LIMIT) })).toThrow(FrameError);
		const reader = createFrameReader();
		const lying = new Uint8Array(8);
		new DataView(lying.buffer).setUint32(0, 10);
		new DataView(lying.buffer).setUint32(4, BODY_LIMIT + 1);
		expect(() => reader.push(lying)).toThrow(FrameError);
		expect(() => reader.push(encodeFrame({ type: "x" }))).toThrow(FrameError);
	});

	test("a header that is not a JSON object with a type is refused", () => {
		const raw = (text: string) => {
			const head = new TextEncoder().encode(text);
			const out = new Uint8Array(8 + head.length);
			new DataView(out.buffer).setUint32(0, head.length);
			out.set(head, 8);
			return out;
		};
		for (const text of ["not json", "[]", "null", "{\"id\":1}", "{\"type\":3}"]) expect(() => createFrameReader().push(raw(text))).toThrow(FrameError);
	});
});

describe("what the app says", () => {

	test("each message comes back as it went, the text of a write as its body", () => {
		for (const message of clientMessages) expect(across(message, parseClientMessage)).toEqual(message);
		const frames = createFrameReader().push(encodeProtocolMessage({ type: "write", id, data: "hi" }));
		expect(frames[0]!.header).toEqual({ type: "write", id });
		expect(new TextDecoder().decode(frames[0]!.body)).toBe("hi");
	});

	test("a message with a field of the wrong kind, or one the host does not know, is null", () => {
		const bad = (header: Record<string, unknown>) => parseClientMessage({ header, body: new Uint8Array() });
		expect(bad({ type: "nope" })).toBeNull();
		expect(bad({ type: "hello", version: "1", token: "t" })).toBeNull();
		expect(bad({ type: "hello", version: 1 })).toBeNull();
		expect(bad({ type: "write", id: "../x" })).toBeNull();
		expect(bad({ type: "write" })).toBeNull();
		expect(bad({ type: "resize", id, cols: -1, rows: 2 })).toBeNull();
		expect(bad({ type: "resize", id, cols: 1.5, rows: 2 })).toBeNull();
		expect(bad({ type: "close", id: 7 })).toBeNull();
		expect(bad({ type: "start", id, argv: [], cwd: "/", env: {}, cols: 1, rows: 1, session: record(), statusFile: false })).toBeNull();
		expect(bad({ type: "start", id, argv: ["sh"], cwd: "/", env: { A: 1 }, cols: 1, rows: 1, session: record(), statusFile: false })).toBeNull();
		expect(bad({ type: "start", id, argv: ["sh"], cwd: "/", env: {}, cols: 1, rows: 1, session: "x", statusFile: false })).toBeNull();
		expect(bad({ type: "start", id, argv: ["sh"], cwd: "/", env: {}, cols: 1, rows: 1, session: record(), statusFile: false, replaces: "a/b" })).toBeNull();
		expect(bad({ type: "meta", id: "a b", session: record() })).toBeNull();
		expect(bad({ type: "meta", id, session: { ...record(), name: 3 } })).toBeNull();
		expect(bad({ type: "settings", alerts: "loud", searchPath: "", cacheFolder: "", launch: null })).toBeNull();
	});

	test("a newer app's settings, record, and carry are read by this host: what it does not know is passed on or left out, never a reason to drop the app", () => {
		const read = (header: Record<string, unknown>) => parseClientMessage({ header, body: new Uint8Array() });
		// Alert settings: an unknown field is left out, and one absent or of another kind reads as off.
		expect(read({ type: "settings", alerts: { ...alerts, quietHours: [22, 7] }, searchPath: "/p", cacheFolder: "/c", launch: null }))
			.toEqual({ type: "settings", alerts, searchPath: "/p", cacheFolder: "/c", launch: null });
		expect(read({ type: "settings", alerts: { notify: "yes" }, searchPath: "", cacheFolder: "", launch: null }))
			.toEqual({ type: "settings", alerts: { notify: false, notifyStates: [], sounds: alerts.sounds }, searchPath: "", cacheFolder: "", launch: null });
		// A status or a sound this host does not know is left out, and the sound reads as none.
		expect(read({ type: "settings", alerts: { notify: true, notifyStates: ["done", "bored"], sounds: { ...alerts.sounds, done: { kind: "hologram" }, bored: { kind: "system" } } }, searchPath: "", cacheFolder: "", launch: null }))
			.toEqual({ type: "settings", alerts: { ...alerts, notifyStates: ["done"] }, searchPath: "", cacheFolder: "", launch: null });
		// A session record keeps what the host does not know, for the app that reads it back; an absent status reads as none.
		const { status: _status, children: _children, ...bare } = record();
		const start = read({ type: "start", id, argv: ["sh"], cwd: "/", env: {}, cols: 1, rows: 1, session: { ...bare, novel: { deep: 1 } }, statusFile: false });
		expect(start).toMatchObject({ type: "start", session: { ...record(), novel: { deep: 1 } } as TerminalSession });
		// A carry keeps what it does not know, and a field of another kind reads as none, so the record still goes through.
		const carry = { agent: "Claude", resumable: "claude", conversation: "c", conversationFolder: null, typed: null, startedAt: 3, novel: "x" };
		expect(read({ type: "meta", id, session: { ...record(), novel: 1 }, carry })).toEqual({ type: "meta", id, session: { ...record(), novel: 1 }, carry } as never);
		expect(read({ type: "meta", id, session: record(), carry: { ...carry, agent: 3, attempt: "yes", terminalBase: 4 } }))
			.toEqual({ type: "meta", id, session: record(), carry: { ...carry, agent: null } } as never);
		// One that cannot be read at all leaves the carry the host kept as it was.
		expect(read({ type: "meta", id, session: record(), carry: { startedAt: "now" } })).toEqual({ type: "meta", id, session: record() });
	});
});

describe("what the host says", () => {

	test("each message comes back as it went", () => {
		for (const message of hostMessages) expect(across(message, parseHostMessage)).toEqual(message);
	});

	test("a handoff keeps the workflow its record named, and loses one that is not a name Timber would accept (issue 1106)", () => {
		const frame = (header: Record<string, unknown>) => ({ header, body: new Uint8Array() });
		const handoff = { repository: "/r", worktree: "/r-w", agent: true };
		const hello = { type: "hello", version: PROTOCOL_VERSION, handoffFolder: null, statusFolder: null, sessions: [], show: null };
		expect(parseHostMessage(frame({ type: "handoff", handoff: { ...handoff, workflow: "review", setup: { workflow: "review" } } }))).toEqual({ type: "handoff", handoff: { ...handoff, workflow: "review", setup: { workflow: "review" } } });
		const handoffsOf = (read: HostMessage | null) => read?.type === "hello" ? read.handoffs : null;
		expect(handoffsOf(parseHostMessage(frame({ ...hello, handoffs: [{ ...handoff, workflow: "review" }] })))).toEqual([{ ...handoff, workflow: "review" }]);
		for (const workflow of ["--setup", "Review", 7, null]) {
			expect(parseHostMessage(frame({ type: "handoff", handoff: { ...handoff, workflow } }))).toEqual({ type: "handoff", handoff });
			expect(handoffsOf(parseHostMessage(frame({ ...hello, handoffs: [{ ...handoff, workflow }] })))).toEqual([handoff]);
		}
	});

	test("a handoff keeps the session it came from, and loses one that is not a session's id (issue 1475)", () => {
		const frame = (header: Record<string, unknown>) => ({ header, body: new Uint8Array() });
		const handoff = { repository: "/r", worktree: "/r-w", agent: true };
		expect(parseHostMessage(frame({ type: "handoff", handoff: { ...handoff, session: "session-1" } }))).toEqual({ type: "handoff", handoff: { ...handoff, session: "session-1" } });
		for (const session of ["", "../one", 7, null]) expect(parseHostMessage(frame({ type: "handoff", handoff: { ...handoff, session } }))).toEqual({ type: "handoff", handoff });
	});

	test("a hello of a version this app does not speak is read from its frozen part alone, as a count", () => {
		const frame = (header: Record<string, unknown>) => ({ header, body: new Uint8Array() });
		expect(parseHostMessage(frame({ type: "hello", version: PROTOCOL_VERSION + 1, sessions: [{ id }, { whatever: true }], novel: 1 }))).toEqual({ type: "foreign", version: PROTOCOL_VERSION + 1, count: 2 });
		expect(parseHostMessage(frame({ type: "hello", version: 0, sessions: [] }))).toEqual({ type: "foreign", version: 0, count: 0 });
		expect(parseHostMessage(frame({ type: "hello", version: PROTOCOL_VERSION, sessions: "many" }))).toBeNull();
		expect(parseHostMessage(frame({ type: "hello", version: PROTOCOL_VERSION, handoffFolder: null, statusFolder: null, sessions: [{ id }], handoffs: [], show: null }))).toBeNull();
	});

	test("a hello whose session has a field the app does not know, or a carry it cannot read, is still read, and a carry field added later is absent", () => {
		const frame = (header: Record<string, unknown>) => ({ header, body: new Uint8Array() });
		const hello = { type: "hello", version: PROTOCOL_VERSION, handoffFolder: null, statusFolder: null, handoffs: [], show: null };
		const read = parseHostMessage(frame({ ...hello, sessions: [{ ...kept, novel: 1, session: { ...record(), novel: 2 }, carry: { startedAt: "then" } }] }));
		expect(read?.type).toBe("hello");
		const session = (read as Extract<HostMessage, { type: "hello" }>).sessions[0]!;
		expect(session.carry).toBeNull();
		expect(session.session).toEqual({ ...record(), novel: 2 } as TerminalSession);
		const older = parseHostMessage(frame({ ...hello, sessions: [{ ...kept, carry: { agent: null, resumable: null, conversation: null, conversationFolder: null, typed: null, startedAt: 1 } }] }));
		const carry = (older as Extract<HostMessage, { type: "hello" }>).sessions[0]!.carry!;
		expect([carry.attempt, carry.workflow, carry.terminalBase]).toEqual([undefined, undefined, undefined]);
	});

	test("a seen mark that is not one of the states that can be seen is left out, and so is none (issue 1206)", () => {
		const read = (seen: unknown) => {
			const header = { type: "hello", version: PROTOCOL_VERSION, handoffFolder: null, statusFolder: null, sessions: [{ ...kept, seen }], handoffs: [], show: null };
			const hello = parseHostMessage({ header, body: new Uint8Array() });
			return (hello as Extract<HostMessage, { type: "hello" }>).sessions[0]!;
		};
		for (const seen of ["done", "error", "crashed"] as const) expect(read(seen).seen).toBe(seen);
		for (const seen of ["working", "needs-you", 3, null]) expect("seen" in read(seen)).toBe(false);
	});

	test("a message with a field of the wrong kind is null", () => {
		const bad = (header: Record<string, unknown>) => parseHostMessage({ header, body: new Uint8Array() });
		expect(bad({ type: "nope" })).toBeNull();
		expect(bad({ type: "started", id, pid: -1 })).toBeNull();
		expect(bad({ type: "exit", id, exitCode: "0", signal: null, leftovers: null })).toBeNull();
		expect(bad({ type: "exit", id, exitCode: 0, signal: null, leftovers: ["1"] })).toBeNull();
		expect(bad({ type: "hook", id, line: { agent: 1 } })).toBeNull();
		// A task line is read again as it came: one that is no task line is not passed on.
		expect(bad({ type: "task", id, line: { id: "a", state: "working" } })).toBeNull();
		expect(bad({ type: "task", id, line: "state=working" })).toBeNull();
		expect(bad({ type: "task", id, line: "agent=cursor:event=stop" })).toBeNull();
		expect(bad({ type: "task", id, line: `id=${"a".repeat(300)}:state=working` })).toBeNull();
		expect(bad({ type: "output", id: "a b" })).toBeNull();
		// A replay counts without its status: an older host sends none, and one that is no status is left out (issue 897).
		for (const status of [undefined, "working", { root: null, children: "none", native: true }, { root: null, children: [] }])
			expect(bad({ type: "replay", id, resync: true, status })).toEqual({ type: "replay", id, data: "", resync: true });
	});
});

/** A frame as a fixture holds it: the header, and the body as text. */
interface FixtureFrame {
	header: Record<string, unknown>;
	body: string;
}

interface Fixture {
	version: number;
	client: FixtureFrame[];
	host: FixtureFrame[];
}

const fixturePath = (version: number) => join(import.meta.dir, "fixtures", "host-protocol", `v${version}.json`);
const readFixture = (version: number): Fixture => JSON.parse(readFileSync(fixturePath(version), "utf8")) as Fixture;

/** A message as the bytes the current encoder writes, read back as a fixture frame. */
function fixtureFrameOf(message: ClientMessage | HostMessage): FixtureFrame {
	const [frame] = createFrameReader().push(encodeProtocolMessage(message));
	return { header: frame!.header, body: new TextDecoder().decode(frame!.body) };
}

const frameOf = ({ header, body }: FixtureFrame): Frame => ({ header, body: new TextEncoder().encode(body) });

/** Every type each side puts on the wire. `foreign` is the app's own reading of a hello, never sent. */
const clientTypes = { hello: true, attach: true, settings: true, start: true, meta: true, write: true, resize: true, close: true, dismiss: true, "stop-all": true, prove: true } satisfies Record<ClientMessage["type"], true>;
const hostTypes = { hello: true, replay: true, started: true, failed: true, output: true, exit: true, closed: true, hook: true, task: true, handoff: true, lost: true, proof: true } satisfies Record<Exclude<HostMessage["type"], "foreign">, true>;

/** Every key in a header, however deep. */
function keysOf(value: unknown, into: string[] = []): string[] {
	if (Array.isArray(value)) for (const item of value) keysOf(item, into);
	else if (typeof value === "object" && value !== null) for (const [key, inner] of Object.entries(value)) {
		into.push(key);
		keysOf(inner, into);
	}
	return into;
}

/** Every value of a key, however deep. */
function valuesOf(value: unknown, name: string, into: unknown[] = []): unknown[] {
	if (Array.isArray(value)) for (const item of value) valuesOf(item, name, into);
	else if (typeof value === "object" && value !== null) for (const [key, inner] of Object.entries(value)) {
		if (key === name) into.push(inner);
		valuesOf(inner, name, into);
	}
	return into;
}

describe("versions", () => {
	test("a fixture is kept for every version from the oldest host this app attaches to up to its own", () => {
		expect(MIN_HOST_VERSION).toBeLessThanOrEqual(PROTOCOL_VERSION);
		for (let version = MIN_HOST_VERSION; version <= PROTOCOL_VERSION; version += 1) {
			expect(existsSync(fixturePath(version))).toBe(true);
			expect(readFixture(version).version).toBe(version);
		}
	});

	test("the current encoders write the newest fixture exactly, so a frame cannot change without a new version", () => {
		const newest = readFixture(PROTOCOL_VERSION);
		expect(clientMessages.map(fixtureFrameOf)).toEqual(newest.client);
		expect(hostMessages.map(fixtureFrameOf)).toEqual(newest.host);
		expect(new Set(newest.client.map(frame => frame.header.type))).toEqual(new Set(Object.keys(clientTypes)));
		expect(new Set(newest.host.map(frame => frame.header.type))).toEqual(new Set(Object.keys(hostTypes)));
	});

	test("every frame of every kept version is read by this app and this host, and a host hello as a hello, not foreign", () => {
		for (let version = MIN_HOST_VERSION; version <= PROTOCOL_VERSION; version += 1) {
			const fixture = readFixture(version);
			for (const frame of fixture.client) expect(parseClientMessage(frameOf(frame))).not.toBeNull();
			for (const frame of fixture.host) {
				const message = parseHostMessage(frameOf(frame));
				expect(message).not.toBeNull();
				expect(message!.type).toBe(frame.header.type as HostMessage["type"]);
			}
		}
	});

	test("frames carry nothing tied to one platform: a signal is text, leftovers a list or null, and paths are opaque text", () => {
		const fixture = readFixture(PROTOCOL_VERSION);
		const headers = [...fixture.client, ...fixture.host].map(frame => frame.header);
		const platformOnly = /^(uid|gid|pgid|pgrp|sid|fd|fds|tty|pts|cgroup|scope|unit|dbus|xdg|inode|dev|errno|ppid)$/i;
		expect(keysOf(headers).filter(key => platformOnly.test(key))).toEqual([]);
		for (const signal of valuesOf(headers, "signal")) expect(signal === null || typeof signal === "string").toBe(true);
		for (const leftovers of valuesOf(headers, "leftovers")) expect(leftovers === null || (Array.isArray(leftovers) && leftovers.every(Number.isInteger))).toBe(true);
		for (const name of ["path", "cwd", "shell", "executable", "handoffFolder", "statusFolder", "cacheFolder", "conversationFolder", "repository", "worktree"]) {
			for (const path of valuesOf(headers, name)) expect(path === null || typeof path === "string").toBe(true);
		}
	});

	test("a carry says whether the person named the session since version 5, says nothing before, and drops what is not a boolean (issue 1151)", () => {
		const carries = (version: number) => readFixture(version).client.map(frame => parseClientMessage(frameOf(frame))).flatMap(message => message?.type === "meta" && message.carry ? [message.carry] : []);
		for (let version = MIN_HOST_VERSION; version < 5; version += 1) expect(carries(version).filter(carry => carry.renamed !== undefined)).toEqual([]);
		const meta = (renamed: unknown) => parseClientMessage({ header: { type: "meta", id, session: record(), carry: { startedAt: 1, renamed } }, body: new Uint8Array() });
		const read = (renamed: unknown) => {
			const message = meta(renamed);
			return message?.type === "meta" ? message.carry?.renamed : null;
		};
		expect([true, false, "yes", 1].map(read)).toEqual([true, false, undefined, undefined]);
	});

	test("a host hello newer than the app speaks, or older than the oldest it attaches to, reads as foreign", () => {
		const hello = { type: "hello", handoffFolder: null, statusFolder: null, sessions: [{ id }], handoffs: [], show: null };
		const read = (version: number, speaks?: number) => parseHostMessage({ header: { ...hello, version }, body: new Uint8Array() }, speaks);
		expect(read(PROTOCOL_VERSION + 1)).toEqual({ type: "foreign", version: PROTOCOL_VERSION + 1, count: 1 });
		expect(read(MIN_HOST_VERSION - 1)).toEqual({ type: "foreign", version: MIN_HOST_VERSION - 1, count: 1 });
		// A newer app reads an older host's hello, as long as that host is not too old.
		const current = { ...hostMessages[1]!, version: PROTOCOL_VERSION } as Extract<HostMessage, { type: "hello" }>;
		expect(parseHostMessage(frameOf(fixtureFrameOf(current)), PROTOCOL_VERSION + 1)).toEqual(current);
		expect(read(PROTOCOL_VERSION + 2, PROTOCOL_VERSION + 1)?.type).toBe("foreign");
	});

	test("a host message of a type the app does not know is ignored, not an error", () => {
		expect(parseHostMessage({ header: { type: "from-the-future", id }, body: new Uint8Array() })).toBeNull();
	});

	test("the app sends a host only what its version reads, and the frozen messages to any host", () => {
		for (const type of Object.keys(clientTypes) as Array<ClientMessage["type"]>) {
			expect(isClientMessageType(type)).toBe(true);
			expect(canSend(type, PROTOCOL_VERSION)).toBe(true);
			// prove came with version 7, and goes before any version is known, written outside canSend (issue 1589).
			expect(canSend(type, MIN_HOST_VERSION)).toBe(type !== "prove");
		}
		expect(canSend("prove", 6)).toBe(false);
		expect(canSend("prove", 7)).toBe(true);
		expect(isClientMessageType("from-the-future")).toBe(false);
		expect(isClientMessageType(3)).toBe(false);
		// Before a host says its version, and to one too old to attach, only hello and stop-all go.
		for (const version of [null, 0, MIN_HOST_VERSION - 1]) {
			expect(canSend("hello", version)).toBe(true);
			expect(canSend("stop-all", version)).toBe(true);
			expect(canSend("write", version)).toBe(false);
			expect(canSend("start", version)).toBe(false);
		}
	});
});
