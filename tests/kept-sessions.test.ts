import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { type ClientMessage, MIN_HOST_VERSION, PROTOCOL_VERSION, createFrameReader, encodeProtocolMessage, parseClientMessage } from "../src/shared/host-protocol";
import type { WorktreeHandoff } from "../src/shared/handoff";
import type { StatusFileLine } from "../src/shared/task-lines";
import type { TerminalSession } from "../src/shared/terminal";
import { loadToken } from "../src/bun/host-paths";
import { type HostClient, type KeptTerminal, createHostClient, hostScope, hostScriptPath, scopeWords, spawnHostProcess, stopHostAt } from "../src/bun/kept-sessions";
import { startBunTerminal } from "../src/bun/pseudo-terminal";
import { type SessionHost, createSessionHost } from "../src/bun/session-host-core";
import { until } from "./support/runtime";

const linux = process.platform === "linux";
const id = "6f1c2a3e-1111-4222-8333-444455556666";
const other = "6f1c2a3e-1111-4222-8333-777788889999";
const env = { PATH: process.env.PATH ?? "/usr/bin:/bin", TERM: "xterm-256color" };

const record = (sessionId: string, extra: Partial<TerminalSession> = {}): TerminalSession => ({
	id: sessionId, kind: "terminal", name: "Terminal 1", repository: "/repo", worktree: "wt", path: "/tmp", shell: "/bin/sh", command: "/bin/sh",
	state: { kind: "running" }, status: null, children: [], ...extra,
});

const request = (sessionId: string, script: string, extra: object = {}) => ({
	id: sessionId, argv: ["/bin/sh", "-c", script], cwd: "/tmp", env, cols: 80, rows: 24, session: record(sessionId), statusFile: false, ...extra,
});

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

describe("starting the host process", () => {
	test("runs detached in the home folder, not the app's own folder, with the socket and the given environment", () => {
		const seen: Array<{ argv: string[]; options: { cwd: string; detached: boolean; env: Record<string, string | undefined> } }> = [];
		let unreffed = 0;
		spawnHostProcess("/run/x/host.sock", { A: "b" }, undefined, (argv, options) => {
			seen.push({ argv, options });
			return { unref: () => void (unreffed += 1) };
		});
		expect(seen[0]!.options.cwd).toBe(homedir());
		expect(seen[0]!.options.detached).toBe(true);
		expect(seen[0]!.options.env).toEqual({ A: "b" });
		expect(seen[0]!.argv.slice(-2)).toEqual(["--socket", "/run/x/host.sock"]);
		expect(unreffed).toBe(1);
	});

	test("runs in a systemd scope of its own when one can be made, the scope's words first (issue 953)", () => {
		const seen: string[][] = [];
		spawnHostProcess("/run/x/host.sock", { A: "b" }, undefined, argv => (seen.push(argv), { unref: () => undefined }), () => scopeWords("/usr/bin/systemd-run"));
		expect(seen[0]!.slice(0, 10)).toEqual(["/usr/bin/systemd-run", "--user", "--scope", "--collect", "--quiet", "-p", "OOMPolicy=continue", "--description=Timber session host", "--", process.execPath]);
		expect(seen[0]!.slice(-2)).toEqual(["--socket", "/run/x/host.sock"]);
	});
});

// The scope is Linux only, and these use shell scripts as systemd-run, which Windows does not run.
describe.skipIf(process.platform === "win32")("the host's systemd scope (issue 953)", () => {
	test("is asked for on Linux only, with systemd-run on the path, once per environment", () => {
		const folder = mkdtempSync(join(tmpdir(), "scope-"));
		try {
			const systemdRun = join(folder, "systemd-run");
			writeFileSync(systemdRun, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
			const asked: string[] = [];
			const check = (path: string) => (asked.push(path), true);
			const environment = { PATH: folder, XDG_RUNTIME_DIR: "/run/user/9" };
			expect(hostScope(environment, "darwin", check)).toEqual([]);
			expect(hostScope({ PATH: join(folder, "none") }, "linux", check)).toEqual([]);
			expect(asked).toEqual([]);
			expect(hostScope(environment, "linux", check)).toEqual(scopeWords(systemdRun));
			expect(hostScope(environment, "linux", check)).toEqual(scopeWords(systemdRun));
			expect(asked).toEqual([systemdRun]);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

	test("is none when systemd-run cannot make it, as without a user manager to reach", () => {
		const folder = mkdtempSync(join(tmpdir(), "scope-"));
		try {
			writeFileSync(join(folder, "systemd-run"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
			expect(hostScope({ PATH: folder }, "linux")).toEqual([]);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});
});

describe("finding the host's script", () => {
	test("is the built script beside the main bundle, or from source the TypeScript one", () => {
		const root = mkdtempSync(join(tmpdir(), "ks-"));
		try {
			expect(hostScriptPath(root)).toBe(join(root, "session-host.ts"));
			writeFileSync(join(root, "session-host.js"), "");
			expect(hostScriptPath(root)).toBe(join(root, "session-host.js"));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe.skipIf(!linux)("the app's client of the session host", () => {
	let root: string;
	let socketPath: string;
	let tokenFile: string;
	let host: SessionHost | null;
	let spawned: number;
	let clients: HostClient[];
	const pids: number[] = [];

	/** The host the client starts: in this process, as the entry starts it in its own. */
	function startHost(): void {
		spawned += 1;
		host = createSessionHost({ socketPath, token: loadToken(tokenFile), folder: root, startTerminal: startBunTerminal, closeMilliseconds: 300 });
		void host.listen();
	}

	function makeClient(extra: Partial<Parameters<typeof createHostClient>[0]> = {}): HostClient {
		const client = createHostClient({ socketPath, tokenFile, spawnHost: startHost, startupMilliseconds: 3000, ...extra });
		clients.push(client);
		return client;
	}

	async function open(client: HostClient, script: string, sessionId = id): Promise<{ terminal: KeptTerminal; text: () => string }> {
		let text = "";
		const terminal = await client.start(request(sessionId, script), data => void (text += data));
		pids.push(terminal.pid);
		return { terminal, text: () => text };
	}

	beforeEach(() => {
		root = mkdtempSync("/tmp/ks-");
		socketPath = join(root, "h.sock");
		tokenFile = join(root, "token");
		host = null;
		spawned = 0;
		clients = [];
	});

	afterEach(async () => {
		for (const client of clients) client.detach();
		await host?.stopAll();
		for (const pid of pids.splice(0)) if (alive(pid)) process.kill(pid, "SIGKILL");
		rmSync(root, { recursive: true, force: true });
	});

	test("with no host there, attaching answers at once with none, and starts nothing", async () => {
		const client = makeClient();
		const began = Date.now();
		expect(await client.attach()).toBeNull();
		expect(Date.now() - began).toBeLessThan(200);
		expect(spawned).toBe(0);
		expect(client.count()).toBe(0);
	});

	test("starting a session starts the host once, and gives a program that writes, resizes, and ends like one the app owns", async () => {
		const client = makeClient();
		const { terminal, text } = await open(client, "echo ready; exec cat");
		await open(client, "sleep 30", other);
		expect(spawned).toBe(1);
		expect(client.count()).toBe(2);
		expect(terminal.pid).toBeGreaterThan(0);
		expect(terminal.ended()).toBeNull();
		expect(await until(() => text().includes("ready"))).toBe(true);
		terminal.write("typed\n");
		expect(await until(() => text().includes("typed"))).toBe(true);
		terminal.resize(100, 30);
		await terminal.closeAndWait();
		expect(await until(() => !alive(terminal.pid))).toBe(true);
		expect(terminal.ended()).toEqual({ exitCode: null, signal: null });
		await terminal.exited;
		await terminal.drained;
		// What an ended session is sent is dropped.
		terminal.write("late\n");
		expect(client.count()).toBe(1);
	});

	test("a program that ends by itself says how, and what it left in its session", async () => {
		const client = makeClient();
		const { terminal, text } = await open(client, "echo bye; exit 3");
		await terminal.exited;
		expect(terminal.ended()).toEqual({ exitCode: 3, signal: null });
		expect(Array.isArray(terminal.leftovers())).toBe(true);
		expect(text()).toContain("bye");
		terminal.dismiss();
		expect(await until(() => host?.count() === 0)).toBe(true);
	});

	test("a start the host refuses rejects with its words", async () => {
		const client = makeClient();
		await client.ensure();
		const bad = { ...request(id, ""), argv: ["/nonexistent/program"] };
		await expect(client.start(bad, () => {})).rejects.toThrow();
		await open(client, "sleep 30", other);
		await expect(open(client, "sleep 30", other)).rejects.toThrow("already kept");
	});

	test("survives the app: the next client lists the session, gets what printed meanwhile, and its program goes on", async () => {
		const first = makeClient();
		const before = await open(first, "n=0; while true; do n=$((n+1)); echo tick-$n; sleep 0.1; done");
		expect(await until(() => before.text().includes("tick-2"))).toBe(true);
		first.detach();
		await Bun.sleep(500);
		expect(alive(before.terminal.pid)).toBe(true);
		const second = makeClient();
		const attached = await second.attach();
		expect(attached).not.toBeNull();
		expect(attached!.sessions.map(kept => kept.id)).toEqual([id]);
		const kept = attached!.sessions[0]!;
		expect(kept.pid).toBe(before.terminal.pid);
		expect(kept.replay.length).toBe(kept.bytes);
		const last = Math.max(...[...kept.replay.matchAll(/tick-(\d+)/g)].map(match => Number(match[1])));
		expect(last).toBeGreaterThan(5);
		expect(second.count()).toBe(1);
		// Output that comes before anything takes the session over is kept for it, and nothing is dropped.
		await Bun.sleep(300);
		let text = "";
		const terminal = second.adopt(kept, data => void (text += data));
		expect(terminal.pid).toBe(kept.pid);
		expect(terminal.ended()).toBeNull();
		expect(text).toContain(`tick-${last + 1}`);
		expect(await until(() => text.includes(`tick-${last + 4}`))).toBe(true);
		await terminal.closeAndWait();
	});

	test("an app newer than the host reattaches, gets the replay, types into the shell, and closes it, in the host's version", async () => {
		const first = makeClient();
		const before = await open(first, "echo before-update; exec cat");
		expect(await until(() => before.text().includes("before-update"))).toBe(true);
		first.detach();
		const newer = makeClient({ protocolVersion: PROTOCOL_VERSION + 1 });
		const attached = await newer.attach();
		expect(attached).not.toBeNull();
		expect(newer.otherVersion()).toBe(false);
		expect(newer.hostVersion()).toBe(PROTOCOL_VERSION);
		const kept = attached!.sessions[0]!;
		expect(kept.id).toBe(id);
		expect(kept.replay).toContain("before-update");
		let text = "";
		const terminal = newer.adopt(kept, data => void (text += data));
		terminal.write("typed after the update\n");
		expect(await until(() => text.includes("typed after the update"))).toBe(true);
		await terminal.closeAndWait();
		expect(await until(() => !alive(before.terminal.pid))).toBe(true);
		expect(newer.count()).toBe(0);
	});

	test("an ended session is adopted as ended, with its exit and what it left", async () => {
		const first = makeClient();
		const { terminal } = await open(first, "echo done-here; exit 7");
		await terminal.exited;
		first.detach();
		const second = makeClient();
		const attached = (await second.attach())!;
		const kept = attached.sessions[0]!;
		expect(kept.exit).toEqual({ exitCode: 7, signal: null });
		expect(kept.replay).toContain("done-here");
		const adopted = second.adopt(kept, () => {});
		expect(adopted.ended()).toEqual({ exitCode: 7, signal: null });
		await adopted.exited;
		expect(adopted.leftovers()).toEqual(kept.leftovers);
	});

	test("an app that takes over leaves the first told it lost the sessions", async () => {
		const first = makeClient();
		const lost: string[] = [];
		first.onLost(reason => void lost.push(reason));
		await open(first, "sleep 30");
		const second = makeClient();
		expect(await second.attach()).not.toBeNull();
		expect(await until(() => lost.length === 1)).toBe(true);
		expect(lost).toEqual(["taken"]);
		expect(first.count()).toBe(0);
	});

	test("a host that goes away is told apart from one that was taken over, and stopping all is no loss", async () => {
		const first = makeClient();
		const reasons: string[] = [];
		first.onLost(reason => void reasons.push(reason));
		await open(first, "sleep 30");
		await host!.stopAll();
		expect(await until(() => reasons.length === 1)).toBe(true);
		expect(reasons).toEqual(["died"]);
		const second = makeClient();
		const again: string[] = [];
		second.onLost(reason => void again.push(reason));
		await open(second, "sleep 30");
		expect(await second.stopAll()).toEqual({ outcome: "stopped", count: 1 });
		await Bun.sleep(100);
		expect(again).toEqual([]);
	});

	test("stopping a host from outside, as `session-host --stop-all` does, is not taken for another app attaching", async () => {
		const first = makeClient();
		const reasons: string[] = [];
		first.onLost(reason => void reasons.push(reason));
		await open(first, "sleep 30");
		expect(await stopHostAt(socketPath, loadToken(tokenFile), 3000)).toEqual({ outcome: "stopped", count: 1 });
		expect(await until(() => reasons.length === 1)).toBe(true);
		expect(reasons).toEqual(["died"]);
	});

	test("a host too old for the app is left as it was: the app never asks to attach, and says it is of another version", async () => {
		const seen: ClientMessage[] = [];
		const reader = createFrameReader();
		writeFileSync(tokenFile, `${"d".repeat(64)}\n`, { mode: 0o600 });
		const old = Bun.listen({
			unix: socketPath,
			socket: {
				data(socket, bytes) {
					for (const frame of reader.push(bytes)) {
						const message = parseClientMessage(frame);
						if (message) seen.push(message);
						if (message?.type === "hello") socket.write(encodeProtocolMessage({ type: "hello", version: MIN_HOST_VERSION - 1, handoffFolder: null, statusFolder: null, sessions: [], handoffs: [], show: null }));
					}
				},
			},
		});
		try {
			const client = makeClient();
			expect(await client.attach()).toBeNull();
			await Bun.sleep(100);
			expect(seen.map(message => message.type)).toEqual(["hello"]);
			expect(client.otherVersion()).toBe(true);
			expect(spawned).toBe(0);
		} finally {
			old.stop(true);
		}
	});

	test("sessions found by a connect that is not the launch attach are handed to be taken over, and counted", async () => {
		const first = makeClient();
		await open(first, "sleep 30");
		first.detach();
		const second = makeClient();
		const found: string[][] = [];
		second.onAttached(attached => void found.push(attached.sessions.map(session => session.id)));
		await second.look();
		expect(found).toEqual([[id]]);
		expect(second.count()).toBe(1);
		// Already attached: nothing to look for.
		await second.look();
		expect(found.length).toBe(1);
	});

	test("a session's carry is kept at the host and comes back in the next hello, with its size", async () => {
		const first = makeClient();
		const { terminal } = await open(first, "sleep 30");
		const carry = { agent: "Claude", resumable: "claude" as const, conversation: "c-1", conversationFolder: "/h/.claude", typed: null, startedAt: 99 };
		terminal.meta(record(id), carry);
		terminal.resize(120, 33);
		await Bun.sleep(100);
		first.detach();
		const attached = (await makeClient().attach())!;
		expect(attached.sessions[0]!.carry).toEqual(carry);
		expect([attached.sessions[0]!.cols, attached.sessions[0]!.rows]).toEqual([120, 33]);
	});

	test("a hook line, a task line, and a handoff reach the app that is attached", async () => {
		const client = makeClient();
		const lines: Array<[string, StatusFileLine]> = [];
		const handoffs: WorktreeHandoff[] = [];
		client.onHook((session, line) => void lines.push([session, line]));
		client.onHandoff(handoff => void handoffs.push(handoff));
		await client.ensure();
		// Attached already: a launch attach now makes no second connection.
		expect(await client.attach()).toBeNull();
		const folders = client.folders();
		const attached = { statusFolder: folders.status, handoffFolder: folders.handoff };
		expect(attached.statusFolder).not.toBeNull();
		const first = await client.start(request(id, "sleep 30", { statusFile: true }), () => {});
		pids.push(first.pid);
		appendFileSync(join(attached.statusFolder!, id), "agent=cursor:event=stop\n");
		expect(await until(() => lines.length === 1)).toBe(true);
		expect(lines[0]).toEqual([id, { agent: "cursor", event: "stop" }]);
		appendFileSync(join(attached.statusFolder!, id), "id=advisor-review:state=working\n");
		expect(await until(() => lines.length === 2)).toBe(true);
		const task = { id: "advisor-review", state: "working" as const, kind: null, progress: null, app: null, title: null, message: null };
		expect(lines[1]).toEqual([id, { task, text: "id=advisor-review:state=working" }]);
		const record = JSON.stringify({ schemaVersion: 1, command: "new", repository: { primaryWorktreeRoot: "/repo" }, worktree: { path: "/repo-w/x", branch: "x" }, agent: false });
		writeFileSync(join(attached.handoffFolder!, "a.json"), record);
		expect(await until(() => handoffs.length === 1)).toBe(true);
		expect(handoffs[0]).toEqual({ repository: "/repo", worktree: "/repo-w/x", agent: false });
	});

	test("stopping all ends every session and the host, and answers how many", async () => {
		const client = makeClient();
		const one = await open(client, "sleep 40");
		const two = await open(client, "sleep 41", other);
		expect(await client.stopAll()).toEqual({ outcome: "stopped", count: 2 });
		expect(alive(one.terminal.pid) || alive(two.terminal.pid)).toBe(false);
		await host!.ended;
		expect(client.count()).toBe(0);
		// With no host there is nothing to stop.
		expect(await client.stopAll()).toEqual({ outcome: "stopped", count: 0 });
	});

	test("a hello that comes after the attach limit is not lost: it is taken over when it comes, and a start waits for it", async () => {
		const reader = createFrameReader();
		writeFileSync(tokenFile, `${"c".repeat(64)}\n`, { mode: 0o600 });
		const away = Bun.listen({
			unix: socketPath,
			socket: {
				data(socket, bytes) {
					for (const frame of reader.push(bytes)) {
						const type = parseClientMessage(frame)?.type;
						// The hello that takes nothing comes at once; the full one, after the attach, only late.
						if (type === "hello") socket.write(encodeProtocolMessage({ type: "hello", version: PROTOCOL_VERSION, handoffFolder: "/h", statusFolder: "/s", sessions: [], handoffs: [], show: null }));
						if (type === "attach") {
							setTimeout(() => socket.write(encodeProtocolMessage({ type: "hello", version: PROTOCOL_VERSION, handoffFolder: "/h", statusFolder: "/s", sessions: [], handoffs: [{ repository: "/r", worktree: "/r-w", agent: false }], show: "late-show" })), 300);
						}
					}
				},
			},
		});
		try {
			const client = makeClient({ attachMilliseconds: 100 });
			const found: Array<string | null> = [];
			const handoffs: string[] = [];
			/** Whether the sessions had been taken over when each record came: it names one of them (issue 1475). */
			const after: number[] = [];
			client.onAttached(attached => void found.push(attached.show));
			client.onHandoff(handoff => {
				handoffs.push(handoff.worktree);
				after.push(found.length);
			});
			expect(await client.attach()).toBeNull();
			expect(found).toEqual([]);
			await client.slow();
			expect(found).toEqual(["late-show"]);
			expect(handoffs).toEqual(["/r-w"]);
			expect(after).toEqual([1]);
			expect(client.folders()).toEqual({ handoff: "/h", status: "/s" });
			// Attached now: a start finds the link and starts no host.
			await client.ensure();
			expect(spawned).toBe(0);
		} finally {
			away.stop(true);
		}
	});

	test("a session started after the hello has no replay promised: the host's first one catches the app up, and is not taken for the greeting's", async () => {
		const reader = createFrameReader();
		writeFileSync(tokenFile, `${"c".repeat(64)}\n`, { mode: 0o600 });
		const hello = () => encodeProtocolMessage({ type: "hello", version: PROTOCOL_VERSION, handoffFolder: "/h", statusFolder: "/s", sessions: [], handoffs: [], show: null });
		const fake = Bun.listen({
			unix: socketPath,
			socket: {
				data(socket, bytes) {
					for (const frame of reader.push(bytes)) {
						const message = parseClientMessage(frame);
						if (message?.type === "hello" || message?.type === "attach") socket.write(hello());
						if (message?.type === "start") {
							const started = message.id;
							socket.write(encodeProtocolMessage({ type: "started", id: started, pid: process.pid }));
							// Once the app has the session, so each part reaches it as it comes.
							setTimeout(() => {
								socket.write(encodeProtocolMessage({ type: "output", id: started, data: "first" }));
								// The app fell behind: what the host kept comes in one part, to replace what the app has.
								socket.write(encodeProtocolMessage({ type: "replay", id: started, data: "first and the rest", resync: true }));
								socket.write(encodeProtocolMessage({ type: "output", id: started, data: ", then more" }));
							}, 100);
						}
					}
				},
			},
		});
		try {
			const client = makeClient();
			expect((await client.attach())?.sessions).toEqual([]);
			const got: Array<[string, boolean]> = [];
			await client.start(request(id, "exec sleep 50"), (text, resync = false) => void got.push([text, resync]));
			expect(await until(() => got.length === 3)).toBe(true);
			expect(got).toEqual([["first", false], ["first and the rest", true], [", then more", false]]);
			expect(spawned).toBe(0);
		} finally {
			fake.stop(true);
		}
	});

	test("the settings it was given are sent to each host it connects to", async () => {
		const client = makeClient();
		client.settings({ alerts: { notify: true, notifyStates: ["done"], sounds: { "needs-you": null, done: null, error: null, crashed: null } }, searchPath: "/bin", cacheFolder: "/tmp/c", launch: null });
		const seen: ClientMessage[] = [];
		// A host that only listens: the message after hello is the settings.
		const reader = createFrameReader();
		writeFileSync(tokenFile, `${"a".repeat(64)}\n`, { mode: 0o600 });
		const away = Bun.listen({
			unix: socketPath,
			socket: {
				data(socket, bytes) {
					for (const frame of reader.push(bytes)) {
						const message = parseClientMessage(frame);
						if (message) seen.push(message);
						if (message?.type === "hello" || message?.type === "attach") socket.write(encodeProtocolMessage({ type: "hello", version: PROTOCOL_VERSION, handoffFolder: null, statusFolder: null, sessions: [], handoffs: [], show: null }));
					}
				},
			},
		});
		try {
			expect(await client.attach()).not.toBeNull();
			expect(await until(() => seen.some(message => message.type === "settings"))).toBe(true);
			expect(seen[0]).toMatchObject({ type: "hello", version: PROTOCOL_VERSION, token: "a".repeat(64) });
			expect(seen[1]).toEqual({ type: "attach" });
			expect(seen.find(message => message.type === "settings")).toMatchObject({ searchPath: "/bin", cacheFolder: "/tmp/c", launch: null });
		} finally {
			client.detach();
			away.stop(true);
		}
	});

	describe("a host this app does not speak to", () => {
		let server: { stop(close?: boolean): void };
		let stopped: boolean;

		beforeEach(() => {
			stopped = false;
			writeFileSync(tokenFile, `${"b".repeat(64)}\n`, { mode: 0o600 });
			const reader = createFrameReader();
			server = Bun.listen({
				unix: socketPath,
				socket: {
					data(socket, bytes) {
						for (const frame of reader.push(bytes)) {
							const message = parseClientMessage(frame);
							if (message?.type === "hello") socket.write(encodeFutureHello());
							if (message?.type === "stop-all") {
								stopped = true;
								socket.end();
							}
						}
					},
				},
			});
		});
		afterEach(() => {
			server.stop(true);
			futureSessions = [{ id }, { id: other }];
			futureVersion = 99;
		});

		/** A hello as a future host, or one too old, sends it: its version, and only the frozen list. */
		let futureSessions: Array<{ id: string }> = [{ id }, { id: other }];
		let futureVersion = 99;
		function encodeFutureHello(): Uint8Array {
			const head = new TextEncoder().encode(JSON.stringify({ type: "hello", version: futureVersion, sessions: futureSessions, novel: true }));
			const out = new Uint8Array(8 + head.length);
			new DataView(out.buffer).setUint32(0, head.length);
			out.set(head, 8);
			return out;
		}

		test("one that holds no session still stops a start at once, with no host started and no wait", async () => {
			futureSessions = [];
			const client = makeClient();
			expect(await client.attach()).toBeNull();
			expect(client.foreign()).toBe(0);
			expect(client.otherVersion()).toBe(true);
			const began = Date.now();
			await expect(client.ensure()).rejects.toThrow("newer than this Timber");
			expect(Date.now() - began).toBeLessThan(1500);
			expect(spawned).toBe(0);
		});

		test("is counted and never attached to, no session starts beside it, and it can be stopped", async () => {
			const client = makeClient();
			expect(await client.attach()).toBeNull();
			expect(client.foreign()).toBe(2);
			expect(client.count()).toBe(0);
			await expect(client.ensure()).rejects.toThrow("newer than this Timber");
			expect(spawned).toBe(0);
			expect(await client.stopAll()).toEqual({ outcome: "stopped", count: 2 });
			expect(stopped).toBe(true);
			expect(await stopHostAt(join(root, "none.sock"), "x")).toEqual({ outcome: "stopped", count: 0 });
		});

		test("one too old to attach to is said to be too old, and Stop all still reaches it", async () => {
			futureVersion = 1;
			const client = makeClient();
			expect(await client.attach()).toBeNull();
			expect(client.otherVersion()).toBe(true);
			expect(client.foreign()).toBe(2);
			await expect(client.ensure()).rejects.toThrow("too old for this Timber");
			expect(spawned).toBe(0);
			expect(await client.stopAll()).toEqual({ outcome: "stopped", count: 2 });
			expect(stopped).toBe(true);
		});
	});
});

describe.skipIf(!linux)("records that came while the app was away", () => {
	test("a client that connects only to start a session hands them to its listeners, since nothing else takes them", async () => {
		const root = mkdtempSync(join(tmpdir(), "ks-"));
		const socketPath = join(root, "h.sock");
		const tokenFile = join(root, "token");
		let host: SessionHost | null = null;
		const clients: HostClient[] = [];
		const make = () => {
			const client = createHostClient({
				socketPath, tokenFile, startupMilliseconds: 3000,
				spawnHost: () => {
					host = createSessionHost({ socketPath, token: loadToken(tokenFile), folder: root, startTerminal: startBunTerminal, closeMilliseconds: 300 });
					void host.listen();
				},
			});
			clients.push(client);
			return client;
		};
		try {
			const first = make();
			const terminal = await first.start(request(id, "sleep 30"), () => {});
			const attached = await (async () => {
				first.detach();
				const second = make();
				return second.attach();
			})();
			expect(attached).not.toBeNull();
			const folder = attached!.handoffFolder!;
			clients.at(-1)!.detach();
			await Bun.sleep(100);
			writeFileSync(join(folder, "a.json"), JSON.stringify({ schemaVersion: 1, command: "new", repository: { primaryWorktreeRoot: "/repo" }, worktree: { path: "/repo-w/feature", branch: "feature" }, agent: true }));
			await Bun.sleep(300);
			const third = make();
			const heard: WorktreeHandoff[] = [];
			third.onHandoff(handoff => heard.push(handoff));
			await third.ensure();
			expect(heard).toEqual([{ repository: "/repo", worktree: "/repo-w/feature", agent: true }]);
			expect(third.folders().handoff).toBe(folder);
			expect(third.folders().status).not.toBeNull();
			void terminal;
		} finally {
			for (const client of clients) client.detach();
			await (host as SessionHost | null)?.stopAll();
			rmSync(root, { recursive: true, force: true });
		}
	});
});

