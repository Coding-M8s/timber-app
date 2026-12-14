import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { BADGE_REQUEST, OPEN_CACHE, OPEN_REQUEST, PUSH_TTL } from "../src/phone/push-notice";

/*
 * The worker's own push handling (issue 828) and its tap on a notification, run with fake globals: src/phone/sw.ts is imported once, registers its
 * listeners on a fake `self`, and the test sends it pushes the way the browser does.
 */

type Listener = (event: unknown) => void;
const listeners = new Map<string, Listener>();
const shown: { title: string; options: unknown }[] = [];
const posted: unknown[] = [];
const calls: string[] = [];
const store = new Map<string, string>();
let badgeApi: { setAppBadge?: (count: number) => Promise<void>; clearAppBadge?: () => Promise<void> } = {};
let failShow = false;
/** The windows the worker finds, and what was done to them. */
type FakeWindow = { focus: () => Promise<void>; postMessage: (message: unknown) => void };
let windows: FakeWindow[] = [];
const opened: string[] = [];
const kept = { self: undefined as unknown, caches: undefined as unknown };

beforeAll(async () => {
	kept.self = (globalThis as { self?: unknown }).self;
	kept.caches = (globalThis as { caches?: unknown }).caches;
	const fake = {
		addEventListener: (type: string, listener: Listener) => void listeners.set(type, listener),
		skipWaiting: () => Promise.resolve(),
		clients: {
			claim: () => Promise.resolve(),
			// A push finds one open page to tell, unless the test sets other windows.
			matchAll: async () => windows,
			openWindow: async (url: string) => void opened.push(url),
		},
		registration: {
			showNotification: async (title: string, options: unknown) => {
				if (failShow) throw new Error("no notifications");
				shown.push({ title, options });
			},
			getNotifications: async () => [],
		},
		get navigator() {
			return badgeApi;
		},
	};
	Object.defineProperty(globalThis, "self", { value: fake, configurable: true, writable: true });
	Object.defineProperty(globalThis, "caches", {
		configurable: true,
		writable: true,
		value: {
			open: async (name: string) => ({
				match: async (request: string) => (store.has(`${name}${request}`) ? new Response(store.get(`${name}${request}`)) : undefined),
				put: async (request: string, response: Response) => void store.set(`${name}${request}`, await response.text()),
			}),
		},
	});
	await import("../src/phone/sw");
});

afterAll(() => {
	Object.defineProperty(globalThis, "self", { value: kept.self, configurable: true, writable: true });
	Object.defineProperty(globalThis, "caches", { value: kept.caches, configurable: true, writable: true });
});

beforeEach(() => {
	shown.length = 0;
	posted.length = 0;
	calls.length = 0;
	store.clear();
	failShow = false;
	windows = [{ focus: async () => {}, postMessage: message => void posted.push(message) }];
	opened.length = 0;
	badgeApi = { setAppBadge: async count => void calls.push(`set ${count}`), clearAppBadge: async () => void calls.push("clear") };
});

const T = 1_700_000_000_000;
const text = (extra: Record<string, unknown> = {}) => JSON.stringify({ v: 1, title: "Claude", body: "needs you", session: "s1", ...extra });

/** A push as the browser delivers it, and the wait it asked for. */
async function push(data: string | null): Promise<void> {
	const waits: Promise<unknown>[] = [];
	listeners.get("push")!({ data: data === null ? null : { text: () => data }, waitUntil: (wait: Promise<unknown>) => void waits.push(wait) });
	await Promise.all(waits);
}

describe("the worker's push handling with a badge (issue 828)", () => {
	test("a push with a count shows its notification and sets the icon, then tells the open pages", async () => {
		await push(text({ badge: 3, at: T }));
		expect(shown).toHaveLength(1);
		expect(calls).toEqual(["set 3"]);
		expect(posted).toEqual([{ t: "badge" }]);
		expect(store.get(`${OPEN_CACHE}${BADGE_REQUEST}`)).toBe(String(T));
	});

	test("0 clears the icon", async () => {
		await push(text({ badge: 0, at: T }));
		expect(calls).toEqual(["clear"]);
	});

	test("a clear push still takes its notifications back and shows none, and sets the icon", async () => {
		await push(text({ clear: true, badge: 1, at: T }));
		expect(shown).toEqual([]);
		expect(calls).toEqual(["set 1"]);
	});

	test("no count, a garbage count, or no data leaves the icon alone and still shows the notification", async () => {
		for (const data of [text(), text({ badge: -2, at: T }), text({ badge: "x", at: T }), text({ badge: 2 }), "not json", null]) await push(data);
		expect(shown).toHaveLength(6);
		expect(calls).toEqual([]);
		expect(posted).toEqual([]);
	});

	test("an older push held while the phone was offline is skipped, but its notification is shown", async () => {
		await push(text({ badge: 5, at: T }));
		await push(text({ badge: 1, at: T - 1000 }));
		expect(calls).toEqual(["set 5"]);
		expect(shown).toHaveLength(2);
		expect(store.get(`${OPEN_CACHE}${BADGE_REQUEST}`)).toBe(String(T));
	});

	test("a push counted long before the kept one means the desktop's clock was set back, and it is applied", async () => {
		await push(text({ badge: 5, at: T }));
		await push(text({ badge: 2, at: T - PUSH_TTL - 1 }));
		expect(calls).toEqual(["set 5", "set 2"]);
	});

	test("pushes that overlap are applied one after another, in the order they arrived", async () => {
		const slow: (() => void)[] = [];
		badgeApi = { setAppBadge: count => new Promise<void>(done => slow.push(() => (calls.push(`set ${count}`), done()))), clearAppBadge: async () => void calls.push("clear") };
		const first = push(text({ badge: 1, at: T }));
		const second = push(text({ badge: 2, at: T + 1 }));
		await new Promise(done => setTimeout(done, 20));
		expect(slow).toHaveLength(1);
		slow[0]!();
		await new Promise(done => setTimeout(done, 20));
		slow[1]!();
		await Promise.all([first, second]);
		expect(calls).toEqual(["set 1", "set 2"]);
	});

	test("a phone with no badge API, or one that rejects, still shows the notification and never fails the push", async () => {
		badgeApi = {};
		await push(text({ badge: 3, at: T }));
		badgeApi = { setAppBadge: async () => Promise.reject(new Error("refused")), clearAppBadge: async () => Promise.reject(new Error("refused")) };
		await push(text({ badge: 4, at: T + 1 }));
		await push(text({ badge: 0, at: T + 2 }));
		expect(shown).toHaveLength(3);
		expect(posted).toEqual([]);
	});

	test("a notification that cannot be shown is still the push's failure, as before", async () => {
		failShow = true;
		await expect(push(text({ badge: 3, at: T }))).rejects.toThrow("no notifications");
	});
});

describe("a tap on a notification", () => {
	/** A tap as the browser delivers it, with the notification's closing counted. */
	async function tap(session: string | null): Promise<{ closed: number }> {
		const waits: Promise<unknown>[] = [];
		const result = { closed: 0 };
		listeners.get("notificationclick")!({ notification: { close: () => void (result.closed += 1), data: { session } }, waitUntil: (wait: Promise<unknown>) => void waits.push(wait) });
		await Promise.all(waits);
		return result;
	}
	const saved = () => store.get(`${OPEN_CACHE}${OPEN_REQUEST}`);
	const window_ = (focus: () => Promise<void> = async () => {}): FakeWindow => ({ focus: async () => (calls.push("focus"), focus()), postMessage: message => void posted.push(message) });

	test("an open window is focused and told the session, the notification is closed, and the session is saved", async () => {
		windows = [window_()];
		expect((await tap("s1")).closed).toBe(1);
		expect(calls).toEqual(["focus"]);
		expect(posted).toEqual([{ t: "open-session", session: "s1" }]);
		expect(saved()).toBe("s1");
		expect(opened).toEqual([]);
	});

	test("with no window, one is opened and the session is saved", async () => {
		windows = [];
		await tap("s1");
		expect(opened).toEqual(["./"]);
		expect(saved()).toBe("s1");
	});

	test("a window that cannot be focused is replaced by a new one", async () => {
		windows = [window_(() => Promise.reject(new Error("closed")))];
		await tap("s1");
		expect(calls).toEqual(["focus"]);
		expect(posted).toEqual([]);
		expect(opened).toEqual(["./"]);
	});

	test("a test notification focuses the window with no message and saves nothing", async () => {
		windows = [window_()];
		await tap(null);
		expect(calls).toEqual(["focus"]);
		expect(posted).toEqual([]);
		expect(saved()).toBeUndefined();
		expect(opened).toEqual([]);
	});
});
