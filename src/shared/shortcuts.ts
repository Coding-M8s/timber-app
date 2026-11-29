/**
 * The app's shortcuts, each of which a person can change in Settings,
 * Shortcuts. Everything here is pure: the platform comes in as `mac`.
 *
 * This is the one place that describes a chord, matches a key press to
 * it, and checks it, so a new shortcut is one entry in the tables below
 * and a listener that asks `isShortcut`.
 *
 * A chord is Ctrl and a letter or a digit, with or without Shift: Cmd for
 * Ctrl on macOS. It is saved as its text off macOS, such as "Ctrl+T" or
 * "Ctrl+Shift+K", the same on every computer. Letters are read by the
 * character, so other Latin layouts work; digits by the physical key
 * (`event.code`), because with Shift, or on a keyboard such as AZERTY, a
 * digit key types its symbol. Alt chords are left out: AltGr reaches the
 * page as Ctrl+Alt on Windows, and Option types characters on macOS.
 *
 * A chord with Shift takes Ctrl or Cmd on any platform, as it always did,
 * since a terminal program cannot tell Ctrl+Shift and a letter from Ctrl
 * and the letter. A chord without Shift takes only the platform's own
 * modifier, so a Cmd+T set on macOS leaves Ctrl+T to the program in a
 * terminal.
 *
 * A shortcut works anywhere in the window, a focused terminal included:
 * the window hears keys first, so a shortcut takes its key from the
 * program in a terminal and from the text editor. The keys they keep
 * (`RESERVED_CHORDS`) are refused with the reason.
 *
 * They are saved under `shortcuts` in the preferences, by id, only where
 * they differ from the default. The app's other keys (zoom, moving between
 * sessions, copy and paste, the text editor's, a focused row's) follow
 * the browser's and the terminal's ways and stay as they are.
 */

/** The shortcuts, by id, in the order Settings lists them. */
export const SHORTCUT_IDS = ["palette", "next-waiting", "session-chips", "files-panel", "changes-panel", "chops-panel", "run-chop"] as const;
export type ShortcutId = typeof SHORTCUT_IDS[number];

/** The shortcuts that are gone with "Use chops" off: Settings does not list them, and they take no key. */
export const CHOP_SHORTCUT_IDS: readonly ShortcutId[] = ["chops-panel", "run-chop"];

/** A chord as it is saved and shown off macOS: "Ctrl+", "Shift+" or not, and an upper case letter or a digit, such as "Ctrl+Shift+K" or "Ctrl+5". */
export type Chord = string;

/** The keys set in Settings, by id, as chords. Only the ones that differ from the default. */
export type ShortcutSettings = Partial<Record<ShortcutId, Chord>>;

/** The parts of a key press a chord is read from. `code` is the physical key, which digits are read by. */
export type ChordKeys = Pick<KeyboardEvent, "type" | "key" | "ctrlKey" | "shiftKey" | "metaKey" | "altKey"> & { code?: string | undefined };

/** The chord each shortcut has until another is set. */
export const DEFAULT_SHORTCUTS: Readonly<Record<ShortcutId, Chord>> = {
	palette: "Ctrl+Shift+P",
	"next-waiting": "Ctrl+Shift+J",
	"session-chips": "Ctrl+Shift+S",
	"files-panel": "Ctrl+Shift+E",
	"changes-panel": "Ctrl+Shift+G",
	"chops-panel": "Ctrl+Shift+K",
	"run-chop": "Ctrl+Shift+T",
};

/** Each shortcut's field label in Settings, Shortcuts. */
export const SHORTCUT_LABELS: Readonly<Record<ShortcutId, string>> = {
	palette: "Open the command palette",
	"next-waiting": "Show the next session that needs you",
	"session-chips": "Go to the session chips from a terminal",
	"files-panel": "Show or hide the files",
	"changes-panel": "Show or hide the changes",
	"chops-panel": "Show or hide the chops panel",
	"run-chop": "Search and run a chop",
};

/** What each shortcut does, as a clash names it. */
export const SHORTCUT_WORDS: Readonly<Record<ShortcutId, string>> = {
	palette: "opens the command palette",
	"next-waiting": "shows the next session that needs you or is done",
	"session-chips": "goes to the session chips",
	"files-panel": "shows or hides the files",
	"changes-panel": "shows or hides the changes",
	"chops-panel": "shows or hides the chops panel",
	"run-chop": "searches and runs a chop",
};

/**
 * A key that no shortcut takes, and why. `does` is what it does on Linux
 * and Windows. `mac` is what Cmd and the same key does on macOS: true when
 * that is `does` too, and left out when it does nothing there, so the
 * refusal says what it does on the others, as a saved shortcut is the same
 * key on every computer.
 */
export interface ReservedChord {
	does: string;
	mac?: true | string;
}

/**
 * The keys a terminal, the text editor, text fields, zoom, and macOS keep. No
 * shortcut takes one: the window hears keys before the editor and a
 * terminal, so it would take it from them. Some, such as Ctrl+/, cannot be
 * a shortcut anyway; they are here so a press of one says why. Ctrl+Shift
 * and a letter keeps only C, V, Z, and U, as before chords without Shift,
 * so settings saved before read the same.
 */
export const RESERVED_CHORDS: Readonly<Record<Chord, ReservedChord>> = {
	"Ctrl+C": { does: "stops the program in a terminal", mac: "copies in a terminal, the text editor, and text fields" },
	"Ctrl+D": { does: "ends the input of the program in a terminal" },
	"Ctrl+Z": { does: "suspends the program in a terminal and undoes in the text editor", mac: "undoes in the text editor" },
	"Ctrl+\\": { does: "quits the program in a terminal" },
	"Ctrl+Shift+C": { does: "copies in a terminal", mac: true },
	"Ctrl+Shift+V": { does: "pastes in a terminal", mac: true },
	"Ctrl+V": { does: "pastes in the text editor and text fields", mac: "pastes in a terminal, the text editor, and text fields" },
	"Ctrl+X": { does: "cuts in the text editor and text fields", mac: true },
	"Ctrl+A": { does: "selects all in the text editor and text fields", mac: true },
	"Ctrl+S": { does: "saves in the text editor", mac: true },
	"Ctrl+F": { does: "finds in the text editor", mac: true },
	"Ctrl+G": { does: "finds the next match in the text editor", mac: true },
	"Ctrl+Y": { does: "redoes in the text editor" },
	"Ctrl+Shift+Z": { does: "redoes in the text editor", mac: true },
	"Ctrl+Shift+U": { does: "redoes a selection in the text editor on macOS", mac: "redoes a selection in the text editor" },
	"Ctrl+/": { does: "comments or uncomments a line in the text editor", mac: true },
	"Ctrl+=": { does: "zooms in", mac: true },
	"Ctrl+-": { does: "zooms out", mac: true },
	"Ctrl+0": { does: "zooms back to 100%", mac: true },
	// On some keyboards the 0 key with Shift types a zoom key: 0 on AZERTY, = on German QWERTZ.
	"Ctrl+Shift+0": { does: "zooms on some keyboards", mac: true },
	// macOS takes these before the window.
	"Ctrl+Q": { does: "quits the app on macOS", mac: "quits the app" },
	"Ctrl+W": { does: "closes the window on macOS", mac: "closes the window" },
	"Ctrl+H": { does: "hides the app on macOS", mac: "hides the app" },
	"Ctrl+M": { does: "minimizes the window on macOS", mac: "minimizes the window" },
	"Ctrl+Shift+3": { does: "takes a screenshot on macOS", mac: "takes a screenshot" },
	"Ctrl+Shift+4": { does: "takes a screenshot on macOS", mac: "takes a screenshot" },
	"Ctrl+Shift+5": { does: "takes a screenshot on macOS", mac: "takes a screenshot" },
};

/** What a kept key does, as this platform's refusal says it, with the key named as this platform names it. */
export function reservedReason(chord: Chord, mac: boolean): string | null {
	const kept = Object.hasOwn(RESERVED_CHORDS, chord) ? RESERVED_CHORDS[chord] : undefined;
	if (kept === undefined) return null;
	if (!mac) return `${chord} ${kept.does}`;
	if (kept.mac === true) return `${describeChord(chord, true)} ${kept.does}`;
	if (kept.mac !== undefined) return `${describeChord(chord, true)} ${kept.mac}`;
	return `${describeChord(chord, true)} is ${chord} on Linux and Windows, where it ${kept.does}`;
}

/** A chord as this platform's keyboard names it: Cmd for Ctrl on macOS. */
export function describeChord(chord: Chord, mac: boolean): string {
	return mac ? chord.replace(/^Ctrl\+/, "Cmd+") : chord;
}

/** A saved chord in its own spelling, or null when it is not Ctrl, maybe Shift, and one letter or digit. */
export function readChord(value: unknown): Chord | null {
	if (typeof value !== "string") return null;
	const found = /^ctrl\+(shift\+)?([a-z0-9])$/i.exec(value.trim());
	if (!found) return null;
	return `Ctrl+${found[1] ? "Shift+" : ""}${found[2]!.toUpperCase()}`;
}

/** Whether the modifiers are a chord's: Ctrl or Cmd with Shift; without Shift, only this platform's own; never Alt. */
function chordModifiers(event: ChordKeys, mac: boolean): boolean {
	if (event.type !== "keydown" || event.altKey) return false;
	if (event.shiftKey) return event.ctrlKey || event.metaKey;
	return mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
}

/** The chord a key press is, or null for any other press: a letter by its character, a digit by its key. */
export function chordOf(event: ChordKeys, mac: boolean): Chord | null {
	if (!chordModifiers(event, mac)) return null;
	const digit = /^Digit([0-9])$/.exec(event.code ?? "");
	const key = /^[a-z]$/i.test(event.key) ? event.key.toUpperCase() : digit ? digit[1]! : null;
	return key === null ? null : `Ctrl+${event.shiftKey ? "Shift+" : ""}${key}`;
}

/** Whether a key press is this chord. */
export function matchesChord(event: ChordKeys, chord: Chord, mac: boolean): boolean {
	return chordOf(event, mac) === chord;
}

/** The chord a shortcut has now: the one set, or its default. */
export function shortcutChord(settings: ShortcutSettings, id: ShortcutId): Chord {
	return readChord(settings[id]) ?? DEFAULT_SHORTCUTS[id];
}

/** How a refusal names things: Cmd on macOS, and whether the chop shortcuts are in use and so listed in Settings. */
export interface ShortcutContext {
	mac?: boolean;
	/** False while "Use chops" is off, so a clash with a chop shortcut says how to reach it. True when left out. */
	useChops?: boolean;
}

/**
 * Why a shortcut cannot take this chord, or null when it can: a terminal,
 * the text editor, text fields, or zoom keep it, or another shortcut has
 * it now. A chop shortcut keeps its key with chops off, so turning them on
 * never leaves two shortcuts on one key.
 */
export function shortcutProblem(id: ShortcutId, chord: Chord, settings: ShortcutSettings, context: ShortcutContext = {}): string | null {
	const mac = context.mac ?? false;
	const named = describeChord(chord, mac);
	const kept = reservedReason(chord, mac);
	if (kept !== null) return `${kept}, so it cannot be the key that ${SHORTCUT_WORDS[id]}.`;
	const other = SHORTCUT_IDS.find(candidate => candidate !== id && shortcutChord(settings, candidate) === chord);
	if (other === undefined) return null;
	if (context.useChops === false && CHOP_SHORTCUT_IDS.includes(other)) {
		return `${named} ${SHORTCUT_WORDS[other]} while Use chops is on. To use it here, turn on Use chops in Settings, Chops, and change that one first.`;
	}
	return `${named} already ${SHORTCUT_WORDS[other]}. Change that one first.`;
}

/**
 * What a pressed key that cannot be a shortcut says, so the person knows
 * what to press. A kept key that is not a letter or digit, such as Ctrl+/,
 * says what it does. Null for a key that is a chord, which
 * `shortcutProblem` then checks.
 */
export function pressedKeyProblem(event: ChordKeys, mac: boolean): string | null {
	if (chordOf(event, mac) !== null) return null;
	const modifier = mac ? "Cmd" : "Ctrl";
	if (chordModifiers(event, mac)) {
		const kept = reservedReason(`Ctrl+${event.shiftKey ? "Shift+" : ""}${event.key}`, mac);
		if (kept !== null) return `${kept}, so it cannot be a shortcut.`;
	}
	return `Press ${modifier} and a letter or digit, with or without Shift, such as ${modifier}+T or ${modifier}+Shift+T.`;
}

/** A shortcut's key as set, as this platform names it, such as "Ctrl+Shift+P". */
export function shortcutKeys(settings: ShortcutSettings, id: ShortcutId, mac: boolean): string {
	return describeChord(shortcutChord(settings, id), mac);
}

/** Whether a key press is a shortcut's chord as set. */
export function isShortcut(event: ChordKeys, settings: ShortcutSettings, id: ShortcutId, mac: boolean): boolean {
	return matchesChord(event, shortcutChord(settings, id), mac);
}

/** The shortcut whose chord as set a key press is, or null when it is none's. */
export function shortcutOf(event: ChordKeys, settings: ShortcutSettings, mac: boolean): ShortcutId | null {
	const chord = chordOf(event, mac);
	if (chord === null) return null;
	return SHORTCUT_IDS.find(id => shortcutChord(settings, id) === chord) ?? null;
}

/** The settings with one shortcut set to a chord; its default is saved as nothing. */
export function withShortcut(settings: ShortcutSettings, id: ShortcutId, chord: Chord): ShortcutSettings {
	const next: ShortcutSettings = { ...settings };
	if (chord === DEFAULT_SHORTCUTS[id]) delete next[id];
	else next[id] = chord;
	return next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether no two shortcuts have the same chord and none takes a kept one. */
function usable(settings: ShortcutSettings): boolean {
	return SHORTCUT_IDS.every(id => shortcutProblem(id, shortcutChord(settings, id), settings) === null);
}

/**
 * The shortcuts from outside, such as a save from Settings, or undefined
 * when one cannot be read, takes a kept key, or has another's. Ids the
 * app does not know are left out; a default is kept as nothing.
 */
export function readShortcuts(value: unknown): ShortcutSettings | undefined {
	if (!isRecord(value)) return undefined;
	let read: ShortcutSettings = {};
	for (const id of SHORTCUT_IDS) {
		if (value[id] === undefined) continue;
		const chord = readChord(value[id]);
		if (chord === null) return undefined;
		read = withShortcut(read, id, chord);
	}
	return usable(read) ? read : undefined;
}

/** What to keep of saved shortcuts `readShortcuts` refused: each that can be read and clashes with nothing kept before it. */
export function salvageShortcuts(value: unknown): ShortcutSettings | undefined {
	if (!isRecord(value)) return undefined;
	let kept: ShortcutSettings = {};
	for (const id of SHORTCUT_IDS) {
		const chord = readChord(value[id]);
		if (chord === null) continue;
		const next = withShortcut(kept, id, chord);
		if (usable(next)) kept = next;
	}
	return kept;
}

export function sameShortcuts(one: ShortcutSettings, other: ShortcutSettings): boolean {
	return SHORTCUT_IDS.every(id => shortcutChord(one, id) === shortcutChord(other, id));
}

export function writeShortcuts(settings: ShortcutSettings): Record<string, string> {
	const written: Record<string, string> = {};
	for (const id of SHORTCUT_IDS) if (settings[id] !== undefined) written[id] = settings[id]!;
	return written;
}
