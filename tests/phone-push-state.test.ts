import { describe, expect, test } from "bun:test";
import type { BrowserPush } from "../src/phone/platform";
import { DESKTOP_OFF_REASON, pushRow, pushRowView, resubscribeStep } from "../src/phone/push-state";
import { disablePush, enablePush, stopPush, syncPush, toggleAction, toggled } from "../src/phone/push-sync";
import type { PushState, PushSubscriptionData } from "../src/shared/phone/push";

const state = (change: Partial<PushState> = {}): PushState => ({ key: "K1", enabled: true, subscribed: false, ...change });
const data: PushSubscriptionData = { endpoint: "https://push.example/abc", p256dh: "p", auth: "a" };

describe("the Notify this phone row", () => {
	test("says why it is unavailable before anything else", () => {
		expect(pushRow({ ok: false, reason: "why" }, state({ enabled: false }), true)).toEqual({ kind: "unavailable", reason: "why" });
	});

	test("says to turn it on at the desktop when the desktop's setting is off", () => {
		expect(pushRow({ ok: true }, state({ enabled: false }), true)).toEqual({ kind: "desktop-off", reason: DESKTOP_OFF_REASON });
		expect(DESKTOP_OFF_REASON).toContain("Notify phones when an agent needs you");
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
	let current = held;
	const push: BrowserPush = {
		availability: () => available ? { ok: true } : { ok: false, reason: "no" },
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
	};
	return { push, log };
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

describe("the switch row's parts", () => {
	test("a row that is not a switch has a note and a disabled, off switch", () => {
		expect(pushRowView({ kind: "unavailable", reason: "why" }, false)).toEqual({ note: "why", checked: false, disabled: true });
		expect(pushRowView({ kind: "desktop-off", reason: "off" }, true)).toEqual({ note: "off", checked: false, disabled: true });
	});

	test("a switch has no note, is checked when on, and is disabled until ready or while busy", () => {
		expect(pushRowView({ kind: "switch", on: true, ready: true }, false)).toEqual({ note: null, checked: true, disabled: false });
		expect(pushRowView({ kind: "switch", on: false, ready: false }, false)).toEqual({ note: null, checked: false, disabled: true });
		expect(pushRowView({ kind: "switch", on: true, ready: true }, true)).toEqual({ note: null, checked: true, disabled: true });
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
});
