import { describe, expect, test } from "bun:test";
import { defaultKeymap, historyKeymap } from "@codemirror/commands";
import { searchKeymap } from "@codemirror/search";
import type { KeyBinding } from "@codemirror/view";
import { editorKeys } from "../src/mainview/components/text-editor-core";
import { isFilesPanelShortcut } from "../src/mainview/files-panel-format";
import { isChangesPanelShortcut } from "../src/mainview/changes-panel-format";
import { isPaletteShortcut } from "../src/mainview/palette";
import { clipboardKey, sessionKey } from "../src/mainview/terminal-format";
import { isWaitingShortcut } from "../src/mainview/waiting";
import { zoomKey } from "../src/mainview/zoom-keys";
import { applyPreferenceChange, defaultPreferences, readPreferences, writePreferences } from "../src/shared/preferences";
import {
	DEFAULT_SHORTCUTS, RESERVED_CHORDS, SHORTCUT_IDS, SHORTCUT_LABELS, SHORTCUT_WORDS, chordOf, describeChord, isShortcut, matchesChord, pressedKeyProblem, readChord, readShortcuts,
	reservedReason, resetShortcut, salvageShortcuts, sameShortcuts, shortcutChord, shortcutKeys, shortcutOf, shortcutProblem, withShortcut, writeShortcuts,
} from "../src/shared/shortcuts";

type Modifiers = Partial<Record<"ctrlKey" | "shiftKey" | "metaKey" | "altKey", boolean>>;
const key = (key: string, modifiers: Modifiers = {}, code?: string) =>
	({ type: "keydown", key, code, ctrlKey: false, shiftKey: false, metaKey: false, altKey: false, ...modifiers });
const chord = (letter: string) => key(letter, { ctrlKey: true, shiftKey: true });
const ctrl = (letter: string) => key(letter, { ctrlKey: true });
const cmd = (letter: string) => key(letter, { metaKey: true });
/** A digit key, by its physical key, typing `typed`: the digit, or its symbol with Shift or on AZERTY. */
const digit = (number: number, typed: string, modifiers: Modifiers) => key(typed, modifiers, `Digit${number}`);

describe("a changeable shortcut's chord", () => {
	test("is Ctrl and a letter, with or without Shift, read by the character", () => {
		expect(chordOf(chord("t"), false)).toBe("Ctrl+Shift+T");
		expect(chordOf(ctrl("t"), false)).toBe("Ctrl+T");
		expect(chordOf(ctrl("T"), false)).toBe("Ctrl+T");
		expect(matchesChord(chord("K"), "Ctrl+Shift+K", false)).toBe(true);
		expect(matchesChord(chord("K"), "Ctrl+K", false)).toBe(false);
		expect(matchesChord(ctrl("k"), "Ctrl+Shift+K", false)).toBe(false);
	});

	test("is Ctrl and a comma, read by the character, so other layouts still match", () => {
		expect(chordOf(ctrl(","), false)).toBe("Ctrl+,");
		expect(chordOf(cmd(","), true)).toBe("Ctrl+,");
		expect(chordOf(ctrl(","), true)).toBeNull();
		// On AZERTY the comma is where M is on QWERTY; the key that types ; there is no comma.
		expect(chordOf(key(",", { ctrlKey: true }, "KeyM"), false)).toBe("Ctrl+,");
		expect(chordOf(key(";", { ctrlKey: true }, "Comma"), false)).toBeNull();
		expect(matchesChord(ctrl(","), "Ctrl+,", false)).toBe(true);
		// The keypad's decimal key types a comma on German layouts; it is not the comma key.
		expect(chordOf(key(",", { ctrlKey: true }, "NumpadDecimal"), false)).toBeNull();
	});

	test("is Ctrl and a digit, read by the physical key, so Shift and AZERTY still match", () => {
		expect(chordOf(digit(5, "5", { ctrlKey: true }), false)).toBe("Ctrl+5");
		// With Shift on a US keyboard the 5 key types %.
		expect(chordOf(digit(5, "%", { ctrlKey: true, shiftKey: true }), false)).toBe("Ctrl+Shift+5");
		// On AZERTY the 1 key types & without Shift.
		expect(chordOf(digit(1, "&", { ctrlKey: true }), false)).toBe("Ctrl+1");
		// A digit on the keypad is not a digit key.
		expect(chordOf(key("5", { ctrlKey: true }, "Numpad5"), false)).toBeNull();
	});

	test("with Shift takes Ctrl or Cmd on any platform, as before; without Shift only the platform's own", () => {
		expect(chordOf(key("T", { metaKey: true, shiftKey: true }), false)).toBe("Ctrl+Shift+T");
		expect(chordOf(key("T", { metaKey: true, shiftKey: true }), true)).toBe("Ctrl+Shift+T");
		expect(chordOf(chord("T"), true)).toBe("Ctrl+Shift+T");
		expect(chordOf(cmd("t"), true)).toBe("Ctrl+T");
		expect(chordOf(digit(5, "5", { metaKey: true }), true)).toBe("Ctrl+5");
		// On macOS, Ctrl and a letter is the terminal program's and the editor's Emacs keys'.
		expect(chordOf(ctrl("t"), true)).toBeNull();
		expect(chordOf(cmd("t"), false)).toBeNull();
		expect(chordOf(key("t", { ctrlKey: true, metaKey: true }), false)).toBeNull();
		expect(chordOf(key("t", { ctrlKey: true, metaKey: true }), true)).toBeNull();
	});

	test("is not a letter alone, an Alt chord, another key, or a key let go", () => {
		expect(chordOf(key("t", { shiftKey: true }), false)).toBeNull();
		expect(chordOf(key("t"), false)).toBeNull();
		expect(chordOf(key("T", { ctrlKey: true, shiftKey: true, altKey: true }), false)).toBeNull();
		// AltGr reaches the page as Ctrl+Alt on Windows.
		expect(chordOf(key("t", { ctrlKey: true, altKey: true }), false)).toBeNull();
		// Option+Shift+T on macOS arrives as the character it types.
		expect(chordOf(key("ˇ", { altKey: true, shiftKey: true }), true)).toBeNull();
		expect(chordOf(chord("!"), false)).toBeNull();
		expect(chordOf(chord("F5"), false)).toBeNull();
		expect(chordOf(ctrl("/"), false)).toBeNull();
		// The comma goes without Shift only: with Shift no layout types one.
		expect(chordOf(key("<", { ctrlKey: true, shiftKey: true }, "Comma"), false)).toBeNull();
		expect(chordOf({ ...chord("T"), type: "keyup" }, false)).toBeNull();
	});

	test("is saved as its text, read in any case, and named as this platform names it", () => {
		expect(readChord("Ctrl+Shift+t")).toBe("Ctrl+Shift+T");
		expect(readChord("ctrl+t")).toBe("Ctrl+T");
		expect(readChord(" Ctrl+5 ")).toBe("Ctrl+5");
		expect(readChord("Ctrl+Shift+1")).toBe("Ctrl+Shift+1");
		expect(readChord("Alt+Shift+T")).toBeNull();
		expect(readChord("Ctrl+Alt+T")).toBeNull();
		expect(readChord("Shift+T")).toBeNull();
		expect(readChord("T")).toBeNull();
		expect(readChord("Ctrl+Shift+TT")).toBeNull();
		expect(readChord("Ctrl+/")).toBeNull();
		expect(readChord("ctrl+,")).toBe("Ctrl+,");
		expect(readChord("Ctrl+Shift+,")).toBeNull();
		expect(describeChord("Ctrl+,", true)).toBe("Cmd+,");
		expect(readChord(3)).toBeNull();
		expect(describeChord("Ctrl+Shift+T", false)).toBe("Ctrl+Shift+T");
		expect(describeChord("Ctrl+Shift+T", true)).toBe("Cmd+Shift+T");
		expect(describeChord("Ctrl+5", true)).toBe("Cmd+5");
	});

	test("each defaults to the key it always had, and the new ones to theirs or none", () => {
		expect(DEFAULT_SHORTCUTS).toEqual({
			palette: "Ctrl+Shift+P", "quick-open": "Ctrl+P", "search-files": "Ctrl+Shift+F", "next-waiting": "Ctrl+Shift+J", "next-working": "Ctrl+Shift+M", "session-chips": "Ctrl+Shift+S", "files-panel": "Ctrl+Shift+E", "changes-panel": "Ctrl+Shift+G", "bots-panel": "Ctrl+Shift+B", "workflows-panel": "Ctrl+Shift+O", "containers-panel": "Ctrl+Shift+H", "chops-panel": "Ctrl+Shift+K",
			"run-chop": "Ctrl+Shift+T", "terminal-find": "Ctrl+F", "new-worktree": "Ctrl+N", "new-terminal": "Ctrl+T", "new-agent-session": null, "hide-snoozed": null, settings: "Ctrl+,",
		});
		// Settings lists the new ones last.
		expect(SHORTCUT_IDS.slice(-5)).toEqual(["new-worktree", "new-terminal", "new-agent-session", "hide-snoozed", "settings"]);
		expect(shortcutChord({}, "new-agent-session")).toBeNull();
		// Hiding the snoozed worktrees has no key until one is set (issue 848).
		expect(shortcutChord({}, "hide-snoozed")).toBeNull();
		expect(shortcutChord({ "new-agent-session": "Ctrl+Shift+A" }, "new-agent-session")).toBe("Ctrl+Shift+A");
		expect(shortcutKeys({}, "new-agent-session", false)).toBeUndefined();
		expect(shortcutKeys({}, "settings", true)).toBe("Cmd+,");
		expect(SHORTCUT_IDS.every(id => SHORTCUT_LABELS[id] !== "" && SHORTCUT_WORDS[id] !== "")).toBe(true);
		expect(shortcutChord({}, "run-chop")).toBe("Ctrl+Shift+T");
		expect(shortcutChord({ "run-chop": "Ctrl+Shift+Y" }, "run-chop")).toBe("Ctrl+Shift+Y");
		expect(shortcutChord({ "run-chop": "Ctrl+Y" }, "run-chop")).toBe("Ctrl+Y");
		// Something that cannot be read is the default.
		expect(shortcutChord({ "run-chop": "nonsense" }, "run-chop")).toBe("Ctrl+Shift+T");
	});
});

describe("the keys a changeable shortcut cannot take", () => {
	test("the table holds the terminal's, the editor's, text fields', and zoom's keys", () => {
		expect(Object.keys(RESERVED_CHORDS).sort()).toEqual([
			"Ctrl+-", "Ctrl+/", "Ctrl+0", "Ctrl+=", "Ctrl+A", "Ctrl+C", "Ctrl+D", "Ctrl+F", "Ctrl+G", "Ctrl+S", "Ctrl+Shift+0", "Ctrl+Shift+C", "Ctrl+Shift+U", "Ctrl+Shift+V", "Ctrl+Shift+Z", "Ctrl+V",
			"Ctrl+X", "Ctrl+Y", "Ctrl+Z", "Ctrl+\\", "Ctrl+Q", "Ctrl+W", "Ctrl+H", "Ctrl+M", "Ctrl+Shift+3", "Ctrl+Shift+4", "Ctrl+Shift+5",
			"Ctrl+Shift+D", "Ctrl+Shift+W",
		].sort());
		// Ctrl+Shift and a letter keeps the four it kept before, and the two tab-group keys (D, W).
		expect(Object.keys(RESERVED_CHORDS).filter(kept => /^Ctrl\+Shift\+[A-Z]$/.test(kept)).sort()).toEqual(["Ctrl+Shift+C", "Ctrl+Shift+D", "Ctrl+Shift+U", "Ctrl+Shift+V", "Ctrl+Shift+W", "Ctrl+Shift+Z"]);
		expect(clipboardKey(chord("C"), false)).toBe("copy");
		expect(clipboardKey(chord("V"), false)).toBe("paste");
		expect(clipboardKey(cmd("v"), true)).toBe("paste");
		// Every zoom key, as a chord where it is one, is kept.
		for (const [typed, code, shift] of [["0", "Digit0", false], ["0", "Digit0", true]] as const) {
			const press = key(typed, { ctrlKey: true, shiftKey: shift }, code);
			expect(zoomKey(press, false)).toBe("reset");
			expect(Object.keys(RESERVED_CHORDS)).toContain(chordOf(press, false)!);
		}
	});

	test("each letter: a Ctrl+Shift key the app takes is a default, no Ctrl default is the terminal's or the editor's, and a clipboard key is kept", () => {
		// Finding in a terminal shares the editor's Ctrl+F (issue 1126).
		const defaults = new Set<string | null>(Object.values({ ...DEFAULT_SHORTCUTS, "terminal-find": null }));
		for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
			const taken = isPaletteShortcut(chord(letter), false) || isWaitingShortcut(chord(letter), false) || isFilesPanelShortcut(chord(letter), false) || isChangesPanelShortcut(chord(letter), false)
				|| sessionKey(chord(letter), false) !== null;
			if (taken) expect(defaults.has(`Ctrl+Shift+${letter}`)).toBe(true);
			// No default without Shift is a key the terminal or the editor keeps.
			if (defaults.has(`Ctrl+${letter}`)) expect(reservedReason(`Ctrl+${letter}`, false)).toBeNull();
			if (clipboardKey(chord(letter), false) !== null) expect(Object.keys(RESERVED_CHORDS)).toContain(`Ctrl+Shift+${letter}`);
		}
	});

	test("no default takes a kept key but find's Ctrl+F, and no two share one; two shortcuts have none", () => {
		const defaults = new Set<string | null>(Object.values(DEFAULT_SHORTCUTS));
		// New agent session and Hide snoozed worktrees both have none, so they share null.
		expect(defaults.size).toBe(SHORTCUT_IDS.length - 1);
		expect(SHORTCUT_IDS.filter(id => DEFAULT_SHORTCUTS[id] === null)).toEqual(["new-agent-session", "hide-snoozed"]);
		for (const id of SHORTCUT_IDS) {
			const fallback = DEFAULT_SHORTCUTS[id];
			if (fallback !== null) expect(shortcutProblem(id, fallback, {})).toBeNull();
		}
	});

	test("every Mod letter or digit the text editor binds is kept, but the few left to shortcuts", () => {
		const bound = new Set<string>();
		// On macOS the chord is Cmd, so the editor's Emacs-style Ctrl keys there are not its.
		const note = (spec: string | undefined, shifted: boolean, mac: boolean) => {
			if (spec === undefined) return;
			const parts = spec.split("-");
			const last = parts.at(-1)!;
			const shift = shifted || parts.includes("Shift");
			const mod = parts.includes("Mod") || parts.includes(mac ? "Cmd" : "Ctrl");
			if (mod && !parts.includes("Alt") && /^[a-z0-9]$/i.test(last)) bound.add(`Ctrl+${shift ? "Shift+" : ""}${last.toUpperCase()}`);
		};
		const bindings: readonly KeyBinding[] = [...editorKeys(defaultKeymap), ...editorKeys(historyKeymap), ...editorKeys(searchKeymap), { key: "Mod-s" }];
		for (const binding of bindings) {
			for (const spec of [binding.key, binding.mac, binding.linux, binding.win]) {
				const mac = spec === binding.mac;
				note(spec, false, mac);
				if (binding.shift) note(spec, true, mac);
			}
		}
		// A shortcut set to one of these wins over the editor: undo a selection and select the syntax around.
		const leftToShortcuts = ["Ctrl+I", "Ctrl+U"];
		for (const taken of bound) if (!leftToShortcuts.includes(taken)) expect(Object.keys(RESERVED_CHORDS)).toContain(taken);
		expect([...bound].filter(taken => leftToShortcuts.includes(taken)).sort()).toEqual(leftToShortcuts);
	});

	test("a key a terminal, the editor, text fields, or zoom keep is refused with what it does", () => {
		expect(shortcutProblem("palette", "Ctrl+C", {})).toBe("Ctrl+C stops the program in a terminal, so it cannot be the key that opens the command palette.");
		expect(shortcutProblem("palette", "Ctrl+D", {})).toBe("Ctrl+D ends the input of the program in a terminal, so it cannot be the key that opens the command palette.");
		expect(shortcutProblem("palette", "Ctrl+Z", {})).toBe("Ctrl+Z suspends the program in a terminal and undoes in the text editor, so it cannot be the key that opens the command palette.");
		expect(shortcutProblem("palette", "Ctrl+Shift+C", {})).toBe("Ctrl+Shift+C copies in a terminal, so it cannot be the key that opens the command palette.");
		expect(shortcutProblem("chops-panel", "Ctrl+Shift+V", {})).toBe("Ctrl+Shift+V pastes in a terminal, so it cannot be the key that shows or hides the chops panel.");
		expect(shortcutProblem("run-chop", "Ctrl+S", {})).toBe("Ctrl+S saves in the text editor, so it cannot be the key that searches and runs a chop.");
		expect(shortcutProblem("run-chop", "Ctrl+F", {})).toBe("Ctrl+F finds in the text editor, so it cannot be the key that searches and runs a chop.");
		expect(shortcutProblem("run-chop", "Ctrl+Y", {})).toBe("Ctrl+Y redoes in the text editor, so it cannot be the key that searches and runs a chop.");
		expect(shortcutProblem("run-chop", "Ctrl+Shift+Z", {})).toBe("Ctrl+Shift+Z redoes in the text editor, so it cannot be the key that searches and runs a chop.");
		expect(shortcutProblem("run-chop", "Ctrl+0", {})).toBe("Ctrl+0 zooms back to 100%, so it cannot be the key that searches and runs a chop.");
		for (const kept of Object.keys(RESERVED_CHORDS)) {
			for (const id of SHORTCUT_IDS) {
				// Finding in a terminal may have the editor's Ctrl+F, as only a focused terminal takes it (issue 1126).
				if (id === "terminal-find" && kept === "Ctrl+F") continue;
				expect(shortcutProblem(id, kept, {})).not.toBeNull();
				expect(shortcutProblem(id, kept, {}, { mac: true })).not.toBeNull();
			}
		}
	});

	test("finding in a terminal has Ctrl+F by default, which saved shortcuts keep reading with, and no other shortcut takes (issue 1126)", () => {
		expect(shortcutProblem("terminal-find", "Ctrl+F", {})).toBeNull();
		expect(shortcutProblem("terminal-find", "Ctrl+F", {}, { mac: true })).toBeNull();
		expect(shortcutProblem("terminal-find", "Ctrl+G", {})).toBe("Ctrl+G finds the next match in the text editor, so it cannot be the key that finds text in a terminal.");
		expect(readShortcuts({})).toEqual({});
		expect(readShortcuts({ palette: "Ctrl+Shift+Q" })).toEqual({ palette: "Ctrl+Shift+Q" });
		expect(readShortcuts({ "terminal-find": "Ctrl+Shift+L" })).toEqual({ "terminal-find": "Ctrl+Shift+L" });
		expect(readShortcuts({ palette: "Ctrl+F" })).toBeUndefined();
		// Not even once finding has another key: the editor's is still there.
		expect(readShortcuts({ palette: "Ctrl+F", "terminal-find": "Ctrl+Shift+L" })).toBeUndefined();
		expect(salvageShortcuts({ palette: "Ctrl+F", "run-chop": "Ctrl+Shift+Y" })).toEqual({ "run-chop": "Ctrl+Shift+Y" });
	});

	test("on macOS a refusal says what Cmd and the key does there, or what it does on the others", () => {
		expect(shortcutProblem("palette", "Ctrl+C", {}, { mac: true })).toBe("Cmd+C copies in a terminal, the text editor, and text fields, so it cannot be the key that opens the command palette.");
		expect(shortcutProblem("palette", "Ctrl+Shift+Z", {}, { mac: true })).toBe("Cmd+Shift+Z redoes in the text editor, so it cannot be the key that opens the command palette.");
		expect(shortcutProblem("palette", "Ctrl+D", {}, { mac: true })).toBe("Cmd+D opens a terminal in a new pane to the right, so it cannot be the key that opens the command palette.");
		expect(shortcutProblem("palette", "Ctrl+Shift+D", {})).toBe("Ctrl+Shift+D opens a terminal in a new pane to the right, so it cannot be the key that opens the command palette.");
		expect(reservedReason("Ctrl+Shift+D", true)).toBe("Cmd+Shift+D opens a terminal in a new pane below");
		expect(reservedReason("Ctrl+D", true)).toBe("Cmd+D opens a terminal in a new pane to the right");
		expect(reservedReason("Ctrl+Shift+W", false)).toBe("Ctrl+Shift+W merges a pane's tabs into the pane beside it");
		expect(reservedReason("Ctrl+V", true)).toBe("Cmd+V pastes in a terminal, the text editor, and text fields");
		expect(reservedReason("Ctrl+T", true)).toBeNull();
		expect(shortcutProblem("palette", "Ctrl+Q", {}, { mac: true })).toBe("Cmd+Q quits the app, so it cannot be the key that opens the command palette.");
		expect(shortcutProblem("palette", "Ctrl+Shift+4", {})).toBe("Ctrl+Shift+4 takes a screenshot on macOS, so it cannot be the key that opens the command palette.");
	});

	test("another shortcut's key, as set, is refused with what it does", () => {
		expect(shortcutProblem("run-chop", "Ctrl+Shift+P", {})).toBe("Ctrl+Shift+P already opens the command palette. Change that one first.");
		expect(shortcutProblem("palette", "Ctrl+Shift+K", {})).toBe("Ctrl+Shift+K already shows or hides the chops panel. Change that one first.");
		expect(shortcutProblem("files-panel", "Ctrl+Shift+S", {})).toBe("Ctrl+Shift+S already goes to the session chips. Change that one first.");
		expect(shortcutProblem("chops-panel", "Ctrl+R", { "run-chop": "Ctrl+R" })).toBe("Ctrl+R already searches and runs a chop. Change that one first.");
		expect(shortcutProblem("chops-panel", "Ctrl+5", { "run-chop": "Ctrl+5" }, { mac: true })).toBe("Cmd+5 already searches and runs a chop. Change that one first.");
		// Ctrl+R and Ctrl+Shift+R are two keys.
		expect(shortcutProblem("palette", "Ctrl+R", {})).toBeNull();
		// The new keys' defaults are taken like any other.
		expect(shortcutProblem("palette", "Ctrl+T", {})).toBe("Ctrl+T already opens a new terminal session. Change that one first.");
		expect(shortcutProblem("palette", "Ctrl+N", {})).toBe("Ctrl+N already opens New worktree. Change that one first.");
		expect(shortcutProblem("palette", "Ctrl+,", {}, { mac: true })).toBe("Cmd+, already opens Settings. Change that one first.");
		// A shortcut with no key clashes with nothing, and takes a key like any other.
		expect(shortcutProblem("new-agent-session", "Ctrl+Shift+A", {})).toBeNull();
		expect(shortcutProblem("palette", "Ctrl+Shift+A", { "new-agent-session": "Ctrl+Shift+A" })).toBe("Ctrl+Shift+A already starts a new agent session. Change that one first.");
		// A default set aside is free for another.
		expect(shortcutProblem("files-panel", "Ctrl+Shift+P", { palette: "Ctrl+Shift+O" })).toBeNull();
		// A shortcut keeps its own key.
		expect(shortcutProblem("run-chop", "Ctrl+Shift+T", {})).toBeNull();
		expect(shortcutProblem("run-chop", "Ctrl+B", {})).toBeNull();
	});

	test("a chop shortcut keeps its key with chops off, and the refusal says how to reach it", () => {
		expect(shortcutProblem("palette", "Ctrl+Shift+K", {}, { useChops: false })).toBe("Ctrl+Shift+K shows or hides the chops panel while Use chops is on. To use it here, turn on Use chops in Settings, Chops, and change that one first.");
		expect(shortcutProblem("palette", "Ctrl+Shift+J", {}, { useChops: false })).toBe("Ctrl+Shift+J already shows the next session that needs you or is done. Change that one first.");
	});

	test("a pressed key that is not a chord says what to press, or what a kept key does", () => {
		expect(pressedKeyProblem(chord("K"), false)).toBeNull();
		expect(pressedKeyProblem(ctrl("c"), false)).toBeNull();
		expect(pressedKeyProblem(ctrl("\\"), false)).toBe("Ctrl+\\ quits the program in a terminal, so it cannot be a shortcut.");
		expect(pressedKeyProblem(ctrl("/"), false)).toBe("Ctrl+/ comments or uncomments a line in the text editor, so it cannot be a shortcut.");
		expect(pressedKeyProblem(ctrl("="), false)).toBe("Ctrl+= zooms in, so it cannot be a shortcut.");
		expect(pressedKeyProblem(ctrl("-"), false)).toBe("Ctrl+- zooms out, so it cannot be a shortcut.");
		expect(pressedKeyProblem(cmd("-"), true)).toBe("Cmd+- zooms out, so it cannot be a shortcut.");
		expect(pressedKeyProblem(key("F5"), false)).toBe("Press Ctrl and a letter or digit, with or without Shift, or Ctrl and a comma, such as Ctrl+T, Ctrl+Shift+T, or Ctrl+,.");
		expect(pressedKeyProblem(key("t", { ctrlKey: true, altKey: true }), false)).toBe("Press Ctrl and a letter or digit, with or without Shift, or Ctrl and a comma, such as Ctrl+T, Ctrl+Shift+T, or Ctrl+,.");
		expect(pressedKeyProblem(ctrl("t"), true)).toBe("Press Cmd and a letter or digit, with or without Shift, or Cmd and a comma, such as Cmd+T, Cmd+Shift+T, or Cmd+,.");
	});

	test("each shortcut's key as set is named and matched", () => {
		const set = { palette: "Ctrl+O", "session-chips": "Ctrl+Shift+A", "files-panel": "Ctrl+3" };
		expect(shortcutKeys(set, "palette", false)).toBe("Ctrl+O");
		expect(shortcutKeys(set, "palette", true)).toBe("Cmd+O");
		expect(shortcutKeys(set, "changes-panel", false)).toBe("Ctrl+Shift+G");
		expect(isShortcut(ctrl("o"), set, "palette", false)).toBe(true);
		expect(isShortcut(cmd("o"), set, "palette", true)).toBe(true);
		expect(isShortcut(ctrl("o"), set, "palette", true)).toBe(false);
		expect(isShortcut(chord("o"), set, "palette", false)).toBe(false);
		expect(isShortcut(chord("p"), set, "palette", false)).toBe(false);
		expect(isShortcut(digit(3, "#", { ctrlKey: true }), set, "files-panel", false)).toBe(true);
		expect(shortcutOf(ctrl("o"), set, false)).toBe("palette");
		expect(shortcutOf(digit(3, "3", { ctrlKey: true }), set, false)).toBe("files-panel");
		expect(shortcutOf(chord("G"), set, false)).toBe("changes-panel");
		expect(shortcutOf(ctrl("q"), set, false)).toBeNull();
		expect(isPaletteShortcut(ctrl("O"), false, "Ctrl+O")).toBe(true);
		expect(isWaitingShortcut(chord("X"), false, "Ctrl+Shift+X")).toBe(true);
		expect(isFilesPanelShortcut(chord("E"), false, "Ctrl+Shift+X")).toBe(false);
		expect(isChangesPanelShortcut(ctrl("X"), false, "Ctrl+X")).toBe(true);
		expect(sessionKey(chord("A"), false, "Ctrl+Shift+A")).toBe("chips");
		expect(sessionKey(chord("S"), false, "Ctrl+Shift+A")).toBeNull();
		expect(sessionKey(key("a", { metaKey: true, shiftKey: true }), true, "Ctrl+Shift+A")).toBe("chips");
		// A chips key without Shift works on macOS too, where the other session keys need Shift.
		expect(sessionKey(ctrl("b"), false, "Ctrl+B")).toBe("chips");
		expect(sessionKey(cmd("b"), true, "Ctrl+B")).toBe("chips");
		expect(sessionKey(ctrl("b"), true, "Ctrl+B")).toBeNull();
		// The session keys that are not letters stay as they are.
		expect(sessionKey(key("PageDown", { ctrlKey: true }), false, "Ctrl+B")).toBe("next");
		expect(sessionKey(key("]", { metaKey: true, shiftKey: true }), true, "Ctrl+B")).toBe("next");
	});
});

describe("the shortcuts as a preference", () => {
	test("only a key that differs from the default is saved", () => {
		expect(withShortcut({}, "run-chop", "Ctrl+Shift+R")).toEqual({ "run-chop": "Ctrl+Shift+R" });
		expect(withShortcut({}, "run-chop", "Ctrl+R")).toEqual({ "run-chop": "Ctrl+R" });
		expect(withShortcut({ "run-chop": "Ctrl+Shift+R" }, "run-chop", "Ctrl+Shift+T")).toEqual({});
		expect(writeShortcuts({ "chops-panel": "Ctrl+Shift+L", "run-chop": "Ctrl+7" })).toEqual({ "chops-panel": "Ctrl+Shift+L", "run-chop": "Ctrl+7" });
		expect(sameShortcuts({}, { "run-chop": "Ctrl+Shift+T" })).toBe(true);
		expect(sameShortcuts({}, { "run-chop": "Ctrl+Shift+R" })).toBe(false);
		expect(sameShortcuts({ "run-chop": "Ctrl+R" }, { "run-chop": "Ctrl+Shift+T" })).toBe(false);
	});

	test("a shortcut with no default key saves the key set, and Reset gives it none again", () => {
		const set = withShortcut({}, "new-agent-session", "Ctrl+Shift+A");
		expect(set).toEqual({ "new-agent-session": "Ctrl+Shift+A" });
		expect(resetShortcut(set, "new-agent-session")).toEqual({});
		expect(resetShortcut({ palette: "Ctrl+R", "run-chop": "Ctrl+5" }, "palette")).toEqual({ "run-chop": "Ctrl+5" });
		expect(sameShortcuts({}, set)).toBe(false);
		expect(readShortcuts({ "new-agent-session": "Ctrl+Shift+A", settings: "Ctrl+," })).toEqual({ "new-agent-session": "Ctrl+Shift+A" });
		expect(readShortcuts({ "new-agent-session": "Ctrl+T" })).toBeUndefined();
		// The new defaults set aside leave their keys free.
		expect(readShortcuts({ "new-terminal": "Ctrl+Shift+Y", palette: "Ctrl+T" })).toEqual({ "new-terminal": "Ctrl+Shift+Y", palette: "Ctrl+T" });
	});

	test("a key saved before that is now a new shortcut's default is dropped, and the new shortcut has it", () => {
		// Saved before issue 446, when Ctrl+T was free.
		expect(readShortcuts({ palette: "Ctrl+T" })).toBeUndefined();
		expect(readPreferences({ shortcuts: { palette: "Ctrl+T", "files-panel": "Ctrl+5" } }).shortcuts).toEqual({ "files-panel": "Ctrl+5" });
		expect(readPreferences({ shortcuts: { "run-chop": "Ctrl+N", "next-waiting": "Ctrl+," } }).shortcuts).toEqual({});
		expect(readPreferences({ shortcuts: { "run-chop": "Ctrl+N", palette: "Ctrl+R" } }).shortcuts).toEqual({ palette: "Ctrl+R" });
		// Saved before issue 528, when Ctrl+P was free: the shortcut goes back to its default, and quick open has Ctrl+P.
		expect(readPreferences({ shortcuts: { "new-terminal": "Ctrl+P", "files-panel": "Ctrl+5" } }).shortcuts).toEqual({ "files-panel": "Ctrl+5" });
		expect(shortcutChord(readPreferences({ shortcuts: { "new-terminal": "Ctrl+P" } }).shortcuts, "quick-open")).toBe("Ctrl+P");
		// Quick open set aside leaves Ctrl+P free for another.
		expect(readShortcuts({ "quick-open": "Ctrl+Shift+Q", palette: "Ctrl+P" })).toEqual({ "quick-open": "Ctrl+Shift+Q", palette: "Ctrl+P" });
		// Saved before issue 734, when Ctrl+Shift+F was free: the shortcut goes back to its default, and search in files has Ctrl+Shift+F.
		expect(readPreferences({ shortcuts: { "next-working": "Ctrl+Shift+F", "files-panel": "Ctrl+5" } }).shortcuts).toEqual({ "files-panel": "Ctrl+5" });
		expect(shortcutChord(readPreferences({ shortcuts: { "next-working": "Ctrl+Shift+F" } }).shortcuts, "search-files")).toBe("Ctrl+Shift+F");
		expect(readShortcuts({ "search-files": "Ctrl+Shift+Q", palette: "Ctrl+Shift+F" })).toEqual({ "search-files": "Ctrl+Shift+Q", palette: "Ctrl+Shift+F" });
		// Saved before issue 831, when Ctrl+Shift+O was free: the shortcut goes back to its default, and the workflows have Ctrl+Shift+O.
		expect(readPreferences({ shortcuts: { palette: "Ctrl+Shift+O", "files-panel": "Ctrl+5" } }).shortcuts).toEqual({ "files-panel": "Ctrl+5" });
		expect(shortcutChord(readPreferences({ shortcuts: { palette: "Ctrl+Shift+O" } }).shortcuts, "workflows-panel")).toBe("Ctrl+Shift+O");
		// Saved before issue 1619, when Ctrl+Shift+H was free: the shortcut goes back to its default, and the containers have Ctrl+Shift+H.
		expect(readPreferences({ shortcuts: { palette: "Ctrl+Shift+H", "files-panel": "Ctrl+5" } }).shortcuts).toEqual({ "files-panel": "Ctrl+5" });
		expect(shortcutChord(readPreferences({ shortcuts: { palette: "Ctrl+Shift+H" } }).shortcuts, "containers-panel")).toBe("Ctrl+Shift+H");
	});

	test("are read when each is a chord, none takes a kept key, and no two share one", () => {
		expect(readShortcuts({})).toEqual({});
		expect(readShortcuts({ "run-chop": "Ctrl+Shift+R", other: "Ctrl+Shift+Q" })).toEqual({ "run-chop": "Ctrl+Shift+R" });
		expect(readShortcuts({ "run-chop": "Ctrl+R", palette: "ctrl+5", "files-panel": "Ctrl+Shift+7" })).toEqual({ "run-chop": "Ctrl+R", palette: "Ctrl+5", "files-panel": "Ctrl+Shift+7" });
		// Every shortcut, moved round so each takes the last one's default.
		const moved = { palette: "Ctrl+Shift+T", "next-waiting": "Ctrl+Shift+P", "session-chips": "Ctrl+Shift+J", "files-panel": "Ctrl+Shift+S", "changes-panel": "Ctrl+Shift+E", "chops-panel": "Ctrl+Shift+G", "run-chop": "Ctrl+Shift+K" };
		expect(readShortcuts(moved)).toEqual(moved);
		expect(readShortcuts({ palette: "Ctrl+Shift+J" })).toBeUndefined();
		expect(readShortcuts({ "files-panel": "Ctrl+Shift+C" })).toBeUndefined();
		expect(readShortcuts({ "files-panel": "Ctrl+C" })).toBeUndefined();
		expect(readShortcuts({ "files-panel": "Ctrl+0" })).toBeUndefined();
		expect(readShortcuts({ "files-panel": "Ctrl+R", palette: "Ctrl+R" })).toBeUndefined();
		// Swapped keys are read whole.
		expect(readShortcuts({ "run-chop": "Ctrl+Shift+K", "chops-panel": "Ctrl+Shift+T" })).toEqual({ "run-chop": "Ctrl+Shift+K", "chops-panel": "Ctrl+Shift+T" });
		expect(readShortcuts({ "run-chop": "Ctrl+Shift+P" })).toBeUndefined();
		expect(readShortcuts({ "run-chop": "Ctrl+Shift+K" })).toBeUndefined();
		expect(readShortcuts({ "run-chop": "Alt+Shift+T" })).toBeUndefined();
		expect(readShortcuts({ "run-chop": "Ctrl+Alt+T" })).toBeUndefined();
		expect(readShortcuts(["Ctrl+Shift+T"])).toBeUndefined();
	});

	test("every key that could be saved before reads the same", () => {
		// Before, a shortcut was Ctrl+Shift and a letter other than C, V, Z, and U. D and W are the tab groups' keys now, and read as refused.
		const before = [..."ABEFGHIJKLMNOPQRSTXY"];
		for (const letter of before) {
			const saved = { "run-chop": `Ctrl+Shift+${letter}` };
			const other = SHORTCUT_IDS.find(id => id !== "run-chop" && DEFAULT_SHORTCUTS[id] === saved["run-chop"]);
			if (other !== undefined) continue;
			expect(readShortcuts(saved)).toEqual(letter === "T" ? {} : saved);
			expect(readPreferences({ shortcuts: saved }).shortcuts).toEqual(letter === "T" ? {} : saved);
		}
	});

	test("Ctrl+Shift+D and Ctrl+Shift+W, the tab groups' keys, are refused as saved", () => {
		expect(readShortcuts({ "run-chop": "Ctrl+Shift+D" })).toBeUndefined();
		expect(readShortcuts({ "run-chop": "Ctrl+Shift+W" })).toBeUndefined();
	});

	test("a save that clashes or takes a kept key is refused, so the main process and the mock engine refuse it too", () => {
		for (const refused of [{ palette: "Ctrl+Shift+V" }, { palette: "Ctrl+C" }, { palette: "Ctrl+Alt+T" }, { palette: "Ctrl+R", "run-chop": "Ctrl+R" }]) {
			const { preferences, unreadable } = applyPreferenceChange(defaultPreferences(), { shortcuts: refused });
			expect(unreadable).toEqual(["shortcuts"]);
			expect(preferences.shortcuts).toEqual({});
		}
		expect(applyPreferenceChange(defaultPreferences(), { shortcuts: { "run-chop": "Ctrl+Shift+R" } }).preferences.shortcuts).toEqual({ "run-chop": "Ctrl+Shift+R" });
		expect(applyPreferenceChange(defaultPreferences(), { shortcuts: { "run-chop": "Ctrl+R", palette: "Ctrl+5" } }).preferences.shortcuts).toEqual({ "run-chop": "Ctrl+R", palette: "Ctrl+5" });
	});

	test("a settings file edited by hand keeps each key it can, and the rest take their defaults", () => {
		expect(salvageShortcuts({ "chops-panel": "Ctrl+Shift+L", "run-chop": "Ctrl+Shift+L" })).toEqual({ "chops-panel": "Ctrl+Shift+L" });
		expect(salvageShortcuts({ "chops-panel": "Ctrl+L", "run-chop": "Ctrl+A" })).toEqual({ "chops-panel": "Ctrl+L" });
		expect(readPreferences({ shortcuts: { "chops-panel": "Ctrl+Shift+P", "run-chop": "Ctrl+Shift+R" } }).shortcuts).toEqual({ "run-chop": "Ctrl+Shift+R" });
		expect(readPreferences({ shortcuts: "Ctrl+Shift+T" }).shortcuts).toEqual({});
		expect(readPreferences(writePreferences({ ...defaultPreferences(), shortcuts: { "run-chop": "Ctrl+Shift+Y" } })).shortcuts).toEqual({ "run-chop": "Ctrl+Shift+Y" });
		expect(readPreferences(writePreferences({ ...defaultPreferences(), shortcuts: { "run-chop": "Ctrl+Y" } })).shortcuts).toEqual({});
		expect(readPreferences(writePreferences({ ...defaultPreferences(), shortcuts: { "run-chop": "Ctrl+B" } })).shortcuts).toEqual({ "run-chop": "Ctrl+B" });
	});
});
