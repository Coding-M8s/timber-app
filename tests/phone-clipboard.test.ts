import { describe, expect, test } from "bun:test";
import { clipboardOf } from "../src/phone/clipboard";

describe("clipboardOf", () => {
	test("a secure page writes through the browser's clipboard and never tries the command", async () => {
		const written: string[] = [];
		let commands = 0;
		const clipboard = clipboardOf({ write: async text => void written.push(text), command: () => (commands += 1) > 0 });
		expect(await clipboard.copy("hello")).toBe(true);
		expect(written).toEqual(["hello"]);
		expect(commands).toBe(0);
	});

	test("the write is called before anything is awaited, inside the tap", () => {
		let called = false;
		const clipboard = clipboardOf({ write: async () => void (called = true), command: () => true });
		void clipboard.copy("x");
		expect(called).toBe(true);
	});

	test("with no clipboard, as over plain http, the command copies, in the same turn", () => {
		const commanded: string[] = [];
		const clipboard = clipboardOf({ write: null, command: text => (commanded.push(text), true) });
		void clipboard.copy("by command");
		expect(commanded).toEqual(["by command"]);
	});

	test("a refused write falls back to the command", async () => {
		const clipboard = clipboardOf({ write: () => Promise.reject(new Error("NotAllowedError")), command: text => text === "x" });
		expect(await clipboard.copy("x")).toBe(true);
	});

	test("false when the command says no, or throws, with or without a clipboard", async () => {
		expect(await clipboardOf({ write: null, command: () => false }).copy("x")).toBe(false);
		expect(await clipboardOf({ write: null, command: () => { throw new Error("no"); } }).copy("x")).toBe(false);
		expect(await clipboardOf({ write: () => Promise.reject(new Error("no")), command: () => false }).copy("x")).toBe(false);
	});
});
