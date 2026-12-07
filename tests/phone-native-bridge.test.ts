import { describe, expect, test } from "bun:test";
import { MAX_SECRET, MAX_TEXT, NATIVE_BRIDGE_VERSION, readNativeInit, readPageMessage, readShellMessage } from "../src/shared/phone/native-bridge";
import { b64url } from "../src/shared/phone/secure-channel";

const subscription = () => ({ endpoint: "https://push.example/abc", p256dh: b64url(new Uint8Array([4, ...new Uint8Array(64)])), auth: b64url(new Uint8Array(16)) });
const pushState = () => ({ availability: { ok: true }, permission: "granted", held: { data: subscription(), key: "k" } });
const init = (change: Record<string, unknown> = {}) => ({ v: 1, os: "android", secret: null, appearance: "dark", push: pushState(), openedSession: null, canScan: true, ...change });
const json = (value: unknown) => JSON.stringify(value);

describe("NativeInit", () => {
	test("is version 1", () => expect(NATIVE_BRIDGE_VERSION).toBe(1));

	test("reads good input", () => {
		expect(readNativeInit(init())).toEqual(init() as never);
		expect(readNativeInit(init({ os: "ios", secret: "s", openedSession: "t1", push: { availability: { ok: false, reason: "No." }, permission: "denied", held: null } }))).not.toBeNull();
	});

	test("rejects the wrong version, os, field types, oversize strings, and a bad subscription", () => {
		const bad: unknown[] = [null, "x", [], init({ v: 2 }), init({ v: undefined }), init({ os: "windows" }), init({ secret: 4 }), init({ secret: "x".repeat(MAX_SECRET + 1) }), init({ appearance: 1 }), init({ canScan: "yes" }), init({ openedSession: 3 }), init({ push: null }), init({ push: { ...pushState(), availability: { ok: false } } }), init({ push: { ...pushState(), availability: {} } }), init({ push: { ...pushState(), permission: 3 } }), init({ push: { ...pushState(), held: { data: { ...subscription(), endpoint: "http://x" }, key: "k" } } }), init({ push: { ...pushState(), held: { data: subscription() } } }), init({ push: { ...pushState(), held: 4 } })];
		for (const value of bad) expect(readNativeInit(value)).toBeNull();
	});
});

describe("PageMessage", () => {
	test("reads each good message", () => {
		const good = [{ v: 1, type: "secret.set", value: "s" }, { v: 1, type: "secret.clear" }, { v: 1, type: "appearance.set", value: "dark" }, { v: 1, type: "notify", title: "t", body: "b" }, { v: 1, type: "vibrate", ms: 0 }, { v: 1, type: "vibrate", ms: 5000 }, { v: 1, type: "scan" }, { v: 1, type: "push.enable", id: 1, key: "k" }, { v: 1, type: "push.disable", id: 2 }, { v: 1, type: "push.subscription", id: 3 }, { v: 1, type: "push.takeOpenedSession", id: 4 }];
		for (const message of good) expect(readPageMessage(json(message))).toEqual(message as never);
	});

	test("rejects non-text, bad JSON, version, unknown type, wrong fields, and oversize", () => {
		const bad: unknown[] = [null, 4, "", "nope", "[]", "null", json({ v: 2, type: "scan" }), json({ type: "scan" }), json({ v: 1, type: "reboot" }), json({ v: 1 }), json({ v: 1, type: "secret.set", value: 4 }), json({ v: 1, type: "secret.set", value: "x".repeat(MAX_SECRET + 1) }), json({ v: 1, type: "notify", title: "t" }), json({ v: 1, type: "notify", title: "x".repeat(MAX_TEXT + 1), body: "b" }), json({ v: 1, type: "vibrate", ms: -1 }), json({ v: 1, type: "vibrate", ms: 5001 }), json({ v: 1, type: "vibrate", ms: "9" }), json({ v: 1, type: "push.enable", id: 1 }), json({ v: 1, type: "push.enable", key: "k" }), json({ v: 1, type: "push.disable", id: "1" }), json({ v: 1, type: "push.disable", id: 1.5 })];
		for (const value of bad) expect(readPageMessage(value)).toBeNull();
	});
});

describe("ShellMessage", () => {
	test("reads each good message", () => {
		const state = pushState();
		const good = [{ v: 1, type: "reply", id: 1, ok: true, value: null }, { v: 1, type: "reply", id: 1, ok: false, error: "No." }, { v: 1, type: "openSession", session: "s1" }, { v: 1, type: "push", ...state }];
		for (const message of good) expect(readShellMessage(json(message))).toEqual(message as never);
	});

	test("rejects non-text, version, unknown type, wrong fields, and a bad subscription", () => {
		const bad: unknown[] = [null, 5, "nope", json({ v: 2, type: "openSession", session: "s" }), json({ v: 1, type: "other" }), json({ v: 1, type: "reply", id: "1", ok: true }), json({ v: 1, type: "reply", id: 1 }), json({ v: 1, type: "reply", id: 1, ok: false, error: 4 }), json({ v: 1, type: "openSession", session: "" }), json({ v: 1, type: "openSession", session: 4 }), json({ v: 1, type: "push", ...pushState(), permission: 1 }), json({ v: 1, type: "push", ...pushState(), held: { data: { endpoint: "x" }, key: "k" } })];
		for (const value of bad) expect(readShellMessage(value)).toBeNull();
	});
});
