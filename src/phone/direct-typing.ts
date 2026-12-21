import { type TerminalSession, bracketedPaste } from "../shared/terminal";
import { type Held, type RowKey, agentRuns, ctrlBytes, fieldChange } from "./terminal-keys";

/**
 * Typing straight into the phone's terminal (issue 949, see docs/phone.md), as plain decisions so they are tested
 * without a page. A phone's keyboard does not send keys: it changes a text field, a word at a time when it corrects or
 * swipes, and says little about how. So the page keeps a hidden field for it, and after each change sends the terminal
 * what turns the text it has into the text the field now shows: Backspaces, and then what is new.
 */

/** The switch on the phone's Settings screen. It is this phone's own. */
export const DIRECT_TYPING_TEXT = {
	title: "Type straight into the terminal",
	note: "Tap a terminal to type at its own cursor. The text box and its Enter button go away. This choice stays on this phone.",
	dictation: "Dictated words wait at the terminal's cursor until you press Return, whatever this is set to, while you type straight into the terminal.",
} as const;

/** Off until the person turns it on: only the kept "on" counts. */
export const readDirectTyping = (value: string | null): boolean => value === "on";
/** The choice as it is kept. */
export const writeDirectTyping = (on: boolean): string => on ? "on" : "off";

/** A change of what is typed: the text that goes from its end, and then what comes. */
export interface Edit {
	gone: string;
	text: string;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The characters a person sees: an accented letter or a family emoji is one. */
const graphemesOf = (text: string): string[] => Array.from(segmenter.segment(text), ({ segment }) => segment);

/** What turns `before` into `after` when all a terminal can do is erase from the end and type. */
export function editOf(before: string, after: string): Edit {
	const old = graphemesOf(before);
	const next = graphemesOf(after);
	let same = 0;
	while (same < old.length && old[same] === next[same]) same += 1;
	return { gone: old.slice(same).join(""), text: next.slice(same).join("") };
}

const BACKSPACE = "\x7f";

/** What the program the text goes to is like. */
export interface Target {
	/** An agent runs in the session (`agentRuns`). */
	agent: boolean;
	/** The program asked for bracketed paste. */
	bracketed: boolean;
}

/** How many Backspaces take `text` away: an agent's prompt loses a character a person sees with each, a shell or a plain terminal line one code point. */
const backspacesFor = (text: string, agent: boolean): number => (agent ? graphemesOf(text) : Array.from(text)).length;

/**
 * The writes that make an edit. One character goes as a key, since an agent's numbered menu ignores a paste (issue
 * 865). More at once, as a swiped or a dictated word is, goes to an agent as a bracketed paste, or it would take a
 * Return right after it as a line break. Text with a line break is a paste for any program: a phone keyboard's own
 * clipboard types it as text.
 */
export function editWrites({ gone, text }: Edit, { agent, bracketed }: Target): string[] {
	const erased = backspacesFor(gone, agent);
	const writes = erased > 0 ? [BACKSPACE.repeat(erased)] : [];
	if (text === "") return writes;
	const asPaste = text.includes("\n") || (agent && bracketed && graphemesOf(text).length > 1);
	return [...writes, ...(asPaste ? pasteWrites(text, bracketed) : [text])];
}

/** The most one request types, under the desktop's own limit (`MAX_TYPED_LENGTH`). */
const MOST_AT_ONCE = 8000;

/** `text` in pieces the desktop takes, never cut inside a character's two halves. */
function pieces(text: string): string[] {
	const cut: string[] = [];
	for (let rest = text; rest !== "";) {
		const half = rest.length > MOST_AT_ONCE && /[\ud800-\udbff]/.test(rest[MOST_AT_ONCE - 1]!) ? 1 : 0;
		cut.push(rest.slice(0, MOST_AT_ONCE - half));
		rest = rest.slice(MOST_AT_ONCE - half);
	}
	return cut;
}

/**
 * The writes of pasted text, as the desktop's terminal does it: one bracketed paste where the program asked for that,
 * else the text with each line break as Enter's own byte. Control characters are left out, so that nothing in the
 * text ends the paste early or acts as a key.
 */
export function pasteWrites(text: string, bracketed: boolean): string[] {
	const plain = text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
	if (plain === "") return [];
	return pieces(bracketed ? bracketedPaste(plain) : plain.replace(/\n/g, "\r"));
}

/** What Ctrl or Alt, held on the key row, makes of the next change by hand, or null when it means nothing for it. */
export function heldBytes({ gone, text }: Edit, held: Held): string | null {
	if (gone !== "") return held === "alt" && text === "" ? `\x1b${BACKSPACE}` : null;
	return fieldChange("", text, held).send;
}

/** The keys a keyboard with real keys has and a text field says nothing of, by `KeyboardEvent.key`. Return and Backspace come through the field. */
const HARDWARE_KEYS: Record<string, RowKey> = {
	Escape: "esc", Tab: "tab", ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
	Home: "home", End: "end", PageUp: "page-up", PageDown: "page-down", Delete: "delete",
};

export interface HardwareKey {
	key: string;
	ctrlKey: boolean;
	shiftKey: boolean;
	altKey: boolean;
	metaKey: boolean;
	isComposing: boolean;
}

/** Whether a real key pressed is Ctrl-C. */
export const interrupts = ({ key, ctrlKey }: Pick<HardwareKey, "key" | "ctrlKey">): boolean => ctrlKey && key.toLowerCase() === "c";

/** The key of the row that a real key is, the control byte Ctrl and a letter make, or null to leave it to the field. Ctrl+V stays the browser's paste. */
export function hardwareKey(event: HardwareKey): { key: RowKey } | { bytes: string } | null {
	if (event.isComposing || event.metaKey || event.altKey) return null;
	if (event.ctrlKey) {
		const bytes = event.key.toLowerCase() === "v" ? null : ctrlBytes(event.key);
		return bytes === null ? null : { bytes };
	}
	const key = HARDWARE_KEYS[event.key];
	if (key === undefined) return null;
	return { key: key === "tab" && event.shiftKey ? "shift-tab" : key };
}

/** How many lines above and below the cursor Clear empties: each takes two rounds, one for its text and one for its end. */
const CLEARED_LINES = 50;

/** The agents whose prompt the long Clear was tried on. */
const MANY_LINES: readonly (string | undefined)[] = ["claude", "codex"];

/**
 * What Clear sends: nothing that stops a program or clears the screen. The prompt of Claude Code or Codex may hold
 * several lines with the cursor on any of them: kill to the line's end over and over, then to its start over and
 * over. Each is followed by Delete, which has nothing left to delete, since Claude Code takes a long run of bare
 * control bytes for pasted text. Anything else gets End and kill-to-start, which other agents, a shell's line editor,
 * and a plain terminal line know.
 */
export function clearBytes(session: Pick<TerminalSession, "kind" | "endedAgent" | "typed" | "program">): string {
	if (!agentRuns(session) || !MANY_LINES.includes(session.typed?.program ?? session.program)) return "\x05\x15";
	return "\x0b\x1b[3~".repeat(CLEARED_LINES * 2) + "\x15\x1b[3~".repeat(CLEARED_LINES * 2);
}
