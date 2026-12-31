import type { KeyPlace, KeyPlaces } from "../shared/key-places";

/** The words of Settings, About, "Saved keys" (issue 1154). */

export const KEY_PLACES_TITLE = "Saved keys";

export const KEY_PLACES_DESCRIPTION = "The app keeps these in your system keyring, or in files beside its settings when it cannot use one. A program running as you can still ask the keyring for them.";

export const KEY_PLACES_CHECKING = "Reading where the keys are.";

export const KEY_PLACES_FAILED = "Where the keys are could not be read.";

export const UNLOCK_KEYS_LABEL = "Unlock keys";

export const UNLOCKING_KEYS = "Asking the keyring";

/** Said under Unlock keys when an ask changed nothing. */
export const KEYS_STILL_LOCKED = "The keyring still did not give the keys. Unlock it in your system's own password app, then try again.";

/** One of the app's files of keys. */
export type KeyPart = Exclude<keyof KeyPlaces, "folder">;

/** Whether the keyring holds keys of this part, or of any, that it does not give. */
export function keysLocked(places: KeyPlaces, part?: KeyPart): boolean {
	return part === undefined ? ROWS.some(row => places[row.key] === "unreadable") : places[part] === "unreadable";
}

const ROWS = [
	{ key: "phone", label: "Phone", file: "phone.json" },
	{ key: "agents", label: "Agent keys", file: "agent-keys.json" },
	{ key: "slack", label: "Slack", file: "slack-tokens.json" },
	{ key: "computers", label: "My computers", file: "computers.json" },
] as const;

function describeKeyPlace(place: KeyPlace, file: string, folder: string): string {
	if (place === "keyring") return "In the system keyring.";
	if (place === "file") return `In ${file} in ${folder}, readable only by you on Linux and macOS. There is no usable system keyring, it is locked, or it did not take every key.`;
	if (place === "unreadable") return "In the system keyring, which did not give them.";
	if (place === "invalid") return `${file} in ${folder} cannot be read, so no key in it is used.`;
	return "None saved.";
}

export function keyPlaceRows(places: KeyPlaces): { label: string; value: string }[] {
	return ROWS.map(row => ({ label: row.label, value: describeKeyPlace(places[row.key], row.file, places.folder) }));
}
