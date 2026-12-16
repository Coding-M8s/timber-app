/**
 * The keys and modifiers a browser test can press, and the pointer steps it
 * can take, in the words both drivers of ./browser.ts share: Chrome's
 * debugging protocol (in ./browser.ts) and WebDriver for WebKitGTK
 * (./webkit-driver.ts). Pure, so the WebKit driver's part of it is tested
 * without WebKit.
 */

export const KEYS = {
	Enter: { code: "Enter", keyCode: 13, text: "\r" },
	Escape: { code: "Escape", keyCode: 27 },
	F3: { code: "F3", keyCode: 114 },
	" ": { code: "Space", keyCode: 32, text: " " },
	ArrowUp: { code: "ArrowUp", keyCode: 38 },
	ArrowDown: { code: "ArrowDown", keyCode: 40 },
	ArrowLeft: { code: "ArrowLeft", keyCode: 37 },
	ArrowRight: { code: "ArrowRight", keyCode: 39 },
	Tab: { code: "Tab", keyCode: 9 },
	Delete: { code: "Delete", keyCode: 46 },
	Backspace: { code: "Backspace", keyCode: 8 },
	C: { code: "KeyC", keyCode: 67 },
	K: { code: "KeyK", keyCode: 75 },
	E: { code: "KeyE", keyCode: 69 },
	F: { code: "KeyF", keyCode: 70 },
	G: { code: "KeyG", keyCode: 71 },
	O: { code: "KeyO", keyCode: 79 },
	P: { code: "KeyP", keyCode: 80 },
	S: { code: "KeyS", keyCode: 83 },
	T: { code: "KeyT", keyCode: 84 },
	Y: { code: "KeyY", keyCode: 89 },
	Z: { code: "KeyZ", keyCode: 90 },
	A: { code: "KeyA", keyCode: 65 },
	B: { code: "KeyB", keyCode: 66 },
	D: { code: "KeyD", keyCode: 68 },
	H: { code: "KeyH", keyCode: 72 },
	I: { code: "KeyI", keyCode: 73 },
	J: { code: "KeyJ", keyCode: 74 },
	L: { code: "KeyL", keyCode: 76 },
	M: { code: "KeyM", keyCode: 77 },
	N: { code: "KeyN", keyCode: 78 },
	Q: { code: "KeyQ", keyCode: 81 },
	R: { code: "KeyR", keyCode: 82 },
	U: { code: "KeyU", keyCode: 85 },
	V: { code: "KeyV", keyCode: 86 },
	W: { code: "KeyW", keyCode: 87 },
	X: { code: "KeyX", keyCode: 88 },
	"0": { code: "Digit0", keyCode: 48 },
	"1": { code: "Digit1", keyCode: 49 },
	"2": { code: "Digit2", keyCode: 50 },
	"3": { code: "Digit3", keyCode: 51 },
	"4": { code: "Digit4", keyCode: 52 },
	"5": { code: "Digit5", keyCode: 53 },
	"6": { code: "Digit6", keyCode: 54 },
	"7": { code: "Digit7", keyCode: 55 },
	"8": { code: "Digit8", keyCode: 56 },
	"9": { code: "Digit9", keyCode: 57 },
	"/": { code: "Slash", keyCode: 191, text: "/" },
	"=": { code: "Equal", keyCode: 187, text: "=" },
	",": { code: "Comma", keyCode: 188, text: "," },
	Home: { code: "Home", keyCode: 36 },
	End: { code: "End", keyCode: 35 },
	F10: { code: "F10", keyCode: 121 },
	F12: { code: "F12", keyCode: 123 },
} satisfies Record<string, { code: string; keyCode: number; text?: string }>;

export type Key = keyof typeof KEYS;

/** Chrome's bit for each modifier, or for both of Ctrl+Shift. */
export const MODIFIERS = { alt: 1, ctrl: 2, shift: 8, ctrlShift: 10 } as const;

export type Modifier = keyof typeof MODIFIERS;

export interface Point {
	x: number;
	y: number;
}

/**
 * One step of the mouse: move there, press, or let go. `clickCount` counts a
 * press in a double or triple click: Chrome is told it, and WebKit counts
 * presses itself, by time and place.
 */
export type PointerStep = { move: Point } | { down: Point; clickCount: number } | { up: Point; clickCount: number };

/**
 * WebDriver's value for each key that is not a character: a code point of the
 * Unicode private use area that the WebDriver standard assigns to it.
 */
const WEBDRIVER_NAMED_KEYS: Partial<Record<Key, string>> = {
	Enter: "\uE007",
	Escape: "\uE00C",
	F3: "\uE033",
	ArrowUp: "\uE013",
	ArrowDown: "\uE015",
	ArrowLeft: "\uE012",
	ArrowRight: "\uE014",
	Tab: "\uE004",
	Delete: "\uE017",
	Backspace: "\uE003",
	Home: "\uE011",
	End: "\uE010",
	F10: "\uE03A",
	F12: "\uE03C",
};

const WEBDRIVER_MODIFIERS: Record<Modifier, string[]> = {
	alt: ["\uE00A"],
	ctrl: ["\uE009"],
	shift: ["\uE008"],
	ctrlShift: ["\uE009", "\uE008"],
};

/**
 * WebDriver's value for a key: its private use code point, or the character
 * it types, a letter in lower case as an unshifted key types it. With Shift
 * held, WebKit reports the letter in upper case, as a keyboard would.
 */
export function webDriverKey(key: Key): string {
	return WEBDRIVER_NAMED_KEYS[key] ?? key.toLowerCase();
}

type KeyAction = { type: "keyDown" | "keyUp"; value: string } | { type: "pause" };
type PointerAction =
	| { type: "pointerMove"; x: number; y: number; origin: "viewport"; duration: 0 }
	| { type: "pointerDown" | "pointerUp"; button: 0 }
	| { type: "pause" };

type WheelAction = { type: "scroll"; x: number; y: number; deltaX: number; deltaY: number; origin: "viewport" } | { type: "pause" };

/** The input sources of one WebDriver Perform Actions call. */
export type WebDriverSources = (
	| { type: "key"; id: "keyboard"; actions: KeyAction[] }
	| { type: "wheel"; id: string; actions: WheelAction[] }
	| { type: "pointer"; id: "mouse"; parameters: { pointerType: "mouse" }; actions: PointerAction[] }
)[];

function pointerAction(step: PointerStep): PointerAction {
	if ("move" in step) return { type: "pointerMove", x: Math.round(step.move.x), y: Math.round(step.move.y), origin: "viewport", duration: 0 };
	return { type: "down" in step ? "pointerDown" : "pointerUp", button: 0 };
}

/**
 * The Perform Actions sources for pointer steps, with `modifier` held from
 * before the first to after the last. WebDriver runs its sources tick by tick,
 * so each source pauses while the other acts. A press or a release does not
 * move the pointer first: the step before it put the pointer there.
 */
export function webDriverPointer(steps: PointerStep[], modifier?: Modifier): WebDriverSources {
	const pointer = steps.map(pointerAction);
	const mouse = { type: "pointer" as const, id: "mouse" as const, parameters: { pointerType: "mouse" as const }, actions: pointer };
	if (modifier === undefined) return [mouse];
	const keys = WEBDRIVER_MODIFIERS[modifier];
	const pauses = <Action>(count: number) => Array.from({ length: count }, () => ({ type: "pause" }) as Action);
	return [
		{ type: "key", id: "keyboard", actions: [...keys.map(value => ({ type: "keyDown" as const, value })), ...pauses<KeyAction>(pointer.length), ...keys.toReversed().map(value => ({ type: "keyUp" as const, value }))] },
		{ ...mouse, actions: [...pauses<PointerAction>(keys.length), ...pointer, ...pauses<PointerAction>(keys.length)] },
	];
}

/** The Perform Actions source for pressing and releasing `key`, with `modifier` held around it. */
export function webDriverKeyPress(key: Key, modifier?: Modifier): WebDriverSources {
	const held = modifier === undefined ? [] : WEBDRIVER_MODIFIERS[modifier];
	const value = webDriverKey(key);
	return [{
		type: "key",
		id: "keyboard",
		actions: [
			...held.map(down => ({ type: "keyDown" as const, value: down })),
			{ type: "keyDown", value },
			{ type: "keyUp", value },
			...held.toReversed().map(up => ({ type: "keyUp" as const, value: up })),
		],
	}];
}

/**
 * The Perform Actions source that types `text` one character at a time, a
 * line break as Enter. WebKit has nothing like Chrome's Input.insertText, and
 * `document.execCommand("insertText")` in a text box left the box scrolled
 * where it was, where typing scrolls it to the line being typed.
 */
export function webDriverText(text: string): WebDriverSources {
	const value = (character: string) => (character === "\n" ? WEBDRIVER_NAMED_KEYS.Enter! : character);
	return [{ type: "key", id: "keyboard", actions: [...text].flatMap(character => [{ type: "keyDown" as const, value: value(character) }, { type: "keyUp" as const, value: value(character) }]) }];
}

