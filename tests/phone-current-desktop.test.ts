import { describe, expect, test } from "bun:test";
import nacl from "tweetnacl";
import type { PhoneEngine } from "../src/shared/phone/methods";
import { BUSY_REASON, NOT_ALLOWED_REASON, REMOVED_REASON, STALE_REASON, TAKEN_OVER_REASON, UNKNOWN_REASON, USED_REASON } from "../src/phone/app-parts";
import { type CurrentDesktopOptions, type Kept, createCurrentDesktop } from "../src/phone/current-desktop";
import { LEFT_NOTE } from "../src/phone/home-screen";
import { type SavedDesktop, newSavedDesktop, parseSavedDesktop, serializeSavedDesktop } from "../src/shared/phone/saved-desktop";
import type { Asking, Connection, SocketEngine } from "../src/phone/socket-engine";

/*
 * The current desktop (src/phone/current-desktop.ts) with no browser: a fake socket engine whose connect answers when
 * the test says, a fake demo, fake slots for what the platform keeps, and fake reads that note every event they hear.
 */

const EVENTS = ["onTerminalChanged", "onRepositoryChanged", "onFetchChanged", "onSidebarChanged", "onPullRequestsChanged", "onSleepingChanged", "onSleepingSessionsChanged", "onOrchestrationChanged", "onPlanLimitsChanged", "onDispatchesTold", "onCrewQuestionsChanged"] as const;
type EventName = (typeof EVENTS)[number];

/** An engine that keeps its listeners, so a test can tell it an event and see who heard it. */
function listening() {
	const heard = new Map<string, Set<(data: unknown) => void>>();
	const on = (event: string) => (listener: (data: unknown) => void) => {
		const all = heard.get(event) ?? new Set();
		heard.set(event, all);
		all.add(listener);
		return () => void all.delete(listener);
	};
	const tell = (event: string, data: unknown) => {
		for (const listener of [...(heard.get(event) ?? [])]) listener(data);
	};
	const count = () => [...heard.values()].reduce((sum, all) => sum + all.size, 0);
	return { on, tell, count };
}

/** A socket whose `connect` answers with `answer()` once the test calls it, as the real one answers when its socket does. */
function fakeSocket() {
	const events = listening();
	let connection: Connection = { state: "lost", replaced: false };
	let answer: (result: Connection) => void = () => undefined;
	let closed = false;
	const engine = {
		...Object.fromEntries(EVENTS.map(name => [name, events.on(name)])),
		onChange: events.on("change"),
		connection: () => connection,
		connect: () => {
			const change = (next: Connection) => {
				connection = next;
				events.tell("change", next);
			};
			change({ state: "connecting" });
			return new Promise<Connection>(done => {
				answer = result => {
					// A socket that was closed resolves later still, with no change told.
					if (!closed) change(result);
					done(result);
				};
			});
		},
		close: () => void (closed = true),
	};
	return {
		engine: engine as unknown as SocketEngine,
		answer: (result: Connection) => answer(result),
		change(next: Connection) {
			connection = next;
			events.tell("change", next);
		},
		tell: (event: EventName, data: unknown) => events.tell(event, data),
		listeners: events.count,
		closed: () => closed,
	};
}

function fakeDemo() {
	const events = listening();
	const engine = Object.fromEntries(EVENTS.map(name => [name, events.on(name)])) as unknown as PhoneEngine;
	return { engine, tell: (event: EventName, data: unknown) => events.tell(event, data), listeners: events.count };
}

function slot(initial: string | null = null, keeps = true) {
	let value = initial;
	return { get: () => value, set: (next: string) => ((value = keeps ? next : value), keeps), clear: () => void (value = null), readable: () => true };
}

const desktopAt = (origin: string, deviceId = "phone-1"): SavedDesktop =>
	newSavedDesktop(origin, { publicKey: nacl.box.keyPair().publicKey, desktopName: "Desk", deviceId, token: "token" });

interface Setup {
	saved?: SavedDesktop | null;
	pending?: SavedDesktop | null;
	keepsSecret?: boolean;
	separateApp?: boolean;
	demo?: () => Promise<PhoneEngine>;
}

function setUp({ saved = null, pending = null, keepsSecret = true, separateApp = false, demo }: Setup = {}) {
	const sockets: ReturnType<typeof fakeSocket>[] = [];
	const asks: (Asking | undefined)[] = [];
	const heard: unknown[][] = [];
	const logged: unknown[] = [];
	const forgotten: string[] = [];
	const session = new Map<string, string>();
	let reloads = 0;
	const platform = {
		secret: slot(saved === null ? null : serializeSavedDesktop(saved), keepsSecret),
		pending: slot(pending === null ? null : serializeSavedDesktop(pending)),
		left: slot(),
		homeScreen: { separateApp: () => separateApp, linked: () => true },
	};
	const note = (name: string) => (...args: unknown[]) => void heard.push([name, ...args]);
	const options: CurrentDesktopOptions = {
		platform: platform as unknown as CurrentDesktopOptions["platform"],
		createSocketEngine(_saved, ask) {
			asks.push(ask);
			const made = fakeSocket();
			sockets.push(made);
			return made.engine;
		},
		createDemoEngine: demo ?? (() => Promise.resolve(fakeDemo().engine)),
		reads: () => ({ reload: (...args) => Promise.resolve(note("reload")(...args)), fetchChanged: note("fetchChanged"), sidebarChanged: note("sidebarChanged"), pullRequestsChanged: note("pullRequestsChanged"), sleepingChanged: note("sleepingChanged"), sleepingSessionsChanged: note("sleepingSessionsChanged"), orchestrationChanged: note("orchestrationChanged"), planLimitsChanged: note("planLimitsChanged"), dispatchesTold: note("dispatchesTold"), crewQuestionsChanged: note("crewQuestionsChanged") }),
		terminalChanged: note("terminalChanged"),
		log: { add: reason => void logged.push(reason) },
		facts: () => ({ online: true, visible: true }),
		reload: () => void (reloads += 1),
		storage: () => ({ getItem: key => session.get(key) ?? null, setItem: (key, value) => void session.set(key, value), removeItem: key => void session.delete(key) }),
		onForgotten: reason => void forgotten.push(reason),
	};
	const desktop = createCurrentDesktop(options);
	const exits: string[] = [];
	const kept: Kept = {
		ended: () => void exits.push("ended"),
		drop: () => void exits.push("drop"),
		leaveDemo: () => void exits.push("leaveDemo"),
		forget: reason => void exits.push(`forget:${reason}`),
		pairing: () => void exits.push("pairing"),
		replaced: () => void exits.push("replaced"),
	};
	desktop.keep(kept);
	return { desktop, platform, sockets, asks, heard, logged, forgotten, exits, reloads: () => reloads };
}

/** Connects, answers with `result`, and gives back the outcome. */
async function connectWith(parts: ReturnType<typeof setUp>, saved: SavedDesktop, result: Connection, asked = false) {
	const outcome = parts.desktop.connect(saved, asked);
	parts.sockets.at(-1)!.answer(result);
	return outcome;
}

const ORIGIN = "http://192.168.1.20:7420";

describe("the current desktop", () => {
	test("forget clears every registered thing, the saved and pending desktops, and says why it left", async () => {
		const saved = desktopAt(ORIGIN);
		const parts = setUp({ saved });
		expect(await connectWith(parts, saved, { state: "connected" })).toEqual({ outcome: "connected" });
		parts.exits.length = 0;
		parts.desktop.forget("Gone.");
		expect(parts.exits).toEqual(["forget:Gone.", "ended", "drop"]);
		expect(parts.platform.secret.get()).toBeNull();
		expect(parts.platform.pending.get()).toBeNull();
		expect(parts.platform.left.get()).toBe("Gone.");
		expect(parts.sockets[0]!.closed()).toBe(true);
		expect(parts.sockets[0]!.listeners()).toBe(0);
		expect(parts.desktop.engine()).toBeNull();
		expect(parts.desktop.snapshot()).toEqual({ held: null, connection: { state: "lost", replaced: false }, startingDemo: false, notKept: false });
		parts.desktop.forget(null);
		expect(parts.platform.left.get()).toBe(LEFT_NOTE);
	});

	test("says which desktop the held socket was made for, also while another is being paired (issue 1188)", async () => {
		const saved = desktopAt(ORIGIN);
		const other = desktopAt("http://192.168.1.30:7420", "phone-2");
		const parts = setUp({ saved, pending: other });
		expect(parts.desktop.desktopKey()).toBeNull();
		await connectWith(parts, saved, { state: "connected" });
		expect(parts.desktop.desktopKey()).toBe(saved.desktopKey);
		const pairing = parts.desktop.connect(other, true);
		expect(parts.desktop.desktopKey()).toBe(other.desktopKey);
		parts.sockets.at(-1)!.answer({ state: "connected" });
		await pairing;
		await parts.desktop.startDemo();
		expect(parts.desktop.desktopKey()).toBeNull();
	});

	test("an unregistered thing is no longer cleared", () => {
		const parts = setUp();
		const exits: string[] = [];
		const stop = parts.desktop.keep({ forget: () => void exits.push("forget") });
		stop();
		parts.desktop.forget(null);
		expect(exits).toEqual([]);
	});

	test("a late connect answer after the demo started is dropped, and the socket is closed", async () => {
		const saved = desktopAt(ORIGIN);
		const parts = setUp({ saved });
		const connecting = parts.desktop.connect(saved, false);
		expect(await parts.desktop.startDemo()).toEqual({ outcome: "started" });
		expect(parts.sockets[0]!.closed()).toBe(true);
		parts.sockets[0]!.answer({ state: "connected" });
		expect(await connecting).toEqual({ outcome: "gone" });
		expect(parts.desktop.snapshot().held).toBe("demo");
		expect(parts.desktop.snapshot().connection).toEqual({ state: "lost", replaced: false });
	});

	test("leaving a demo that never started does not drop a connect in flight", async () => {
		const saved = desktopAt(ORIGIN);
		const parts = setUp({ saved });
		const connecting = parts.desktop.connect(saved, false);
		parts.exits.length = 0;
		parts.desktop.leaveDemo();
		parts.sockets[0]!.answer({ state: "connected" });
		expect(await connecting).toEqual({ outcome: "connected" });
		expect(parts.exits).toEqual([]);
		expect(parts.desktop.snapshot()).toMatchObject({ held: "socket", connection: { state: "connected" } });
	});

	test("a connect wins over a demo still loading, which then gives up", async () => {
		let loaded: (engine: PhoneEngine) => void = () => undefined;
		const saved = desktopAt(ORIGIN);
		const parts = setUp({ saved, demo: () => new Promise(done => (loaded = done)) });
		const starting = parts.desktop.startDemo();
		expect(parts.desktop.snapshot().startingDemo).toBe(true);
		const connecting = connectWith(parts, saved, { state: "connected" });
		expect(parts.desktop.snapshot().startingDemo).toBe(false);
		loaded(fakeDemo().engine);
		expect(await starting).toEqual({ outcome: "gone" });
		expect(await connecting).toEqual({ outcome: "connected" });
		expect(parts.desktop.snapshot().held).toBe("socket");
	});

	test("the demo and the socket get the same event wiring, and an engine that left is heard no more", async () => {
		const saved = desktopAt(ORIGIN);
		const parts = setUp({ saved });
		await connectWith(parts, saved, { state: "connected" });
		const socket = parts.sockets[0]!;
		for (const event of EVENTS) socket.tell(event, `${event}-socket`);
		const fromSocket = parts.heard.map(([name]) => name);
		expect(fromSocket).toEqual(["terminalChanged", "reload", "fetchChanged", "sidebarChanged", "pullRequestsChanged", "sleepingChanged", "sleepingSessionsChanged", "orchestrationChanged", "planLimitsChanged", "dispatchesTold", "crewQuestionsChanged"]);
		expect(parts.heard.slice(1).every(([, engine]) => engine === socket.engine)).toBe(true);

		const demo = fakeDemo();
		const withDemo = setUp({ demo: () => Promise.resolve(demo.engine) });
		await withDemo.desktop.startDemo();
		for (const event of EVENTS) demo.tell(event, `${event}-demo`);
		expect(withDemo.heard.map(([name]) => name)).toEqual(fromSocket);
		expect(withDemo.heard.slice(1).every(([, engine]) => engine === demo.engine)).toBe(true);

		withDemo.desktop.leaveDemo();
		expect(demo.listeners()).toBe(0);
		parts.desktop.forget(null);
		expect(socket.listeners()).toBe(0);
	});

	test("connected keeps a pairing: the pending desktop is saved, and another desktop's place goes", async () => {
		const before = desktopAt(ORIGIN, "old");
		const pairing = desktopAt("http://192.168.1.30:7420", "new");
		const parts = setUp({ saved: before, pending: pairing });
		parts.platform.left.set("Left before.");
		expect(await connectWith(parts, pairing, { state: "connected" }, true)).toEqual({ outcome: "connected" });
		expect(parseSavedDesktop(parts.platform.secret.get())?.deviceId).toBe("new");
		expect(parts.platform.pending.get()).toBeNull();
		expect(parts.platform.left.get()).toBeNull();
		expect(parts.exits).toEqual(["ended", "pairing", "replaced"]);
		expect(parts.desktop.snapshot().notKept).toBe(false);
	});

	test("a pairing the browser did not keep says so, and a forget clears that", async () => {
		const pairing = desktopAt(ORIGIN);
		const parts = setUp({ pending: pairing, keepsSecret: false });
		expect(await connectWith(parts, pairing, { state: "connected" }, true)).toEqual({ outcome: "connected" });
		expect(parts.desktop.snapshot().notKept).toBe(true);
		parts.desktop.forget(null);
		expect(parts.desktop.snapshot().notKept).toBe(false);
	});

	test("a paired tab of a separate app loads again, and nothing is shown", async () => {
		const pairing = desktopAt(ORIGIN);
		const parts = setUp({ pending: pairing, separateApp: true });
		expect(await connectWith(parts, pairing, { state: "connected" }, true)).toEqual({ outcome: "gone" });
		expect(parts.reloads()).toBe(1);
	});

	test("failed proves nothing: unreachable, busy, and taken over each say why and keep everything", async () => {
		const saved = desktopAt(ORIGIN);
		const parts = setUp({ saved });
		const unreachable = await connectWith(parts, saved, { state: "unreachable", cause: "unopened" });
		expect(unreachable).toEqual({ outcome: "failed", reason: expect.stringContaining("Could not reach Timber at 192.168.1.20:7420") });
		expect(await connectWith(parts, saved, { state: "busy" })).toEqual({ outcome: "failed", reason: BUSY_REASON });
		expect(await connectWith(parts, saved, { state: "lost", replaced: true })).toEqual({ outcome: "failed", reason: TAKEN_OVER_REASON });
		expect(parts.platform.secret.get()).not.toBeNull();
		expect(parts.exits).not.toContain("drop");
	});

	test("a refusal of the saved desktop forgets it", async () => {
		const saved = desktopAt(ORIGIN);
		const parts = setUp({ saved });
		expect(await connectWith(parts, saved, { state: "refused", revoked: false })).toEqual({ outcome: "forgotten", reason: UNKNOWN_REASON });
		expect(parts.platform.secret.get()).toBeNull();
		expect(parts.exits).toContain(`forget:${UNKNOWN_REASON}`);
		expect(await connectWith(setUp({ saved }), saved, { state: "refused", revoked: true })).toEqual({ outcome: "forgotten", reason: REMOVED_REASON });
	});

	test("a refused pairing asked from Confirm keeps a saved desktop and its view; with none saved it drops", async () => {
		const saved = desktopAt(ORIGIN, "old");
		const pairing = desktopAt(ORIGIN, "new");
		const kept = setUp({ saved, pending: pairing });
		expect(await connectWith(kept, pairing, { state: "refused", revoked: false }, true)).toEqual({ outcome: "refused", reason: USED_REASON, dropped: false });
		expect(kept.platform.pending.get()).toBeNull();
		expect(kept.platform.secret.get()).not.toBeNull();
		expect(kept.exits).not.toContain("drop");

		const alone = setUp({ pending: pairing });
		expect(await connectWith(alone, pairing, { state: "refused", revoked: false }, true)).toEqual({ outcome: "refused", reason: USED_REASON, dropped: true });
		expect(alone.exits).toContain("drop");
		// A home-screen app pairing by its own code, with no Confirm, drops even with a saved desktop.
		const app = setUp({ saved, pending: pairing });
		expect(await connectWith(app, pairing, { state: "refused", revoked: false })).toEqual({ outcome: "refused", reason: UNKNOWN_REASON, dropped: true });
	});

	test("a stale page reloads once for a build, then says it is stale and keeps the saved desktop", async () => {
		const saved = desktopAt(ORIGIN);
		const parts = setUp({ saved });
		expect(await connectWith(parts, saved, { state: "stale", build: "b2" })).toEqual({ outcome: "gone" });
		expect(parts.reloads()).toBe(1);
		expect(await connectWith(parts, saved, { state: "stale", build: "b2" })).toEqual({ outcome: "stale", reason: STALE_REASON });
		expect(parts.reloads()).toBe(1);
		expect(parts.exits).toContain("drop");
		expect(parts.platform.secret.get()).not.toBeNull();
		// A connection that works forgets the reload, so a later stale page reloads again.
		await connectWith(parts, saved, { state: "connected" });
		await connectWith(parts, saved, { state: "stale", build: "b2" });
		expect(parts.reloads()).toBe(2);
	});

	test("revoked while connecting forgets once, tells it once, and the connect answer is gone", async () => {
		const saved = desktopAt(ORIGIN);
		const parts = setUp({ saved });
		const connecting = parts.desktop.connect(saved, false);
		parts.sockets[0]!.change({ state: "revoked" });
		parts.sockets[0]!.answer({ state: "revoked" });
		expect(await connecting).toEqual({ outcome: "gone" });
		expect(parts.forgotten).toEqual([REMOVED_REASON]);
		expect(parts.exits.filter(exit => exit.startsWith("forget"))).toEqual([`forget:${REMOVED_REASON}`]);
		expect(parts.platform.left.get()).toBe(REMOVED_REASON);
	});

	test("a lost connection ends what waits on the socket, logs it, and keeps the view", async () => {
		const saved = desktopAt(ORIGIN);
		const parts = setUp({ saved });
		await connectWith(parts, saved, { state: "connected" });
		parts.exits.length = 0;
		parts.logged.length = 0;
		parts.sockets[0]!.change({ state: "lost", replaced: false, cause: "silent" });
		expect(parts.exits).toEqual(["ended"]);
		expect(parts.logged).toHaveLength(1);
		expect(parts.desktop.snapshot().connection).toMatchObject({ state: "lost" });
	});

	test("a cancelled pairing ends its socket and forgets only the pairing", async () => {
		const saved = desktopAt(ORIGIN, "old");
		const pairing = desktopAt(ORIGIN, "new");
		const parts = setUp({ saved, pending: pairing });
		void parts.desktop.connect(pairing, true);
		parts.exits.length = 0;
		parts.desktop.cancelPairing();
		expect(parts.exits).toEqual(["ended"]);
		expect(parts.sockets[0]!.closed()).toBe(true);
		expect(parts.platform.pending.get()).toBeNull();
		expect(parts.platform.secret.get()).not.toBeNull();
		expect(parts.desktop.socket()).toBeNull();
	});

	test("a demo start drops what was shown even with no engine held, and leaving it clears its own copies and keeps a saved desktop", async () => {
		const parts = setUp({ saved: desktopAt(ORIGIN) });
		expect(await parts.desktop.startDemo()).toEqual({ outcome: "started" });
		expect(parts.exits).toEqual(["ended", "drop"]);
		parts.exits.length = 0;
		parts.desktop.leaveDemo();
		expect(parts.exits).toEqual(["ended", "drop", "leaveDemo"]);
		expect(parts.desktop.snapshot().held).toBeNull();
		expect(parts.platform.secret.get()).not.toBeNull();
	});

	test("a demo that fails to load says why, and one left while loading gives up", async () => {
		const failing = setUp({ demo: () => Promise.reject(new Error("No samples.")) });
		expect(await failing.desktop.startDemo()).toEqual({ outcome: "failed", reason: "The demo could not start. No samples." });
		expect(failing.desktop.snapshot().startingDemo).toBe(false);

		const left = setUp();
		const starting = left.desktop.startDemo();
		left.desktop.leaveDemo();
		expect(await starting).toEqual({ outcome: "gone" });
		expect(left.desktop.snapshot().held).toBeNull();
	});

	test("a forget wins over a demo still loading, which then gives up", async () => {
		const parts = setUp({ saved: desktopAt(ORIGIN) });
		const starting = parts.desktop.startDemo();
		parts.desktop.forget(null);
		expect(parts.desktop.snapshot().startingDemo).toBe(false);
		expect(await starting).toEqual({ outcome: "gone" });
		expect(parts.desktop.snapshot().held).toBeNull();
	});

	test("revoked after connecting forgets the desktop and tells the page once", async () => {
		const saved = desktopAt(ORIGIN);
		const parts = setUp({ saved });
		await connectWith(parts, saved, { state: "connected" });
		parts.sockets[0]!.change({ state: "revoked" });
		expect(parts.forgotten).toEqual([REMOVED_REASON]);
		expect(parts.platform.secret.get()).toBeNull();
		expect(parts.sockets[0]!.closed()).toBe(true);
		expect(parts.desktop.snapshot().held).toBeNull();
	});

	test("a connect while the demo runs leaves the demo first", async () => {
		const saved = desktopAt(ORIGIN);
		const parts = setUp({ saved });
		await parts.desktop.startDemo();
		parts.exits.length = 0;
		expect(await connectWith(parts, saved, { state: "connected" })).toEqual({ outcome: "connected" });
		expect(parts.exits).toEqual(["ended", "drop", "leaveDemo", "ended"]);
		expect(parts.desktop.snapshot().held).toBe("socket");
	});

	test("the snapshot is the same object until something changes", async () => {
		const parts = setUp();
		const first = parts.desktop.snapshot();
		expect(parts.desktop.snapshot()).toBe(first);
		let told = 0;
		parts.desktop.subscribe(() => void (told += 1));
		await parts.desktop.startDemo();
		expect(told).toBeGreaterThan(0);
		expect(parts.desktop.snapshot()).not.toBe(first);
	});
});

describe("asking to be allowed (issue 1224)", () => {
	const ORIGIN = "http://192.168.1.20:7420";

	test("keeps nothing until the check is shown, then keeps it as pending, and saves it once allowed", async () => {
		const parts = setUp();
		const pairing = desktopAt(ORIGIN);
		const checks: string[] = [];
		const outcome = parts.desktop.ask(pairing, check => checks.push(check));
		expect(parts.asks[0]!.shownBefore).toBe(false);
		expect(parts.platform.pending.get()).toBeNull();
		parts.asks[0]!.onCheck("004815");
		expect(checks).toEqual(["004815"]);
		expect(parseSavedDesktop(parts.platform.pending.get())).toEqual({ ...pairing, asked: true });
		expect(parts.platform.secret.get()).toBeNull();
		parts.sockets[0]!.answer({ state: "connected" });
		expect(await outcome).toEqual({ outcome: "connected" });
		expect(parseSavedDesktop(parts.platform.secret.get())).toEqual(pairing);
		expect(parts.platform.pending.get()).toBeNull();
	});

	test("a no clears the pairing, and never a desktop saved before", async () => {
		const saved = desktopAt("http://192.168.1.30:7420", "phone-2");
		for (const before of [null, saved]) {
			const parts = setUp({ saved: before });
			const outcome = parts.desktop.ask(desktopAt(ORIGIN), () => {});
			parts.asks[0]!.onCheck("004815");
			parts.sockets[0]!.answer({ state: "refused", revoked: false });
			expect(await outcome).toEqual({ outcome: "refused", reason: NOT_ALLOWED_REASON, dropped: true });
			expect(parts.platform.pending.get()).toBeNull();
			expect(parts.platform.secret.get()).toBe(before === null ? null : serializeSavedDesktop(before));
			expect(parts.platform.left.get()).toBeNull();
			expect(parts.desktop.engine()).toBeNull();
		}
	});

	test("a kept pairing that showed its check says so when asked again, and one that never did keeps nothing", async () => {
		const pairing = { ...desktopAt(ORIGIN), asked: true as const };
		const parts = setUp({ pending: pairing });
		void parts.desktop.ask(pairing, () => {});
		expect(parts.asks[0]!.shownBefore).toBe(true);
		const none = setUp();
		const lost = none.desktop.ask(desktopAt(ORIGIN), () => {});
		none.sockets[0]!.answer({ state: "unreachable", cause: "unopened" });
		expect((await lost).outcome).toBe("failed");
		expect(none.platform.pending.get()).toBeNull();
	});

	test("an ask that another connect replaced is gone", async () => {
		const parts = setUp();
		const first = parts.desktop.ask(desktopAt(ORIGIN), () => {});
		void parts.desktop.ask(desktopAt(ORIGIN), () => {});
		parts.sockets[0]!.answer({ state: "connected" });
		expect(await first).toEqual({ outcome: "gone" });
		expect(parts.platform.secret.get()).toBeNull();
	});
});
