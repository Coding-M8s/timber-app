/**
 * What the phone's Terminal screen sends for each key of its key row and for
 * its field (issue 450, see docs/phone.md). Kept pure so the bytes are
 * tested without a page. xterm on the phone only shows output: every byte a
 * phone types goes through here.
 */

/** The keys of the key row, in the order they show. Ctrl is a toggle and sends nothing by itself. */
export const ROW_KEYS = ["esc", "tab", "ctrl-c", "ctrl", "up", "down", "left", "right"] as const;
export type RowKey = typeof ROW_KEYS[number];

/** What each key of the row says on it. */
export const ROW_KEY_LABELS: Record<RowKey, string> = {
	esc: "Esc", tab: "Tab", "ctrl-c": "^C", ctrl: "Ctrl", up: "↑", down: "↓", left: "←", right: "→",
};

/** What a screen reader says for a key whose label is a sign. */
export const ROW_KEY_NAMES: Record<RowKey, string> = {
	esc: "Escape", tab: "Tab", "ctrl-c": "Control C", ctrl: "Control", up: "Up arrow", down: "Down arrow", left: "Left arrow", right: "Right arrow",
};

const ARROW_FINAL: Record<"up" | "down" | "left" | "right", string> = { up: "A", down: "B", right: "C", left: "D" };

/** Ctrl-C, which ^C and Stop both send. */
export const INTERRUPT = "\x03";

/**
 * The bytes a key of the row sends, or null for Ctrl, which only holds.
 * The arrows are `ESC [ A` and the rest, or `ESC O A` and the rest while the
 * program has asked for application cursor keys (DECCKM), which xterm on the
 * phone reads from the output as the desktop's does.
 */
export function rowKeyBytes(key: RowKey, applicationCursor: boolean): string | null {
	switch (key) {
		case "esc":
			return "\x1b";
		case "tab":
			return "\t";
		case "ctrl-c":
			return INTERRUPT;
		case "ctrl":
			return null;
		default:
			return `\x1b${applicationCursor ? "O" : "["}${ARROW_FINAL[key]}`;
	}
}

/** Ctrl and a letter: the letter's code AND 0x1f, the same for either case. Null for anything but one letter a to z. */
export function ctrlBytes(character: string): string | null {
	if (!/^[a-zA-Z]$/.test(character)) return null;
	return String.fromCharCode(character.charCodeAt(0) & 0x1f);
}

/** What Enter sends: the field's text and a carriage return, or the carriage return alone for an empty field. */
export const enterBytes = (text: string): string => `${text}\r`;

/**
 * What a change of the field does while Ctrl is held: one letter typed at
 * the end is sent as its control byte and kept out of the field. Any other
 * change goes into the field as typed. Either way Ctrl lets go after one
 * change, as a held modifier does on a phone keyboard.
 */
export function fieldChange(before: string, after: string, ctrlHeld: boolean): { send: string | null; value: string; ctrlHeld: boolean } {
	if (!ctrlHeld) return { send: null, value: after, ctrlHeld: false };
	const typed = after.length === before.length + 1 && after.startsWith(before) ? after.slice(before.length) : null;
	const control = typed === null ? null : ctrlBytes(typed);
	return control === null ? { send: null, value: after, ctrlHeld: false } : { send: control, value: before, ctrlHeld: false };
}
