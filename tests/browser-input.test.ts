import { expect, test } from "bun:test";
import { KEYS, webDriverKey, webDriverKeyPress, webDriverPointer, webDriverText, type Key } from "./support/browser-input";

test("every key a test can press has a WebDriver value: a named key its code point, a character itself in lower case", () => {
	expect(webDriverKey("Enter")).toBe("\uE007");
	expect(webDriverKey("Escape")).toBe("\uE00C");
	expect(webDriverKey("F12")).toBe("\uE03C");
	expect(webDriverKey("P")).toBe("p");
	expect(webDriverKey("/")).toBe("/");
	expect(webDriverKey(" ")).toBe(" ");
	for (const key of Object.keys(KEYS) as Key[]) {
		const value = webDriverKey(key);
		// One character: a WebDriver key value is a single code point.
		expect([...value]).toHaveLength(1);
		if (key.length > 1) expect(value.codePointAt(0)!).toBeGreaterThanOrEqual(0xe000);
	}
});

test("a key press holds the modifiers around it and lets them go in the other order", () => {
	expect(webDriverKeyPress("C", "ctrlShift")).toEqual([{
		type: "key",
		id: "keyboard",
		actions: [
			{ type: "keyDown", value: "\uE009" },
			{ type: "keyDown", value: "\uE008" },
			{ type: "keyDown", value: "c" },
			{ type: "keyUp", value: "c" },
			{ type: "keyUp", value: "\uE008" },
			{ type: "keyUp", value: "\uE009" },
		],
	}]);
	expect(webDriverKeyPress("Tab")[0]!.actions).toEqual([{ type: "keyDown", value: "\uE004" }, { type: "keyUp", value: "\uE004" }]);
});

test("pointer steps become one mouse source, moves rounded to whole pixels", () => {
	expect(webDriverPointer([{ move: { x: 10.6, y: 20.2 } }, { down: { x: 10.6, y: 20.2 }, clickCount: 1 }, { up: { x: 10.6, y: 20.2 }, clickCount: 1 }])).toEqual([{
		type: "pointer",
		id: "mouse",
		parameters: { pointerType: "mouse" },
		actions: [
			{ type: "pointerMove", x: 11, y: 20, origin: "viewport", duration: 0 },
			{ type: "pointerDown", button: 0 },
			{ type: "pointerUp", button: 0 },
		],
	}]);
});

test("with a modifier, the key goes down before the first pointer step and up after the last, tick by tick", () => {
	const [keyboard, mouse] = webDriverPointer([{ move: { x: 1, y: 2 } }, { down: { x: 1, y: 2 }, clickCount: 1 }], "shift");
	expect(keyboard!.actions).toEqual([{ type: "keyDown", value: "\uE008" }, { type: "pause" }, { type: "pause" }, { type: "keyUp", value: "\uE008" }]);
	expect(mouse!.actions.map(action => action.type)).toEqual(["pause", "pointerMove", "pointerDown", "pause"]);
	// WebDriver runs the sources' actions tick by tick, so both have as many.
	expect(keyboard!.actions).toHaveLength(mouse!.actions.length);
});

test("text is typed one character at a time, a line break as Enter", () => {
	expect(webDriverText("ab\n")[0]!.actions).toEqual([
		{ type: "keyDown", value: "a" }, { type: "keyUp", value: "a" },
		{ type: "keyDown", value: "b" }, { type: "keyUp", value: "b" },
		{ type: "keyDown", value: "\uE007" }, { type: "keyUp", value: "\uE007" },
	]);
});
