import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { type ClientMessage, type HostMessage, PROTOCOL_VERSION, createFrameReader, encodeProtocolMessage, parseHostMessage } from "../src/shared/host-protocol";
import { type SoundChoice, defaultStateSounds } from "../src/shared/sound-setting";
import type { AlertSettings } from "../src/shared/status-notices";
import type { TerminalSession } from "../src/shared/terminal";
import { createDesktopNotices } from "../src/bun/desktop-notices";
import { loadToken } from "../src/bun/host-paths";
import type { NotificationRequest, NotificationServer } from "../src/bun/notification-server";
import { startBunTerminal } from "../src/bun/pseudo-terminal";
import { type AwayOutputs, createAwayAlerts } from "../src/bun/session-host-alerts";
import { type SessionHost, createSessionHost } from "../src/bun/session-host-core";
import { until } from "./support/runtime";

const linux = process.platform === "linux";
const id = "6f1c2a3e-1111-4222-8333-444455556666";
const other = "6f1c2a3e-1111-4222-8333-777788889999";

const record = (sessionId: string, extra: Partial<TerminalSession> = {}): TerminalSession => ({
	id: sessionId, kind: "agent", name: "Claude Code", repository: "/repo", worktree: "wt", path: "/tmp/feature", shell: "/bin/sh", command: "claude",
	state: { kind: "running" }, status: null, children: [], ...extra,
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
