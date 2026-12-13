/**
 * What the phone's Terminal screen sends for each key of its key row and for
 * its field (issue 450, see docs/phone.md). Kept pure so the bytes are
 * tested without a page. xterm on the phone only shows output: every byte a
 * phone types goes through here.
 */
import { isSafeText } from "../shared/safe-text";
import { type TerminalSession, bracketedPaste } from "../shared/terminal";

/** What a key of the row is: what it says, what a screen reader says, and the bytes it sends (null for Ctrl and Alt, which only hold). */
interface KeyDefinition {
	label: string;
	name: string;
	bytes: string | ((applicationCursor: boolean) => string) | null;
}

/** ESC [ and a final letter, or ESC O and it while the program has asked for application cursor keys (DECCKM), which xterm on the phone reads from the output as the desktop's does. */
const cursorKey = (final: string) => (applicationCursor: boolean) => `\x1b${applicationCursor ? "O" : "["}${final}`;

/** A key that sends a control byte, as Ctrl and a letter does: its label is the caret and the letter. */
const control = (letter: string): KeyDefinition => ({ label: `^${letter.toUpperCase()}`, name: `Control ${letter.toUpperCase()}`, bytes: ctrlBytes(letter) });

/** Every key of the row, in the order they show: the first eight are the original row (issue 450), the rest came with issue 809. */
const KEY_TABLE = {
	esc: { label: "Esc", name: "Escape", bytes: "\x1b" },
	tab: { label: "Tab", name: "Tab", bytes: "\t" },
	"ctrl-c": control("c"),
	ctrl: { label: "Ctrl", name: "Control", bytes: null },
	up: { label: "↑", name: "Up arrow", bytes: cursorKey("A") },
	down: { label: "↓", name: "Down arrow", bytes: cursorKey("B") },
	left: { label: "←", name: "Left arrow", bytes: cursorKey("D") },
	right: { label: "→", name: "Right arrow", bytes: cursorKey("C") },
	"shift-tab": { label: "⇧Tab", name: "Shift Tab", bytes: "\x1b[Z" },
	alt: { label: "Alt", name: "Alt", bytes: null },
	"page-up": { label: "PgUp", name: "Page up", bytes: "\x1b[5~" },
	"page-down": { label: "PgDn", name: "Page down", bytes: "\x1b[6~" },
	home: { label: "Home", name: "Home", bytes: cursorKey("H") },
	end: { label: "End", name: "End", bytes: cursorKey("F") },
	pipe: { label: "|", name: "Vertical bar", bytes: "|" },
	tilde: { label: "~", name: "Tilde", bytes: "~" },
	slash: { label: "/", name: "Slash", bytes: "/" },
	hyphen: { label: "-", name: "Hyphen", bytes: "-" },
	enter: { label: "↵", name: "Enter key", bytes: "\r" },
	space: { label: "Space", name: "Space", bytes: " " },
	backspace: { label: "⌫", name: "Backspace", bytes: "\x7f" },
	delete: { label: "Del", name: "Delete", bytes: "\x1b[3~" },
	"ctrl-d": control("d"),
	"ctrl-z": control("z"),
	"ctrl-r": control("r"),
	"ctrl-a": control("a"),
	"ctrl-e": control("e"),
	"ctrl-w": control("w"),
	"ctrl-u": control("u"),
	"ctrl-l": control("l"),
} satisfies Record<string, KeyDefinition>;

export type RowKey = keyof typeof KEY_TABLE;

/** The keys of the key row, in the order they show. Ctrl and Alt are toggles and send nothing by themselves. */
export const ROW_KEYS = Object.keys(KEY_TABLE) as RowKey[];

const entries = Object.entries(KEY_TABLE) as [RowKey, KeyDefinition][];

/** What each key of the row says on it. */
export const ROW_KEY_LABELS = Object.fromEntries(entries.map(([key, { label }]) => [key, label])) as Record<RowKey, string>;

/** What a screen reader says for a key whose label is a sign. */
export const ROW_KEY_NAMES = Object.fromEntries(entries.map(([key, { name }]) => [key, name])) as Record<RowKey, string>;

/** Ctrl-C, which ^C and Stop both send. */
export const INTERRUPT = "\x03";

/** The bytes a key of the row sends, or null for Ctrl and Alt, which only hold. */
export function rowKeyBytes(key: RowKey, applicationCursor: boolean): string | null {
	const { bytes } = KEY_TABLE[key];
	return typeof bytes === "function" ? bytes(applicationCursor) : bytes;
}

/** The modifier held for the next key: Ctrl or Alt, never both. */
export type Held = "ctrl" | "alt" | null;

/** The keys that send ESC and their own byte while Alt is held: a character, Enter, Space, and Backspace. */
const ALT_KEYS: readonly RowKey[] = ["pipe", "tilde", "slash", "hyphen", "enter", "space", "backspace"];

/**
 * What a tap on a key of the row does: the bytes it sends, and what is held after it. Ctrl and Alt hold, and a tap on
 * the held one lets it go; pressing the other takes over. With Alt held, a key in ALT_KEYS sends ESC and its byte. Any
 * other key lets Ctrl or Alt go and acts as usual.
 */
export function pressKey(key: RowKey, held: Held, applicationCursor: boolean): { send: string | null; held: Held } {
	if (key === "ctrl" || key === "alt") return { send: null, held: held === key ? null : key };
	const bytes = rowKeyBytes(key, applicationCursor);
	return { send: bytes !== null && held === "alt" && ALT_KEYS.includes(key) ? `\x1b${bytes}` : bytes, held: null };
}

/** Ctrl and a letter: the letter's code AND 0x1f, the same for either case. Null for anything but one letter a to z. */
export function ctrlBytes(character: string): string | null {
	if (!/^[a-zA-Z]$/.test(character)) return null;
	return String.fromCharCode(character.charCodeAt(0) & 0x1f);
}

/**
 * The writes that send the field's text and Enter. Text and a carriage return in one write are read by an agent as a
 * paste, so the carriage return does not submit. With `pastes` (the program asked for bracketed paste and an agent
 * runs), one character goes as a key, then the carriage return, since an agent's numbered menu ignores a paste and a
 * carriage return would accept the highlighted option; longer text goes as one bracketed paste with its carriage
 * return in the same write. Text that is not safe to paste, or only whitespace, goes as it is. Without `pastes`
 * (a shell, an editor) the text and the carriage return are one write, as typed; an empty field is the carriage return.
 */
export function enterWrites(text: string, pastes: boolean): string[] {
	if (text === "") return ["\r"];
	if (!pastes) return [`${text}\r`];
	if ([...text].length === 1) return [text, "\r"];
	if (!isSafeText(text) || text.trim() === "") return [`${text}\r`];
	return [`${bracketedPaste(text)}\r`];
}

/**
 * What a change of the field does while Ctrl or Alt is held: one character typed at the end is sent, kept out of the
 * field. With Ctrl it is a letter's control byte; with Alt it is ESC and a printable ASCII character. Any other change
 * goes into the field as typed. Either way the modifier lets go after one change, as a held modifier does on a phone
 * keyboard.
 */
export function fieldChange(before: string, after: string, held: Held): { send: string | null; value: string } {
	if (held === null) return { send: null, value: after };
	const typed = after.length === before.length + 1 && after.startsWith(before) ? after.slice(before.length) : null;
	const bytes = typed === null ? null : held === "ctrl" ? ctrlBytes(typed) : altBytes(typed);
	return bytes === null ? { send: null, value: after } : { send: bytes, value: before };
}

/** ESC and one printable ASCII character, or null. */
function altBytes(character: string): string | null {
	return /^[\x20-\x7e]$/.test(character) ? `\x1b${character}` : null;
}

/** Whether an agent runs in the session: it was started as one and did not end, or the person typed one in its shell. */
export function agentRuns(session: Pick<TerminalSession, "kind" | "endedAgent" | "typed">): boolean {
	return (session.kind === "agent" && session.endedAgent === undefined) || session.typed !== undefined;
}
