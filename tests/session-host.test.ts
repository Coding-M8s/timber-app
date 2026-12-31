import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ClientMessage, type HostMessage, type HostSession, PROTOCOL_VERSION, createFrameReader, encodeFrame, encodeProtocolMessage, parseHostMessage } from "../src/shared/host-protocol";
import type { TerminalSession } from "../src/shared/terminal";
import { loadToken } from "../src/bun/host-paths";
import { startBunTerminal } from "../src/bun/pseudo-terminal";
import { type SessionHost, createSessionHost } from "../src/bun/session-host-core";
import { main, parseHostArguments, socketsToStop } from "../src/bun/session-host";
import { until } from "./support/runtime";

const linux = process.platform === "linux";

const one = "6f1c2a3e-1111-4222-8333-444455556666";
const two = "6f1c2a3e-1111-4222-8333-777788889999";

const session = (id: string, extra: Partial<TerminalSession> = {}): TerminalSession => ({
	id, kind: "terminal", name: "Terminal 1", repository: "/repo", worktree: "wt", path: "/tmp", shell: "/bin/sh", command: "/bin/sh",
	state: { kind: "running" }, status: null, children: [], ...extra,
});

const env = { PATH: process.env.PATH ?? "/usr/bin:/bin", TERM: "xterm-256color" };

/** A message to start a session that runs a shell script. */
const startOf = (id: string, script: string, extra: Partial<Extract<ClientMessage, { type: "start" }>> = {}): ClientMessage => ({
	type: "start", id, argv: ["/bin/sh", "-c", script], cwd: "/tmp", env, cols: 80, rows: 24, session: session(id), statusFile: false, ...extra,
});

interface Peer {
	messages: HostMessage[];
	send(message: ClientMessage): void;
	/** A frame with any header, as a newer app or a broken one might send. */
	sendFrame(header: Record<string, unknown>): void;
	end(): void;
	/** Read nothing more until `resume`, as an app too busy to. */
	pause(): void;
	resume(): void;
	closed(): boolean;
	/** The output a session printed, from its replay and its output frames. */
	text(id: string): string;
	has(type: HostMessage["type"], id?: string): boolean;
}

/** Connect as an app that speaks `speaks`, so it reads the hello of a host at or below it. */
async function connect(socketPath: string, speaks: number = PROTOCOL_VERSION): Promise<Peer> {
	const reader = createFrameReader();
	const messages: HostMessage[] = [];
	let closed = false;
	const socket = await Bun.connect({
		unix: socketPath,
		socket: {
			data(_socket, bytes) {
				for (const frame of reader.push(bytes)) {
					const message = parseHostMessage(frame, speaks);
					if (message !== null) messages.push(message);
				}
			},
			close: () => void (closed = true),
			error: () => void (closed = true),
		},
	});
	return {
		messages,
		send: message => void socket.write(encodeProtocolMessage(message)),
		sendFrame: header => void socket.write(encodeFrame(header)),
		end: () => socket.end(),
		pause: () => void socket.pause(),
		resume: () => void socket.resume(),
		closed: () => closed,
		text: id => messages.map(message => (message.type === "output" || message.type === "replay") && message.id === id ? message.data : "").join(""),
		has: (type, id) => messages.some(message => message.type === type && (id === undefined || ("id" in message && message.id === id))),
	};
}

/**
 * Say hello, read the hello that takes nothing, then ask to attach, as the
 * app does: what the peer holds from then on is the full hello and what
 * follows it.
 */
async function attachAs(peer: Peer, token: string, version: number = PROTOCOL_VERSION): Promise<void> {
	peer.send({ type: "hello", version, token });
	expect(await until(() => peer.has("hello"))).toBe(true);
	peer.messages.length = 0;
	peer.send({ type: "attach" });
	expect(await until(() => peer.has("hello"))).toBe(true);
}

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

describe.skipIf(!linux)("where --stop-all looks", () => {
	test("in the runtime folder and in the settings folder the app falls back to, whatever the channel", () => {
		const root = mkdtempSync("/tmp/tp-");
		try {
			const runtime = join(root, "run");
			const config = join(root, "config");
			const settings = join(config, "timber-app");
			mkdirSync(join(runtime, "timber-app-host-stable"), { recursive: true });
			mkdirSync(join(settings, "timber-app-host-canary"), { recursive: true });
			mkdirSync(join(settings, "other"), { recursive: true });
			const found = socketsToStop({ XDG_RUNTIME_DIR: runtime, XDG_CONFIG_HOME: config }).sort();
			expect(found).toEqual([join(runtime, "timber-app-host-stable", "host.sock"), join(settings, "timber-app-host-canary", "host.sock")].sort());
			// With no runtime folder, only the settings folder.
			expect(socketsToStop({ XDG_CONFIG_HOME: config })).toEqual([join(settings, "timber-app-host-canary", "host.sock")]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("reading the host's arguments", () => {
	test("takes --socket and --folder with their paths and --stop-all, and nothing else", () => {
		expect(parseHostArguments(["--socket", "/run/x.sock"])).toEqual({ socket: "/run/x.sock", folder: null, stopAll: false });
		expect(parseHostArguments(["--stop-all"])).toEqual({ socket: null, folder: null, stopAll: true });
		expect(parseHostArguments(["--stop-all", "--socket", "/a"])).toEqual({ socket: "/a", folder: null, stopAll: true });
		expect(parseHostArguments(["--socket", "\\\\.\\pipe\\h", "--folder", "C:\\h"])).toEqual({ socket: "\\\\.\\pipe\\h", folder: "C:\\h", stopAll: false });
		expect(parseHostArguments(["--socket"])).toBeNull();
		expect(parseHostArguments(["--folder"])).toBeNull();
		expect(parseHostArguments(["--other"])).toBeNull();
	});
});

describe.skipIf(!linux)("the session host", () => {
	let root: string;
	let socketPath: string;
	let token: string;
	let host: SessionHost;
	let ended: number;
	const pids: number[] = [];

	function make(extra: Partial<Parameters<typeof createSessionHost>[0]> = {}): SessionHost {
		host = createSessionHost({ socketPath, token, folder: root, startTerminal: startBunTerminal, closeMilliseconds: 300, onEnd: () => void (ended += 1), ...extra });
		return host;
	}

	async function started(peer: Peer, id: string): Promise<number> {
		expect(await until(() => peer.has("started", id))).toBe(true);
		const pid = (peer.messages.find(message => message.type === "started" && message.id === id) as Extract<HostMessage, { type: "started" }>).pid;
		pids.push(pid);
		return pid;
	}

	async function client(): Promise<Peer> {
		const peer = await connect(socketPath);
		await attachAs(peer, token);
		return peer;
	}

	beforeEach(async () => {
		// Short, so the socket's path fits.
		root = mkdtempSync("/tmp/th-");
		socketPath = join(root, "h.sock");
		token = loadToken(join(root, "token"));
		ended = 0;
		await make().listen();
	});

	afterEach(async () => {
		await host.stopAll();
		for (const pid of pids.splice(0)) if (alive(pid)) process.kill(pid, "SIGKILL");
		rmSync(root, { recursive: true, force: true });
	});

	test("answers nobody who does not say the token first", async () => {
		const stranger = await connect(socketPath);
		stranger.send({ type: "hello", version: PROTOCOL_VERSION, token: "0".repeat(64) });
		expect(await until(() => stranger.closed())).toBe(true);
		expect(stranger.messages).toEqual([]);
		const rude = await connect(socketPath);
		rude.send({ type: "stop-all" });
		expect(await until(() => rude.closed())).toBe(true);
		expect(host.count()).toBe(0);
	});

	test("starts a session, passes its output on, and types into it", async () => {
		const peer = await client();
		peer.send(startOf(one, "echo ready; exec cat"));
		const pid = await started(peer, one);
		expect(alive(pid)).toBe(true);
		expect(await until(() => peer.text(one).includes("ready"))).toBe(true);
		peer.send({ type: "write", id: one, data: "hello host\n" });
		expect(await until(() => peer.text(one).includes("hello host"))).toBe(true);
		peer.send({ type: "resize", id: one, cols: 100, rows: 30 });
		peer.send({ type: "close", id: one });
		expect(await until(() => peer.has("closed", one))).toBe(true);
		expect(await until(() => !alive(pid))).toBe(true);
	});

	test("a session that cannot start is told as failed, and one id is not used twice", async () => {
		const peer = await client();
		peer.send({ ...startOf(one, ""), argv: ["/nonexistent/program"] } as ClientMessage);
		expect(await until(() => peer.has("failed", one))).toBe(true);
		peer.send(startOf(two, "sleep 30"));
		await started(peer, two);
		peer.send(startOf(two, "sleep 30"));
		expect(await until(() => peer.messages.filter(message => message.type === "failed" && message.id === two).length === 1)).toBe(true);
		expect(host.count()).toBe(1);
	});

	test("survives the app: output goes on with no one connected, and the next one gets the gap and what follows", async () => {
		const first = await client();
		first.send(startOf(one, "n=0; while true; do n=$((n+1)); echo tick-$n; sleep 0.1; done"));
		const pid = await started(first, one);
		expect(await until(() => first.text(one).includes("tick-2"))).toBe(true);
		first.end();
		await until(() => first.closed());
		const seen = first.text(one);
		// The host runs on, and its program with it.
		await Bun.sleep(600);
		expect(alive(pid)).toBe(true);
		const second = await client();
		const hello = second.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>;
		expect(hello.sessions.map(kept => kept.id)).toEqual([one]);
		expect(hello.sessions[0]!.pid).toBe(pid);
		expect(hello.sessions[0]!.exit).toBeNull();
		// What printed while away is in the replay, and the output goes on after it.
		expect(await until(() => second.has("replay", one))).toBe(true);
		const replay = second.messages.find(message => message.type === "replay") as Extract<HostMessage, { type: "replay" }>;
		expect(replay.data.length).toBe(hello.sessions[0]!.bytes);
		expect(replay.data.startsWith(seen.slice(0, 20))).toBe(true);
		const last = Math.max(...[...replay.data.matchAll(/tick-(\d+)/g)].map(match => Number(match[1])));
		expect(last).toBeGreaterThan(Number(/tick-(\d+)/.exec(seen.slice(-30))?.[1] ?? 0));
		expect(await until(() => second.text(one).includes(`tick-${last + 1}`))).toBe(true);
	});

	test("a second app takes over, and the first is told it lost the sessions", async () => {
		const first = await client();
		first.send(startOf(one, "sleep 30"));
		await started(first, one);
		const second = await client();
		expect(await until(() => first.has("lost"))).toBe(true);
		expect(await until(() => first.closed())).toBe(true);
		expect(second.has("replay", one)).toBe(true);
		// Only the new client's words count.
		first.send({ type: "close", id: one });
		await Bun.sleep(100);
		expect(host.count()).toBe(1);
	});

	test("the app that lost the sessions is told so after what was queued for it, and nothing follows", async () => {
		const first = await client();
		first.send(startOf(one, "while true; do echo busy-line-busy-line-busy-line; done"));
		await started(first, one);
		expect(await until(() => first.text(one).length > 1000)).toBe(true);
		await client();
		expect(await until(() => first.closed())).toBe(true);
		const types = first.messages.map(message => message.type);
		expect(types.filter(type => type === "lost").length).toBe(1);
		expect(types.at(-1)).toBe("lost");
	});

	test("a host ending leaves a socket it did not bind alone", async () => {
		rmSync(socketPath);
		writeFileSync(socketPath, "another host's");
		await host.stopAll();
		expect(existsSync(socketPath)).toBe(true);
	});

	test("an app older than the host may count and stop the sessions, and does not take over", async () => {
		const first = await client();
		first.send(startOf(one, "sleep 30"));
		const pid = await started(first, one);
		// Read with this build's reader, to see the whole hello the visitor is sent.
		const old = await connect(socketPath);
		old.send({ type: "hello", version: PROTOCOL_VERSION - 1, token });
		expect(await until(() => old.has("hello"))).toBe(true);
		const hello = old.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>;
		expect(hello.version).toBe(PROTOCOL_VERSION);
		expect(hello.sessions).toHaveLength(1);
		expect(hello.handoffs).toEqual([]);
		// It sends no replay, and the first app keeps its place.
		expect(old.has("replay")).toBe(false);
		old.send({ type: "write", id: one, data: "x" });
		await Bun.sleep(100);
		expect(first.has("lost")).toBe(false);
		old.send({ type: "stop-all" });
		expect(await until(() => host.count() === 0)).toBe(true);
		expect(await until(() => !alive(pid))).toBe(true);
		await host.ended;
		expect(ended).toBe(1);
		expect(existsSync(socketPath)).toBe(false);
	});

	test("a hello alone takes nothing: the app attached keeps its place, and the queued handoffs, the click, and the replays wait for an attach", async () => {
		const first = await client();
		first.send(startOf(one, "echo kept; exec cat"));
		await started(first, one);
		expect(await until(() => first.text(one).includes("kept"))).toBe(true);
		// An app that reads this hello and finds the host too old for it closes having taken nothing.
		const looking = await connect(socketPath);
		looking.send({ type: "hello", version: PROTOCOL_VERSION, token });
		expect(await until(() => looking.has("hello"))).toBe(true);
		const hello = looking.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>;
		expect(hello.sessions.map(kept => kept.id)).toEqual([one]);
		expect(looking.has("replay")).toBe(false);
		looking.end();
		await Bun.sleep(100);
		expect(first.has("lost")).toBe(false);
		first.send({ type: "write", id: one, data: "still here\n" });
		expect(await until(() => first.text(one).includes("still here"))).toBe(true);
	});

	test("an app older than the host that asks to attach anyway is not made the client", async () => {
		const first = await client();
		first.send(startOf(one, "sleep 30"));
		await started(first, one);
		const old = await connect(socketPath);
		old.send({ type: "hello", version: PROTOCOL_VERSION - 1, token });
		expect(await until(() => old.has("hello"))).toBe(true);
		old.send({ type: "attach" });
		await Bun.sleep(100);
		expect(old.has("replay")).toBe(false);
		expect(old.messages.filter(message => message.type === "hello")).toHaveLength(1);
		expect(first.has("lost")).toBe(false);
	});

	test("an app newer than the host attaches in the host's version: its hello names it, the replay comes, and typing and closing work", async () => {
		const first = await client();
		first.send(startOf(one, "echo before; exec cat"));
		const pid = await started(first, one);
		expect(await until(() => first.text(one).includes("before"))).toBe(true);
		const newer = await connect(socketPath, PROTOCOL_VERSION + 1);
		await attachAs(newer, token, PROTOCOL_VERSION + 1);
		expect(await until(() => newer.has("replay", one))).toBe(true);
		const hello = newer.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>;
		expect(hello.version).toBe(PROTOCOL_VERSION);
		expect(hello.sessions.map(kept => kept.id)).toEqual([one]);
		expect(newer.text(one)).toContain("before");
		expect(await until(() => first.has("lost"))).toBe(true);
		newer.send({ type: "write", id: one, data: "from a newer app\n" });
		expect(await until(() => newer.text(one).includes("from a newer app"))).toBe(true);
		newer.send({ type: "close", id: one });
		expect(await until(() => newer.has("closed", one))).toBe(true);
		expect(await until(() => !alive(pid))).toBe(true);
	});

	test("after hello a frame of a type the host does not know is ignored and the next write works; a broken known one, or an unknown one before hello, drops the connection", async () => {
		const peer = await client();
		peer.send(startOf(one, "exec cat"));
		await started(peer, one);
		peer.sendFrame({ type: "from-a-newer-app", id: one, novel: true });
		peer.send({ type: "write", id: one, data: "still here\n" });
		expect(await until(() => peer.text(one).includes("still here"))).toBe(true);
		expect(peer.closed()).toBe(false);
		peer.sendFrame({ type: "write", id: "../not-an-id" });
		expect(await until(() => peer.closed())).toBe(true);
		const early = await connect(socketPath);
		early.sendFrame({ type: "from-a-newer-app" });
		expect(await until(() => early.closed())).toBe(true);
		expect(early.messages).toEqual([]);
	});

	test("an ended session is held with its exit and its output until dismissed, and the host ends with none left and no app", async () => {
		const first = await client();
		first.send(startOf(one, "echo bye; exit 3"));
		await started(first, one);
		expect(await until(() => first.has("exit", one))).toBe(true);
		const exit = first.messages.find(message => message.type === "exit") as Extract<HostMessage, { type: "exit" }>;
		expect(exit.exitCode).toBe(3);
		expect(Array.isArray(exit.leftovers)).toBe(true);
		first.end();
		await until(() => first.closed());
		await Bun.sleep(100);
		// Still held, though no app is connected.
		expect(host.count()).toBe(1);
		const second = await client();
		const hello = second.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>;
		expect(hello.sessions[0]!.exit).toEqual({ exitCode: 3, signal: null });
		expect(hello.sessions[0]!.session.state).toEqual({ kind: "exited", exitCode: 3, signal: null });
		expect(await until(() => second.text(one).includes("bye"))).toBe(true);
		second.send({ type: "dismiss", id: one });
		expect(await until(() => host.count() === 0)).toBe(true);
		// An app is still connected: the host stays until it leaves.
		await Bun.sleep(100);
		expect(ended).toBe(0);
		second.end();
		await host.ended;
		expect(ended).toBe(1);
	});

	test("an ended session is taken over by a new program, with its output kept", async () => {
		const peer = await client();
		peer.send(startOf(one, "echo first-program; exit 0"));
		await started(peer, one);
		expect(await until(() => peer.has("exit", one))).toBe(true);
		peer.send(startOf(one, "echo second-program; exec cat", { replaces: one }));
		expect(await until(() => peer.messages.filter(message => message.type === "started").length === 2)).toBe(true);
		pids.push((peer.messages.filter(message => message.type === "started").at(-1) as Extract<HostMessage, { type: "started" }>).pid);
		expect(await until(() => peer.text(one).includes("second-program"))).toBe(true);
		const next = await client();
		const replay = next.messages.find(message => message.type === "replay") as Extract<HostMessage, { type: "replay" }>;
		expect(replay.data).toContain("first-program");
		expect(replay.data).toContain("second-program");
		const hello = next.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>;
		expect(hello.sessions[0]!.exit).toBeNull();
		// A session still running is not taken over.
		next.send(startOf(one, "sleep 1", { replaces: one }));
		expect(await until(() => next.has("failed", one))).toBe(true);
	});

	test("closing ends what the shell started too, and stop-all ends every session and the host", async () => {
		const peer = await client();
		peer.send(startOf(one, "sleep 60 & sleep 61 & wait"));
		peer.send(startOf(two, "sleep 62"));
		const first = await started(peer, one);
		const second = await started(peer, two);
		const members = () => Bun.spawnSync(["pgrep", "-s", String(first)]).stdout.toString().trim().split("\n").filter(Boolean);
		expect(await until(() => members().length >= 3)).toBe(true);
		peer.send({ type: "close", id: one });
		expect(await until(() => peer.has("closed", one))).toBe(true);
		expect(members()).toEqual([]);
		expect(alive(second)).toBe(true);
		peer.send({ type: "stop-all" });
		await host.ended;
		expect(alive(second)).toBe(false);
		expect(await until(() => peer.has("closed", two))).toBe(true);
		expect(await until(() => peer.closed())).toBe(true);
	});

	test("a probe of the program that took a session over is answered into that program", async () => {
		const peer = await client();
		peer.send(startOf(one, "exit 0"));
		await started(peer, one);
		expect(await until(() => peer.has("exit", one))).toBe(true);
		// The terminal echoes what is typed into it, so the answer shows in the output.
		peer.send(startOf(one, "printf '\\033]7501;?\\033\\\\'; sleep 30", { replaces: one }));
		expect(await until(() => peer.messages.filter(message => message.type === "started").length === 2)).toBe(true);
		pids.push((peer.messages.filter(message => message.type === "started").at(-1) as Extract<HostMessage, { type: "started" }>).pid);
		expect(await until(() => peer.text(one).includes("7501;?:states="))).toBe(true);
	});

	test("says whether a session's program asked for bracketed paste, which ends with the program", async () => {
		const peer = await client();
		const pasteMode = async () => {
			// A second app takes over, and its hello says what the host read.
			const next = await client();
			return (next.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).sessions[0]!.pasteMode;
		};
		peer.send(startOf(one, "printf '\\033[?2004hasked'; read go; exit 0"));
		await started(peer, one);
		expect(await until(() => peer.text(one).includes("asked"))).toBe(true);
		expect(await pasteMode()).toBe(true);
		const app = await client();
		app.send({ type: "write", id: one, data: "go\n" });
		expect(await until(() => app.has("exit", one))).toBe(true);
		expect(await pasteMode()).toBe(false);
		const last = await client();
		last.send(startOf(one, "sleep 30", { replaces: one }));
		await started(last, one);
		expect(await pasteMode()).toBe(false);
	});

	test("answers a status probe of its session whether or not an app is connected", async () => {
		const peer = await client();
		// The terminal echoes what is typed into it, so the answer shows in the output.
		peer.send(startOf(one, "sleep 0.3; printf '\\033]7501;?\\033\\\\'; sleep 30"));
		await started(peer, one);
		expect(await until(() => peer.text(one).includes("7501;?:states="))).toBe(true);
		peer.end();
		await until(() => peer.closed());
		const away = await client();
		away.send(startOf(two, "sleep 0.3; printf '\\033]7501;?\\033\\\\'; sleep 30"));
		await started(away, two);
		away.end();
		await until(() => away.closed());
		const back = await client();
		expect(await until(() => back.text(two).includes("7501;?:states="))).toBe(true);
	});

	test("an app that fell behind is told the status with what was kept, though the report is too old to be in it (issue 897)", async () => {
		await host.stopAll();
		await make({ sendLimit: 0 }).listen();
		const peer = await client();
		const written = join(root, "written");
		peer.send(startOf(one, `read go; printf '\\033]7501;state=working:app=codex\\033\\\\\\033]7501;state=working:id=lint\\033\\\\'; head -c 3000000 /dev/zero | tr '\\0' x; echo > ${written}; sleep 30`));
		await started(peer, one);
		peer.pause();
		peer.send({ type: "write", id: one, data: "go\n" });
		expect(await until(() => existsSync(written))).toBe(true);
		peer.resume();
		const resynced = () => peer.messages.find(message => message.type === "replay" && message.resync) as Extract<HostMessage, { type: "replay" }> | undefined;
		expect(await until(() => resynced() !== undefined)).toBe(true);
		expect(resynced()!.data).not.toContain("7501");
		expect(resynced()!.status).toMatchObject({ root: { state: "working", app: "codex" }, children: [{ id: "lint", state: "working" }], native: true });
	});

	test("a typed agent that left mid-turn is not given back as Working, and one still there is (issue 897)", async () => {
		const peer = await client();
		const typed = { program: "codex", executable: "/usr/bin/codex" } as const;
		const root = async (id: string) => {
			// A second app takes over, and its hello says what the host read.
			const next = await client();
			return (next.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).sessions.find(each => each.id === id)!.status;
		};
		const reports = "read go; printf '\\033]7501;state=working:app=codex\\033\\\\said'; sleep 30";
		for (const id of [one, two]) {
			peer.send(startOf(id, reports));
			await started(peer, id);
			peer.send({ type: "meta", id, session: session(id, { typed }) });
			peer.send({ type: "write", id, data: "go\n" });
			expect(await until(() => peer.text(id).includes("said"))).toBe(true);
		}
		peer.send({ type: "meta", id: one, session: session(one) });
		peer.send({ type: "meta", id: two, session: session(two, { typed, name: "Renamed" }) });
		// Answered after both, so the host has read them.
		peer.send(startOf("after", "sleep 30"));
		await started(peer, "after");
		expect(await root(one)).toEqual({ root: null, children: [], native: false });
		expect(await root(two)).toMatchObject({ root: { state: "working" }, native: true });
	});

	test("reads status out of the output and out of hook lines, and hands both to the next app", async () => {
		const peer = await client();
		const hello = peer.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>;
		expect(hello.statusFolder).not.toBeNull();
		peer.send(startOf(one, "sleep 0.3; printf '\\033]7501;state=working:progress=40\\033\\\\'; sleep 30", { statusFile: true }));
		await started(peer, one);
		const file = join(hello.statusFolder!, one);
		expect(existsSync(file)).toBe(true);
		peer.send(startOf(two, "sleep 30", { statusFile: true }));
		await started(peer, two);
		appendFileSync(join(hello.statusFolder!, two), "agent=cursor:event=beforeSubmitPrompt\n");
		expect(await until(() => peer.messages.some(message => message.type === "hook" && message.id === two))).toBe(true);
		peer.end();
		await until(() => peer.closed());
		await Bun.sleep(400);
		const next = await client();
		const kept = (next.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).sessions;
		expect(kept.find(each => each.id === one)!.status.root).toMatchObject({ state: "working", progress: 40 });
		expect(kept.find(each => each.id === one)!.status.native).toBe(true);
		expect(kept.find(each => each.id === two)!.status.root).toMatchObject({ state: "working", app: "cursor" });
		// A line of another agent's hook is not this session's.
		appendFileSync(join(hello.statusFolder!, two), "agent=gemini:event=BeforeAgent\n");
		expect(await until(() => next.messages.some(message => message.type === "hook" && message.line.agent === "gemini"))).toBe(true);
	});

	/** What `printf` in a session's shell writes to report a state. */
	const reports = (state: string, more = "") => `printf '\\033]7501;state=${state}${more}\\033\\\\'`;
	/** Wait in a session's shell until the test writes this file. */
	const awaits = (file: string) => `while [ ! -e ${file} ]; do sleep 0.02; done`;

	/** What the host says of a session to a visitor, which attaches nothing. */
	async function visit(id: string): Promise<HostSession> {
		const peer = await connect(socketPath);
		peer.send({ type: "hello", version: PROTOCOL_VERSION, token });
		expect(await until(() => peer.has("hello"))).toBe(true);
		peer.end();
		return (peer.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).sessions.find(each => each.id === id)!;
	}

	/** Tell the host of a session's mark, and answer once it read that. */
	async function marked(peer: Peer, id: string, seen: NonNullable<TerminalSession["seen"]>): Promise<HostSession> {
		peer.send({ type: "meta", id, session: session(id, { seen }) });
		// Sent after it, so once this is answered the mark was read.
		const after = `after-${crypto.randomUUID()}`;
		peer.send(startOf(after, "sleep 30"));
		await started(peer, after);
		return visit(id);
	}

	test.each(["done", "error"] as const)("a %s seen by the app is told as seen to the apps after it, until the state changes (issue 1206)", async state => {
		const peer = await client();
		peer.send(startOf(one, `${reports(state)}; echo said; sleep 30`));
		await started(peer, one);
		expect(await until(() => peer.text(one).includes("said"))).toBe(true);
		expect((await marked(peer, one, state)).seen).toBe(state);
		peer.end();
		await until(() => peer.closed());
		const next = await client();
		expect((next.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).sessions.find(each => each.id === one)!.seen).toBe(state);
	});

	test("a mark for a state the session does not show is not kept (issue 1206)", async () => {
		const peer = await client();
		peer.send(startOf(one, `${reports("working")}; echo said; sleep 30`));
		await started(peer, one);
		peer.send(startOf(two, `${reports("blocked")}; echo said; sleep 30`));
		await started(peer, two);
		expect(await until(() => peer.text(one).includes("said") && peer.text(two).includes("said"))).toBe(true);
		expect((await marked(peer, one, "done")).seen).toBeUndefined();
		expect((await marked(peer, two, "done")).seen).toBeUndefined();
	});

	test("a turn that came and went while no app was there drops the mark, though both came in one part (issue 1206)", async () => {
		const peer = await client();
		const go = join(root, "go");
		// One printf, so the Working between the two Dones reaches the host in the same read.
		const turn = "printf '\\033]7501;state=working\\033\\\\\\033]7501;state=done:msg=YWdhaW4=\\033\\\\'";
		peer.send(startOf(one, `${reports("done")}; echo said; ${awaits(go)}; ${turn}; sleep 30`));
		await started(peer, one);
		expect(await until(() => peer.text(one).includes("said"))).toBe(true);
		expect((await marked(peer, one, "done")).seen).toBe("done");
		peer.end();
		await until(() => peer.closed());
		writeFileSync(go, "");
		expect(await until(async () => (await visit(one)).status.root?.message === "again")).toBe(true);
		expect((await visit(one)).seen).toBeUndefined();
	});

	test("a turn told by status hook lines while no app was there drops the mark (issue 1206)", async () => {
		const peer = await client();
		const folder = (peer.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).statusFolder!;
		peer.send(startOf(one, "sleep 30", { statusFile: true }));
		await started(peer, one);
		const file = join(folder, one);
		appendFileSync(file, "agent=cursor:event=stop\n");
		expect(await until(async () => (await visit(one)).status.root?.state === "done")).toBe(true);
		expect((await marked(peer, one, "done")).seen).toBe("done");
		peer.end();
		await until(() => peer.closed());
		appendFileSync(file, "agent=cursor:event=beforeSubmitPrompt\nagent=cursor:event=stop\nagent=cursor:event=sessionStart\nagent=cursor:event=stop\n");
		expect(await until(async () => {
			const told = await visit(one);
			return told.seen === undefined && told.status.root?.state === "done";
		})).toBe(true);
	});

	test("an exit drops the mark of what ran, and a crash seen stays seen until a shell takes over (issue 1206)", async () => {
		const peer = await client();
		const go = join(root, "go");
		peer.send(startOf(one, `${reports("done")}; echo said; ${awaits(go)}; exit 3`));
		await started(peer, one);
		expect(await until(() => peer.text(one).includes("said"))).toBe(true);
		expect((await marked(peer, one, "done")).seen).toBe("done");
		writeFileSync(go, "");
		expect(await until(() => peer.has("exit", one))).toBe(true);
		expect((await visit(one)).seen).toBeUndefined();
		expect((await marked(peer, one, "crashed")).seen).toBe("crashed");
		// The app's record for the shell may still carry the mark; the shell itself shows no crash.
		peer.send(startOf(one, "sleep 30", { replaces: one, session: session(one, { seen: "crashed" }) }));
		expect(await until(async () => (await visit(one)).exit === null)).toBe(true);
		expect((await visit(one)).seen).toBeUndefined();
	});

	test("keeps the handoffs that came while no app was there, for the next one", async () => {
		const peer = await client();
		const hello = peer.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>;
		expect(hello.handoffFolder).not.toBeNull();
		peer.send(startOf(one, "sleep 30"));
		await started(peer, one);
		peer.end();
		await until(() => peer.closed());
		// This side is closed before the host has seen it: until then the host hands over to the app that is leaving.
		await Bun.sleep(400);
		const record = JSON.stringify({ schemaVersion: 1, command: "new", repository: { primaryWorktreeRoot: "/repo" }, worktree: { path: "/repo-w/feature", branch: "feature" }, agent: true });
		writeFileSync(join(hello.handoffFolder!, "a.json"), record);
		await until(() => !existsSync(join(hello.handoffFolder!, "a.json")));
		const next = await client();
		const again = next.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>;
		expect(again.handoffs).toEqual([{ repository: "/repo", worktree: "/repo-w/feature", agent: true }]);
		// Given once.
		next.end();
		await until(() => next.closed());
		const last = await client();
		expect((last.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).handoffs).toEqual([]);
		// While an app is there they come as they arrive.
		writeFileSync(join(hello.handoffFolder!, "b.json"), record);
		expect(await until(() => last.has("handoff"))).toBe(true);
	});

	test("a session started with the handoff folder gets one of its own, also the shell that takes over, and its records say which session", async () => {
		const peer = await client();
		const root = (peer.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).handoffFolder!;
		const script = `echo "handoff:$TIMBER_APP_HANDOFF:end"; sleep 30`;
		peer.send(startOf(one, script, { env: { ...env, TIMBER_APP_HANDOFF: root } }));
		await started(peer, one);
		const own = join(root, one);
		expect(await until(() => peer.text(one).includes(`handoff:${own}:end`))).toBe(true);
		const record = JSON.stringify({ schemaVersion: 1, command: "new", repository: { primaryWorktreeRoot: "/repo" }, worktree: { path: "/repo-w/feature", branch: "feature" }, agent: true });
		writeFileSync(join(own, "a.json"), record);
		const handed = () => peer.messages.filter(message => message.type === "handoff").map(message => (message as Extract<HostMessage, { type: "handoff" }>).handoff.session);
		expect(await until(() => handed().length === 1)).toBe(true);
		// A record in the run's folder, as a session started by a host from before writes, names none.
		writeFileSync(join(root, "b.json"), record);
		expect(await until(() => handed().length === 2)).toBe(true);
		expect(handed()).toEqual([one, undefined]);
		// The shell that takes over from the ended program is started with the run's folder again.
		peer.send(startOf(two, "exit 0", { env: { ...env, TIMBER_APP_HANDOFF: root } }));
		await started(peer, two);
		expect(await until(() => peer.has("exit", two))).toBe(true);
		peer.send(startOf(two, script, { replaces: two, env: { ...env, TIMBER_APP_HANDOFF: root } }));
		expect(await until(() => peer.text(two).includes(`handoff:${join(root, two)}:end`))).toBe(true);
		// Queued while no app is there, with its session.
		peer.end();
		await until(() => peer.closed());
		await Bun.sleep(400);
		writeFileSync(join(own, "c.json"), record);
		await until(() => !existsSync(join(own, "c.json")));
		const next = await client();
		expect((next.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).handoffs.map(handoff => handoff.session)).toEqual([one]);
	});

	test("the app's record of a session is kept and given back, with the state the host read", async () => {
		const peer = await client();
		peer.send(startOf(one, "sleep 30"));
		await started(peer, one);
		peer.send({ type: "meta", id: one, session: session(one, { name: "Renamed", kind: "agent" }) });
		peer.end();
		await until(() => peer.closed());
		const next = await client();
		const kept = (next.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).sessions[0]!;
		expect(kept.session).toMatchObject({ id: one, name: "Renamed", kind: "agent", state: { kind: "running" } });
	});

	test("a newer app's record and carry with fields this host does not know are kept and given back whole, and its settings are taken", async () => {
		const peer = await client();
		peer.send(startOf(one, "sleep 30"));
		await started(peer, one);
		peer.sendFrame({ type: "settings", alerts: { notify: true, notifyStates: ["done"], sounds: {}, quietHours: [22, 7] }, searchPath: "/bin", cacheFolder: "/tmp/c", launch: null, novel: 1 });
		const carry = { agent: "Claude", resumable: "claude", conversation: "c-1", conversationFolder: null, typed: null, startedAt: 7, attempt: true, workflow: "review", terminalBase: "main", novel: { deep: true } };
		peer.sendFrame({ type: "meta", id: one, session: { ...session(one, { name: "Renamed" }), novel: "kept" }, carry });
		peer.send({ type: "write", id: one, data: "" });
		await Bun.sleep(100);
		// Not dropped for any of it.
		expect(peer.closed()).toBe(false);
		peer.end();
		await until(() => peer.closed());
		const next = await client();
		const kept = (next.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).sessions[0]!;
		expect(kept.session).toMatchObject({ id: one, name: "Renamed", novel: "kept" });
		expect(kept.carry).toEqual(carry as never);
	});

	test("--stop-all in this process ends the sessions of the host its --socket names, and a folder with no token is passed by", async () => {
		const peer = await client();
		peer.send(startOf(one, "exec sleep 50"));
		const pid = await started(peer, one);
		const empty = mkdtempSync("/tmp/tn-");
		try {
			expect(await main(["--stop-all", "--socket", join(empty, "h.sock")])).toBe(0);
			expect(alive(pid)).toBe(true);
			expect(await main(["--stop-all", "--socket", socketPath])).toBe(0);
			expect(await until(() => !alive(pid))).toBe(true);
			expect(await until(() => ended === 1)).toBe(true);
		} finally {
			rmSync(empty, { recursive: true, force: true });
		}
	});

	test("anything but --socket or --stop-all is a usage error", async () => {
		expect(await main([])).toBe(2);
		expect(await main(["--nope"])).toBe(2);
	});
});

describe.skipIf(!linux)("the host as a program", () => {
	const entry = join(import.meta.dir, "..", "src", "bun", "session-host.ts");
	let root: string;
	const children: Array<ReturnType<typeof Bun.spawn>> = [];
	const pids: number[] = [];

	beforeEach(() => {
		root = mkdtempSync("/tmp/tp-");
	});
	afterEach(() => {
		for (const child of children.splice(0)) child.kill("SIGKILL");
		for (const pid of pids.splice(0)) if (alive(pid)) process.kill(pid, "SIGKILL");
		rmSync(root, { recursive: true, force: true });
	});

	test("--stop-all, with no app, ends the sessions of every host under the runtime folder and the hosts, and says how many", async () => {
		const folder = join(root, "timber-app-host-test");
		const socketPath = join(folder, "host.sock");
		const host = Bun.spawn([process.execPath, entry, "--socket", socketPath], { env: { ...process.env, XDG_RUNTIME_DIR: root }, stdio: ["ignore", "ignore", "ignore"] });
		children.push(host);
		expect(await until(() => existsSync(socketPath))).toBe(true);
		const token = (await Bun.file(join(folder, "token")).text()).trim();
		const peer = await connect(socketPath);
		await attachAs(peer, token);
		peer.send(startOf(one, "sleep 50"));
		peer.send(startOf(two, "sleep 51"));
		const first = await until(() => peer.has("started", one)).then(() => (peer.messages.find(message => message.type === "started" && message.id === one) as Extract<HostMessage, { type: "started" }>).pid);
		pids.push(first);
		expect(alive(first)).toBe(true);
		const stop = Bun.spawn([process.execPath, entry, "--stop-all"], { env: { ...process.env, XDG_RUNTIME_DIR: root }, stdout: "pipe", stderr: "pipe" });
		children.push(stop);
		expect(await stop.exited).toBe(0);
		expect(await new Response(stop.stdout as ReadableStream).text()).toBe("Stopped 2 kept sessions.\n");
		expect(await until(() => host.exitCode !== null)).toBe(true);
		expect(alive(first)).toBe(false);
		expect(existsSync(socketPath)).toBe(false);
	});

	test("--stop-all with no host running stops nothing and succeeds, and a bad argument is a usage error", async () => {
		const stop = Bun.spawn([process.execPath, entry, "--stop-all"], { env: { ...process.env, XDG_RUNTIME_DIR: root }, stdout: "pipe", stderr: "pipe" });
		children.push(stop);
		expect(await stop.exited).toBe(0);
		expect(await new Response(stop.stdout as ReadableStream).text()).toBe("Stopped 0 kept sessions.\n");
		const bad = Bun.spawn([process.execPath, entry, "--what"], { stdout: "ignore", stderr: "pipe" });
		children.push(bad);
		expect(await bad.exited).toBe(2);
	});
});
