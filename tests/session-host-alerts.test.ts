import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROBE_ANSWER } from "../src/shared/program-status";
import { type ClientMessage, type HostMessage, PROTOCOL_VERSION, createFrameReader, encodeProtocolMessage, parseHostMessage } from "../src/shared/host-protocol";
import type { Repository } from "../src/shared/model";
import { type SoundChoice, defaultStateSounds } from "../src/shared/sound-setting";
import type { AlertSettings } from "../src/shared/status-notices";
import type { TerminalSession } from "../src/shared/terminal";
import { createDesktopNotices } from "../src/bun/desktop-notices";
import { loadToken } from "../src/bun/host-paths";
import type { NotificationRequest, NotificationServer } from "../src/bun/notification-server";
import { startBunTerminal } from "../src/bun/pseudo-terminal";
import { PROBE_INTERVAL_MILLISECONDS, type AwayOutputs, createAwayAlerts, createSessionTracker } from "../src/bun/session-host-alerts";
import { type SessionHost, createSessionHost } from "../src/bun/session-host-core";
import { openStatusFolder } from "../src/bun/status-files";
import { createTerminalSessions } from "../src/bun/terminals";
import { type StatusFileLine, parseTaskLine } from "../src/shared/task-lines";
import { until } from "./support/runtime";
import { git } from "./support/timber";

const linux = process.platform === "linux";
const id = "6f1c2a3e-1111-4222-8333-444455556666";
const other = "6f1c2a3e-1111-4222-8333-777788889999";

const record = (sessionId: string, extra: Partial<TerminalSession> = {}): TerminalSession => ({
	id: sessionId, kind: "agent", name: "Claude Code", repository: "/repo", worktree: "wt", path: "/tmp/feature", shell: "/bin/sh", command: "claude",
	state: { kind: "running" }, status: null, children: [], ...extra,
});

const report = (pairs: string) => `\x1b]7501;${pairs}\x07`;

function trackerFor(options: { running?: boolean; now?: () => number } = {}) {
	const written: string[] = [];
	const tracker = createSessionTracker({ write: text => void written.push(text), running: () => options.running ?? true, ...(options.now ? { now: options.now } : {}) });
	return { tracker, written };
}

describe("what the host reads out of a session's output", () => {
	test("takes status reports, children, and bracketed paste, and says when a record changed", () => {
		const { tracker } = trackerFor();
		expect(tracker.take("plain output\r\n")).toBe(false);
		expect(tracker.take(report("state=working:progress=10"))).toBe(true);
		expect(tracker.take(report("state=working:progress=10"))).toBe(false);
		expect(tracker.take(`${report("state=blocked:id=a/b:kind=question")}\x1b[?2004h`)).toBe(true);
		const status = tracker.status();
		expect(status.root).toMatchObject({ state: "working", progress: 10 });
		expect(status.children.map(child => child.id)).toEqual(["a/b"]);
		expect(status.native).toBe(true);
		expect(tracker.pasteMode()).toBe(true);
		// A report split between two parts is read once whole.
		expect(tracker.take("\x1b]7501;state=do")).toBe(false);
		expect(tracker.take("ne\x07")).toBe(true);
		expect(tracker.status().root?.state).toBe("done");
	});

	test("a bell is read and ignored: it changes no record and is no native report (issue 825)", () => {
		const { tracker, written } = trackerFor();
		expect(tracker.take("beep\x07\r\n")).toBe(false);
		expect(tracker.status()).toEqual({ root: null, children: [], native: false });
		expect(tracker.take(report("state=working"))).toBe(true);
		expect(tracker.take("\x07")).toBe(false);
		expect(tracker.status()).toMatchObject({ root: { state: "working" }, native: true });
		expect(written).toEqual([]);
	});

	test("answers a probe with the protocol's answer, at most once in the interval, and only while the program runs", () => {
		let now = 1000;
		const { tracker, written } = trackerFor({ now: () => now });
		tracker.take(report("?"));
		tracker.take(report("?"));
		expect(written).toEqual([PROBE_ANSWER]);
		now += PROBE_INTERVAL_MILLISECONDS;
		tracker.take(report("?"));
		expect(written).toEqual([PROBE_ANSWER, PROBE_ANSWER]);
		const ended = trackerFor({ running: false });
		ended.tracker.take(report("?"));
		expect(ended.written).toEqual([]);
	});

	test("a hook line is a report of the root record, unless the program reports natively or the line is another agent's", () => {
		const { tracker } = trackerFor();
		expect(tracker.hook({ agent: "cursor", event: "beforeSubmitPrompt" }, null)).toBe(true);
		expect(tracker.status().root).toMatchObject({ state: "working", app: "cursor" });
		// An agent and an event the registry does not map say nothing.
		expect(tracker.hook({ agent: "cursor", event: "unknown" }, null)).toBe(false);
		expect(tracker.hook({ agent: "nobody", event: "stop" }, null)).toBe(false);
		// The program of the session is another agent: its hook is not this one's.
		expect(tracker.hook({ agent: "cursor", event: "stop" }, "gemini")).toBe(false);
		expect(tracker.hook({ agent: "cursor", event: "stop" }, "cursor")).toBe(true);
		// A report from the stream makes it native, until a prompt or a reset.
		tracker.take(report("state=working"));
		expect(tracker.hook({ agent: "cursor", event: "stop" }, null)).toBe(false);
		tracker.take("\x1b]133;A\x07");
		expect(tracker.status().native).toBe(false);
		expect(tracker.hook({ agent: "cursor", event: "stop" }, null)).toBe(true);
	});

	test("a task line reports its task whatever the program, and never the root, nor makes the program native", () => {
		const { tracker } = trackerFor();
		const task = (line: string) => parseTaskLine(line)!;
		tracker.take(report("state=working:app=claude"));
		expect(tracker.status().native).toBe(true);
		// Native, and another agent: a task line is taken all the same.
		expect(tracker.hook(task("id=advisor-review:state=working"), "claude")).toBe(true);
		expect(tracker.status().root).toMatchObject({ state: "working", app: "claude" });
		expect(tracker.status().children).toMatchObject([{ id: "advisor-review", state: "working" }]);
		expect(tracker.hook(task("id=advisor-review:state=done"), "antigravity")).toBe(true);
		expect(tracker.hook(task("id=advisor-review:state=clear"), null)).toBe(true);
		expect(tracker.status().children).toEqual([]);
		expect(tracker.status().root).toMatchObject({ state: "working", app: "claude" });
		// In a session that does not report natively, a task line leaves it so: a hook's line still lands after one.
		tracker.take("\x1b]133;A\x07");
		expect(tracker.hook(task("id=final-review:state=working"), null)).toBe(true);
		expect(tracker.status().native).toBe(false);
		expect(tracker.hook({ agent: "cursor", event: "beforeSubmitPrompt" }, null)).toBe(true);
		expect(tracker.status().root).toMatchObject({ state: "working", app: "cursor" });
	});

	test("the end of the program ends working and blocked, and a new program starts the records afresh", () => {
		const { tracker } = trackerFor();
		tracker.take(`${report("state=working")}\x1b[?2004h`);
		expect(tracker.exited()).toBe(true);
		expect(tracker.status().root?.state).not.toBe("working");
		expect(tracker.pasteMode()).toBe(false);
		tracker.reset();
		expect(tracker.status()).toEqual({ root: null, children: [], native: false });
		const shown = tracker.shown(record(id), { exitCode: 3, signal: null });
		expect(shown.state).toEqual({ kind: "exited", exitCode: 3, signal: null });
		expect(tracker.shown(record(id), null).state).toEqual({ kind: "running" });
	});
});

describe.skipIf(process.platform === "win32")("the host's reading is the app's", () => {
	let root: string;
	let repository: string;
	let worktree: string;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-host-fixture-")));
		repository = join(root, "repo");
		worktree = join(root, "repo-worktrees", "feat");
		mkdirSync(repository, { recursive: true });
		git(repository, "init", "-q", "-b", "main");
		writeFileSync(join(repository, "README.md"), "hello\n");
		git(repository, "add", "README.md");
		git(repository, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-q", "-m", "first");
		git(repository, "worktree", "add", "-q", "-b", "feat", worktree);
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	const listed = (): Repository => ({
		path: repository, name: "repo", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [repository, worktree].map((path, index) => ({
			id: `id:${path}`, path, canonicalPath: path, branch: index === 0 ? "main" : "feat", head: null, primary: index === 0, detached: false,
			locked: false, prunable: false, pathExists: true, changes: { kind: "known" as const, modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		})),
	});

	/** One stream, printed by a real shell, goes through the app's session and the host's tracker, and each says the same of it. */
	async function compare(script: string, hooks: StatusFileLine[] = []) {
		const { tracker } = trackerFor({ running: false });
		// The session's own status file: what a program in it appends reaches both, as the host's folder passes a line on to the app.
		const folder = await openStatusFolder({ parent: root, pollMilliseconds: 0, onLine: (session, line) => {
			sessions.hookLine(session, line);
			tracker.hook(line, null);
		} });
		const sessions = createTerminalSessions({
			statusFolder: async () => folder,
			findRepository: async path => path === repository ? listed() : null,
			onOutput: () => {},
			onChange: () => {},
			environment: { PATH: process.env.PATH, HOME: root, SHELL: "/bin/sh", PS1: "", LANG: "C.UTF-8" },
			closeMilliseconds: 300,
			startTerminal: options => startBunTerminal({ ...options, data: text => {
				tracker.take(text);
				options.data(text);
			} }),
		});
		try {
			const opened = await sessions.open({ repository, worktree, cols: 80, rows: 24 });
			if (opened.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(opened)}`);
			const { id: sessionId } = opened.session;
			sessions.write(sessionId, `${script}; echo FIXTURE-$((1+1))\r`);
			expect(await until(() => sessions.read(sessionId)?.data.includes("FIXTURE-2\r\n") === true)).toBe(true);
			await Bun.sleep(80);
			await folder.scan();
			for (const line of hooks) {
				sessions.hookLine(sessionId, line);
				tracker.hook(line, null);
				await Bun.sleep(80);
			}
			// The app passes on a session's records after a short wait (its flush), and lines the scan read just now may not be passed on yet: wait for the two to agree, then compare.
			const appSide = () => {
				const app = sessions.list().find(session => session.id === sessionId)!;
				return { status: app.status, children: app.children };
			};
			const hostSide = () => ({ status: tracker.status().root, children: tracker.status().children });
			await until(() => Bun.deepEquals(appSide(), hostSide()), 2000);
			const app = sessions.list().find(session => session.id === sessionId)!;
			expect(appSide()).toEqual(hostSide());
			return { app, host: tracker.status() };
		} finally {
			sessions.killAll();
			folder.close();
		}
	}

	test("reports, children, a clear, and a prompt leave the same records", async () => {
		const { host } = await compare([
			`printf '\\033]7501;state=working:progress=5\\007'`,
			`printf '\\033]7501;state=blocked:id=sub/one:kind=permission\\007'`,
			`printf '\\033]7501;state=done:id=other\\007'`,
			`printf '\\033]7501;state=clear:id=sub/one\\007'`,
			`printf '\\033]7501;state=blocked:kind=question\\007'`,
		].join("; "));
		expect(host.root).toMatchObject({ state: "blocked", kind: "question" });
		expect(host.children.map(child => child.id)).toEqual(["other"]);
	});

	test("a prompt, a reset, and a hook line after them leave the same records, and a hook line during a native report is ignored by both", async () => {
		const native = await compare(`printf '\\033]7501;state=working\\007'`, [{ agent: "cursor", event: "stop" }]);
		expect(native.host.root?.state).toBe("working");
		const prompted = await compare(`printf '\\033]7501;state=working\\007'; printf '\\033]133;A\\007'`, [{ agent: "cursor", event: "beforeSubmitPrompt" }, { agent: "cursor", event: "stop" }]);
		expect(prompted.host.root).toMatchObject({ state: "done", app: "cursor" });
		const reset = await compare(`printf '\\033]7501;state=blocked\\007'; printf '\\033c'`, [{ agent: "cursor", event: "beforeSubmitPrompt" }]);
		expect(reset.host.root).toMatchObject({ state: "working", app: "cursor" });
	});

	test("a wrapper with no terminal reports its tasks through the status file, beside a native root, and both read them alike", async () => {
		// The wrapper runs in a session of its own, with no controlling terminal, its input and output taken from it, as a headless agent run is.
		const wrapper = [
			"setsid sh -c '",
			"report() { if [ -n \"$TIMBER_APP_STATUS\" ]; then printf \"%s\\n\" \"$1\" >> \"$TIMBER_APP_STATUS\" 2>/dev/null || true; fi; };",
			"report id=advisor-review:state=working; report id=final-review:state=working; report id=other:state=working;",
			"report id=final-review:state=error; report id=other:state=clear",
			"' </dev/null >/dev/null 2>&1",
		].join(" ");
		const { app, host } = await compare(`printf '\\033]7501;state=working:app=claude\\007'; ${wrapper}`);
		expect(app.status).toMatchObject({ state: "working", app: "claude" });
		expect(host.native).toBe(true);
		expect(host.children.map(child => [child.id, child.state])).toEqual([["advisor-review", "working"], ["final-review", "error"]]);
	});
});

describe("the alerts while the app is away", () => {
	const alerts = (extra: Partial<AlertSettings> = {}): AlertSettings => ({ notify: true, notifyStates: ["needs-you", "done", "error", "crashed"], sounds: defaultStateSounds(), ...extra });
	const chime: SoundChoice = { kind: "bundled", name: "chime" };
	let shown: string[];
	let withdrawn: string[];
	let played: SoundChoice[];
	let made: number;
	let stopped: number;

	function make() {
		return createAwayAlerts({
			createOutputs: environment => {
				made += 1;
				expect(environment).toEqual({ searchPath: "/bin", cacheFolder: "/tmp/c" });
				return {
					notices: {
						show: notice => void shown.push(notice.title),
						withdraw: session => void withdrawn.push(session),
						stopAll: async () => void (stopped += 1),
					},
					sounds: { play: async choice => {
						played.push(choice);
						return { outcome: "played" } as never;
					} },
				} satisfies AwayOutputs;
			},
		});
	}
	const settings = (alertSettings: AlertSettings) => ({ alerts: alertSettings, searchPath: "/bin", cacheFolder: "/tmp/c" });

	beforeEach(() => {
		shown = [];
		withdrawn = [];
		played = [];
		made = 0;
		stopped = 0;
	});

	test("tells nothing while an app is attached, and nothing of what it already knew when it leaves", () => {
		const away = make();
		away.settings(settings(alerts()));
		// The app is attached: nothing is made, and a change is not acted on.
		away.changed(id, record(id, { status: { state: "blocked", kind: "permission", progress: null, app: null, title: null, message: null } }));
		expect(made).toBe(0);
		// The session already needed the person when the app left: it was told then.
		away.detached([record(id, { status: { state: "blocked", kind: "permission", progress: null, app: null, title: null, message: null } })]);
		expect(made).toBe(1);
		expect(shown).toEqual([]);
		away.changed(id, record(id, { status: { state: "blocked", kind: "permission", progress: null, app: null, title: null, message: null } }));
		expect(shown).toEqual([]);
	});

	test("a session that moves into Needs you, Done, or crashes while away is told, with the sound chosen, and not again for the same status", () => {
		const away = make();
		away.settings(settings(alerts({ sounds: { ...defaultStateSounds(), "needs-you": chime } })));
		const working = record(id, { status: { state: "working", kind: null, progress: null, app: null, title: null, message: null } });
		away.detached([working, record(other, { status: working.status })]);
		away.changed(id, { ...working, status: { ...working.status!, state: "blocked", kind: "permission", message: "approve Write" } });
		expect(shown).toEqual(["Claude Code needs you"]);
		expect(played).toEqual([chime]);
		away.changed(other, { ...record(other), state: { kind: "exited", exitCode: 3, signal: null }, status: null });
		expect(shown).toEqual(["Claude Code needs you", "Claude Code crashed"]);
		// A status the person did not choose for a notice is quiet.
		const quiet = make();
		quiet.settings(settings(alerts({ notifyStates: ["crashed"] })));
		quiet.detached([working]);
		quiet.changed(id, { ...working, status: { ...working.status!, state: "done" } });
		expect(shown).toHaveLength(2);
	});

	test("an app that attaches takes the host's notices away, and lets go of the bus", async () => {
		const away = make();
		away.settings(settings(alerts()));
		const working = record(id, { status: { state: "working", kind: null, progress: null, app: null, title: null, message: null } });
		away.detached([working]);
		away.changed(id, { ...working, status: { ...working.status!, state: "done" } });
		expect(shown).toEqual(["Claude Code is done"]);
		await away.attached();
		expect(withdrawn).toEqual([id]);
		expect(stopped).toBe(1);
		// Attached again, nothing is acted on.
		away.changed(id, record(id, { status: { ...working.status!, state: "blocked", kind: "permission" } }));
		expect(shown).toHaveLength(1);
		// Leaving again makes everything afresh: the first sight is never told.
		away.detached([working]);
		expect(made).toBe(2);
		expect(shown).toHaveLength(1);
	});

	test("with no settings yet, nothing is made", () => {
		const away = make();
		away.detached([record(id)]);
		expect(made).toBe(0);
	});
});

describe.skipIf(!linux)("a detached host's notice", () => {
	let root: string;
	let socketPath: string;
	let token: string;
	let host: SessionHost;
	let requests: NotificationRequest[];
	let closed: number[];
	let clicked: string[];
	let launched: string[];
	const pids: number[] = [];

	/** A notification server that records what it is asked. */
	function fakeServer(): NotificationServer {
		let next = 100;
		return {
			capabilities: async () => [],
			notify: async request => {
				requests.push(request);
				next += 1;
				return next;
			},
			close: async notificationId => void closed.push(notificationId),
			onActionInvoked: () => {},
			onActivationToken: () => {},
			onClosed: () => {},
			onRestart: () => {},
			onDisconnect: () => {},
			disconnect: () => {},
		};
	}

	async function peer() {
		const reader = createFrameReader();
		const messages: HostMessage[] = [];
		let ended = false;
		const socket = await Bun.connect({
			unix: socketPath,
			socket: {
				data(_socket, bytes) {
					for (const frame of reader.push(bytes)) {
						const message = parseHostMessage(frame);
						if (message !== null) messages.push(message);
					}
				},
				close: () => void (ended = true),
			},
		});
		const send = (message: ClientMessage) => void socket.write(encodeProtocolMessage(message));
		send({ type: "hello", version: PROTOCOL_VERSION, token });
		expect(await until(() => messages.some(message => message.type === "hello"))).toBe(true);
		// The hello that takes nothing, then the attach, as the app does: what is kept from then on is the full hello.
		messages.length = 0;
		send({ type: "attach" });
		expect(await until(() => messages.some(message => message.type === "hello"))).toBe(true);
		return { send, messages, end: async () => { socket.end(); await until(() => ended); } };
	}

	beforeEach(async () => {
		root = mkdtempSync("/tmp/ta-");
		socketPath = join(root, "h.sock");
		token = loadToken(join(root, "token"));
		requests = [];
		closed = [];
		clicked = [];
		launched = [];
		const away = createAwayAlerts({
			createOutputs: ({ searchPath }) => ({
				notices: createDesktopNotices({ path: searchPath, platform: "linux", connect: async () => fakeServer(), fallback: () => {}, onClick: session => void clicked.push(session) }),
				sounds: { play: async () => ({ outcome: "played" }) as never },
			}),
		});
		host = createSessionHost({ socketPath, token, folder: root, startTerminal: startBunTerminal, away, launchApp: launch => void launched.push(launch.executable), closeMilliseconds: 300 });
		await host.listen();
	});

	afterEach(async () => {
		await host.stopAll();
		for (const pid of pids.splice(0)) {
			try {
				process.kill(pid, "SIGKILL");
			} catch {
				// Gone.
			}
		}
		rmSync(root, { recursive: true, force: true });
	});

	const startAgent = (script: string, sessionId = id): ClientMessage => ({
		type: "start", id: sessionId, argv: ["/bin/sh", "-c", script], cwd: "/tmp", env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
		cols: 80, rows: 24, session: record(sessionId), statusFile: false,
	});
	const settingsFrame = (): ClientMessage => ({ type: "settings", alerts: alerts(), searchPath: "/bin", cacheFolder: "/tmp/c", launch: null });

	test("shows when a session needs the person after the app quit, not while it is attached, and takes it away when the app is back", async () => {
		const app = await peer();
		app.send(settingsFrame());
		// Needs you while the app is attached, then again later while it is away.
		app.send(startAgent(`printf '\\033]7501;state=working\\007'; sleep 0.8; printf '\\033]7501;state=blocked:kind=permission:msg=${btoa("approve Write")}\\007'; sleep 60`));
		expect(await until(() => app.messages.some(message => message.type === "started"))).toBe(true);
		pids.push((app.messages.find(message => message.type === "started") as Extract<HostMessage, { type: "started" }>).pid);
		expect(await until(() => app.messages.some(message => message.type === "output" && message.data.includes("state=working")))).toBe(true);
		await app.end();
		expect(requests).toEqual([]);
		expect(await until(() => requests.length === 1, 4000)).toBe(true);
		expect(requests[0]!.summary).toBe("Claude Code needs you");
		expect(requests[0]!.body).toContain("approve Write");
		// The same status is not told again.
		await Bun.sleep(300);
		expect(requests).toHaveLength(1);
		const back = await peer();
		expect(await until(() => closed.includes(101))).toBe(true);
		const hello = back.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>;
		expect(hello.sessions[0]!.status.root).toMatchObject({ state: "blocked", kind: "permission" });
		await back.end();
	});

	test("does not tell a status the app was attached for, and tells a session that crashed while away", async () => {
		const app = await peer();
		app.send(settingsFrame());
		app.send(startAgent(`printf '\\033]7501;state=blocked:kind=question\\007'; sleep 60`));
		app.send(startAgent(`sleep 0.8; exit 3`, other));
		expect(await until(() => app.messages.filter(message => message.type === "started").length === 2)).toBe(true);
		for (const message of app.messages) if (message.type === "started") pids.push(message.pid);
		expect(await until(() => app.messages.some(message => message.type === "output" && message.data.includes("kind=question")))).toBe(true);
		await app.end();
		expect(await until(() => requests.length === 1, 4000)).toBe(true);
		expect(requests[0]!.summary).toBe("Claude Code crashed");
		await Bun.sleep(300);
		expect(requests).toHaveLength(1);
	});

	test("a click while the app is closed shows that session at the next attach, and starts the app it was told how to; with an app attached it means nothing", async () => {
		const app = await peer();
		app.send({ ...settingsFrame(), launch: { executable: "/x/timber", args: ["--a"], env: {}, cwd: "/" } } as ClientMessage);
		app.send(startAgent("sleep 60"));
		expect(await until(() => app.messages.some(message => message.type === "started"))).toBe(true);
		pids.push((app.messages.find(message => message.type === "started") as Extract<HostMessage, { type: "started" }>).pid);
		host.clicked(id);
		expect(launched).toEqual([]);
		await app.end();
		// The host takes a moment to see the app go.
		expect(await until(() => {
			host.clicked(id);
			return launched.length > 0;
		})).toBe(true);
		expect(launched).toEqual(["/x/timber"]);
		// A session it does not hold is not shown.
		host.clicked(other);
		const back = await peer();
		expect((back.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).show).toBe(id);
		await back.end();
		const again = await peer();
		expect((again.messages.find(message => message.type === "hello") as Extract<HostMessage, { type: "hello" }>).show).toBeNull();
		await again.end();
	});
});

function alerts(): AlertSettings {
	return { notify: true, notifyStates: ["needs-you", "done", "error", "crashed"], sounds: defaultStateSounds() };
}
