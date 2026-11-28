import { describe, expect, test } from "bun:test";
import { PHONE_METHODS, isPhoneMethod } from "../src/shared/phone/methods";
import { pairingLink, readPairingLink } from "../src/shared/phone/pairing-link";
import { parseRequest, parseServerMessage } from "../src/shared/phone/protocol";

const token = "A".repeat(43);

describe("the messages between the phone and the desktop", () => {
	test("a request is an id, a method, and its params", () => {
		expect(parseRequest(JSON.stringify({ id: 1, method: "listRepositories" }))).toEqual({ id: 1, method: "listRepositories", params: undefined });
		expect(parseRequest(JSON.stringify({ id: 7, method: "hello", params: { token, build: "b" } }))).toEqual({ id: 7, method: "hello", params: { token, build: "b" } });
	});

	test("anything else is not a request", () => {
		for (const text of ["", "not json", "[]", "null", JSON.stringify({ method: "hello" }), JSON.stringify({ id: "1", method: "hello" }), JSON.stringify({ id: 1 }), JSON.stringify({ id: 1, method: 3 })]) {
			expect(parseRequest(text)).toBeNull();
		}
	});

	test("the desktop answers with a result or an error, and sends events", () => {
		expect(parseServerMessage(JSON.stringify({ id: 1, result: [] }))).toEqual({ id: 1, result: [] });
		expect(parseServerMessage(JSON.stringify({ id: 2, error: "no" }))).toEqual({ id: 2, error: "no" });
		expect(parseServerMessage(JSON.stringify({ event: "changed", data: { a: 1 } }))).toEqual({ event: "changed", data: { a: 1 } });
		expect(parseServerMessage("{")).toBeNull();
		expect(parseServerMessage(JSON.stringify({ id: 2, error: 5 }))).toBeNull();
		expect(parseServerMessage(JSON.stringify({ id: 2 }))).toBeNull();
	});
});

describe("the allowlist", () => {
	test("holds hello and the two reads, and none of them writes", () => {
		expect(Object.keys(PHONE_METHODS).sort()).toEqual(["hello", "listRepositories", "listTerminals"]);
		expect(Object.values(PHONE_METHODS).every(method => !method.writes)).toBe(true);
	});

	test("nothing else is a phone method, not even what Object has", () => {
		expect(isPhoneMethod("listTerminals")).toBe(true);
		expect(isPhoneMethod("addRepository")).toBe(false);
		expect(isPhoneMethod("toString")).toBe(false);
		expect(isPhoneMethod("__proto__")).toBe(false);
	});
});

describe("the pairing link", () => {
	test("is the desktop's address with the token after #", () => {
		expect(pairingLink("192.168.1.20", 7420, token)).toBe(`http://192.168.1.20:7420/#${token}`);
		expect(pairingLink("fd00::20", 7420, token)).toBe(`http://[fd00::20]:7420/#${token}`);
		expect(pairingLink("[fd00::20]", 7420, token)).toBe(`http://[fd00::20]:7420/#${token}`);
	});

	test("reads back to its origin and token", () => {
		expect(readPairingLink(`http://192.168.1.20:7420/#${token}`)).toEqual({ ok: true, origin: "http://192.168.1.20:7420", token });
		expect(readPairingLink(`  http://10.0.0.5:7420/#${token}\n`)).toEqual({ ok: true, origin: "http://10.0.0.5:7420", token });
		expect(readPairingLink(`http://[fd00::20]:7420/#${token}`)).toEqual({ ok: true, origin: "http://[fd00::20]:7420", token });
	});

	test("says what is wrong with a bad link", () => {
		expect(readPairingLink("")).toEqual({ ok: false, reason: "Paste the whole link Timber printed, starting with http://." });
		expect(readPairingLink("timber://pair?code=1")).toEqual({ ok: false, reason: "Paste the whole link Timber printed, starting with http://." });
		expect(readPairingLink("http://10.0.0.5:7420/")).toEqual({ ok: false, reason: "This link has no pairing code after #. Copy the whole link again." });
		expect(readPairingLink("http://10.0.0.5:7420/#short")).toEqual({ ok: false, reason: "This pairing code is cut short or is not one Timber made. Copy the whole link again." });
		expect(readPairingLink(`https://10.0.0.5:7420/#${token}`)).toEqual({ ok: false, reason: "Paste the whole link Timber printed, starting with http://." });
	});
});
