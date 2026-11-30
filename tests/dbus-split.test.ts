import { describe, expect, test } from "bun:test";
import { lacksRequiredField, type Message, MessageType, unixAddressValues } from "../src/bun/dbus";

function message(type: number, fields: Partial<Message> = {}): Message {
	return { type, flags: 0, serial: 1, signature: "", body: [], ...fields };
}

describe("lacksRequiredField", () => {
	test("a method call needs a path and a member", () => {
		expect(lacksRequiredField(message(MessageType.MethodCall, { path: "/a", member: "M" }))).toBe(false);
		expect(lacksRequiredField(message(MessageType.MethodCall, { path: "/a" }))).toBe(true);
		expect(lacksRequiredField(message(MessageType.MethodCall, { member: "M" }))).toBe(true);
	});

	test("a method return needs a reply serial", () => {
		expect(lacksRequiredField(message(MessageType.MethodReturn, { replySerial: 3 }))).toBe(false);
		expect(lacksRequiredField(message(MessageType.MethodReturn))).toBe(true);
	});

	test("an error needs a reply serial and an error name", () => {
		expect(lacksRequiredField(message(MessageType.Error, { replySerial: 3, errorName: "a.B" }))).toBe(false);
		expect(lacksRequiredField(message(MessageType.Error, { replySerial: 3 }))).toBe(true);
		expect(lacksRequiredField(message(MessageType.Error, { errorName: "a.B" }))).toBe(true);
	});

	test("a signal needs a path, an interface, and a member", () => {
		expect(lacksRequiredField(message(MessageType.Signal, { path: "/a", interface: "a.B", member: "M" }))).toBe(false);
		expect(lacksRequiredField(message(MessageType.Signal, { path: "/a", member: "M" }))).toBe(true);
	});

	test("an unknown type needs nothing", () => {
		expect(lacksRequiredField(message(0))).toBe(false);
		expect(lacksRequiredField(message(9))).toBe(false);
	});
});

describe("unixAddressValues", () => {
	test("reads and unescapes the pairs of a unix entry", () => {
		expect(unixAddressValues("unix:path=/run/user/1000/bus,guid=ab")).toEqual(new Map([["path", "/run/user/1000/bus"], ["guid", "ab"]]));
		expect(unixAddressValues("unix:path=/tmp/a%20b")?.get("path")).toBe("/tmp/a b");
	});

	test("gives null for another transport or no transport", () => {
		expect(unixAddressValues("tcp:host=a,port=1")).toBeNull();
		expect(unixAddressValues("path=/x")).toBeNull();
	});

	test("gives null for a pair without a key or with a bad escape", () => {
		expect(unixAddressValues("unix:=x")).toBeNull();
		expect(unixAddressValues("unix:path")).toBeNull();
		expect(unixAddressValues("unix:path=/a%zz")).toBeNull();
	});
});
