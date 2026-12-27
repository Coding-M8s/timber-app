import { describe, expect, test } from "bun:test";
import type { BrowserPush } from "../src/phone/platform";
import { DESKTOP_OFF_REASON, NEEDS_HOME_SCREEN, NEEDS_HTTPS, NO_PUSH, PUSH_BLOCKED, type PushFacts, closeNotices, pushAvailabilityOf, pushRow, resubscribeStep, takesClears } from "../src/phone/push-state";
import { type PushSync, closeNotice, closeUnheld, desktopSwitched, disablePush, enablePush, followPush, stopPush, syncPush, toggleAction, toggled } from "../src/phone/push-sync";
import type { PushState, PushSubscriptionData } from "../src/shared/phone/push";

const state = (change: Partial<PushState> = {}): PushState => ({ key: "K1", enabled: true, subscribed: false, held: [], ...change });
const data: PushSubscriptionData = { endpoint: "https://push.example/abc", p256dh: "p", auth: "a" };

/** An Android phone in Chrome over the HTTPS address, where notifications work. */
const facts = (change: Partial<PushFacts> = {}): PushFacts => ({ demo: false, secure: true, supported: true, apple: false, standalone: false, permission: "default", ...change });
const unavailable = { ok: false as const, reason: "why", steps: ["one", "two"] };

describe("whether this phone can show notifications", () => {
	test("Android Chrome and the installed home-screen app can, asked or not", () => {
		expect(pushAvailabilityOf(facts())).toEqual({ ok: true });
		expect(pushAvailabilityOf(facts({ permission: "granted" }))).toEqual({ ok: true });
		expect(pushAvailabilityOf(facts({ standalone: true }))).toEqual({ ok: true });
		expect(pushAvailabilityOf(facts({ apple: true, standalone: true, permission: "granted" }))).toEqual({ ok: true });
	});

	test("an iPhone in Safari on the HTTPS address gets the three steps, and is not told to go to the address it is on", () => {
		const answer = pushAvailabilityOf(facts({ apple: true, supported: false, permission: "unsupported" }));
		expect(answer).toEqual({ ok: false, reason: NEEDS_HOME_SCREEN, steps: ["Tap Share.", "Tap Add to Home Screen.", "Open Timber from the icon. If it shows a Connect button, press Connect a phone on the computer, tap Connect, and press Allow."] });
		expect(JSON.stringify(answer).toLowerCase()).not.toContain("https");
	});

	test("off the HTTPS address the first step is the https link, then the home screen on iPhone, even from an icon made there", () => {
		const android = pushAvailabilityOf(facts({ secure: false, supported: false }));
		expect(android).toEqual({ ok: false, reason: NEEDS_HTTPS, steps: ["On the computer, press Connect a phone, open Use it away from home, and scan its code.", "Pair there."] });
		for (const standalone of [false, true]) {
			const iphone = pushAvailabilityOf(facts({ secure: false, supported: false, apple: true, standalone }));
			if (iphone.ok) throw new Error("an iPhone off the HTTPS address cannot notify");
			expect(iphone.reason).toBe(NEEDS_HTTPS);
			expect(iphone.steps).toEqual(["On the computer, press Connect a phone, open Use it away from home, and scan its code.", "Tap Share.", "Tap Add to Home Screen.", "Open Timber from the icon. If it shows a Connect button, press Connect a phone on the computer, tap Connect, and press Allow."]);
		}
	});

	test("a browser without push, a home-screen app without it, blocked notifications, and the demo have a reason and no steps", () => {
		expect(pushAvailabilityOf(facts({ supported: false }))).toEqual({ ok: false, reason: NO_PUSH, steps: [] });
		expect(pushAvailabilityOf(facts({ supported: false, apple: true, standalone: true }))).toEqual({ ok: false, reason: NO_PUSH, steps: [] });
		expect(pushAvailabilityOf(facts({ permission: "denied" }))).toEqual({ ok: false, reason: PUSH_BLOCKED, steps: [] });
		expect(pushAvailabilityOf(facts({ demo: true }))).toEqual({ ok: false, reason: NO_PUSH, steps: [] });
	});
});

describe("the Notify this phone row", () => {
	test("says why it is unavailable, with the steps, before anything else", () => {
		expect(pushRow(unavailable, state({ enabled: false }), true)).toEqual({ kind: "unavailable", reason: "why", steps: ["one", "two"] });
	});

	test("says to turn it on at the desktop when the desktop's setting is off", () => {
		expect(pushRow({ ok: true }, state({ enabled: false }), true)).toEqual({ kind: "desktop-off", reason: DESKTOP_OFF_REASON, steps: [] });
		expect(DESKTOP_OFF_REASON).toBe("Turn on a Notify phones setting in Settings, Phone on the desktop.");
	});

	test("is on only when this phone holds a subscription and the desktop says it holds one", () => {
		expect(pushRow({ ok: true }, state({ subscribed: true }), true)).toEqual({ kind: "switch", on: true, ready: true });
		expect(pushRow({ ok: true }, state({ subscribed: true }), false)).toEqual({ kind: "switch", on: false, ready: true });
		expect(pushRow({ ok: true }, state({ subscribed: false }), true)).toEqual({ kind: "switch", on: false, ready: true });
	});

	test("is not ready while the desktop has not said, so the switch cannot be tapped", () => {
		expect(pushRow({ ok: true }, null, true)).toEqual({ kind: "switch", on: false, ready: false });
		expect(pushRow({ ok: true }, null, false)).toEqual({ kind: "switch", on: false, ready: false });
	});

	test("is never hidden: it is the Settings row", () => {
		expect(pushRow(unavailable, null, false)).toEqual({ kind: "unavailable", reason: "why", steps: ["one", "two"] });
		expect(pushRow({ ok: true }, null, true)).toEqual({ kind: "switch", on: false, ready: false });
	});
});

describe("what a connect does with a held subscription", () => {
	test("nothing without one", () => {
		expect(resubscribeStep(state(), null, "granted")).toBe("none");
	});

	test("sends it again when the key matches, even if the desktop holds one, but not while the desktop's setting is off", () => {
		expect(resubscribeStep(state({ subscribed: true }), { key: "K1" }, "granted")).toBe("send");
		expect(resubscribeStep(state({ subscribed: false }), { key: "K1" }, "default")).toBe("send");
		expect(resubscribeStep(state({ enabled: false }), { key: "K1" }, "granted")).toBe("none");
	});

	test("remakes it with the new key when permission is already given and the setting is on, else drops it", () => {
		expect(resubscribeStep(state({ key: "K2" }), { key: "K1" }, "granted")).toBe("remake");
		expect(resubscribeStep(state({ key: "K2" }), { key: "K1" }, "default")).toBe("drop");
		expect(resubscribeStep(state({ key: "K2", enabled: false }), { key: "K1" }, "granted")).toBe("drop");
	});
});

/** A phone's push with a subscription it can hold, recording what was done. */
function fakePush(held: { data: PushSubscriptionData; key: string } | null, permission = "granted", available = true) {
	const log: string[] = [];
	/** The sessions it was asked to close the notifications of. */
	const cleared: string[] = [];
	let current = held;
	const push: BrowserPush = {
		availability: () => available ? { ok: true } : { ok: false, reason: "no", steps: [] },
		permission: () => permission,
		subscription: async () => current,
		enable: async key => {
			log.push(`enable ${key}`);
			current = { data, key };
			return data;
		},
		disable: async () => {
			log.push("disable");
			current = null;
		},
		takeOpenedSession: async () => null,
		onOpenSession: () => () => undefined,
		clearNotices: async clears => {
			for (const session of ["s1", "s2", "s3"]) if (clears(session)) cleared.push(session);
		},
	};
	return { push, log, cleared };
}

function fakeEngine(answer: PushState, fail = false) {
	const sent: (PushSubscriptionData | null)[] = [];
	return {
		sent,
		readPush: async () => answer,
		setPush: async (subscription: PushSubscriptionData | null) => {
			sent.push(subscription);
			if (fail) throw new Error("no");
		},
	};
}

describe("syncing on connect", () => {
	test("sends the held subscription again, and reads as subscribed", async () => {
		const { push, log } = fakePush({ data, key: "K1" });
		const engine = fakeEngine(state());
		expect(await syncPush(engine, push)).toEqual({ state: state({ subscribed: true }), held: true });
		expect(engine.sent).toEqual([data]);
		expect(log).toEqual([]);
	});

	test("with the desktop's keys remade, subscribes again with the new key and sends it", async () => {
		const { push, log } = fakePush({ data, key: "K1" });
		const engine = fakeEngine(state({ key: "K2", subscribed: true }));
		const sync = await syncPush(engine, push);
		expect(log).toEqual(["enable K2"]);
		expect(engine.sent).toEqual([data]);
		expect(sync.held).toBe(true);
	});

	test("with the keys remade and no permission to ask again, drops the old subscription and never prompts", async () => {
		const { push, log } = fakePush({ data, key: "K1" }, "default");
		const engine = fakeEngine(state({ key: "K2", subscribed: true }));
		expect(await syncPush(engine, push)).toEqual({ state: state({ key: "K2", subscribed: false }), held: false });
		expect(log).toEqual(["disable"]);
		expect(engine.sent).toEqual([]);
	});

	test("without a subscription it only reads, and where push is unavailable it asks nothing", async () => {
		const none = fakePush(null);
		const engine = fakeEngine(state());
		expect(await syncPush(engine, none.push)).toEqual({ state: state(), held: false });
		expect(engine.sent).toEqual([]);
		const unavailable = fakePush(null, "granted", false);
		expect(await syncPush(engine, unavailable.push)).toEqual({ state: null, held: false });
	});

	test("a desktop that does not answer, or refuses the send, never throws", async () => {
		const { push } = fakePush({ data, key: "K1" });
		const silent = { readPush: () => Promise.reject(new Error("no")), setPush: async () => undefined };
		expect(await syncPush(silent, push)).toEqual({ state: null, held: true });
		const refusing = fakeEngine(state(), true);
		expect((await syncPush(refusing, push)).held).toBe(true);
	});
});

/** A desktop whose answer to readPush waits for the test, and which can say its switch changed. */
function slowDesktop() {
	const read = Promise.withResolvers<PushState>();
	const listeners = new Set<(enabled: boolean) => void>();
	const engine = {
		readPush: () => read.promise,
		setPush: async () => undefined,
		onPushChanged: (listener: (enabled: boolean) => void) => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
	};
	const say = (enabled: boolean) => listeners.forEach(listener => listener(enabled));
	return { engine, read, say, listeners };
}

/** What the Settings screen knows while following the desktop, starting from nothing. */
function followed(desktop: ReturnType<typeof slowDesktop>, push: BrowserPush, page: { known: PushSync } = { known: { state: null, held: false } }) {
	const stop = followPush(desktop.engine, push, change => void (page.known = change(page.known)));
	const row = () => pushRow(push.availability(), page.known.state, page.known.held);
	return { page, row, stop };
}

/** Let every step of syncPush that can run, run. */
const settled = () => new Promise(done => setTimeout(done, 0));

describe("following the desktop while connected (issue 1283)", () => {
	const off = { kind: "desktop-off" as const, reason: DESKTOP_OFF_REASON, steps: [] };
	const usable = { kind: "switch" as const, on: false, ready: true };

	test.each([[false, off], [true, usable]])("a switch to %p heard while the read is open shows over the older answer", async (enabled, row) => {
		const desktop = slowDesktop();
		const page = followed(desktop, fakePush(null).push);
		desktop.say(enabled);
		desktop.read.resolve(state({ enabled: !enabled }));
		await settled();
		expect(page.row()).toEqual(row);
	});

	test("one heard after the answer, while the connect is still mending, shows too, and the latest of two wins", async () => {
		const desktop = slowDesktop();
		const subscription = Promise.withResolvers<null>();
		const page = followed(desktop, { ...fakePush(null).push, subscription: () => subscription.promise });
		desktop.say(true);
		desktop.read.resolve(state());
		await settled();
		desktop.say(false);
		subscription.resolve(null);
		await settled();
		expect(page.row()).toEqual(off);
		desktop.say(true);
		expect(page.row()).toEqual(usable);
	});

	test("one heard before a read that fails invents no answer", async () => {
		const desktop = slowDesktop();
		const page = followed(desktop, fakePush(null).push);
		desktop.say(true);
		desktop.read.reject(new Error("no"));
		await settled();
		expect(page.page.known.state).toBeNull();
		expect(page.row()).toEqual({ kind: "switch", on: false, ready: false });
	});

	test("a new connection forgets what the last one heard, and the last one changes nothing more", async () => {
		const first = slowDesktop();
		const before = followed(first, fakePush(null).push);
		first.say(false);
		before.stop();
		expect(first.listeners.size).toBe(0);
		const second = slowDesktop();
		const after = followed(second, fakePush(null).push, before.page);
		second.read.resolve(state({ enabled: true }));
		await settled();
		expect(after.row()).toEqual(usable);
		first.read.resolve(state({ enabled: false }));
		await settled();
		expect(after.row()).toEqual(usable);
	});
});

describe("turning on and off", () => {
	test("on asks the phone first, then the desktop keeps it", async () => {
		const { push, log } = fakePush(null);
		const engine = fakeEngine(state());
		await enablePush(engine, push, "K1");
		expect(log).toEqual(["enable K1"]);
		expect(engine.sent).toEqual([data]);
	});

	test("on drops the phone's subscription when the desktop refuses it", async () => {
		const { push, log } = fakePush(null);
		await expect(enablePush(fakeEngine(state(), true), push, "K1")).rejects.toThrow("no");
		expect(log).toEqual(["enable K1", "disable"]);
	});

	test("off tells the desktop, then unsubscribes; a desktop that refuses leaves the phone subscribed", async () => {
		const { push, log } = fakePush({ data, key: "K1" });
		const engine = fakeEngine(state());
		await disablePush(engine, push);
		expect(engine.sent).toEqual([null]);
		expect(log).toEqual(["disable"]);
		const kept = fakePush({ data, key: "K1" });
		await expect(disablePush(fakeEngine(state(), true), kept.push)).rejects.toThrow("no");
		expect(kept.log).toEqual([]);
	});

	test("Disconnect tells a connected desktop at most for the time given, then unsubscribes, and never throws", async () => {
		const { push, log } = fakePush({ data, key: "K1" });
		const engine = fakeEngine(state());
		await stopPush(engine, push, 50);
		expect(engine.sent).toEqual([null]);
		expect(log).toEqual(["disable"]);
		const slow = { setPush: () => new Promise<void>(() => undefined) };
		const started = Date.now();
		await stopPush(slow, push, 30);
		expect(Date.now() - started).toBeLessThan(1000);
		await stopPush(null, push, 30);
		const stuck = { ...fakePush({ data, key: "K1" }).push, disable: () => new Promise<void>(() => undefined) };
		const waited = Date.now();
		await stopPush(null, stuck, 30);
		expect(Date.now() - waited).toBeLessThan(1500);
		await stopPush({ setPush: () => Promise.reject(new Error("no")) }, push, 30);
	});
});

describe("a tap on the switch", () => {
	test("does nothing while busy or before the desktop has said", () => {
		expect(toggleAction({ state: state(), held: false }, true)).toBeNull();
		expect(toggleAction({ state: null, held: true }, false)).toBeNull();
	});

	test("turns on unless this phone holds a subscription the desktop knows, and carries the desktop's key", () => {
		expect(toggleAction({ state: state({ subscribed: true }), held: true }, false)).toEqual({ turningOn: false, key: "K1" });
		expect(toggleAction({ state: state({ subscribed: true }), held: false }, false)).toEqual({ turningOn: true, key: "K1" });
		expect(toggleAction({ state: state({ subscribed: false }), held: true }, false)).toEqual({ turningOn: true, key: "K1" });
	});

	test("the page then knows the new state, and a lost desktop answer stays lost", () => {
		expect(toggled({ state: state(), held: false }, true)).toEqual({ held: true, state: state({ subscribed: true }) });
		expect(toggled({ state: state({ subscribed: true }), held: true }, false)).toEqual({ held: false, state: state({ subscribed: false }) });
		expect(toggled({ state: null, held: false }, true)).toEqual({ held: true, state: null });
	});

	test("the desktop's switch changing is only its `enabled`, and nothing before it has answered", () => {
		expect(desktopSwitched({ state: state({ enabled: true, subscribed: true }), held: true }, false)).toEqual({ held: true, state: state({ enabled: false, subscribed: true }) });
		expect(desktopSwitched({ state: null, held: true }, true)).toEqual({ state: null, held: true });
	});
});

describe("which push services take a clear (issue 827)", () => {
	test("only Google's, where Chromium browsers on Android push through", () => {
		expect(takesClears("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
		for (const endpoint of [
			"https://web.push.apple.com/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://push.example/abc",
			"https://fcm.googleapis.com.evil.example/abc", "https://evilfcm.googleapis.com/abc", "https://example.com/fcm.googleapis.com",
			"http://fcm.googleapis.com/abc", "https://user@fcm.googleapis.com.evil.example/", "not a url", "",
		]) expect(takesClears(endpoint)).toBe(false);
	});
});

describe("closing what a phone shows (issue 827)", () => {
	const shown = (session: unknown) => {
		const item = { data: { session } as unknown, closed: false, close() { item.closed = true; } };
		return item;
	};
	const registration = (items: ReturnType<typeof shown>[], tags: (string | undefined)[] = []) => ({
		getNotifications: async (filter?: { tag?: string }) => {
			tags.push(filter?.tag);
			return items;
		},
	});

	test("closes the notifications whose session matches, reading them without a tag, and leaves the others and test ones", async () => {
		const items = [shown("s1"), shown("s2"), shown(null), shown(""), shown(7), shown("s1")];
		const tags: (string | undefined)[] = [];
		await closeNotices(registration(items, tags), session => session === "s1");
		expect(items.map(item => item.closed)).toEqual([true, false, false, false, false, true]);
		expect(tags).toEqual([undefined]);
	});

	test("closes nothing when no session matches, and never throws", async () => {
		const items = [shown("s1")];
		await closeNotices(registration(items), () => false);
		expect(items[0]!.closed).toBe(false);
		await closeNotices({ getNotifications: () => Promise.reject(new Error("no")) }, () => true);
		const broken = { data: { session: "s1" }, close: () => { throw new Error("no"); } };
		const other = shown("s1");
		await closeNotices({ getNotifications: async () => [broken, other] }, () => true);
		expect(other.closed).toBe(true);
	});

	test("a cleared notice closes only that session's, and any failure is swallowed", async () => {
		const { push, cleared } = fakePush(null);
		await closeNotice(push, "s2");
		expect(cleared).toEqual(["s2"]);
		await closeNotice({ ...push, clearNotices: () => Promise.reject(new Error("no")) }, "s2");
	});

	test("coming back reads what the desktop holds and closes every session not in it, even with notifications off on the desktop", async () => {
		const { push, cleared } = fakePush({ data, key: "K1" });
		await closeUnheld(fakeEngine(state({ held: ["s2"], enabled: false })), push);
		expect(cleared).toEqual(["s1", "s3"]);
	});

	test("with the desktop silent, or no way to show notifications here, closes nothing", async () => {
		const { push, cleared } = fakePush({ data, key: "K1" });
		await closeUnheld({ readPush: () => Promise.reject(new Error("no")) }, push);
		const unavailable = fakePush(null, "granted", false);
		await closeUnheld(fakeEngine(state()), unavailable.push);
		// A desktop still starting does not know its kept sessions, so nothing is taken for old.
		await closeUnheld(fakeEngine(state({ held: null })), push);
		expect(cleared).toEqual([]);
		expect(unavailable.cleared).toEqual([]);
	});

	test("every connect closes what the desktop no longer holds, and keeps what it holds", async () => {
		const { push, cleared } = fakePush({ data, key: "K1" });
		await syncPush(fakeEngine(state({ held: ["s1"] })), push);
		expect(cleared).toEqual(["s2", "s3"]);
		const off = fakePush(null);
		await syncPush(fakeEngine(state({ enabled: false, held: [] })), off.push);
		expect(off.cleared).toEqual(["s1", "s2", "s3"]);
		const silent = fakePush({ data, key: "K1" });
		await syncPush({ readPush: () => Promise.reject(new Error("no")), setPush: async () => undefined }, silent.push);
		expect(silent.cleared).toEqual([]);
	});
});
