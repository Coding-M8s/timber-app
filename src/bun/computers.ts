import { dirname, join } from "node:path";
import { isRecord } from "../shared/agent-usage";
import type { KeptComputer } from "../shared/computers";
import { messageOf } from "../shared/error-message";
import { parseSavedDesktop } from "../shared/phone/saved-desktop";
import { type SecretFile, type SecretKeeper, type SecretSlot, createSecretKeeper } from "./secret-store";

/**
 * computers.json beside the settings file: my computers (issue 1648), each with
 * its name, its addresses, and the pairing with it. The pairing's secret key
 * and token are in the system keyring, or in the file, readable only by the
 * person, when there is no usable keyring (./secret-store.ts). They never leave
 * the main process and are never logged. Removing a computer deletes its
 * keyring entries. A file that cannot be read is left as it is, as replacing it
 * would lose every pairing. It imports nothing of Electrobun.
 */

export const COMPUTERS_FILE = "computers.json";

export function computersFilePath(settingsFile: string): string {
	return join(dirname(settingsFile), COMPUTERS_FILE);
}

export interface ComputerStore {
	/** The file's keys in the keyring: loaded at start, forgotten on uninstall. */
	readonly secrets: SecretFile;
	read(): { computers: KeptComputer[]; problem: string | null };
	/** Throws when the file cannot be written, or while its keys are not given. */
	write(computers: KeptComputer[]): void;
}

/** One computer of the file, or null when a field is missing or of the wrong kind. */
function keptComputer(value: unknown): KeptComputer | null {
	if (!isRecord(value)) return null;
	const { id, name, addresses } = value;
	const pairing = parseSavedDesktop(JSON.stringify(value.pairing ?? null));
	if (typeof id !== "string" || typeof name !== "string" || pairing === null) return null;
	if (!Array.isArray(addresses) || addresses.length === 0 || !addresses.every(each => typeof each === "string")) return null;
	return { id, name, addresses: addresses as string[], pairing };
}

function parseFile(text: string): KeptComputer[] | null {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isRecord(value) || value.v !== 1 || !Array.isArray(value.computers)) return null;
	const computers = (value.computers as unknown[]).map(keptComputer);
	return computers.every(each => each !== null) ? computers : null;
}

/** Where the file holds keys: each computer's token and this computer's secret key for it. */
function computerSlots(file: Record<string, unknown>): SecretSlot[] {
	const { computers } = file;
	if (!Array.isArray(computers)) return [];
	return computers.flatMap(each => isRecord(each) && typeof each.id === "string" && isRecord(each.pairing)
		? [{ id: `${each.id}.token`, holder: each.pairing, field: "deviceToken" }, { id: `${each.id}.key`, holder: each.pairing, field: "phoneSecretKey" }]
		: []);
}

export function createComputerStore(file: string, keeper: SecretKeeper = createSecretKeeper(null)): ComputerStore {
	const secrets = keeper.file(file, { slots: computerSlots, accepts: text => parseFile(text) !== null, again: "add the computers again" });
	const unreadable = `${COMPUTERS_FILE} is not one this version of Timber can read. Delete it in ${dirname(file)} and add the computers again.`;

	return {
		secrets,
		read() {
			try {
				const text = secrets.read();
				const computers = text === null ? [] : parseFile(text);
				return computers === null ? { computers: [], problem: unreadable } : { computers, problem: null };
			} catch (error) {
				return { computers: [], problem: secrets.blocked() ?? `${COMPUTERS_FILE} cannot be read: ${messageOf(error)}` };
			}
		},
		write(computers) {
			secrets.write(`${JSON.stringify({ v: 1, computers }, null, "\t")}\n`);
		},
	};
}
