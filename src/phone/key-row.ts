import { ALL_KEYS, FOOT_KEYS, type FootKey, ROW_KEY_LABELS, ROW_KEY_NAMES } from "./terminal-keys";

/**
 * The Terminal screen's key row as the person arranged it (issue 1158, see docs/phone.md): which keys it has, in which
 * order, and whether it can be rearranged at all, which is on until turned off (issue 1223). Kept on this phone only. Pure, so it is
 * tested without a page.
 */
export interface KeyRow {
	/** The Settings switch. While it is off the row is the default one, and the arranged one is only remembered. */
	on: boolean;
	keys: readonly FootKey[];
}

export const DEFAULT_KEY_ROW: KeyRow = { on: true, keys: FOOT_KEYS };

/** The keys under the terminal, and those a page that cannot dictate leaves out. A row with none that can be drawn counts as the default one, since a row with no key could not be held. */
export function usableKeys(keys: readonly FootKey[], dictates: boolean): { keys: readonly FootKey[]; shown: readonly FootKey[] } {
	const drawn = (all: readonly FootKey[]) => dictates ? all : all.filter(key => key !== "voice");
	const usable = drawn(keys).length === 0 ? FOOT_KEYS : keys;
	return { keys: usable, shown: drawn(usable) };
}

/** A saved row. Names this version does not know and doubles are dropped, and with none left the row is the default one. */
export function readKeyRow(text: string | null): KeyRow {
	const saved = parsed(text);
	const names = Array.isArray(saved.keys) ? saved.keys as unknown[] : [];
	const keys = [...new Set(names)].filter((name): name is FootKey => ALL_KEYS.includes(name as FootKey));
	return { on: saved.on !== false, keys: keys.length === 0 ? FOOT_KEYS : keys };
}

function parsed(text: string | null): { on?: unknown; keys?: unknown } {
	try {
		return Object(JSON.parse(text ?? "null")) as object;
	} catch {
		return {};
	}
}

/** The row as it is saved. The default one is saved as no keys, so that a later version's new keys come to it. */
export const writeKeyRow = ({ on, keys }: KeyRow): string => JSON.stringify(isDefault(keys) ? { on } : { on, keys });

export const isDefault = (keys: readonly FootKey[]): boolean => keys.join() === FOOT_KEYS.join();

/** The key taken out and put in before another one, or at the end for null. */
export function moveKey(keys: readonly FootKey[], key: FootKey, before: FootKey | null): readonly FootKey[] {
	if (key === before) return keys;
	const others = keys.filter(each => each !== key);
	const at = before === null ? others.length : others.indexOf(before);
	return [...others.slice(0, at), key, ...others.slice(at)];
}

/** The key one place to the left (-1) or the right (1), or the same keys where it is at that end. */
export function stepKey(keys: readonly FootKey[], key: FootKey, step: -1 | 1): readonly FootKey[] {
	const to = keys.indexOf(key) + step;
	if (to < 0 || to >= keys.length) return keys;
	return moveKey(keys, key, (step < 0 ? keys[to] : keys[to + 1]) ?? null);
}

/** Without the key. The last one of those `shown` stays: a row with no key could not be held. */
export function removeKey(keys: readonly FootKey[], key: FootKey, shown: readonly FootKey[] = keys): readonly FootKey[] {
	return shown.length <= 1 ? keys : keys.filter(each => each !== key);
}

/** With the key at the end, but before the keyboard button when that ends the row, so the button stays in place there. */
export function addKey(keys: readonly FootKey[], key: FootKey): readonly FootKey[] {
	return moveKey(keys, key, keys.at(-1) === "keyboard" ? "keyboard" : null);
}

/** The keys the row does not have, in the default order, then those the default row never has. */
export const addableKeys = (keys: readonly FootKey[]): FootKey[] => ALL_KEYS.filter(key => !keys.includes(key));

/** A key's box in the row as it is laid out, not as it is drawn while it jiggles or follows a finger. */
export interface KeyBox {
	key: FootKey;
	left: number;
	width: number;
}

/** Which key a dragged one goes before with the finger at `x`, or null for the end: the first of the others whose middle is right of the finger. */
export function keyBefore(boxes: readonly KeyBox[], dragged: FootKey, x: number): FootKey | null {
	return boxes.find(box => box.key !== dragged && box.left + box.width / 2 > x)?.key ?? null;
}

const OTHER_NAMES: Record<Exclude<FootKey, keyof typeof ROW_KEY_NAMES>, string> = { attach: "File", voice: "Voice", clear: "Clear", paste: "Paste", keyboard: "Keyboard button", settings: "Settings" };

/** What a key is called where it is moved, removed, or added. */
export const footKeyName = (key: FootKey): string => ({ ...ROW_KEY_NAMES, ...OTHER_NAMES })[key];

/** The sign on a key when its name does not say it already, such as ^C for Control C. */
export function footKeySign(key: FootKey): string | null {
	const label = ({ ...ROW_KEY_LABELS } as Partial<Record<FootKey, string>>)[key];
	return label === undefined || footKeyName(key).startsWith(label) ? null : label;
}
