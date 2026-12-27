import { describe, expect, test } from "bun:test";
import nacl from "tweetnacl";
import {
	b64, b64url, createChannel, fromB64, fromB64url, makeHello, makeRefusal, makeWelcome, openHello, openWelcome, readHelloFrame,
} from "../src/shared/phone/secure-channel";

function setup() {
	const desktop = nacl.box.keyPair();
	const phone = nacl.box.keyPair();
	const hello = makeHello({ desktopKey: desktop.publicKey, phoneKeys: phone, deviceId: "dev", token: "tok", name: "iPhone", build: "b1" });
	const frame = readHelloFrame(hello.frame);
	if (frame === null) throw new Error("hello frame unreadable");
	const inner = openHello(frame, desktop.secretKey);
	if (inner === null) throw new Error("hello did not open");
	const welcome = makeWelcome({ phoneKey: phone.publicKey, desktopSecret: desktop.secretKey, echo: inner.session, build: "b1", stale: false });
	const read = openWelcome(welcome.frame, desktop.publicKey, phone.secretKey, hello.session);
	if (read === null || read.t !== "welcome") throw new Error("welcome did not open");
	const phoneChannel = createChannel(hello.session, read.session, "phone");
	const desktopChannel = createChannel(welcome.session, inner.session, "desktop");
	return { desktop, phone, hello, frame, inner, welcome, read, phoneChannel, desktopChannel };
}

describe("base64 helpers", () => {
	test("round trip, and bad text is null", () => {
		const bytes = nacl.randomBytes(33);
		expect(fromB64(b64(bytes))).toEqual(bytes);
		expect(fromB64url(b64url(bytes))).toEqual(bytes);
		expect(b64url(new Uint8Array([251, 255]))).not.toMatch(/[+/=]/);
		expect(fromB64("not base64!")).toBeNull();
		expect(fromB64url("a+b")).toBeNull();
	});
});

describe("hello and welcome", () => {
	test("the welcome says how the desktop writes commands, POSIX when it does not say (issue 1372)", () => {
		const { desktop, phone, hello, inner, read } = setup();
		expect(read.commands).toBe("posix");
		const welcome = makeWelcome({ phoneKey: phone.publicKey, desktopSecret: desktop.secretKey, echo: inner.session, build: "b1", stale: false, commands: "powershell" });
		expect(openWelcome(welcome.frame, desktop.publicKey, phone.secretKey, hello.session)).toMatchObject({ t: "welcome", commands: "powershell" });
	});

	test("the hello opens on the desktop and carries what the phone said", () => {
		const { frame, inner, hello, phone } = setup();
		expect(frame.deviceId).toBe("dev");
		expect(frame.phoneKey).toEqual(phone.publicKey);
		expect(inner).toEqual({ token: "tok", name: "iPhone", build: "b1", session: hello.session.publicKey, ask: false });
	});

	test("a session then carries frames both ways", () => {
		const { phoneChannel, desktopChannel } = setup();
		expect(desktopChannel.open(phoneChannel.seal({ t: "ready" }))).toEqual({ t: "ready" });
		expect(phoneChannel.open(desktopChannel.seal({ t: "ready" }))).toEqual({ t: "ready" });
		expect(phoneChannel.open(desktopChannel.seal({ id: 1, result: [1] }))).toEqual({ id: 1, result: [1] });
		expect(desktopChannel.open(phoneChannel.seal({ id: 2, method: "x" }))).toEqual({ id: 2, method: "x" });
	});

	test("a phone with another desktop key cannot read the welcome, and the desktop cannot open its hello", () => {
		const { welcome, hello, phone, desktop } = setup();
		const other = nacl.box.keyPair();
		expect(openWelcome(welcome.frame, other.publicKey, phone.secretKey, hello.session)).toBeNull();
		const wrong = makeHello({ desktopKey: other.publicKey, phoneKeys: phone, deviceId: "dev", token: "t", name: "n", build: "b" });
		const frame = readHelloFrame(wrong.frame);
		expect(frame && openHello(frame, desktop.secretKey)).toBeNull();
	});

	test("a tampered box does not open", () => {
		const { frame, desktop, welcome, hello, phone } = setup();
		const box = new Uint8Array(frame.box);
		box[0] = (box[0] ?? 0) ^ 1;
		expect(openHello({ ...frame, box }, desktop.secretKey)).toBeNull();
		const parsed = JSON.parse(welcome.frame) as { nonce: string; box: string };
		const bad = fromB64(parsed.box) as Uint8Array;
		bad[bad.length - 1] = (bad[bad.length - 1] ?? 0) ^ 1;
		expect(openWelcome(JSON.stringify({ nonce: parsed.nonce, box: b64(bad) }), desktop.publicKey, phone.secretKey, hello.session)).toBeNull();
	});

	test("a welcome that echoes another session is refused", () => {
		const { hello, desktop, phone } = setup();
		const other = nacl.box.keyPair();
		const welcome = makeWelcome({ phoneKey: phone.publicKey, desktopSecret: desktop.secretKey, echo: other.publicKey, build: "b", stale: false });
		expect(openWelcome(welcome.frame, desktop.publicKey, phone.secretKey, hello.session)).toBeNull();
		const refusal = makeRefusal({ phoneKey: phone.publicKey, desktopSecret: desktop.secretKey, echo: other.publicKey, revoked: false });
		expect(openWelcome(refusal, desktop.publicKey, phone.secretKey, hello.session)).toBeNull();
	});

	test("a welcome cannot pass as a hello, nor a hello as a welcome", () => {
		const { welcome, hello, frame, desktop, phone } = setup();
		const parsed = JSON.parse(welcome.frame) as { nonce: string; box: string };
		const asHello = readHelloFrame(JSON.stringify({ v: 1, deviceId: "dev", phoneKey: b64(phone.publicKey), nonce: parsed.nonce, box: parsed.box }));
		expect(asHello).not.toBeNull();
		expect(asHello && openHello(asHello, desktop.secretKey)).toBeNull();
		const helloAsAnswer = JSON.stringify({ nonce: b64(frame.nonce), box: b64(frame.box) });
		expect(openWelcome(helloAsAnswer, desktop.publicKey, phone.secretKey, hello.session)).toBeNull();
	});

	test("a refusal opens with the revoked flag, or without", () => {
		const { hello, desktop, phone } = setup();
		const echo = hello.session.publicKey;
		const plain = makeRefusal({ phoneKey: phone.publicKey, desktopSecret: desktop.secretKey, echo, revoked: false });
		const revoked = makeRefusal({ phoneKey: phone.publicKey, desktopSecret: desktop.secretKey, echo, revoked: true });
		expect(openWelcome(plain, desktop.publicKey, phone.secretKey, hello.session)).toEqual({ t: "refused", revoked: false });
		expect(openWelcome(revoked, desktop.publicKey, phone.secretKey, hello.session)).toEqual({ t: "refused", revoked: true });
	});

	test("a stale welcome says so", () => {
		const { hello, desktop, phone, inner } = setup();
		const welcome = makeWelcome({ phoneKey: phone.publicKey, desktopSecret: desktop.secretKey, echo: inner.session, build: "b2", stale: true });
		const read = openWelcome(welcome.frame, desktop.publicKey, phone.secretKey, hello.session);
		expect(read).toMatchObject({ t: "welcome", build: "b2", stale: true });
	});

	test("anything that is not a hello frame is null", () => {
		for (const text of ["", "[]", "{", JSON.stringify({ id: 1, method: "hello", params: { token: "t", build: "b" } }), JSON.stringify({ v: 2, deviceId: "d", phoneKey: "", nonce: "", box: "" })]) {
			expect(readHelloFrame(text)).toBeNull();
		}
	});
});

describe("the session channel", () => {
	test("a repeated n is refused", () => {
		const { phoneChannel, desktopChannel } = setup();
		const first = phoneChannel.seal("a");
		expect(desktopChannel.open(first)).toBe("a");
		expect(desktopChannel.open(first)).toBeNull();
	});

	test("a lower n is refused", () => {
		const { phoneChannel, desktopChannel } = setup();
		const first = phoneChannel.seal("a");
		const second = phoneChannel.seal("b");
		expect(desktopChannel.open(first)).toBe("a");
		expect(desktopChannel.open(second)).toBe("b");
		expect(desktopChannel.open(first)).toBeNull();
	});

	test("a skipped n is refused", () => {
		const { phoneChannel, desktopChannel } = setup();
		phoneChannel.seal("a");
		expect(desktopChannel.open(phoneChannel.seal("b"))).toBeNull();
	});

	test("an n that is not a safe integer is refused", () => {
		const { phoneChannel, desktopChannel } = setup();
		const frame = JSON.parse(phoneChannel.seal("a")) as { n: number; b: string };
		for (const n of [0.5, "0", null, -1, 1e300, Number.MAX_SAFE_INTEGER + 2]) {
			expect(desktopChannel.open(JSON.stringify({ n, b: frame.b }))).toBeNull();
		}
		expect(desktopChannel.open(JSON.stringify({ n: 0 }))).toBeNull();
		expect(desktopChannel.open("{")).toBeNull();
		expect(desktopChannel.open(JSON.stringify({ n: 0, b: frame.b }))).toBe("a");
	});

	test("a tampered frame is refused", () => {
		const { phoneChannel, desktopChannel } = setup();
		const frame = JSON.parse(phoneChannel.seal("a")) as { n: number; b: string };
		const bytes = fromB64(frame.b) as Uint8Array;
		bytes[0] = (bytes[0] ?? 0) ^ 1;
		expect(desktopChannel.open(JSON.stringify({ n: 0, b: b64(bytes) }))).toBeNull();
	});

	test("a frame cannot be sent back to its sender, and each side only opens the other's frames", () => {
		const { phoneChannel, desktopChannel } = setup();
		const fromPhone = phoneChannel.seal("a");
		expect(phoneChannel.open(fromPhone)).toBeNull();
		expect(desktopChannel.open(fromPhone)).toBe("a");
	});

	test("frames of an old session cannot be opened by a new one", () => {
		const old = setup();
		const frame = old.phoneChannel.seal({ id: 1, method: "listRepositories" });
		const fresh = setup();
		expect(fresh.desktopChannel.open(frame)).toBeNull();
		// Same long-term keys, new session keys.
		const hello = makeHello({ desktopKey: old.desktop.publicKey, phoneKeys: old.phone, deviceId: "dev", token: "tok", name: "n", build: "b1" });
		const parsed = readHelloFrame(hello.frame);
		const inner = parsed && openHello(parsed, old.desktop.secretKey);
		if (!inner) throw new Error("hello did not open");
		const welcome = makeWelcome({ phoneKey: old.phone.publicKey, desktopSecret: old.desktop.secretKey, echo: inner.session, build: "b1", stale: false });
		const next = createChannel(welcome.session, inner.session, "desktop");
		expect(next.open(frame)).toBeNull();
	});
});
