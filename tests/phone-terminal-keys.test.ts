import { describe, expect, test } from "bun:test";
import { INTERRUPT, ROW_KEYS, ROW_KEY_LABELS, ctrlBytes, enterBytes, fieldChange, rowKeyBytes } from "../src/phone/terminal-keys";

describe("the key row", () => {
	test("Esc, Tab, and ^C send their bytes", () => {
		expect(rowKeyBytes("esc", false)).toBe("\x1b");
		expect(rowKeyBytes("tab", false)).toBe("\t");
		expect(rowKeyBytes("ctrl-c", false)).toBe("\x03");
		expect(INTERRUPT).toBe("\x03");
	});

	test("the arrows send ESC [ and a letter", () => {
		expect(rowKeyBytes("up", false)).toBe("\x1b[A");
		expect(rowKeyBytes("down", false)).toBe("\x1b[B");
		expect(rowKeyBytes("right", false)).toBe("\x1b[C");
		expect(rowKeyBytes("left", false)).toBe("\x1b[D");
	});

	test("the arrows send ESC O and a letter once the program asked for application cursor keys", () => {
		expect(rowKeyBytes("up", true)).toBe("\x1bOA");
		expect(rowKeyBytes("down", true)).toBe("\x1bOB");
		expect(rowKeyBytes("right", true)).toBe("\x1bOC");
		expect(rowKeyBytes("left", true)).toBe("\x1bOD");
		// The other keys do not change.
		expect(rowKeyBytes("esc", true)).toBe("\x1b");
	});

	test("Ctrl sends nothing by itself", () => {
		expect(rowKeyBytes("ctrl", false)).toBeNull();
	});

	test("every key has a label", () => {
		for (const key of ROW_KEYS) expect(ROW_KEY_LABELS[key]).toBeTruthy();
	});
});

describe("Ctrl and a letter", () => {
	test("sends the letter's code AND 0x1f, in either case", () => {
		expect(ctrlBytes("c")).toBe("\x03");
		expect(ctrlBytes("C")).toBe("\x03");
		expect(ctrlBytes("a")).toBe("\x01");
		expect(ctrlBytes("z")).toBe("\x1a");
		expect(ctrlBytes("d")).toBe(String.fromCharCode("d".charCodeAt(0) & 0x1f));
	});

	test("is nothing for anything but one letter", () => {
		expect(ctrlBytes("1")).toBeNull();
		expect(ctrlBytes(" ")).toBeNull();
		expect(ctrlBytes("ab")).toBeNull();
		expect(ctrlBytes("é")).toBeNull();
	});
});

describe("the field", () => {
	test("Enter sends the text and a carriage return", () => {
		expect(enterBytes("ls -la")).toBe("ls -la\r");
	});

	test("Enter with an empty field sends the carriage return alone", () => {
		expect(enterBytes("")).toBe("\r");
	});

	test("without Ctrl a change goes into the field", () => {
		expect(fieldChange("ab", "abc", false)).toEqual({ send: null, value: "abc", ctrlHeld: false });
	});

	test("with Ctrl a letter typed at the end is sent as its control byte and kept out of the field, and Ctrl lets go", () => {
		expect(fieldChange("ab", "abd", true)).toEqual({ send: "\x04", value: "ab", ctrlHeld: false });
	});

	test("with Ctrl anything but one letter goes into the field, and Ctrl lets go", () => {
		expect(fieldChange("ab", "ab1", true)).toEqual({ send: null, value: "ab1", ctrlHeld: false });
		expect(fieldChange("ab", "a", true)).toEqual({ send: null, value: "a", ctrlHeld: false });
		expect(fieldChange("ab", "abcd", true)).toEqual({ send: null, value: "abcd", ctrlHeld: false });
	});
});
