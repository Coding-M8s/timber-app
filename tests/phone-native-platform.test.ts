import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type NativeInit } from "../src/shared/phone/native-bridge";
import { b64url } from "../src/shared/phone/secure-channel";
import { ENABLE_TIMEOUT_MS, REQUEST_TIMEOUT_MS, type NativeWindow, choosePlatform, nativePlatform } from "../src/phone/native-platform";
import type { PhonePlatform } from "../src/phone/platform";
import { WelcomeScreen } from "../src/phone/screens/WelcomeScreen";

const data = { endpoint: "https://push.example/abc", p256dh: b64url(new Uint8Array([4, ...new Uint8Array(64)])), auth: b64url(new Uint8Array(16)) };
const baseInit = (change: Partial<NativeInit> = {}): NativeInit => ({ v: 1, os: "android", secret: "saved", appearance: "dark", push: { availability: { ok: true }, permission: "default", held: null }, openedSession: null, canScan: true, ...change });

/** A fake clock: timers run only when `tick` passes their time. */
function clock() {
	let now = 0;
	const timers: { at: number; run: () => void; live: boolean }[] = [];
	return {
		schedule: (run: () => void, ms: number) => {
			const timer = { at: now + ms, run, live: true };
			timers.push(timer);
			return () => void (timer.live = false);
		},
		tick(ms: number) {
			now += ms;
			for (const timer of timers) if (timer.live && timer.at <= now) { timer.live = false; timer.run(); }
		},
		live: () => timers.filter(timer => timer.live).length,
	};
}

function setup(change: Partial<NativeInit> = {}) {
	const sent: string[] = [];
	const time = clock();
	const { platform, receive } = nativePlatform(baseInit(change), text => sent.push(text), time.schedule);
	const reply = (message: object) => receive(JSON.stringify({ v: 1, type: "reply", ...message }));
	return { platform, receive, sent, time, reply };
}

describe("secret, appearance, notify, vibrate", () => {
	test("answer from the init, and a set or clear is read back at once and posted", () => {
		const { platform, sent } = setup();
		expect(platform.secret.get()).toBe("saved");
		expect(platform.appearance.get()).toBe("dark");
		platform.secret.set("new");
		expect(platform.secret.get()).toBe("new");
		platform.secret.clear();
		expect(platform.secret.get()).toBeNull();
		platform.appearance.set("light");
		expect(platform.appearance.get()).toBe("light");
		platform.notify("T", "B");
		platform.vibrate(30);
		expect(sent).toEqual([
			'{"v":1,"type":"secret.set","value":"new"}',
			'{"v":1,"type":"secret.clear"}',
			'{"v":1,"type":"appearance.set","value":"light"}',
			'{"v":1,"type":"notify","title":"T","body":"B"}',
			'{"v":1,"type":"vibrate","ms":30}',
		]);
	});

	test("scan exists only when the shell can scan, and posts", () => {
		const { platform, sent } = setup();
		platform.scan!();
		expect(sent).toEqual(['{"v":1,"type":"scan"}']);
		expect(setup({ canScan: false }).platform.scan).toBeUndefined();
	});
});

describe("push requests", () => {
	test("enable posts a request and resolves with the reply's subscription", async () => {
		const { platform, sent, reply } = setup();
		const done = platform.push.enable("key");
		expect(sent).toEqual(['{"v":1,"type":"push.enable","id":0,"key":"key"}']);
		reply({ id: 0, ok: true, value: data });
		expect(await done).toEqual(data);
	});

	test("a failed reply rejects with the shell's reason", async () => {
		const { platform, reply } = setup();
		const done = platform.push.enable("key");
		reply({ id: 0, ok: false, error: "Notifications were not allowed." });
		await expect(done).rejects.toThrow("Notifications were not allowed.");
	});

	test("a reply with an unreadable subscription rejects", async () => {
		const { platform, reply } = setup();
		const done = platform.push.enable("key");
		reply({ id: 0, ok: true, value: { endpoint: "http://x" } });
		await expect(done).rejects.toThrow();
	});

	test("replies go to their own id, and an unknown or repeated id is ignored", async () => {
		const { platform, sent, reply, time } = setup();
		const first = platform.push.disable();
		const second = platform.push.disable();
		expect(sent.map(text => JSON.parse(text).id)).toEqual([0, 1]);
		reply({ id: 7, ok: true, value: null });
		reply({ id: 1, ok: true, value: null });
		await second;
		reply({ id: 1, ok: false, error: "late" });
		reply({ id: 0, ok: true, value: null });
		await first;
		expect(time.live()).toBe(0);
	});

	test("enable times out after 60 s and the others after 10 s, with a plain error", async () => {
		const { platform, time } = setup();
		const enable = platform.push.enable("k");
		const disable = platform.push.disable();
		const taken = platform.push.takeOpenedSession();
		time.tick(REQUEST_TIMEOUT_MS);
		await expect(disable).rejects.toThrow("The app did not answer. Try again.");
		await expect(taken).rejects.toThrow("The app did not answer. Try again.");
		time.tick(ENABLE_TIMEOUT_MS - REQUEST_TIMEOUT_MS);
		await expect(enable).rejects.toThrow("The app did not answer. Try again.");
	});

	test("a reply after the timeout is ignored", async () => {
		const { platform, time, reply } = setup();
		const done = platform.push.disable();
		time.tick(REQUEST_TIMEOUT_MS);
		await expect(done).rejects.toThrow();
		reply({ id: 0, ok: true, value: null });
	});
});

describe("push state", () => {
	test("answers the init, then the latest push message", async () => {
		const held = { data, key: "k" };
		const { platform, receive } = setup({ push: { availability: { ok: false, reason: "Off." }, permission: "default", held: null } });
		expect(platform.push.availability()).toEqual({ ok: false, reason: "Off." });
		expect(platform.push.permission()).toBe("default");
		expect(await platform.push.subscription()).toBeNull();
		receive(JSON.stringify({ v: 1, type: "push", availability: { ok: true }, permission: "granted", held }));
		expect(platform.push.availability()).toEqual({ ok: true });
		expect(platform.push.permission()).toBe("granted");
		expect(await platform.push.subscription()).toEqual(held);
	});

	test("a malformed message changes nothing", () => {
		const { platform, receive } = setup();
		for (const text of ["nope", JSON.stringify({ v: 1, type: "push", availability: {}, permission: "granted", held: null }), JSON.stringify({ v: 2, type: "push" })]) receive(text);
		expect(platform.push.permission()).toBe("default");
	});
});

describe("opened sessions", () => {
	test("takeOpenedSession answers the init's session once, then asks the shell", async () => {
		const { platform, sent, reply } = setup({ openedSession: "s1" });
		expect(await platform.push.takeOpenedSession()).toBe("s1");
		expect(sent).toEqual([]);
		const next = platform.push.takeOpenedSession();
		expect(sent).toEqual(['{"v":1,"type":"push.takeOpenedSession","id":0}']);
		reply({ id: 0, ok: true, value: "s2" });
		expect(await next).toBe("s2");
		const none = platform.push.takeOpenedSession();
		reply({ id: 1, ok: true, value: null });
		expect(await none).toBeNull();
	});

	test("openSession messages reach listeners until unsubscribed", () => {
		const { platform, receive } = setup();
		const heard: string[] = [];
		const stop = platform.push.onOpenSession(session => heard.push(session));
		receive(JSON.stringify({ v: 1, type: "openSession", session: "a" }));
		stop();
		receive(JSON.stringify({ v: 1, type: "openSession", session: "b" }));
		expect(heard).toEqual(["a"]);
	});
});

describe("choosePlatform", () => {
	const good = (): NativeWindow & { posted: string[] } => {
		const posted: string[] = [];
		return { posted, __timberNative: baseInit(), ReactNativeWebView: { postMessage: (text: string) => void posted.push(text) } };
	};

	test("picks the native platform and installs the receiver when both halves are good", () => {
		const win = good();
		const platform = choosePlatform(win, () => {
			throw new Error("the browser's platform is not wanted here");
		});
		expect(platform.secret.get()).toBe("saved");
		expect(typeof win.__timberNativeReceive).toBe("function");
		platform.secret.clear();
		expect(win.posted).toEqual(['{"v":1,"type":"secret.clear"}']);
		win.__timberNativeReceive!(JSON.stringify({ v: 1, type: "push", availability: { ok: true }, permission: "granted", held: null }));
		expect(platform.push.permission()).toBe("granted");
	});

	test("picks the browser's when the init, the post function, or the version is missing or wrong", () => {
		const cases: NativeWindow[] = [{}, { ...good(), __timberNative: undefined }, { ...good(), ReactNativeWebView: undefined }, { ...good(), ReactNativeWebView: {} }, { ...good(), ReactNativeWebView: { postMessage: "x" } }, { ...good(), __timberNative: { ...baseInit(), v: 2 } }, { ...good(), __timberNative: { v: 1 } }];
		for (const win of cases) {
			const before = win.__timberNativeReceive;
			const browser = {} as PhonePlatform;
			expect(choosePlatform(win, () => browser)).toBe(browser);
			expect(win.__timberNativeReceive).toBe(before);
		}
	});
});

describe("Welcome's Scan button", () => {
	const props = { reason: null, busy: false, startingDemo: false, onConnect: () => {}, onDemo: () => {} };
	test("shows only with onScan", () => {
		expect(renderToStaticMarkup(WelcomeScreen(props))).not.toContain("Scan QR code");
		const markup = renderToStaticMarkup(WelcomeScreen({ ...props, onScan: () => {} }));
		expect(markup).toContain("Scan QR code");
		expect(markup.indexOf("Scan QR code")).toBeLessThan(markup.indexOf("pairing-link"));
	});

	test("its click handler is the one given", () => {
		let scans = 0;
		const tree = WelcomeScreen({ ...props, onScan: () => void scans++ });
		const find = (node: unknown): { onClick?: () => void } | null => {
			const element = node as { props?: { children?: unknown; onClick?: () => void } } | null | false;
			if (!element || typeof element !== "object" || !element.props) return null;
			if (element.props.onClick && JSON.stringify(element.props.children) === '"Scan QR code"') return element.props;
			for (const child of [element.props.children].flat()) { const hit = find(child); if (hit) return hit; }
			return null;
		};
		find(tree)!.onClick!();
		expect(scans).toBe(1);
	});
});
