import { describe, expect, test } from "bun:test";
import { FOOT_KEYS, INTERRUPT, ROW_KEY_LABELS, ROW_KEY_NAMES, type RowKey, ctrlBytes, fieldChange, pressKey, rowKeyBytes } from "../src/phone/terminal-keys";
import { agentRuns } from "../src/shared/terminal";

/** Every key that sends bytes, and Ctrl and Alt. */
const KEYS = Object.keys(ROW_KEY_LABELS) as RowKey[];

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

	test("every key has a label and a name", () => {
		for (const key of KEYS) {
			expect(ROW_KEY_LABELS[key]).toBeTruthy();
			expect(ROW_KEY_NAMES[key]).toBeTruthy();
		}
	});

	test("the one row holds File, Enter, and voice first, then every other key once, and the keyboard button last (issue 1157)", () => {
		expect(FOOT_KEYS.slice(0, 12)).toEqual(["attach", "enter", "voice", "ctrl", "clear", "esc", "tab", "ctrl-c", "up", "down", "left", "right"]);
		expect(FOOT_KEYS.at(-1)).toBe("keyboard");
		expect(KEYS).toHaveLength(30);
		expect(([...FOOT_KEYS] as string[]).sort()).toEqual([...KEYS, "attach", "voice", "clear", "paste", "keyboard"].sort());
	});

	test("Alt, Ctrl and the keys of issue 809 send their bytes, and have a name", () => {
		const bytes: [RowKey, string | null, string, string][] = [
			["shift-tab", "\x1b[Z", "⇧Tab", "Shift Tab"], ["alt", null, "Alt", "Alt"],
			["page-up", "\x1b[5~", "PgUp", "Page up"], ["page-down", "\x1b[6~", "PgDn", "Page down"],
			["home", "\x1b[H", "Home", "Home"], ["end", "\x1b[F", "End", "End"],
			["pipe", "|", "|", "Vertical bar"], ["tilde", "~", "~", "Tilde"], ["slash", "/", "/", "Slash"], ["hyphen", "-", "-", "Hyphen"],
			["enter", "\r", "Enter", "Enter key"], ["space", " ", "Space", "Space"], ["backspace", "\x7f", "⌫", "Backspace"], ["delete", "\x1b[3~", "Del", "Delete"],
			["ctrl-d", "\x04", "^D", "Control D"], ["ctrl-z", "\x1a", "^Z", "Control Z"], ["ctrl-r", "\x12", "^R", "Control R"], ["ctrl-a", "\x01", "^A", "Control A"],
			["ctrl-e", "\x05", "^E", "Control E"], ["ctrl-w", "\x17", "^W", "Control W"], ["ctrl-u", "\x15", "^U", "Control U"], ["ctrl-l", "\x0c", "^L", "Control L"],
		];
		for (const [key, sent, label, name] of bytes) {
			expect([key, rowKeyBytes(key, false), ROW_KEY_LABELS[key], ROW_KEY_NAMES[key]]).toEqual([key, sent, label, name]);
		}
		expect(bytes).toHaveLength(22);
	});

	test("Home and End send ESC O in application cursor mode", () => {
		expect(rowKeyBytes("home", true)).toBe("\x1bOH");
		expect(rowKeyBytes("end", true)).toBe("\x1bOF");
		expect(rowKeyBytes("page-up", true)).toBe("\x1b[5~");
	});
});

describe("holding Ctrl and Alt", () => {
	test("each holds, lets go when tapped again, and the other takes over", () => {
		expect(pressKey("ctrl", null, false)).toEqual({ send: null, held: "ctrl" });
		expect(pressKey("ctrl", "ctrl", false)).toEqual({ send: null, held: null });
		expect(pressKey("alt", null, false)).toEqual({ send: null, held: "alt" });
		expect(pressKey("alt", "alt", false)).toEqual({ send: null, held: null });
		expect(pressKey("alt", "ctrl", false)).toEqual({ send: null, held: "alt" });
		expect(pressKey("ctrl", "alt", false)).toEqual({ send: null, held: "ctrl" });
	});

	test("Alt and a character, Enter, Space, or Backspace sends ESC and its byte", () => {
		for (const [key, byte] of [["pipe", "|"], ["tilde", "~"], ["slash", "/"], ["hyphen", "-"], ["enter", "\r"], ["space", " "], ["backspace", "\x7f"]] as const) {
			expect(pressKey(key, "alt", false)).toEqual({ send: `\x1b${byte}`, held: null });
		}
	});

	test("any other key lets Ctrl or Alt go and acts as usual", () => {
		expect(pressKey("up", "alt", true)).toEqual({ send: "\x1bOA", held: null });
		expect(pressKey("esc", "ctrl", false)).toEqual({ send: "\x1b", held: null });
		expect(pressKey("delete", "alt", false)).toEqual({ send: "\x1b[3~", held: null });
		expect(pressKey("pipe", "ctrl", false)).toEqual({ send: "|", held: null });
		expect(pressKey("pipe", null, false)).toEqual({ send: "|", held: null });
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

describe("whether an agent runs", () => {
	test("an agent that did not end, or one typed into a shell, runs", () => {
		expect(agentRuns({ kind: "agent" })).toBe(true);
		expect(agentRuns({ kind: "terminal", typed: { program: "claude", executable: "claude" } })).toBe(true);
	});

	test("a shell, and an agent that ended, do not", () => {
		expect(agentRuns({ kind: "terminal" })).toBe(false);
		expect(agentRuns({ kind: "agent", endedAgent: { name: "Claude", exitCode: 0, signal: null } as never })).toBe(false);
	});
});

describe("the field", () => {
	test("without Ctrl or Alt a change goes into the field", () => {
		expect(fieldChange("ab", "abc", null)).toEqual({ send: null, value: "abc" });
	});

	test("with Ctrl a letter typed at the end is sent as its control byte and kept out of the field", () => {
		expect(fieldChange("ab", "abd", "ctrl")).toEqual({ send: "\x04", value: "ab" });
	});

	test("with Ctrl anything but one letter goes into the field", () => {
		expect(fieldChange("ab", "ab1", "ctrl")).toEqual({ send: null, value: "ab1" });
		expect(fieldChange("ab", "a", "ctrl")).toEqual({ send: null, value: "a" });
		expect(fieldChange("ab", "abcd", "ctrl")).toEqual({ send: null, value: "abcd" });
	});

	test("with Alt one printable ASCII character typed at the end is sent after ESC and kept out of the field", () => {
		expect(fieldChange("ab", "abf", "alt")).toEqual({ send: "\x1bf", value: "ab" });
		expect(fieldChange("ab", "ab1", "alt")).toEqual({ send: "\x1b1", value: "ab" });
		expect(fieldChange("ab", "ab ", "alt")).toEqual({ send: "\x1b ", value: "ab" });
	});

	test("with Alt anything else goes into the field", () => {
		expect(fieldChange("ab", "abé", "alt")).toEqual({ send: null, value: "abé" });
		expect(fieldChange("ab", "ab😀", "alt")).toEqual({ send: null, value: "ab😀" });
		expect(fieldChange("ab", "a", "alt")).toEqual({ send: null, value: "a" });
	});
});
