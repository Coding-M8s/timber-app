/**
 * The app's shortcuts, each of which a person can change in Settings,
 * Shortcuts. Everything here is pure: the platform comes in as `mac`.
 *
 * This is the one place that describes a chord, matches a key press to
 * it, and checks it, so a new shortcut is one entry in the tables below
 * and a listener that asks `isShortcut`.
 *
 * A chord is Ctrl and a letter or a digit, with or without Shift, or Ctrl
 * and a comma: Cmd for Ctrl on macOS. It is saved as its text off macOS,
 * such as "Ctrl+T", "Ctrl+Shift+K", or "Ctrl+,", the same on every
 * computer. Letters and the comma are read by the character, so other
 * Latin layouts work; digits by the physical key (`event.code`), because
 * with Shift, or on a keyboard such as AZERTY, a digit key types its
 * symbol. The comma goes without Shift, since with Shift no layout types
 * one. Alt chords are left out: AltGr reaches the page as Ctrl+Alt on
 * Windows, and Option types characters on macOS.
 *
 * A shortcut can have no key by default (`DEFAULT_SHORTCUTS` null): it
 * takes none until one is set, and Reset gives it none again.
 *
 * A chord with Shift takes Ctrl or Cmd on any platform, as it always did,
 * since a terminal program cannot tell Ctrl+Shift and a letter from Ctrl
 * and the letter. A chord without Shift takes only the platform's own
 * modifier, so a Cmd+T set on macOS leaves Ctrl+T to the program in a
 * terminal.
 *
 * A shortcut works anywhere in the window, a focused terminal included,
 * but `terminal-find`, which works only in a focused terminal:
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
export const SHORTCUT_IDS = [
	"palette", "quick-open", "search-files", "next-waiting", "next-working", "session-chips", "files-panel", "changes-panel", "bots-panel", "workflows-panel", "containers-panel", "chops-panel", "run-chop", "terminal-find",
	"new-worktree", "new-terminal", "new-agent-session", "hide-snoozed", "settings",
] as const;
export type ShortcutId = typeof SHORTCUT_IDS[number];

/** The shortcuts that are gone with "Use chops" off: Settings does not list them, and they take no key. */
export const CHOP_SHORTCUT_IDS: readonly ShortcutId[] = ["chops-panel", "run-chop"];

/** A chord as it is saved and shown off macOS: "Ctrl+", "Shift+" or not, and an upper case letter or a digit, such as "Ctrl+Shift+K" or "Ctrl+5", or "Ctrl+,". */
export type Chord = string;

/** The keys set in Settings, by id, as chords. Only the ones that differ from the default. */
export type ShortcutSettings = Partial<Record<ShortcutId, Chord>>;

/** The parts of a key press a chord is read from. `code` is the physical key, which digits are read by. */
export type ChordKeys = Pick<KeyboardEvent, "type" | "key" | "ctrlKey" | "shiftKey" | "metaKey" | "altKey"> & { code?: string | undefined };

/** The chord each shortcut has until another is set, or null for one with no key until one is set. */
export const DEFAULT_SHORTCUTS = {
	palette: "Ctrl+Shift+P",
	// Taken from shells on purpose, as Ctrl+N is below: there Ctrl+P recalls the previous command.
	"quick-open": "Ctrl+P",
	"search-files": "Ctrl+Shift+F",
	"next-waiting": "Ctrl+Shift+J",
	"next-working": "Ctrl+Shift+M",
	"session-chips": "Ctrl+Shift+S",
	"files-panel": "Ctrl+Shift+E",
	"changes-panel": "Ctrl+Shift+G",
	// A placeholder (issue 757): free in the app, and not yet checked against each desktop's own keys.
	"bots-panel": "Ctrl+Shift+B",
	// O for workflOws: W is kept for merging a pane's tabs.
	"workflows-panel": "Ctrl+Shift+O",
	// H for Docker's wHale: C copies in a terminal and D opens a pane. A first choice, as the bots' is.
	"containers-panel": "Ctrl+Shift+H",
	"chops-panel": "Ctrl+Shift+K",
	"run-chop": "Ctrl+Shift+T",
	// As in the diff and the text editor (`SHARED_CHORDS`). Only a focused terminal takes it, while find is turned on in Settings, Terminal.
	"terminal-find": "Ctrl+F",
	// Taken from shells and agents on purpose: Ctrl+N recalls the next command, and Ctrl+T swaps two characters.
	"new-worktree": "Ctrl+N",
	"new-terminal": "Ctrl+T",
	"new-agent-session": null,
	// No key until one is set (issue 848): hiding rows by surprise would look like losing them.
	"hide-snoozed": null,
	settings: "Ctrl+,",
} as const satisfies Readonly<Record<ShortcutId, Chord | null>>;

/** The shortcuts that have a key by default, so always have one. */
export type KeyedShortcutId = { [Id in ShortcutId]: typeof DEFAULT_SHORTCUTS[Id] extends null ? never : Id }[ShortcutId];

/** A shortcut's default key, or null when it has none until one is set. */
export function defaultChord(id: ShortcutId): Chord | null {
	return DEFAULT_SHORTCUTS[id];
}

/** Each shortcut's field label in Settings, Shortcuts. */
export const SHORTCUT_LABELS: Readonly<Record<ShortcutId, string>> = {
	palette: "Open the command palette",
	"quick-open": "Quick open a file in the selected worktree",
	"search-files": "Search the text of every file in the selected worktree",
	"next-waiting": "Show the next session that needs you",
	"next-working": "Show the next working agent",
	"session-chips": "Go to the session chips from a terminal",
	"files-panel": "Show or hide the files",
	"changes-panel": "Show or hide the changes",
	"bots-panel": "Show or hide the bots",
	"workflows-panel": "Show or hide the workflows",
	"containers-panel": "Show or hide the containers",
	"chops-panel": "Show or hide the chops panel",
	"run-chop": "Search and run a chop",
	"terminal-find": "Find text in the focused terminal",
	"new-worktree": "New worktree in the selected worktree's repository",
	"new-terminal": "New terminal session in the selected worktree",
	"new-agent-session": "New agent session in the selected worktree, with the default agent",
	"hide-snoozed": "Hide or show the snoozed worktrees in the sidebar",
	settings: "Open Settings",
};

/** What each shortcut does, as a clash names it. */
export const SHORTCUT_WORDS: Readonly<Record<ShortcutId, string>> = {
	palette: "opens the command palette",
	"quick-open": "opens quick open",
	"search-files": "opens search in files",
	"next-waiting": "shows the next session that needs you or is done",
	"next-working": "shows the next working agent",
	"session-chips": "goes to the session chips",
	"files-panel": "shows or hides the files",
	"changes-panel": "shows or hides the changes",
	"bots-panel": "shows or hides the bots",
	"workflows-panel": "shows or hides the workflows",
	"containers-panel": "shows or hides the containers",
	"chops-panel": "shows or hides the chops panel",
	"run-chop": "searches and runs a chop",
	"terminal-find": "finds text in a terminal",
	"new-worktree": "opens New worktree",
	"new-terminal": "opens a new terminal session",
	"new-agent-session": "starts a new agent session",
	"hide-snoozed": "hides or shows the snoozed worktrees",
	settings: "opens Settings",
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
	"Ctrl+D": { does: "ends the input of the program in a terminal", mac: "opens a terminal in a new pane to the right" },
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
	// The tab groups' keys (src/mainview/tiling/keys.ts) that a chord can be: the others have Alt, or are no letter or digit.
	"Ctrl+Shift+D": { does: "opens a terminal in a new pane to the right", mac: "opens a terminal in a new pane below" },
	"Ctrl+Shift+W": { does: "merges a pane's tabs into the pane beside it" },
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
	"Ctrl+H": { does: "replaces in the text editor, and hides the app on macOS", mac: "hides the app" },
	"Ctrl+M": { does: "minimizes the window on macOS", mac: "minimizes the window" },
	"Ctrl+Shift+3": { does: "takes a screenshot on macOS", mac: "takes a screenshot" },
	"Ctrl+Shift+4": { does: "takes a screenshot on macOS", mac: "takes a screenshot" },
	"Ctrl+Shift+5": { does: "takes a screenshot on macOS", mac: "takes a screenshot" },
};

/**
 * A kept key that one shortcut may have all the same: finding in a terminal
 * takes Ctrl+F only while a terminal has the keyboard, so the text editor
 * and the diff never lose theirs.
 */
const SHARED_CHORDS: Partial<Record<ShortcutId, Chord>> = { "terminal-find": "Ctrl+F" };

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

/** A saved chord in its own spelling, or null when it is not Ctrl, maybe Shift, and one letter or digit, or Ctrl and a comma. */
export function readChord(value: unknown): Chord | null {
	if (typeof value !== "string") return null;
	if (/^ctrl\+,$/i.test(value.trim())) return "Ctrl+,";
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

/** The chord a key press is, or null for any other press: a letter or the comma by its character, a digit by its key. */
export function chordOf(event: ChordKeys, mac: boolean): Chord | null {
	if (!chordModifiers(event, mac)) return null;
	// The keypad's decimal key types a comma on some layouts, and is no comma key, as a keypad digit is no digit key.
	if (event.key === "," && !event.shiftKey && !(event.code ?? "").startsWith("Numpad")) return "Ctrl+,";
	const digit = /^Digit([0-9])$/.exec(event.code ?? "");
	const key = /^[a-z]$/i.test(event.key) ? event.key.toUpperCase() : digit ? digit[1]! : null;
	return key === null ? null : `Ctrl+${event.shiftKey ? "Shift+" : ""}${key}`;
}

/** Whether a key press is this chord. No chord is never pressed. */
export function matchesChord(event: ChordKeys, chord: Chord | null, mac: boolean): boolean {
	return chord !== null && chordOf(event, mac) === chord;
}

/** The chord a shortcut has now: the one set, or its default, which only a shortcut with no default key lacks. */
export function shortcutChord(settings: ShortcutSettings, id: KeyedShortcutId): Chord;
export function shortcutChord(settings: ShortcutSettings, id: ShortcutId): Chord | null;
export function shortcutChord(settings: ShortcutSettings, id: ShortcutId): Chord | null {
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
	const kept = SHARED_CHORDS[id] === chord ? null : reservedReason(chord, mac);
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
	return `Press ${modifier} and a letter or digit, with or without Shift, or ${modifier} and a comma, such as ${modifier}+T, ${modifier}+Shift+T, or ${modifier}+,.`;
}

/** A shortcut's key as set, as this platform names it, such as "Ctrl+Shift+P". Undefined for one with no key. */
export function shortcutKeys(settings: ShortcutSettings, id: KeyedShortcutId, mac: boolean): string;
export function shortcutKeys(settings: ShortcutSettings, id: ShortcutId, mac: boolean): string | undefined;
export function shortcutKeys(settings: ShortcutSettings, id: ShortcutId, mac: boolean): string | undefined {
	const chord = shortcutChord(settings, id);
	return chord === null ? undefined : describeChord(chord, mac);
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

/** The settings with one shortcut back to its default, which is saved as nothing: no key for one without a default. */
export function resetShortcut(settings: ShortcutSettings, id: ShortcutId): ShortcutSettings {
	const next: ShortcutSettings = { ...settings };
	delete next[id];
	return next;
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

/** Whether no two shortcuts have the same chord and none takes a kept one. One with no key clashes with nothing. */
function usable(settings: ShortcutSettings): boolean {
	return SHORTCUT_IDS.every(id => {
		const chord = shortcutChord(settings, id);
		return chord === null || shortcutProblem(id, chord, settings) === null;
	});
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

/** A group of shortcuts in Settings, Shortcuts: its heading and its keys, in the order shown. */
export interface ShortcutGroup {
	title: string;
	ids: readonly ShortcutId[];
}

const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
	{ title: "General", ids: ["palette", "quick-open", "search-files", "settings", "next-waiting", "next-working", "session-chips"] },
	{ title: "Panels", ids: ["files-panel", "changes-panel", "bots-panel", "workflows-panel", "containers-panel"] },
	{ title: "Terminal", ids: ["terminal-find"] },
	{ title: "Sidebar", ids: ["hide-snoozed"] },
	{ title: "New", ids: ["new-worktree", "new-terminal", "new-agent-session"] },
	{ title: "Chops", ids: CHOP_SHORTCUT_IDS },
];

/** The groups Settings, Shortcuts shows, in order. While "Use chops" is off the Chops group lists no keys and says where they went. */
export function shortcutGroups(useChops: boolean): ShortcutGroup[] {
	return SHORTCUT_GROUPS.map(group => ({ title: group.title, ids: useChops ? group.ids : group.ids.filter(id => !CHOP_SHORTCUT_IDS.includes(id)) }));
}
