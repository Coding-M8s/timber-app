import { rmSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { isRecord } from "../shared/agent-usage";
import { APP_IDENTIFIER } from "../shared/app-info";
import type { KeyPlace, KeyPlaces } from "../shared/key-places";
import { readPrivateFile, writePrivateFile } from "./private-file";
import { TEST_CONTROL_VARIABLE } from "./test-control";
import { atMost } from "./timber-release";

/**
 * The keys the app keeps (phone.json, agent-keys.json, slack-tokens.json,
 * computers.json) go into the system keyring (issue 1154): the macOS Keychain, the Secret Service
 * on Linux, the Windows Credential Manager. Each secret is one entry, named by
 * its file's full path, so a test or sandbox run with a settings folder of its
 * own never reads or replaces the person's.
 *
 * In the file, a secret the keyring holds reads `{"keyring": true}`, and
 * `"keyring"` at the top lists the entries the file may have there. A secret
 * the keyring does not hold stays in the 0600 file, as before:
 *
 * - A save writes the file first, then moves each new value: set, read back,
 *   and only then rewrite the file without it. A value in the file is always
 *   the newer one.
 * - Without a usable keyring, nothing moves and the file is as before.
 * - While a file has secrets in a keyring that does not give them, it is
 *   blocked: nothing reads or writes it until a later `load` gets them. A locked keyring answers "not found",
 *   not an error, so a missing entry is never taken to mean "no key".
 *
 * All files share one queue, so a locked keyring asks to be unlocked for one
 * thing at a time. A value it refuses stays in its file, and the next one tried
 * is another file's: when that is refused too, nothing more is moved until a
 * secret changes. It imports nothing of Electrobun.
 */

/** The part of `Bun.secrets` used. */
export type Keyring = Pick<typeof Bun.secrets, "get" | "set" | "delete">;

/**
 * The person's keyring, or none under the desktop test's control
 * (./test-control.ts): its sandbox has a home of its own, and the keyring is
 * the person's. Only the app's start asks (./index.ts), so no other test
 * reaches it.
 */
export function systemKeyring(environment: Record<string, string | undefined>): Keyring | null {
	return environment[TEST_CONTROL_VARIABLE] ? null : Bun.secrets;
}

/** One place in a file's JSON that can hold a secret: `holder[field]`. */
export interface SecretSlot {
	/** Names the keyring entry among the file's. */
	id: string;
	holder: Record<string, unknown>;
	field: string;
}

export interface SecretFileOptions {
	/** Where the secrets are in the file's JSON. Must take any object, even a malformed one. */
	slots: (file: Record<string, unknown>) => SecretSlot[];
	/** Whether the store reads this text. A file it does not read is never rewritten, and nothing of it is moved. */
	accepts: (text: string) => boolean;
	/** What to do about keys the keyring no longer has, as "save the keys again". */
	again: string;
	/** Write the file for this user only. Throws when it cannot be written. */
	write?: (path: string, text: string) => void;
}

export interface SecretFile {
	/**
	 * The file's text with its secrets in it, or null when there is no file.
	 * Throws when it cannot be read, or while it is blocked.
	 */
	read(): string | null;
	/** Save the file's whole new text, with its secrets in it. Throws when it cannot be written, or while it is blocked. */
	write(text: string): void;
	/** Why the file's keys cannot be read from the keyring now, or null. While set, nothing may be written. */
	blocked(): string | null;
	/** Fetch the keys the keyring holds, then move the others there. For a file still blocked it asks again. Never rejects. */
	load(): Promise<void>;
	/** Called when `load` ended for a file that was blocked, with its keys or with why not: read the file again. */
	onLoad(listener: () => void): void;
	/** Where the file's secrets are. */
	place(): KeyPlace;
	/** Resolves when the keyring work asked for so far, of every file, is done. */
	settled(): Promise<void>;
	/**
	 * Delete the file's keyring entries, in turn with the other files, and then
	 * the file, for uninstalling. Nothing is written afterwards. False when an
	 * entry may be left.
	 */
	forget(milliseconds?: number): Promise<boolean>;
}

export interface SecretKeeper {
	file(path: string, options: SecretFileOptions): SecretFile;
}

/** How long uninstalling waits for the keyring, which may be asking to be unlocked. */
const FORGET_LIMIT_MILLISECONDS = 10_000;

/** What stands in the file for a secret the keyring holds. */
const isMarker = (value: unknown) => isRecord(value) && value.keyring === true;

/** The file's JSON, or null when it is not an object. */
function parsed(text: string | null): Record<string, unknown> | null {
	if (text === null) return null;
	try {
		const value: unknown = JSON.parse(text);
		return isRecord(value) ? value : null;
	} catch {
		return null;
	}
}

const serialized = (value: unknown) => `${JSON.stringify(value, null, "\t")}\n`;

function writeOrThrow(path: string, text: string): void {
	if (!writePrivateFile(path, text)) throw new Error(`${basename(path)} cannot be written.`);
}

/** What a file holds, as read when it is opened. */
interface Opened {
	text: string | null;
	failure: unknown;
	/** The secrets written out in the file. */
	values: Map<string, string>;
	/** The secrets the file says the keyring holds. */
	kept: string[];
	/** Every entry the file may have in the keyring. */
	listed: Set<string>;
}

function secretsOf(data: Record<string, unknown> | null, slots: SecretFileOptions["slots"]) {
	const values = new Map<string, string>();
	const kept: string[] = [];
	for (const slot of data === null ? [] : slots(data)) {
		const value = slot.holder[slot.field];
		if (typeof value === "string") values.set(slot.id, value);
		else if (isMarker(value)) kept.push(slot.id);
	}
	return { values, kept };
}

function open(path: string, slots: SecretFileOptions["slots"]): Opened {
	let text: string | null = null;
	let failure: unknown = null;
	try {
		text = readPrivateFile(path);
	} catch (error) {
		failure = error;
	}
	const data = parsed(text);
	const { values, kept } = secretsOf(data, slots);
	const list = data !== null && Array.isArray(data.keyring) ? data.keyring.filter(id => typeof id === "string") : [];
	return { text, failure, values, kept, listed: new Set([...list, ...kept]) };
}

/** One file's part in moving the secrets. */
interface Mover {
	/** Whether it has a secret to move, or an entry to delete, that the keyring has not refused. */
	ready(): boolean;
	/** Move or delete the next one. False when the keyring refused it, which leaves it out until `retry`. Throws when there is no keyring to ask. */
	step(): Promise<boolean>;
	/** Try again what was refused. */
	retry(): void;
}

export function createSecretKeeper(keyring: Keyring | null): SecretKeeper {
	let queue: Promise<void> = Promise.resolve();
	const movers: Mover[] = [];
	/** The keyring refuses everything, so nothing more is moved until a secret changes. */
	let refused = false;
	/** The file whose secret was refused last, with nothing taken since: either that value does not fit, or the keyring takes none. */
	let suspect: Mover | null = null;

	/** A secret changed, so what was refused may be taken now. */
	function retry(): void {
		refused = false;
		suspect = null;
		for (const mover of movers) mover.retry();
	}

	/** Move what every file has to move. After a refusal another file's secret goes next, which tells one bad value from a locked keyring. */
	async function move(): Promise<void> {
		while (!refused) {
			const ready = movers.filter(mover => mover.ready());
			const mover = ready.find(each => each !== suspect) ?? ready[0];
			if (mover === undefined) return;
			try {
				if (await mover.step()) suspect = null;
				else if (suspect === null) suspect = mover;
				else refused = true;
			} catch {
				refused = true;
			}
		}
	}

	function inTurn(task: () => Promise<void>): Promise<void> {
		// A keyring call that fails is handled where it is made; whatever else goes wrong must not stop the queue.
		queue = queue.then(task).catch(() => {});
		return queue;
	}

	function file(path: string, options: SecretFileOptions): SecretFile {
		const { slots, accepts, write = writeOrThrow } = options;
		const full = resolve(path);
		const name = basename(full);
		const entry = (id: string) => ({ service: APP_IDENTIFIER, name: `${full}#${id}` });

		let opened = open(full, slots);
		let { text, values, listed } = opened;
		/** The file's text as this copy of the app read or wrote it last. */
		let last = opened.text;
		/** The file could not be rewritten, or another running copy changed it, so nothing of it is moved until this copy saves. */
		let paused = false;
		/** The secrets the keyring refused. */
		const skipped = new Set<string>();
		/** The secrets the keyring is known to hold as they are now: these are left out of the file. */
		let confirmed = new Map<string, string>();
		/** Counts each secret's changes, so an answer about an older value is not taken for the current one. */
		const changes = new Map<string, number>();
		let blocked: string | null = opened.kept.length === 0 ? null : `${name}'s keys are in the system keyring, which has not answered yet.`;
		let closed = false;
		const listeners: (() => void)[] = [];

		/** The file's text as it is written: without what the keyring holds. */
		function rendered(given: string, held: Map<string, string>): string {
			const data = parsed(given);
			if (keyring === null || data === null) return given;
			for (const slot of slots(data)) {
				if (held.has(slot.id) && held.get(slot.id) === slot.holder[slot.field]) slot.holder[slot.field] = { keyring: true };
			}
			if (listed.size > 0) data.keyring = [...listed];
			else delete data.keyring;
			return serialized(data);
		}

		/** Write the text as the file, for this copy to know it again. */
		function put(next: string): void {
			write(full, next);
			last = next;
			paused = false;
		}

		/** Whether the file is still as this copy read or wrote it. */
		function untouched(): boolean {
			try {
				return readPrivateFile(full) === last;
			} catch {
				return false;
			}
		}

		/**
		 * Write what changed about the keyring into the file, with the secrets in `held` left out. False when it was
		 * not written: a file another running copy changed holds that copy's save, which is the later one.
		 */
		function flush(held = confirmed): boolean {
			if (closed || text === null) return false;
			try {
				if (untouched()) {
					put(rendered(text, held));
					return true;
				}
			} catch {
				// The file keeps what it had, which loses nothing. The next save writes it.
			}
			paused = true;
			return false;
		}

		/** Whether the store reads the file as it is now. Without a file there is nothing to read. */
		const readable = () => text === null ? opened.failure === null : accepts(text);
		/** Write the file, listing the other copy's entries too. A write that fails lists no more than before. */
		function writeListing(next: string, held: Map<string, string>, others: Set<string>): void {
			const added = [...others].filter(id => !listed.has(id));
			for (const id of added) listed.add(id);
			try {
				put(rendered(next, held));
			} catch (error) {
				for (const id of added) listed.delete(id);
				throw error;
			}
		}

		const moved = (id: string) => confirmed.get(id) === values.get(id);
		const pending = () => [...values.keys()].some(id => !moved(id)) || [...listed].some(id => !values.has(id));

		/** Move one secret into the keyring. False when the keyring refuses it, or does not give back what it took. */
		async function keep(ring: Keyring, id: string, value: string): Promise<boolean> {
			const change = changes.get(id);
			const stale = () => closed || changes.get(id) !== change;
			// Asked first, so that without a keyring the file is not even rewritten.
			await ring.get(entry(id));
			if (stale()) return true;
			// Listed before it is set, so a crash in between still leaves the entry known.
			const added = !listed.has(id);
			listed.add(id);
			if (added && !flush()) {
				listed.delete(id);
				return true;
			}
			try {
				await ring.set({ ...entry(id), value, persist: "local" });
			} catch {
				if (added) {
					listed.delete(id);
					flush();
				}
				// A value that changed meanwhile is tried on its own.
				return stale();
			}
			const back = await ring.get(entry(id));
			if (stale()) return true;
			if (back !== value) return false;
			// Known to be moved only once the file is without it.
			const held = new Map(confirmed).set(id, value);
			if (flush(held)) confirmed = held;
			return true;
		}

		/** Delete the entry of a secret the file no longer has. False when the keyring refuses. */
		async function remove(ring: Keyring, id: string): Promise<boolean> {
			const change = changes.get(id);
			try {
				// A locked keyring answers a delete with "there is none", but refuses a write: so write first.
				await ring.set({ ...entry(id), value: "removed", persist: "local" });
				await ring.delete(entry(id));
			} catch {
				return changes.get(id) !== change;
			}
			if (changes.get(id) === change && !values.has(id)) {
				listed.delete(id);
				flush();
			}
			return true;
		}

		/** The next secret to move, or else the next entry to delete. */
		function next(): string | undefined {
			if (closed || paused || blocked !== null || !readable()) return undefined;
			return [...values.keys()].find(id => !moved(id) && !skipped.has(id)) ?? [...listed].find(id => !values.has(id) && !skipped.has(id));
		}

		movers.push({
			ready: () => next() !== undefined,
			async step() {
				const id = next();
				if (keyring === null || id === undefined) return true;
				// Another copy's save may count on the entry as it is.
				if (!untouched()) {
					paused = true;
					return true;
				}
				const value = values.get(id);
				const taken = value === undefined ? await remove(keyring, id) : await keep(keyring, id, value);
				if (!taken) skipped.add(id);
				return taken;
			},
			retry: () => skipped.clear(),
		});

		function schedule(): void {
			if (keyring !== null && pending()) void inTurn(move);
		}

		/** Every kept secret as the keyring gives it, or null when it does not give one of them. */
		async function fetched(ids: readonly string[]): Promise<Map<string, string> | null> {
			const found = new Map<string, string>();
			for (const id of ids) {
				const value = keyring === null || closed ? null : await keyring.get(entry(id)).catch(() => null);
				if (value === null) return null;
				found.set(id, value);
			}
			return found;
		}

		async function unblock(): Promise<void> {
			if (blocked === null) return;
			// Read again, since the person may have deleted the file, or another copy of the app saved it, while it was blocked.
			opened = open(full, slots);
			({ text, values, listed } = opened);
			last = text;
			const found = await fetched(opened.kept);
			const data = parsed(opened.text);
			// With nothing kept, the file is read as it is, or as none.
			if (opened.kept.length === 0) blocked = null;
			else if (found === null || data === null) blocked = `${name} keeps its keys in the system keyring, which did not give them. Unlock them in Settings, About, "Saved keys". If the keyring was reset, or these settings came from another computer or folder, delete ${name} in ${dirname(full)}, unlock there again, and ${options.again}.`;
			else fill(data, found);
			// A keyring that gives keys may take the ones it refused.
			if (blocked === null) retry();
			for (const listener of listeners) listener();
		}

		/** Put what the keyring gave into the file's secrets, which ends the block. */
		function fill(data: Record<string, unknown>, found: Map<string, string>): void {
			for (const slot of slots(data)) {
				if (found.has(slot.id)) slot.holder[slot.field] = found.get(slot.id);
			}
			delete data.keyring;
			text = serialized(data);
			values = secretsOf(data, slots).values;
			confirmed = found;
			blocked = null;
		}

		return {
			read() {
				if (blocked !== null) throw new Error(blocked);
				if (opened.failure !== null) throw opened.failure;
				return text;
			},
			write(next) {
				if (closed) return;
				if (blocked !== null) throw new Error(blocked);
				const now = secretsOf(parsed(next), slots).values;
				// Another running copy of the app may have removed a key since this one read the file: a mark stays only where the file still has one.
				const disk = open(full, slots);
				const marked = new Set(disk.kept);
				const held = new Map([...confirmed].filter(([id, value]) => marked.has(id) && now.get(id) === value));
				writeListing(next, held, disk.listed);
				// Only a write that worked changes what is known.
				for (const id of new Set([...values.keys(), ...now.keys()])) {
					if (values.get(id) === now.get(id)) continue;
					changes.set(id, (changes.get(id) ?? 0) + 1);
					retry();
				}
				text = next;
				values = now;
				confirmed = held;
				schedule();
			},
			blocked: () => blocked,
			async load() {
				await inTurn(unblock);
				schedule();
			},
			onLoad: listener => void listeners.push(listener),
			place() {
				if (blocked !== null) return "unreadable";
				if (!readable()) return "invalid";
				// Read from the disk too: a rewrite that failed, or another running copy, may have left a key there.
				if ([...values.keys()].some(id => !moved(id)) || open(full, slots).values.size > 0) return "file";
				return values.size > 0 ? "keyring" : "none";
			},
			settled: () => queue,
			async forget(milliseconds = FORGET_LIMIT_MILLISECONDS) {
				closed = true;
				// Read from the file too, so a blocked file's entries go as well.
				const ids = new Set([...listed, ...open(full, slots).listed]);
				let left = false;
				const deleting = inTurn(async () => {
					try {
						for (const id of ids) {
							if (keyring === null) throw new Error("There is no keyring.");
							await keyring.set({ ...entry(id), value: "removed", persist: "local" });
							await keyring.delete(entry(id));
						}
					} catch {
						// A keyring that refuses one refuses the rest, and may ask to be unlocked each time.
						left = true;
					}
				}).then(() => true);
				const done = await atMost(deleting, milliseconds);
				rmSync(full, { force: true });
				return done === true && !left;
			},
		};
	}

	return { file };
}

/** How long the answer to "where are the keys" waits for a move that is under way. */
const PLACES_WAIT_MILLISECONDS = 2_000;

/** Where the keys of each of the app's files are, for Settings. A move under way is waited for, shortly. */
export function createKeyPlaces(folder: string, files: Record<Exclude<keyof KeyPlaces, "folder">, SecretFile>): () => Promise<KeyPlaces> {
	return async () => {
		// One queue serves every file of a keeper.
		await atMost(files.phone.settled(), PLACES_WAIT_MILLISECONDS);
		return { folder, phone: files.phone.place(), agents: files.agents.place(), slack: files.slack.place(), computers: files.computers.place() };
	};
}

/**
 * Ask the keyring again for the keys of every file it did not give, for
 * "Unlock keys" in Settings: the ask brings up the system's own prompt. After
 * two files in a row it does not give, the rest are not asked for, so a
 * dismissed prompt does not come back for each. `unlocked` is called when any
 * file has its keys again. Asked twice at once, both get the one answer.
 */
export function createKeyUnlock(files: readonly SecretFile[], places: () => Promise<KeyPlaces>, unlocked: () => void): () => Promise<KeyPlaces> {
	let asking: Promise<KeyPlaces> | null = null;

	async function ask(): Promise<KeyPlaces> {
		let given = false;
		let misses = 0;
		for (const file of files.filter(each => each.blocked() !== null)) {
			if (misses === 2) break;
			await file.load();
			if (file.blocked() === null) {
				given = true;
				misses = 0;
			} else misses += 1;
		}
		if (given) unlocked();
		return places();
	}

	return () => asking ??= ask().finally(() => (asking = null));
}

/** Forget every file's keys, for uninstalling. All of them are tried; throws when an entry may be left in the keyring. */
export async function forgetSecretFiles(files: readonly SecretFile[]): Promise<void> {
	const forgotten = await Promise.all(files.map(each => each.forget()));
	if (forgotten.includes(false)) throw new Error(`Some keys could not be deleted from the system keyring. Look there for entries of ${APP_IDENTIFIER}.`);
}
