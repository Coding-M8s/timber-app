import { FINISH_CLIP_WAIT_MS } from "../src/shared/phone/clips";
import { TRANSCRIBE_LIMIT_MILLISECONDS } from "../src/shared/speech-service";
import { UPLOAD_PART_BYTES } from "../src/shared/phone/uploads";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { afterEach, describe, expect, test } from "bun:test";
import { commandStyle, setCommandStyle } from "../src/shared/command-style";
import type { ServerWebSocket } from "bun";
import nacl from "tweetnacl";
import { type Connection, NOT_CONNECTED, type SocketEngine, createSocketEngine, writeUnknown } from "../src/phone/socket-engine";
import type { FileChangesResult } from "../src/shared/file-changes";
import { PAGE_READS_AT_ONCE, PHONE_CLOSE, READS_BUSY, parseRequest } from "../src/shared/phone/protocol";
import {
	type Channel, type HelloInner, createChannel, makeRefusal, makeWelcome, openHello, readHelloFrame,
} from "../src/shared/phone/secure-channel";
import { ManualClock } from "./support/manual-clock";
import { PHONE_EVENT_SAMPLES, PHONE_SAMPLES } from "./support/phone-samples";

/*
 * The page's Engine over the WebSocket, against a small server in this file that plays the desktop with the shared
 * secure-channel functions. Bun's WebSocket stands in for the phone browser's. The real bridge is tested against the
 * page's Engine in tests/phone-bridge.test.ts.
 *
 * Every engine here runs on a hand-moved clock (tests/support/manual-clock.ts), so no real limit can pass while a
 * test waits on a real socket and real crypto, however loaded the machine is. Time moves only when a test says so.
 * The stand-in desktop holds an answer until it is told to let it go, so a call is known to be waiting.
 */

type Outcome = "pair" | "pair-windows" | "refused" | "refused-revoked" | "stale" | "bare-4401" | "silent";

interface Fake {
	origin: string;
	/** What the desktop saw in the hello it opened. */
	hellos: HelloInner[];
	sockets: ServerWebSocket<State>[];
	/** How many frames the desktop has taken in, of any socket. */
	frames: number;
	/** While true, an answer to a request is kept until `release`. */
	holding: boolean;
	held: (() => void)[];
	/** The errors the next requests are answered with, in turn, in place of their answer. */
	errors: string[];
	/** Send the answers kept so far. */
	release(): void;
	stop(): void;
}

interface State {
	channel: Channel | null;
}

const servers: Fake[] = [];
afterEach(() => {
	for (const server of servers.splice(0)) server.stop();
	setCommandStyle("posix");
});

const desktop = nacl.box.keyPair();
const phone = nacl.box.keyPair();
const repositories = [{ path: "/work/sample", name: "sample", worktrees: [] }];
const sessions = [{ id: "s1", name: "Terminal 1" }];
const listed: FileChangesResult = { outcome: "read", files: [], more: false, compared: "uncommitted", base: { usable: false, reason: "none" }, hasCommit: true, operation: null, detached: false };
/** What the fake desktop answers the methods whose answer a test looks at; any other is answered with a record naming it. */
const answers: Record<string, unknown> = {
	listRepositories: repositories, listTerminals: sessions, readFileChanges: listed,
	readPermissions: { conflicts: false, edit: true, repositories: false, issues: false, removal: true, landings: true },
	startFileSave: { id: "f1" }, fileSavePart: null, finishFileSave: { outcome: "saved", path: "a.ts" },
	startClip: { id: "c1" }, clipPart: null, finishClip: { outcome: "words", text: "run the tests" }, dropClip: null,
};
const methodsAsked: string[] = [];
/** The params of each request the fake desktop was asked. */
const asked: unknown[] = [];

/** How the fake desktop writes the commands it shows. */
const writes = (outcome: Outcome) => outcome === "pair-windows" ? "powershell" : "posix";

/** The fake desktop's answer to a hello: open it, record it, and answer as `outcome` says, signing with `signWith`. */
function answerHello(socket: ServerWebSocket<State>, text: string, outcome: Outcome, signWith: nacl.BoxKeyPair, hellos: HelloInner[]): void {
	if (outcome === "silent") return;
	const frame = readHelloFrame(text);
	const inner = frame === null ? null : openHello(frame, desktop.secretKey);
	if (frame === null || inner === null) {
		socket.close(PHONE_CLOSE.stale);
		return;
	}
	hellos.push(inner);
	if (outcome === "bare-4401") {
		socket.close(PHONE_CLOSE.refused);
		return;
	}
	if (outcome === "refused" || outcome === "refused-revoked") {
		socket.send(makeRefusal({ phoneKey: frame.phoneKey, desktopSecret: signWith.secretKey, echo: inner.session, revoked: outcome === "refused-revoked" }));
		socket.close(PHONE_CLOSE.refused);
		return;
	}
	const welcome = makeWelcome({ phoneKey: frame.phoneKey, desktopSecret: signWith.secretKey, echo: inner.session, build: "b1", stale: outcome === "stale", commands: writes(outcome) });
	socket.send(welcome.frame);
	if (outcome === "stale") {
		socket.close(PHONE_CLOSE.stale);
		return;
	}
	socket.data.channel = createChannel(welcome.session, inner.session, "desktop");
}

/** Whether a session payload is the phone's ready message. */
function isReady(payload: unknown): boolean {
	return typeof payload === "object" && payload !== null && "t" in payload && payload.t === "ready";
}

/** The fake desktop's answer to a frame of the session: ready, or a request its handlers answer, at once or when `fake` lets it go. */
function answerSession(socket: ServerWebSocket<State>, text: string, channel: Channel, fake: Fake): void {
	const payload = channel.open(text);
	if (payload === null) {
		socket.close(PHONE_CLOSE.badMessage);
		return;
	}
	if (isReady(payload)) {
		socket.send(channel.seal({ t: "ready" }));
		return;
	}
	const request = parseRequest(JSON.stringify(payload));
	if (request === null) {
		socket.close(PHONE_CLOSE.badMessage);
		return;
	}
	asked.push(request.params);
	methodsAsked.push(request.method);
	const error = fake.errors.shift();
	const sealed = channel.seal(error === undefined ? answerTo(request) : { id: request.id, error });
	const send = () => void socket.send(sealed);
	if (fake.holding) fake.held.push(send);
	else send();
}

/** What the stand-in desktop answers a method: its answer above, or else a record that names the method. */
const answerOf = (method: string): unknown => Object.hasOwn(answers, method) ? answers[method] : { answered: method };

/** What the stand-in desktop answers a request: loadRepository echoes its path, the others their answer. */
function answerTo(request: { id: number; method: string; params: unknown }): unknown {
	if (request.method === "loadRepository") return { id: request.id, result: { asked: request.params } };
	return { id: request.id, result: answerOf(request.method) };
}

/** A desktop that opens the hello with its secret key and answers as `outcome` says, signing with `signWith`; with `holding`, it keeps each answer to a request until `release`. */
function fakeDesktop(outcome: Outcome, signWith: nacl.BoxKeyPair = desktop, holding = false): Fake {
	const hellos: HelloInner[] = [];
	const sockets: ServerWebSocket<State>[] = [];
	const fake: Fake = {
		origin: "", hellos, sockets, frames: 0, holding, held: [], errors: [],
		release: () => { for (const send of fake.held.splice(0)) send(); },
		stop: () => undefined,
	};
	const bun = Bun.serve<State>({
		hostname: "127.0.0.1",
		port: 0,
		fetch: (request, server) => server.upgrade(request, { data: { channel: null } }) ? undefined : new Response("no", { status: 400 }),
		websocket: {
			open(socket) {
				sockets.push(socket);
			},
			message(socket, raw) {
				const text = String(raw);
				const state = socket.data;
				fake.frames += 1;
				if (state.channel === null) answerHello(socket, text, outcome, signWith, hellos);
				else answerSession(socket, text, state.channel, fake);
			},
		},
	});
	fake.origin = `http://127.0.0.1:${bun.port}`;
	fake.stop = () => bun.stop(true);
	servers.push(fake);
	return fake;
}

const clocks = new WeakMap<SocketEngine, ManualClock>();
/** An engine on a clock of its own that stands still until a test moves it. */
function engineFor(origin: string, extra: Partial<Parameters<typeof createSocketEngine>[0]> = {}): SocketEngine {
	const clock = new ManualClock();
	const engine = createSocketEngine({ origin, desktopKey: desktop.publicKey, phoneKeys: phone, deviceId: "dev1", token: "tok1", name: "iPhone", build: "b1", timeoutMs: 500, clock, ...extra });
	clocks.set(engine, extra.clock instanceof ManualClock ? extra.clock : clock);
	return engine;
}
const clockOf = (engine: SocketEngine): ManualClock => clocks.get(engine)!;

/** Wait until the condition holds. It has no limit of its own: a condition that never comes is ended by the test's own timeout. */
async function until(check: () => boolean): Promise<void> {
	while (!check()) await Bun.sleep(1);
}

/** Let what is ready to run, promise callbacks and socket events, run. */
const flush = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

/** A promise and, apart from it, whether it has settled yet. */
function watch<T>(promise: Promise<T>) {
	const seen = { state: "pending" as "pending" | "resolved" | "rejected" };
	void promise.then(() => { seen.state = "resolved"; }, () => { seen.state = "rejected"; });
	return { seen, promise };
}

/**
 * A call the desktop answers only at the last moment: it is given exactly `limitMs`, it is still waiting one
 * millisecond before that, and it gets its answer. The desktop must hold its answers.
 */
async function answeredAtLastMoment<T>(engine: SocketEngine, fake: Fake, limitMs: number, start: () => Promise<T>): Promise<T> {
	const clock = clockOf(engine);
	const call = watch(start());
	expect(clock.waits()).toEqual([limitMs]);
	await until(() => fake.held.length === 1);
	clock.advance(limitMs - 1);
	await flush();
	expect(call.seen.state).toBe("pending");
	fake.release();
	return call.promise;
}

/**
 * A call the desktop does not answer in time: it is given exactly `limitMs`, it is still waiting one millisecond
 * before that, and it fails at it with `message`. The desktop's late answer is then let go and finds nobody waiting.
 */
async function failsAtLimit(engine: SocketEngine, fake: Fake, limitMs: number, message: string, start: () => Promise<unknown>): Promise<void> {
	const clock = clockOf(engine);
	const call = watch(start());
	expect(clock.waits()).toEqual([limitMs]);
	await until(() => fake.held.length === 1);
	clock.advance(limitMs - 1);
	await flush();
	expect(call.seen.state).toBe("pending");
	clock.advance(1);
	await expect(call.promise).rejects.toThrow(message);
	fake.release();
}

describe("the page's Engine over the secure socket", () => {
	test("pairs, says who it is inside the hello, and answers what the desktop's handlers answer", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		const seen: Connection["state"][] = [];
		engine.onChange(connection => seen.push(connection.state));
		expect(await engine.connect()).toEqual({ state: "connected" });
		expect(await engine.listRepositories()).toEqual(repositories as never);
		expect(await engine.listTerminals()).toEqual(sessions as never);
		expect(seen).toEqual(["connecting", "connected"]);
		expect(fake.hellos).toHaveLength(1);
		expect(fake.hellos[0]).toMatchObject({ token: "tok1", name: "iPhone", build: "b1" });
		engine.close();
	});

	test("commands are written as the connected desktop writes them, and as the next one does (issue 1372)", async () => {
		const windows = engineFor(fakeDesktop("pair-windows").origin);
		expect(await windows.connect()).toEqual({ state: "connected" });
		expect(commandStyle()).toBe("powershell");
		windows.close();
		const linux = engineFor(fakeDesktop("pair").origin);
		expect(await linux.connect()).toEqual({ state: "connected" });
		expect(commandStyle()).toBe("posix");
		linux.close();
	});

	test("what phones may do is read as the event is: an answer without every permission allows nothing (issues 817 and 823)", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		expect(await engine.readPermissions()).toEqual({ conflicts: false, edit: true, repositories: false, issues: false, removal: true, landings: true });
		const sent = answers.readPermissions;
		try {
			for (const answer of [{ conflicts: true, edit: true, repositories: true }, { conflicts: true, edit: "yes", repositories: false, issues: false, removal: false, landings: false }, null]) {
				answers.readPermissions = answer;
				expect(await engine.readPermissions()).toEqual({ conflicts: false, edit: false, repositories: false, issues: false, removal: false, landings: false });
			}
		} finally {
			answers.readPermissions = sent;
		}
		engine.close();
	});

	test("a create and a comment send their attempt beside their arguments, and a move sends none (issue 1166)", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		const update = { tracker: "jira", comment: "Hi" } as const;
		await engine.createIssue("/r", { tracker: "jira", title: "A", body: "" }, "attempt-1");
		await engine.updateIssue("/r", "ENG-1", update, "attempt-2");
		await engine.updateIssue("/r", "ENG-1", { tracker: "jira", assignee: "none" });
		expect(asked.slice(-3)).toEqual([
			{ repository: "/r", request: { tracker: "jira", title: "A", body: "" }, attempt: "attempt-1" },
			{ repository: "/r", key: "ENG-1", update, attempt: "attempt-2" },
			{ repository: "/r", key: "ENG-1", update: { tracker: "jira", assignee: "none" } },
		]);
		engine.close();
	});

	test("a write sent and not answered, by time or a lost connection, says it may still have run; one never sent says not connected", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { writeTimeoutMs: 100 });
		expect(await engine.connect()).toEqual({ state: "connected" });
		const commit = { repository: "/r", worktree: "/w", message: "Fix", shown: ["commit", "-F", "-"] };
		await failsAtLimit(engine, fake, 100, writeUnknown("Timber did not answer in time."), () => engine.commitStaged(commit));
		const lost = engine.commitStaged(commit);
		engine.close();
		await expect(lost).rejects.toThrow(writeUnknown(NOT_CONNECTED));
		await expect(engine.commitStaged(commit)).rejects.toThrow(new Error(NOT_CONNECTED));
	});

	test("a page of another build hears the desktop's build", async () => {
		const fake = fakeDesktop("stale");
		expect(await engineFor(fake.origin).connect()).toEqual({ state: "stale", build: "b1" });
	});

	test("an authenticated refusal of a used or old code is refused, not revoked", async () => {
		const fake = fakeDesktop("refused");
		const engine = engineFor(fake.origin);
		expect(await engine.connect()).toEqual({ state: "refused", revoked: false });
		expect(engine.connection()).toEqual({ state: "refused", revoked: false });
	});

	test("an authenticated refusal of a removed phone says revoked", async () => {
		const fake = fakeDesktop("refused-revoked");
		expect(await engineFor(fake.origin).connect()).toEqual({ state: "refused", revoked: true });
	});

	test("a bare 4401 close never counts as refused", async () => {
		const fake = fakeDesktop("bare-4401");
		const engine = engineFor(fake.origin);
		expect(await engine.connect()).toEqual({ state: "unreachable", cause: "closed", code: PHONE_CLOSE.refused });
	});

	test("an answer signed by another key than the pinned one is not connected", async () => {
		const fake = fakeDesktop("pair", nacl.box.keyPair());
		const engine = engineFor(fake.origin);
		expect(await engine.connect()).toEqual({ state: "unreachable", cause: "unreadable" });
		await expect(engine.listRepositories()).rejects.toThrow("Not connected to Timber.");
	});

	test("a refusal signed by another key is not a refusal", async () => {
		const fake = fakeDesktop("refused", nacl.box.keyPair());
		expect(await engineFor(fake.origin).connect()).toEqual({ state: "unreachable", cause: "unreadable" });
	});

	test("an old page's close with no answer is stale", async () => {
		const old = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			fetch: (request, server) => server.upgrade(request) ? undefined : new Response("no", { status: 400 }),
			websocket: { message(socket) { socket.close(PHONE_CLOSE.stale); } },
		});
		try {
			expect(await engineFor(`http://127.0.0.1:${old.port}`).connect()).toEqual({ state: "stale", build: "" });
		} finally {
			old.stop(true);
		}
	});

	test("an encrypted revoked frame mid-session is revoked, and fails what was asked", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		const seen: Connection["state"][] = [];
		engine.onChange(connection => seen.push(connection.state));
		const socket = fake.sockets[0]!;
		socket.send(socket.data.channel!.seal({ t: "revoked" }));
		socket.close(PHONE_CLOSE.revoked);
		await until(() => engine.connection().state === "revoked");
		// The close that follows the frame must change nothing; this wait can only make that check weaker, never fail correct code.
		await Bun.sleep(30);
		expect(engine.connection()).toEqual({ state: "revoked" });
		expect(seen).toEqual(["revoked"]);
		await expect(engine.listRepositories()).rejects.toThrow("Not connected to Timber.");
	});

	test("a close with no revoked frame is lost, not revoked", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		fake.sockets[0]!.close(PHONE_CLOSE.revoked);
		await until(() => engine.connection().state !== "connected");
		expect(engine.connection()).toEqual({ state: "lost", replaced: false, cause: "closed", code: PHONE_CLOSE.revoked });
	});

	test("a phone let go for another one knows why", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		fake.sockets[0]!.close(PHONE_CLOSE.replaced);
		await until(() => engine.connection().state !== "connected");
		expect(engine.connection()).toEqual({ state: "lost", replaced: true, cause: "closed", code: PHONE_CLOSE.replaced });
	});

	test("a frame that does not open closes the socket and loses the connection", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		fake.sockets[0]!.send(JSON.stringify({ n: 1, b: "AAAA" }));
		await until(() => engine.connection().state !== "connected");
		expect(engine.connection()).toEqual({ state: "lost", replaced: false, cause: "unreadable" });
		await expect(engine.listTerminals()).rejects.toThrow("Not connected to Timber.");
	});

	test("a lost desktop fails what was asked, and the engine connects again", async () => {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		const asked = engine.listTerminals();
		fake.sockets[0]!.terminate();
		await expect(asked).rejects.toThrow();
		await until(() => engine.connection().state !== "connected");
		expect(engine.connection()).toEqual({ state: "lost", replaced: false, cause: "closed", code: 1006 });
		expect(await engine.connect()).toEqual({ state: "connected" });
		expect(await engine.listTerminals()).toEqual(sessions as never);
		engine.close();
	});

	test("a desktop that is not there is unreachable", async () => {
		const fake = fakeDesktop("pair");
		fake.stop();
		const engine = engineFor(fake.origin);
		const heard: Connection["state"][] = [];
		engine.onChange(change => void heard.push(change.state));
		expect(await engine.connect()).toEqual({ state: "unreachable", cause: "unopened" });
		// The engine itself says so, which the page's own tries again read (issue 867): it never stays "connecting".
		expect(engine.connection()).toEqual({ state: "unreachable", cause: "unopened" });
		expect(heard).toEqual(["connecting", "unreachable"]);
	});

	test("a desktop that never answers hello is unreachable and the socket is closed", async () => {
		const fake = fakeDesktop("silent");
		const engine = engineFor(fake.origin, { timeoutMs: 100 });
		const connecting = watch(engine.connect());
		// The hello reached the desktop, so the engine is waiting for its answer, with the limit it was given.
		await until(() => fake.frames === 1);
		expect(clockOf(engine).waits()).toEqual([100]);
		clockOf(engine).advance(99);
		await flush();
		expect(connecting.seen.state).toBe("pending");
		expect(engine.connection()).toEqual({ state: "connecting" });
		clockOf(engine).advance(1);
		expect(await connecting.promise).toEqual({ state: "unreachable", cause: "unanswered" });
		await until(() => fake.sockets[0]!.readyState === 3);
		expect(fake.sockets[0]!.readyState).toBe(3);
	});

	test("a close with 4429 is busy", async () => {
		const busy = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			fetch: (request, server) => server.upgrade(request) ? undefined : new Response("no", { status: 400 }),
			websocket: { message(socket) { socket.close(PHONE_CLOSE.busy); } },
		});
		try {
			expect(await engineFor(`http://127.0.0.1:${busy.port}`).connect()).toEqual({ state: "busy" });
		} finally {
			busy.stop(true);
		}
	});
});

describe("live events (issue 452)", () => {
	/** A connected engine and the desktop's sealed channel to it. */
	async function connected() {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		const socket = fake.sockets[0]!;
		const tell = (payload: unknown) => socket.send(socket.data.channel!.seal(payload));
		return { engine, tell };
	}

	test("each event is heard through its own listener as read, a malformed one is dropped, and a listener stopped hears nothing more (issue 1083)", async () => {
		const { engine, tell } = await connected();
		const listeners = engine as unknown as Record<string, (listener: (...given: unknown[]) => void) => () => void>;
		for (const [event, { reads, heard, bad }] of Object.entries(PHONE_EVENT_SAMPLES)) {
			const got: unknown[][] = [];
			const stop = listeners[`on${event[0]!.toUpperCase()}${event.slice(1)}`]!((...given) => got.push(given));
			tell({ event, data: reads[0]![0] });
			for (const data of bad) tell({ event, data });
			// An answer comes after every frame sent before it, so once it is here, each event above was heard or dropped.
			await engine.listTerminals();
			expect({ event, got }).toEqual({ event, got: [heard] });
			stop();
			tell({ event, data: reads[0]![0] });
			await engine.listTerminals();
			expect({ event, got }).toEqual({ event, got: [heard] });
		}
		engine.close();
	});

	test("unknown events are dropped, and answers still arrive", async () => {
		const { engine, tell } = await connected();
		const heard: unknown[] = [];
		engine.onRepositoryChanged(path => heard.push(path));
		for (const event of ["somethingElse", "toString", "__proto__"]) tell({ event, data: { path: "/work/sample" } });
		expect(await engine.listTerminals()).toEqual(sessions as never);
		expect(heard).toEqual([]);
		engine.close();
	});
});

describe("terminals (issue 450)", () => {
	async function connected() {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin);
		await engine.connect();
		const socket = fake.sockets[0]!;
		const tell = (payload: unknown) => socket.send(socket.data.channel!.seal(payload));
		return { engine, tell, fake };
	}

	test("seeing a session tells the page, and never rejects when the desktop cannot be reached (issue 827)", async () => {
		const seen: string[] = [];
		const engine = engineFor(fakeDesktop("pair").origin, { onSeen: id => seen.push(id) });
		await engine.connect();
		engine.close();
		expect(() => engine.seeTerminal("s1")).not.toThrow();
		expect(seen).toEqual(["s1"]);
		// A failure it did not swallow would be an unhandled rejection by now.
		await flush();
	});

	test("a part is a plain call: not connected says so at once, and a lost one says it was never answered, not that it may have run", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { timeoutMs: 100, writeTimeoutMs: 2000 });
		await expect(engine.uploadPart({ id: "u1", offset: 0, data: "AA==" })).rejects.toThrow(new Error(NOT_CONNECTED));
		await engine.connect();
		await failsAtLimit(engine, fake, 100, "Timber did not answer in time.", () => engine.uploadPart({ id: "u1", offset: 0, data: "AA==" }));
		const lost = engine.startUpload({ name: "a", size: 1 });
		engine.close();
		await expect(lost).rejects.toThrow(new Error(NOT_CONNECTED));
	});

	test("sending files is a write with a short wait: with no answer it says it may have gone, and it is never sent again by itself", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { timeoutMs: 100, writeTimeoutMs: 5000 });
		await engine.connect();
		methodsAsked.length = 0;
		// A write with a short wait: 30 seconds, whatever writeTimeoutMs is.
		await failsAtLimit(engine, fake, 30_000, writeUnknown("Timber did not answer in time."), () => engine.sendUploads({ session: "s1", text: "", ids: ["u1"] }));
		// Time passes on, and nothing sends it again.
		clockOf(engine).advance(4000);
		await flush();
		expect(methodsAsked).toEqual(["sendUploads"]);
		const lost = engine.sendUploads({ session: "s1", text: "", ids: ["u1"] });
		engine.close();
		await expect(lost).rejects.toThrow(writeUnknown(NOT_CONNECTED));
		await expect(engine.sendUploads({ session: "s1", text: "", ids: ["u1"] })).rejects.toThrow(new Error(NOT_CONNECTED));
	});

	test("a saved file goes over in parts of at most UPLOAD_PART_BYTES, with the size in bytes and the base, and an empty one in none (issue 823)", async () => {
		const { engine } = await connected();
		asked.length = 0;
		methodsAsked.length = 0;
		const place = { repository: "/r", worktree: "/w", path: "a.ts", base: "digest" };
		const text = "é".repeat(UPLOAD_PART_BYTES);
		expect(await engine.saveWorktreeFile({ ...place, text })).toEqual({ outcome: "saved", path: "a.ts" });
		expect(methodsAsked).toEqual(["startFileSave", "fileSavePart", "fileSavePart", "finishFileSave"]);
		expect(asked[0]).toEqual({ ...place, size: UPLOAD_PART_BYTES * 2 });
		const parts = asked.slice(1, 3) as { id: string; offset: number; data: string }[];
		expect(parts.map(({ id, offset }) => [id, offset])).toEqual([["f1", 0], ["f1", UPLOAD_PART_BYTES]]);
		expect(Buffer.concat(parts.map(({ data }) => Buffer.from(data, "base64"))).toString()).toBe(text);
		methodsAsked.length = 0;
		await engine.saveWorktreeFile({ ...place, text: "" });
		expect(methodsAsked).toEqual(["startFileSave", "finishFileSave"]);
		engine.close();
	});

	test("a clip goes over in parts of at most UPLOAD_PART_BYTES and answers the words; one given up is dropped on the desktop (issue 829)", async () => {
		const { engine } = await connected();
		asked.length = 0;
		methodsAsked.length = 0;
		const clip = Uint8Array.from({ length: UPLOAD_PART_BYTES + 2 }, (_, index) => index % 251);
		expect(await engine.dictateClip(clip, new AbortController().signal)).toEqual({ outcome: "words", text: "run the tests" });
		expect(methodsAsked).toEqual(["startClip", "clipPart", "clipPart", "finishClip"]);
		expect(asked[0]).toEqual({ size: clip.length });
		const parts = asked.slice(1, 3) as { id: string; offset: number; data: string }[];
		expect(parts.map(({ id, offset }) => [id, offset])).toEqual([["c1", 0], ["c1", UPLOAD_PART_BYTES]]);
		expect(new Uint8Array(Buffer.concat(parts.map(({ data }) => Buffer.from(data, "base64"))))).toEqual(clip);

		methodsAsked.length = 0;
		expect(await engine.dictateClip(clip, AbortSignal.abort())).toEqual({ outcome: "cancelled" });
		await until(() => methodsAsked.length === 2);
		expect(methodsAsked).toEqual(["startClip", "dropClip"]);
		engine.close();
	});

	test("typing while not connected goes nowhere and is never sent later", async () => {
		const { engine, fake } = await connected();
		engine.close();
		methodsAsked.length = 0;
		// Told, so that the page can say so (issue 949), until it stops listening.
		const lost: string[] = [];
		const stop = engine.onTypingLost(id => void lost.push(id));
		engine.writeTerminal("s1", "y\r");
		await flush();
		stop();
		engine.writeTerminal("s2", "n");
		await flush();
		expect(lost).toEqual(["s1"]);
		await engine.connect();
		expect(await engine.listTerminals()).toEqual(sessions as never);
		expect(methodsAsked).toEqual(["listTerminals"]);
		expect(fake.sockets.length).toBe(2);
		engine.close();
	});

	test("answering whether it shows a session, and unsubscribing swallow a failure", async () => {
		const { engine } = await connected();
		engine.close();
		expect(() => engine.answerShown(4, false)).not.toThrow();
		expect(() => engine.unsubscribeTerminal("s1")).not.toThrow();
		// A failure it did not swallow would be an unhandled rejection by now.
		await flush();
	});
});

describe("the events of issue 867 and the watchdog", () => {
	async function liveConnected(extra: Partial<Parameters<typeof createSocketEngine>[0]> = {}) {
		const fake = fakeDesktop("pair");
		const engine = engineFor(fake.origin, extra);
		await engine.connect();
		const socket = fake.sockets[0]!;
		const tell = (payload: unknown) => socket.send(socket.data.channel!.seal(payload));
		return { engine, tell, fake };
	}

	/** Tell the engine a frame, and wait until it has been heard: an event after it is passed on only once the frame before it was taken in. */
	async function heardAfter(engine: SocketEngine, tell: (payload: unknown) => void, payload: unknown): Promise<void> {
		let heard = false;
		const stop = engine.onRepositoryChanged(() => { heard = true; });
		tell(payload);
		tell({ event: "repositoryChanged", data: { path: "/p" } });
		await until(() => heard);
		stop();
	}

	test("after a beat, a silence longer than the limit makes the connection lost, not replaced, and closes the socket", async () => {
		const { engine, tell, fake } = await liveConnected({ silenceMs: 100, watchdogCheckMs: 20 });
		const clock = clockOf(engine);
		const seen: Connection[] = [];
		engine.onChange(connection => seen.push(connection));
		await heardAfter(engine, tell, { t: "beat" });
		// One check before the limit: still connected.
		clock.advance(99);
		expect(engine.connection()).toEqual({ state: "connected" });
		// The check at the limit.
		clock.advance(1);
		expect(engine.connection()).toEqual({ state: "lost", replaced: false, cause: "silent" });
		expect(seen).toEqual([{ state: "lost", replaced: false, cause: "silent" }]);
		await until(() => fake.sockets[0]!.readyState !== 1);
		expect(fake.sockets[0]!.readyState).not.toBe(1);
		engine.close();
	});

	test("a terminal's size says when the desktop has its width back, and only when it is so (issue 1161)", async () => {
		const { engine, tell } = await liveConnected();
		const heard: unknown[] = [];
		engine.onTerminalSize(size => void heard.push(size));
		const size = { id: "s1", cols: 100, rows: 30 };
		tell({ event: "terminalSize", data: { ...size, taken: true } });
		tell({ event: "terminalSize", data: { ...size, taken: "yes" } });
		tell({ event: "terminalSize", data: { ...size, cols: 0, taken: true } });
		await heardAfter(engine, tell, { event: "terminalSize", data: size });
		expect(heard).toEqual([{ ...size, taken: true }, size, size]);
		engine.close();
	});

	test("every frame counts as life, and beats keep the connection", async () => {
		const { engine, tell } = await liveConnected({ silenceMs: 100, watchdogCheckMs: 20 });
		const clock = clockOf(engine);
		for (let round = 0; round < 12; round++) {
			await heardAfter(engine, tell, { t: "beat" });
			clock.advance(60);
		}
		expect(engine.connection()).toEqual({ state: "connected" });
		engine.close();
	});

	test("with no beat ever heard, the watchdog starts once the silence limit passed since connecting", async () => {
		const { engine } = await liveConnected({ silenceMs: 100, watchdogCheckMs: 20 });
		const clock = clockOf(engine);
		clock.advance(99);
		expect(engine.connection()).toEqual({ state: "connected" });
		clock.advance(1);
		expect(engine.connection()).toEqual({ state: "lost", replaced: false, cause: "silent" });
		engine.close();
	});
});

/** Saving a file is three requests behind one call of the page's Engine, tested on their own. */
const SAVE = ["startFileSave", "fileSavePart", "finishFileSave"];
/** So is a clip for the desktop to turn into words, with one more to give it up. */
const CLIP = ["startClip", "clipPart", "finishClip", "dropClip"];

describe("how long each request waits, and what it says when no answer comes (issue 1035)", () => {
	/** The page's three waits, set apart from their defaults and from every wait of its own, so each tells which it got. */
	const options = { timeoutMs: 100, readTimeoutMs: 200, writeTimeoutMs: 300, silenceMs: Number.POSITIVE_INFINITY };
	const classWait = { answer: options.timeoutMs, read: options.readTimeoutMs, write: options.writeTimeoutMs };
	const late = "Timber did not answer in time.";
	type Says = "unknown" | "plain" | "quiet";
	/**
	 * Every request the page sent when the table came (issue 1035), pinned by hand: the class of wait it takes from the
	 * page's options, or the wait of its own in milliseconds, and whether a request that got no answer says it may
	 * still have run (`unknown`), says only that it was not answered (`plain`), or says nothing, since the page does
	 * not wait for it (`quiet`). A change of any of them is a change of this list. A method added later is checked
	 * against its own entry instead, so a new request needs no line here.
	 */
	const PINNED: Record<string, [keyof typeof classWait | number, Says]> = {
		listRepositories: ["answer", "plain"], listTerminals: ["answer", "plain"], listSidebarTags: ["answer", "plain"], listTags: ["answer", "plain"],
		loadRepository: ["answer", "plain"], readTerminal: ["answer", "plain"], readPullSetting: ["answer", "plain"], readShowIgnoredFiles: ["answer", "plain"],
		listStartableAgents: ["answer", "plain"], listSessionStarts: ["answer", "plain"], readSetupWait: ["answer", "plain"], listRepositoryGroups: ["answer", "plain"],
		listSleepingAgents: ["answer", "plain"], fetchStatuses: ["answer", "plain"], readBotOverview: ["answer", "plain"], listChops: ["answer", "plain"],
		readChopOptions: ["answer", "plain"], subscribeTerminal: ["answer", "plain"], readPermissions: ["answer", "plain"], readPush: ["answer", "plain"],
		watchWorktree: ["answer", "plain"], startUpload: ["answer", "plain"], uploadPart: ["answer", "plain"], dropUpload: ["answer", "plain"], newAppCode: ["answer", "plain"],
		writeTerminal: ["answer", "quiet"], unsubscribeTerminal: ["answer", "quiet"], seeTerminal: ["answer", "quiet"], answerShown: ["answer", "quiet"], reviewSeen: ["answer", "quiet"],
		readFileChanges: ["read", "plain"], readFileDiff: ["read", "plain"], readChangedFile: ["read", "plain"], readCommitHistory: ["read", "plain"],
		readCommitFiles: ["read", "plain"], readCommitFileDiff: ["read", "plain"], listWorktreeFolder: ["read", "plain"], listWorktreeFiles: ["read", "plain"],
		readWorktreeFile: ["read", "plain"], readImageFile: ["read", "plain"], searchWorktreeText: ["read", "plain"], readFileStamp: ["read", "plain"],
		listWorkflows: ["read", "plain"], readHeadSubject: ["read", "plain"], readIssueTrackers: ["read", "plain"], listIssues: ["read", "plain"],
		searchIssues: ["read", "plain"], readMoveSupport: ["read", "plain"], readIssueStatuses: ["read", "plain"], listBranches: ["read", "plain"],
		readPullRequests: ["read", "plain"], readPullRequestComments: ["read", "plain"], readIssue: ["read", "plain"], readIssueDetails: ["read", "plain"],
		listArenas: ["read", "plain"], inspectArena: ["read", "plain"], listHostFolders: ["read", "plain"],
		stageFiles: ["write", "unknown"], unstageFiles: ["write", "unknown"], commitStaged: ["write", "unknown"], resolveConflict: ["write", "unknown"],
		finishOperation: ["write", "unknown"], runSyncAction: ["write", "unknown"], newWorktree: ["write", "unknown"], updateIssue: ["write", "unknown"],
		openWorktree: ["write", "unknown"], openTerminal: ["write", "unknown"], rebaseWorktree: ["write", "unknown"], createPullRequest: ["write", "unknown"],
		applyDone: ["write", "unknown"], discardFiles: ["write", "unknown"], pickArena: ["write", "unknown"], fetchNow: ["write", "unknown"],
		addRepositoryFolder: ["write", "unknown"], removeRepository: ["write", "unknown"], setBotEnabled: ["write", "unknown"], runChop: ["write", "unknown"],
		setPush: ["write", "unknown"],
		setWorktreeTag: [15_000, "unknown"], setHeaderColor: [15_000, "unknown"], closeTerminal: [15_000, "unknown"], renameTerminal: [15_000, "unknown"], previewDone: [60_000, "unknown"],
		reorderRepositories: [30_000, "unknown"], reorderWorktrees: [30_000, "unknown"], placeRepository: [30_000, "unknown"], moveRepositoryGroup: [30_000, "unknown"],
		sendUploads: [30_000, "unknown"],
	};

	/** What a request of the table is expected to do: as pinned, or else as its own entry says, as a request the page waits on. */
	function expected(method: keyof typeof PHONE_METHODS): [number, Says] {
		const entry: { wait: keyof typeof classWait; waitMs?: number } = PHONE_METHODS[method];
		const [wait, says] = PINNED[method] ?? [entry.waitMs ?? entry.wait, entry.wait === "write" ? "unknown" : "plain"];
		return [typeof wait === "number" ? wait : classWait[wait], says];
	}

	test("every pinned request is still in the table", () => {
		expect(Object.keys(PINNED).filter(method => !Object.hasOwn(PHONE_METHODS, method))).toEqual([]);
	});

	test("each request of the table waits as pinned or as its entry says, and says so when no answer comes", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, options);
		const clock = clockOf(engine);
		expect(await engine.connect()).toEqual({ state: "connected" });
		for (const method of (Object.keys(PHONE_METHODS) as (keyof typeof PHONE_METHODS)[]).filter(each => each !== "hello" && !SAVE.includes(each) && !CLIP.includes(each))) {
			const [wait, says] = expected(method);
			methodsAsked.length = 0;
			const started = (engine as unknown as Record<string, (...args: unknown[]) => unknown>)[method]!("a", "b", "c");
			const call = says === "quiet" ? null : watch(started as Promise<unknown>);
			expect({ method, waits: clock.waits() }).toEqual({ method, waits: [wait] });
			await until(() => fake.held.length === 1);
			expect(methodsAsked).toEqual([method]);
			clock.advance(wait - 1);
			await flush();
			if (call !== null) expect({ method, state: call.seen.state }).toEqual({ method, state: "pending" });
			clock.advance(1);
			if (call !== null) {
				const error = await call.promise.then(() => null, (failed: unknown) => failed as Error);
				expect({ method, message: error?.message }).toEqual({ method, message: says === "unknown" ? writeUnknown(late) : late });
			}
			expect(clock.waits()).toEqual([]);
			fake.release();
		}
		engine.close();
	});

	test("an answer that comes a millisecond before the wait ends still counts", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, options);
		await engine.connect();
		expect(await answeredAtLastMoment(engine, fake, options.readTimeoutMs, () => engine.readFileChanges(PHONE_SAMPLES.readFileChanges as never))).toEqual(listed);
		engine.close();
	});

	test("a save's start and parts are plain calls of the short wait, and its finish a write of 60 seconds of its own", async () => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, options);
		const clock = clockOf(engine);
		await engine.connect();
		methodsAsked.length = 0;
		const save = watch(engine.saveWorktreeFile({ repository: "/r", worktree: "/w", path: "a.ts", stamp: null, text: "x" } as never));
		for (const part of ["startFileSave", "fileSavePart"]) {
			await until(() => fake.held.length === 1);
			expect({ part, waits: clock.waits() }).toEqual({ part, waits: [options.timeoutMs] });
			fake.release();
		}
		await until(() => fake.held.length === 1);
		expect(methodsAsked).toEqual(SAVE);
		expect(clock.waits()).toEqual([60_000]);
		clock.advance(60_000);
		await expect(save.promise).rejects.toThrow(new Error(writeUnknown(late)));
		fake.release();
		engine.close();
	});
});

describe("a clip that waits for its words (issue 829)", () => {
	async function waiting() {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin, { silenceMs: Number.POSITIVE_INFINITY });
		await engine.connect();
		methodsAsked.length = 0;
		const stop = new AbortController();
		const call = watch(engine.dictateClip(new Uint8Array(2), stop.signal));
		for (const _ of ["startClip", "clipPart"]) {
			await until(() => fake.held.length === 1);
			fake.release();
		}
		await until(() => fake.held.length === 1);
		expect(methodsAsked).toEqual(["startClip", "clipPart", "finishClip"]);
		return { fake, engine, stop, call };
	}

	test("waits past the desktop's own limit, then says plainly that no answer came, and drops the clip", async () => {
		const { fake, engine, call } = await waiting();
		expect(clockOf(engine).waits()).toEqual([FINISH_CLIP_WAIT_MS]);
		expect(FINISH_CLIP_WAIT_MS).toBeGreaterThan(TRANSCRIBE_LIMIT_MILLISECONDS);
		clockOf(engine).advance(FINISH_CLIP_WAIT_MS);
		await expect(call.promise).rejects.toThrow(new Error("Timber did not answer in time."));
		await until(() => methodsAsked.includes("dropClip"));
		fake.release();
		engine.close();
	});

	test("given up meanwhile, it is dropped on the desktop at once", async () => {
		const { fake, engine, stop, call } = await waiting();
		stop.abort();
		await until(() => methodsAsked.includes("dropClip"));
		fake.release();
		await expect(call.promise).resolves.toMatchObject({ outcome: "words" });
		engine.close();
	});
});

describe("what each request sends, and what it gives back (issue 1083)", () => {
	/** The calls of the page's Engine that take their request's fields one by one, though their entry names no `args`. */
	const SPREAD: Partial<Record<keyof typeof PHONE_SAMPLES, (sample: never) => unknown[]>> = {
		writeTerminal: ({ id, data }: { id: string; data: string }) => [id, data],
		answerShown: ({ ask, shown }: { ask: number; shown: boolean }) => [ask, shown],
	};
	/** The calls the page does not wait on. */
	const QUIET = ["writeTerminal", "unsubscribeTerminal", "seeTerminal", "answerShown", "reviewSeen"];
	/** The calls whose answer the page drops: they only say they are done. */
	const DONE_ONLY = ["uploadPart", "dropUpload", "watchWorktree", "dismissRemovals"];

	/** The arguments the page's Engine is called with to send `sample`: the fields of an entry's `args` in order, else the one argument. */
	function argumentsOf(method: keyof typeof PHONE_SAMPLES): unknown[] {
		const sample = PHONE_SAMPLES[method];
		const spread = SPREAD[method];
		if (spread !== undefined) return spread(sample as never);
		const { args } = PHONE_METHODS[method] as { args?: readonly string[] };
		if (args === undefined) return [sample];
		// An attempt goes after the entry's own arguments, when the sample carries one (issue 1166).
		return ["attempt" in (sample as object) ? [...args, "attempt"] : args].flat().map(name => (sample as Record<string, unknown>)[name]);
	}

	test("each request sends its sample as it is, which its entry's reader takes, gives back what the desktop answered, and is never sent while not connected", async () => {
		const engine = engineFor(fakeDesktop("pair").origin);
		await engine.connect();
		const calls = engine as unknown as Record<string, (...given: unknown[]) => unknown>;
		for (const method of (Object.keys(PHONE_SAMPLES) as (keyof typeof PHONE_SAMPLES)[]).filter(each => !SAVE.includes(each) && !CLIP.includes(each))) {
			asked.length = 0;
			methodsAsked.length = 0;
			const answer = calls[method]!(...argumentsOf(method));
			if (QUIET.includes(method)) await until(() => methodsAsked.length === 1);
			else {
				const expected = DONE_ONLY.includes(method) ? undefined : method === "loadRepository" ? { asked: PHONE_SAMPLES[method] } : answerOf(method);
				expect({ method, answer: await answer }).toEqual({ method, answer: expected });
			}
			expect({ method, sent: methodsAsked, params: asked }).toEqual({ method, sent: [method], params: [PHONE_SAMPLES[method]] });
			expect({ method, read: PHONE_METHODS[method].params(asked[0]).ok }).toEqual({ method, read: true });
		}
		engine.close();
		methodsAsked.length = 0;
		for (const method of (Object.keys(PHONE_SAMPLES) as (keyof typeof PHONE_SAMPLES)[]).filter(each => !SAVE.includes(each) && !CLIP.includes(each) && !QUIET.includes(each))) {
			const error = await (calls[method]!(...argumentsOf(method)) as Promise<unknown>).then(() => null, (failed: unknown) => (failed as Error).message);
			expect({ method, error }).toEqual({ method, error: NOT_CONNECTED });
		}
		expect(methodsAsked).toEqual([]);
	});
});

describe("reads take turns (issue 1287)", () => {
	const paths = (count: number) => Array.from({ length: count }, (_, at) => `/work/r${at + 1}`);
	/** A connected engine against a desktop that holds its answers, with `count` reads asked for and the turns taken. */
	async function reading(count: number) {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin);
		await engine.connect();
		asked.length = 0;
		methodsAsked.length = 0;
		const reads = paths(count).map(path => watch(engine.loadRepository(path)));
		await until(() => fake.held.length === Math.min(count, PAGE_READS_AT_ONCE));
		return { fake, engine, clock: clockOf(engine), reads };
	}
	/** Send the oldest answer kept. */
	const answerOne = (fake: Fake) => fake.held.shift()!();
	const failure = (read: { promise: Promise<unknown> }) => read.promise.then(() => null, (error: unknown) => (error as Error).message);

	test("at most six are sent at once, the rest in order as each is answered, and a read's time limit starts when it is sent", async () => {
		const { fake, engine, clock, reads } = await reading(9);
		await flush();
		expect(asked).toEqual(paths(6));
		expect(clock.waits()).toEqual(Array(6).fill(500));
		clock.advance(400);
		answerOne(fake);
		await until(() => asked.length === 7);
		expect(asked).toEqual(paths(7));
		expect(clock.waits()).toEqual([...Array(5).fill(100), 500]);
		for (let answered = 1; answered < 9; answered += 1) {
			await until(() => fake.held.length > 0);
			answerOne(fake);
		}
		expect(await Promise.all(reads.map(read => read.promise))).toEqual(paths(9).map(path => ({ asked: path })) as never);
		expect(asked).toEqual(paths(9));
		engine.close();
	});

	test("a read the desktop is too busy for is sent again, each time later, and gives up after six with the desktop's words", async () => {
		const { fake, engine, clock } = await reading(0);
		fake.errors.push(...Array<string>(6).fill(READS_BUSY));
		const read = watch(engine.loadRepository("/work/busy"));
		for (let attempt = 1; attempt < 6; attempt += 1) {
			await until(() => fake.held.length === 1);
			expect(clock.waits()).toEqual([500]);
			answerOne(fake);
			await until(() => clock.waits()[0] === 400 * attempt);
			clock.advance(400 * attempt - 1);
			expect(clock.waits()).toEqual([1]);
			expect(read.seen.state).toBe("pending");
			clock.advance(1);
		}
		await until(() => fake.held.length === 1);
		answerOne(fake);
		expect(await failure(read)).toBe(READS_BUSY);
		expect(methodsAsked).toHaveLength(6);
		expect(clock.waits()).toEqual([]);
		engine.close();
	});

	test("a busy desktop's later answer is the read's, and any other error is not asked again", async () => {
		const { fake, engine, clock } = await reading(0);
		fake.errors.push(READS_BUSY);
		const read = engine.loadRepository("/work/once");
		await until(() => fake.held.length === 1);
		answerOne(fake);
		await until(() => clock.waits()[0] === 400);
		clock.advance(400);
		await until(() => fake.held.length === 1);
		answerOne(fake);
		expect(await read).toEqual({ asked: "/work/once" } as never);
		fake.errors.push("gone");
		const failed = watch(engine.loadRepository("/work/gone"));
		await until(() => fake.held.length === 1);
		answerOne(fake);
		expect(await failure(failed)).toBe("gone");
		expect(methodsAsked).toHaveLength(3);
		engine.close();
	});

	test("a read that waits to be sent again keeps its turn", async () => {
		const { fake, engine, clock } = await reading(0);
		fake.errors.push(READS_BUSY);
		const reads = paths(7).map(path => engine.loadRepository(path).catch(() => null));
		await until(() => fake.held.length === 6);
		answerOne(fake);
		await until(() => clock.waits()[0] === 400);
		expect(methodsAsked).toHaveLength(6);
		expect(clock.waits()).toHaveLength(6);
		engine.close();
		await Promise.all(reads);
	});

	const losses: [string, (engine: SocketEngine, fake: Fake) => void][] = [
		["a lost connection", (_, fake) => fake.sockets[0]!.close()],
		["closing the engine", engine => engine.close()],
	];
	test.each(losses)("%s fails at once the reads that wait for a turn or to be sent again, and sends none of them", async (_, lose) => {
		const fake = fakeDesktop("pair", desktop, true);
		const engine = engineFor(fake.origin);
		const clock = clockOf(engine);
		await engine.connect();
		methodsAsked.length = 0;
		fake.errors.push(READS_BUSY);
		const reads = paths(9).map(path => watch(engine.loadRepository(path)));
		await until(() => fake.held.length === 6);
		answerOne(fake);
		await until(() => clock.waits()[0] === 400);
		lose(engine, fake);
		expect(await Promise.all(reads.map(failure))).toEqual(Array(9).fill(NOT_CONNECTED));
		expect(clock.waits()).toEqual([]);
		expect(methodsAsked).toHaveLength(6);
		// Every turn is free again.
		fake.held.length = 0;
		await engine.connect();
		const again = paths(6).map(path => engine.loadRepository(path).catch(() => null));
		expect(clock.waits()).toEqual(Array(6).fill(500));
		engine.close();
		await Promise.all(again);
	});

	test("with every turn taken, only the calls the bridge counts as reads wait: a write and the bridge's own calls go at once", async () => {
		const { engine, clock, reads } = await reading(PAGE_READS_AT_ONCE);
		const calls = engine as unknown as Record<string, (...given: unknown[]) => unknown>;
		const methods = (Object.keys(PHONE_METHODS) as (keyof typeof PHONE_METHODS)[]).filter(each => each !== "hello" && !SAVE.includes(each) && !CLIP.includes(each));
		const sent: Promise<unknown>[] = [];
		for (const method of methods) {
			const entry: { kind: string; writes: boolean } = PHONE_METHODS[method];
			const before = clock.waits().length;
			// A call the page does not wait on answers no promise, or one that never rejects.
			sent.push(Promise.resolve(calls[method]!("a", "b", "c")).catch(() => null));
			expect({ method, sent: clock.waits().length - before }).toEqual({ method, sent: entry.kind === "engine" && !entry.writes ? 0 : 1 });
		}
		engine.close();
		await Promise.all([...sent, ...reads.map(failure)]);
	});
});
