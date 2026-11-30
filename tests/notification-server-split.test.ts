import { describe, expect, test } from "bun:test";
import { isOwnerChange, isServerSignal } from "../src/bun/notification-server";

const NAME = "org.freedesktop.Notifications";
const PATH = "/org/freedesktop/Notifications";

describe("isOwnerChange", () => {
	const change = { sender: "org.freedesktop.DBus", member: "NameOwnerChanged", signature: "sss", body: [NAME, ":1.1", ":1.2"] };

	test("the bus saying the server's name changed owner", () => {
		expect(isOwnerChange(change)).toBe(true);
	});

	test("not from the bus, of another name, or of another shape", () => {
		expect(isOwnerChange({ ...change, sender: ":1.9" })).toBe(false);
		expect(isOwnerChange({ ...change, body: ["org.example", ":1.1", ":1.2"] })).toBe(false);
		expect(isOwnerChange({ ...change, signature: "ss" })).toBe(false);
		expect(isOwnerChange({ ...change, member: "NameLost" })).toBe(false);
	});
});

describe("isServerSignal", () => {
	const signal = { sender: ":1.2", path: PATH, interface: NAME };

	test("from the owner, at the server's object and interface", () => {
		expect(isServerSignal(signal, ":1.2")).toBe(true);
	});

	test("not with no owner known, from another sender, or elsewhere", () => {
		expect(isServerSignal(signal, null)).toBe(false);
		expect(isServerSignal(signal, ":1.3")).toBe(false);
		expect(isServerSignal({ ...signal, path: "/other" }, ":1.2")).toBe(false);
		expect(isServerSignal({ ...signal, interface: "org.example" }, ":1.2")).toBe(false);
	});
});
