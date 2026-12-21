import { afterEach, describe, expect, test } from "bun:test";
import { zoomStepOf } from "../src/mainview/app-parts";
import { createMockEngine } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { findColors, rowsUnderBar } from "../src/mainview/terminal-find";
import { findBarAction, onTerminalFindRequest, requestTerminalFind, takesTerminalFindKey } from "../src/mainview/terminal-find-format";
import { handleFindKey } from "../src/mainview/terminal-view";
import { BUILT_IN_THEMES } from "../src/shared/builtin-themes";
import { contrastRatio } from "../src/shared/color";
import type { ShortcutSettings } from "../src/shared/shortcuts";

/**
 * Finding text in a terminal (issue 1126) without a window: its key, how
 * the bar is asked for, the marks' colors, and the rows the bar lies over.
 * The bar and the search are in ./terminal-find-browser.test.ts.
 */

type Modifiers = Partial<Record<"ctrlKey" | "shiftKey" | "metaKey" | "altKey", boolean>>;
const key = (letter: string, modifiers: Modifiers = { ctrlKey: true }, code?: string) =>
	({ type: "keydown", key: letter, code, ctrlKey: false, shiftKey: false, metaKey: false, altKey: false, ...modifiers });
const preferences = (terminalFind: boolean, shortcuts: ShortcutSettings = {}) => ({ terminalFind, shortcuts });

describe("the key that finds text in a terminal", () => {
	test("is taken only while the switch is on: Ctrl+F, or Cmd+F on macOS, where Ctrl+F stays the program's", () => {
		expect(takesTerminalFindKey(key("f"), preferences(false), false)).toBe(false);
		expect(takesTerminalFindKey(key("f"), preferences(true), false)).toBe(true);
		expect(takesTerminalFindKey({ ...key("f"), type: "keyup" }, preferences(true), false)).toBe(false);
		expect(takesTerminalFindKey(key("f"), preferences(true), true)).toBe(false);
		expect(takesTerminalFindKey(key("f", { metaKey: true }), preferences(true), true)).toBe(true);
	});

	test("follows the key set in Settings, Shortcuts, and the default set aside is the program's again", () => {
		const moved = preferences(true, { "terminal-find": "Ctrl+Shift+L" });
		expect(takesTerminalFindKey(key("L", { ctrlKey: true, shiftKey: true }), moved, false)).toBe(true);
		expect(takesTerminalFindKey(key("f"), moved, false)).toBe(false);
	});

	test("in a terminal asks for that terminal's bar with what is selected, and off it is left alone", () => {
		const asked: string[] = [];
		const stop = onTerminalFindRequest("s1", selected => void asked.push(selected));
		let prevented = 0;
		const event = { ...key("f"), preventDefault: () => void prevented++ } as unknown as KeyboardEvent;
		const press = (on: boolean) => handleFindKey({ getState: () => ({ preferences: preferences(on) }) } as never, "s1", { getSelection: () => "error" }, event, false);
		expect(press(false)).toBe(false);
		expect([asked, prevented]).toEqual([[], 0]);
		expect(press(true)).toBe(true);
		expect([asked, prevented]).toEqual([["error"], 1]);
		stop();
	});

	test("set to a key that zooms on some keyboards, it zooms while finding is off", () => {
		// On AZERTY, Ctrl and the 6 key types Ctrl+-.
		const state = createAppStore(createMockEngine(), () => () => {}).getState();
		const step = (terminalFind: boolean) => zoomStepOf(key("-", { ctrlKey: true }, "Digit6"), () => ({ ...state, preferences: { ...state.preferences, terminalFind, shortcuts: { "terminal-find": "Ctrl+6" } } }), false, () => false);
		expect(step(false)).toBe("out");
		expect(step(true)).toBeNull();
	});
});

describe("a key typed in the find bar", () => {
	const action = (typed: ReturnType<typeof key>, inField = true, shortcuts: ShortcutSettings = {}) => findBarAction(typed, inField, preferences(true, shortcuts), false);

	test("Enter steps to the next match and Shift+Enter to the previous one, only in the field: on a button it presses the button", () => {
		expect(action(key("Enter", {}))).toBe("next");
		expect(action(key("Enter", { shiftKey: true }))).toBe("previous");
		expect(action(key("Enter", {}), false)).toBeNull();
		expect(action(key("F3", { shiftKey: true }), false)).toBe("previous");
	});

	test("Escape closes the bar and its own key selects the field's text, wherever the keyboard is in it; the rest is left alone", () => {
		for (const inField of [true, false]) {
			expect(action(key("Escape", {}), inField)).toBe("close");
			expect(action(key("f"), inField)).toBe("select");
			expect(action(key("a", {}), inField)).toBeNull();
			expect(action(key("s"), inField)).toBeNull();
		}
		expect(action(key("L", { ctrlKey: true, shiftKey: true }), true, { "terminal-find": "Ctrl+Shift+L" })).toBe("select");
	});
});

describe("asking for a terminal's find bar", () => {
	const stops: (() => void)[] = [];
	afterEach(() => {
		for (const stop of stops.splice(0)) stop();
	});

	test("reaches the bar of that session only, and none once it let go", () => {
		const asked: string[] = [];
		const listen = (id: string, name = id) => {
			const stop = onTerminalFindRequest(id, selected => void asked.push(`${name}: ${selected}`));
			stops.push(stop);
			return stop;
		};
		const first = listen("a");
		listen("b");
		requestTerminalFind("b", "text");
		requestTerminalFind("c", "text");
		expect(asked).toEqual(["b: text"]);
		// A pane drawn again listens before the old one lets go.
		listen("a", "new a");
		first();
		requestTerminalFind("a", "");
		expect(asked).toEqual(["b: text", "new a: "]);
	});
});

describe("the marks", () => {
	test("are opaque hex colors in every theme, as xterm needs, and the match stepped to stands out from the others", () => {
		for (const theme of BUILT_IN_THEMES) {
			const { match, current } = findColors(theme.terminal);
			expect(match).toMatch(/^#[0-9a-f]{6}$/);
			expect(current).toMatch(/^#[0-9a-f]{6}$/);
			expect(contrastRatio(match, theme.terminal.background)).toBeGreaterThan(1.05);
			expect(contrastRatio(current, match)).toBeGreaterThan(1.2);
		}
	});

	test("a match under the bar is scrolled out from under it, and no other", () => {
		expect(rowsUnderBar(0, 2)).toBe(2);
		expect(rowsUnderBar(1, 2)).toBe(1);
		expect(rowsUnderBar(2, 2)).toBe(0);
		expect(rowsUnderBar(-1, 2)).toBe(0);
	});
});
