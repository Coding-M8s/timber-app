import { describe, expect, test } from "bun:test";
import { PHONE_METHODS, isPhoneMethod } from "../src/shared/phone/methods";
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
	test("holds hello, the reads, and following and typing in a terminal (issue 450), and only typing writes", () => {
		expect(Object.keys(PHONE_METHODS).sort()).toEqual([
			"hello",
			"listRepositories",
			"listSidebarTags",
			"listTags",
			"listTerminals",
			"loadRepository",
			"readFileChanges",
			"readFileDiff",
			"readTerminal",
			"subscribeTerminal",
			"unsubscribeTerminal",
			"writeTerminal",
		]);
		expect(Object.entries(PHONE_METHODS).filter(([, method]) => method.writes).map(([name]) => name)).toEqual(["writeTerminal"]);
	});

	test("nothing else is a phone method, not even what Object has", () => {
		expect(isPhoneMethod("listTerminals")).toBe(true);
		expect(isPhoneMethod("addRepository")).toBe(false);
		expect(isPhoneMethod("toString")).toBe(false);
		expect(isPhoneMethod("__proto__")).toBe(false);
	});
});
