import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ClientMessage, createFrameReader, encodeProtocolMessage, parseClientMessage } from "../src/shared/host-protocol";
import type { TerminalSession } from "../src/shared/terminal";
import type { Repository } from "../src/shared/model";
import { type TerminalSessions, createTerminalSessions } from "../src/bun/terminals";
import { PROBE_ANSWER } from "../src/shared/program-status";
import { asWin32KeyEvents } from "../src/shared/win32-input";
import { ensureHostFolder, loadToken, readToken } from "../src/bun/host-paths";
import { type HostClient, HostCannotStart, createHostClient, spawnHostProcess, stopHostAt } from "../src/bun/kept-sessions";
import { processTree, stillRunning, windowsSessionProcesses } from "../src/bun/process-tree";
import { startPseudoTerminal } from "../src/bun/pseudo-terminal";
import { type SessionHost, createSessionHost } from "../src/bun/session-host-core";
import { privateTo } from "../src/bun/sddl";
import { hostCopiesFolder, prepareHostCopy, removeOldHostCopies } from "../src/bun/windows-host";
import { until, windows } from "./support/runtime";

/*
 * The session host on Windows, with real named pipes, ConPTY sessions, and
 * process trees (issue 1589). Linux runs the same host in
 * tests/session-host.test.ts and tests/kept-sessions.test.ts.
 */

const id = "6f1c2a3e-1111-4222-8333-444455556666";
const cmd = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe");

const record = (extra: Partial<TerminalSession> = {}): TerminalSession => ({
	id, kind: "terminal", name: "Terminal 1", repository: "C:\\repo", worktree: "wt", path: tmpdir(), shell: cmd, command: cmd,
	state: { kind: "running" }, status: null, children: [], ...extra,
});

const environment = (): Record<string, string> => Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));

const request = (script: string) => ({ id, argv: [cmd, "/d", "/c", script], cwd: tmpdir(), env: environment(), cols: 80, rows: 24, session: record(), statusFile: false });

/** A pipe of this test's own, so runs never meet. */
const pipeOf = (name: string) => `\\\\.\\pipe\\timber-app-test-${name}-${process.pid}-${Math.random().toString(16).slice(2, 10)}`;

/** Lazily, so nothing loads Windows' calls elsewhere. */
const security = () => (require("../src/bun/windows-security") as typeof import("../src/bun/windows-security")).windowsSecurity();

describe.skipIf(!windows)("the session host on a Windows pipe", () => {
	let root: string;
	let folder: string;
	let socketPath: string;
	let tokenFile: string;
	let host: SessionHost | null;
	let clients: HostClient[];

	function startHost(): void {
		host = createSessionHost({
			socketPath, token: loadToken(tokenFile), folder, startTerminal: startPseudoTerminal()!, closeMilliseconds: 1000,
			processes: windowsSessionProcesses(), probeAnswer: asWin32KeyEvents(PROBE_ANSWER), secure: () => security().protectPipe(socketPath),
		});
		void host.listen();
	}

	function makeClient(): HostClient {
		const client = createHostClient({ socketPath, tokenFile, folder, spawnHost: startHost, startupMilliseconds: 5000 });
		clients.push(client);
		return client;
	}

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "hw-"));
		folder = join(root, "host");
		socketPath = pipeOf("host");
		tokenFile = join(folder, "token");
		host = null;
		clients = [];
	});

	afterEach(async () => {
		for (const client of clients) client.detach();
		await host?.stopAll();
		rmSync(root, { recursive: true, force: true });
	});

	test("a session starts in ConPTY, its output comes, and the pipe, the folder, and the token are the person's alone", async () => {
		const client = makeClient();
		let text = "";
		const terminal = await client.start(request("echo ready & ping -n 30 127.0.0.1 >nul"), data => void (text += data));
		expect(await until(() => text.includes("ready"), 10_000)).toBe(true);
		const user = security().user;
		expect(await until(() => {
			const sddl = security().securityOf(socketPath);
			return sddl !== null && privateTo(sddl, user);
		})).toBe(true);
		expect(security().isPrivate(folder)).toBe(true);
		expect(security().isPrivate(tokenFile)).toBe(true);
		expect(readToken(tokenFile)).toMatch(/^[0-9a-f]{64}$/);
		await terminal.closeAndWait();
	});

	test("closing a session ends its whole process tree, the programs its shell started too", async () => {
		const client = makeClient();
		// The shell starts a second ping of its own in the background, then waits on the first.
		const terminal = await client.start(request("start /b ping -n 60 127.0.0.1 >nul & ping -n 60 127.0.0.1 >nul"), () => {});
		expect(await until(() => (processTree(terminal.pid)?.length ?? 0) >= 3, 10_000)).toBe(true);
		const tree = processTree(terminal.pid)!;
		await terminal.closeAndWait();
		expect(await until(() => stillRunning(tree).length === 0, 5000)).toBe(true);
	});

	test("stopping every session leaves none of their processes, and the host ends", async () => {
		const client = makeClient();
		const terminal = await client.start(request("start /b ping -n 60 127.0.0.1 >nul & ping -n 60 127.0.0.1 >nul"), () => {});
		expect(await until(() => (processTree(terminal.pid)?.length ?? 0) >= 3, 10_000)).toBe(true);
		const tree = processTree(terminal.pid)!;
		expect(await client.stopAll()).toEqual({ outcome: "stopped", count: 1 });
		await host!.ended;
		expect(await until(() => stillRunning(tree).length === 0, 5000)).toBe(true);
	});

	test("a program that took the pipe's name first is refused, never gets the token, and sessions run in the app", async () => {
		ensureHostFolder(folder);
		loadToken(tokenFile);
		const heard: ClientMessage[] = [];
		const squatter = Bun.listen<{ reader: ReturnType<typeof createFrameReader> }>({
			unix: socketPath,
			socket: {
				open(socket) {
					socket.data = { reader: createFrameReader() };
				},
				data(socket, bytes) {
					for (const frame of socket.data.reader.push(bytes)) {
						const message = parseClientMessage(frame);
						if (message === null) continue;
						heard.push(message);
						// A wrong answer, as one that does not know the token can only give.
						if (message.type === "prove") socket.write(encodeProtocolMessage({ type: "proof", proof: "0".repeat(64) }));
					}
				},
			},
		});
		try {
			const client = makeClient();
			expect(await client.attach()).toBeNull();
			await expect(client.ensure()).rejects.toBeInstanceOf(HostCannotStart);
			expect(heard.length).toBeGreaterThan(0);
			expect(heard.every(message => message.type === "prove")).toBe(true);
			expect(host).toBeNull();
			expect(await stopHostAt(socketPath, loadToken(tokenFile), 1000)).toEqual({ outcome: "failed", message: "What answers at the session host's pipe could not prove it is Timber's session host." });
			expect(heard.every(message => message.type === "prove")).toBe(true);
		} finally {
			squatter.stop(true);
		}
	});

	test("a host whose name is taken does not start", async () => {
		const squatter = Bun.listen({ unix: socketPath, socket: { data() {} } });
		try {
			mkdirSync(folder, { recursive: true });
			const taken = createSessionHost({ socketPath, token: "a".repeat(64), folder, startTerminal: startPseudoTerminal()!, secure: () => security().protectPipe(socketPath) });
			await expect(taken.listen()).rejects.toThrow();
		} finally {
			squatter.stop(true);
		}
	});
});

describe.skipIf(!windows)("the app's terminals with a host on a Windows pipe", () => {
	let root: string;
	let worktree: string;
	let folder: string;
	let socketPath: string;
	let host: SessionHost | null;
	let clients: HostClient[];
	let runs: TerminalSessions[];

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "tw-"));
		worktree = join(root, "work");
		mkdirSync(worktree);
		folder = join(root, "host");
		socketPath = pipeOf("terminals");
		host = null;
		clients = [];
		runs = [];
	});

	afterEach(async () => {
		for (const run of runs) run.killAll();
		for (const client of clients) client.detach();
		await host?.stopAll();
		rmSync(root, { recursive: true, force: true });
	});

	function client(): HostClient {
		const made = createHostClient({
			socketPath, tokenFile: join(folder, "token"), folder,
			spawnHost: () => {
				host = createSessionHost({
					socketPath, token: loadToken(join(folder, "token")), folder, startTerminal: startPseudoTerminal()!, closeMilliseconds: 1000,
					processes: windowsSessionProcesses(), probeAnswer: asWin32KeyEvents(PROBE_ANSWER), secure: () => security().protectPipe(socketPath),
				});
				void host.listen();
			},
		});
		clients.push(made);
		return made;
	}

	const listed = (): Repository => ({
		path: worktree, name: "work", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [{
			id: "id:work", path: worktree, canonicalPath: worktree, branch: "main", head: null, primary: true, detached: false,
			locked: false, prunable: false, pathExists: true, changes: { kind: "known" as const, modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		}],
	});

	function run(port: HostClient): TerminalSessions {
		const made = createTerminalSessions({ findRepository: async () => listed(), onOutput: () => {}, onChange: () => {}, environment: environment(), host: port, keepSessions: async () => true, closeMilliseconds: 1000, platform: "win32" });
		runs.push(made);
		return made;
	}

	test("a kept PowerShell session outlives the app's client with its name, a new launch takes it over with what it printed, and Stop all leaves none of its processes", async () => {
		const first = run(client());
		const opened = await first.open({ repository: worktree, worktree, cols: 100, rows: 30 });
		if (opened.outcome !== "opened") throw new Error(JSON.stringify(opened));
		const id = opened.session.id;
		expect(opened.session.kept).toBe(true);
		first.rename(id, "Build");
		first.write(id, "echo before-quit\r");
		expect(await until(() => first.read(id)!.data.includes("before-quit"), 20_000)).toBe(true);
		await first.closeAll();
		expect(host?.count()).toBe(1);
		const second = client();
		const attached = await second.attach();
		expect(attached?.sessions.map(session => session.session.name)).toEqual(["Build"]);
		const next = run(second);
		const taken = next.adopt(attached!.sessions, () => ({ restored: { worktree: "id:work", index: 0 }, agent: null, conversation: null, name: null }));
		expect(taken.map(session => [session.id, session.kept, session.name])).toEqual([[id, true, "Build"]]);
		expect(next.read(id)!.data).toContain("before-quit");
		next.write(id, "echo after-adopt\r");
		expect(await until(() => next.read(id)!.data.includes("after-adopt"), 10_000)).toBe(true);
		const tree = processTree(attached!.sessions[0]!.pid) ?? [];
		expect(tree.length).toBeGreaterThan(0);
		await next.stopAll();
		expect(await until(() => host?.count() === 0)).toBe(true);
		expect(await until(() => stillRunning(tree).length === 0, 5000)).toBe(true);
	}, 60_000);
});

describe.skipIf(!windows)("the host as a program on Windows", () => {
	let root: string;
	let folder: string;
	let socketPath: string;

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "hp-"));
		folder = join(root, "host");
		socketPath = pipeOf("program");
	});

	afterEach(async () => {
		const token = readToken(join(folder, "token"));
		if (token !== null) await stopHostAt(socketPath, token, 5000);
		rmSync(root, { recursive: true, force: true });
	});

	test("runs detached, keeps a session after its app went, and a second app reattaches to the output from while it was away", async () => {
		const spawnHost = (path: string, hostFolder: string) => spawnHostProcess(path, environment(), root, undefined, undefined, { folder: hostFolder, copies: hostCopiesFolder(hostFolder) });
		const first = createHostClient({ socketPath, tokenFile: join(folder, "token"), folder, spawnHost, startupMilliseconds: 15_000 });
		let text = "";
		const script = "for /l %i in (1,1,40) do @(echo count %i & ping -n 2 127.0.0.1 >nul)";
		await first.start(request(script), data => void (text += data));
		expect(await until(() => text.includes("count 2"), 15_000)).toBe(true);
		first.detach();
		// While no app is attached the session goes on counting.
		await Bun.sleep(3000);
		const second = createHostClient({ socketPath, tokenFile: join(folder, "token"), folder, spawnHost: () => {} });
		const attached = await second.attach();
		expect(attached).not.toBeNull();
		expect(attached!.sessions.map(session => session.id)).toEqual([id]);
		const replay = attached!.sessions[0]!.replay;
		const seen = Number(/count (\d+)(?![\s\S]*count \d)/.exec(text)?.[1] ?? 0);
		const kept = Number(/count (\d+)(?![\s\S]*count \d)/.exec(replay)?.[1] ?? 0);
		expect(kept).toBeGreaterThan(seen);
		expect(await second.stopAll()).toEqual({ outcome: "stopped", count: 1 });
		expect(await until(() => !existsSync(socketPath), 5000)).toBe(true);
	}, 60_000);
});

describe.skipIf(!windows)("copies of the host outside the install", () => {
	let root: string;
	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "hc-"));
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	/** An install's layout, as Electrobun lays it out, with a real program as its Bun. */
	function bundle(): { execPath: string; script: string } {
		const install = join(root, "install", "app");
		const ping = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "PING.EXE");
		mkdirSync(join(install, "bin"), { recursive: true });
		cpSync(ping, join(install, "bin", "bun.exe"));
		const scripts = join(install, "Resources", "app", "bun");
		mkdirSync(join(scripts, "node_modules", "node-pty", "lib"), { recursive: true });
		writeFileSync(join(scripts, "session-host.js"), "// host\n");
		writeFileSync(join(scripts, "node_modules", "node-pty", "package.json"), "{}\n");
		mkdirSync(join(install, "Resources", "app", "sounds"));
		writeFileSync(join(install, "Resources", "app", "sounds", "done.wav"), "");
		writeFileSync(join(install, "Resources", "app.ico"), "");
		return { execPath: join(install, "bin", "bun.exe"), script: join(scripts, "session-host.js") };
	}

	test("the copy is laid out as the install is, made once, and one no program runs from is removed", async () => {
		const copies = join(root, "copies");
		const install = bundle();
		const made = prepareHostCopy({ ...install, root: copies });
		expect(made.execPath.startsWith(copies)).toBe(true);
		expect(existsSync(made.execPath)).toBe(true);
		expect(existsSync(made.script)).toBe(true);
		const copy = join(made.execPath, "..", "..");
		for (const part of ["Resources/app/bun/node_modules/node-pty/package.json", "Resources/app/sounds/done.wav", "Resources/app.ico"]) expect(existsSync(join(copy, part))).toBe(true);
		expect(prepareHostCopy({ ...install, root: copies })).toEqual(made);
		expect(readdirSync(copies)).toHaveLength(1);
		// A copy a program still runs from stays; once it ended, it goes.
		const running = Bun.spawn([made.execPath, "-n", "6", "127.0.0.1"], { stdio: ["ignore", "ignore", "ignore"] });
		await Bun.sleep(300);
		expect(removeOldHostCopies(copies, null)).toBe(0);
		expect(existsSync(made.execPath)).toBe(true);
		running.kill();
		await running.exited;
		expect(await until(() => removeOldHostCopies(copies, null) === 1)).toBe(true);
		expect(readdirSync(copies)).toEqual([]);
	});

	test("a host run from source runs where it is", () => {
		const script = join(import.meta.dir, "..", "src", "bun", "session-host.ts");
		expect(prepareHostCopy({ execPath: process.execPath, script, root: join(root, "copies") })).toEqual({ execPath: process.execPath, script });
		expect(existsSync(join(root, "copies"))).toBe(false);
	});
});
