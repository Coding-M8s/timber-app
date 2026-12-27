import nacl from "tweetnacl";
import type { UsageResetOutcome } from "../shared/agent-usage";
import { isRecord } from "../shared/agent-usage";
import type { TextSizeStore } from "./platform";

/*
 * What this phone asks of the desktop's plan limits (issue 1357): Refresh, and the limit resets, by account name. It outlives the Plan limits sheet, so closing it
 * loses nothing. Each press has an id, kept until it gets an answer that is not a failure, also over a reload of the
 * page: pressing again after no answer sends the same id, so it never uses a second reset. No React, so it is tested
 * without a page.
 */

/** Where an account's reset stands: running, or what the last came to, and when the numbers it was pressed on were read. */
export interface PhoneReset {
	using: boolean;
	outcome: UsageResetOutcome | null;
	readAt: number;
}

export type PhoneResetStates = Readonly<Record<string, PhoneReset>>;

/** A Refresh under way: of one account, or with a null name of every one. */
export type PhoneReading = { name: string | null } | null;

export interface PhoneUsageResets {
	subscribe(listener: () => void): () => void;
	snapshot(): PhoneResetStates;
	/** Use one of the account's resets, once the person confirmed it. Nothing while one of the account is running. */
	use(name: string, readAt: number): Promise<void>;
	reading(): PhoneReading;
	/** Have the desktop read the limits anew. Nothing while one runs, or while a reset does, whose numbers it would be mistaken for. */
	refresh(name?: string): Promise<void>;
	/** Another desktop, or none: what was shown and every kept id go. */
	forget(): void;
	/** The demo was left: what it showed and its ids go. */
	leaveDemo(): void;
}

export interface UsageResetsOptions {
	/** Ask the desktop, or the demo's pretend one. A rejection reads as "failed". */
	send(request: { name: string; attempt: string }): Promise<UsageResetOutcome>;
	/** Ask the desktop, or the demo, to read anew. A rejection leaves the numbers as they were. */
	read(request: { name?: string }): Promise<void>;
	/** Where the desktop's ids are kept on this phone. The demo's never are. */
	kept: TextSizeStore;
	demo(): boolean;
	newAttempt?: () => string;
}

/** A random UUID, without `crypto.randomUUID`, which a page on plain http does not have. */
function randomId(): string {
	const bytes = nacl.randomBytes(16);
	bytes[6] = (bytes[6]! & 0x0f) | 0x40;
	bytes[8] = (bytes[8]! & 0x3f) | 0x80;
	const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function readIds(text: string | null): Map<string, string> {
	try {
		const value: unknown = JSON.parse(text ?? "{}");
		return new Map(isRecord(value) ? Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string") : []);
	} catch {
		return new Map();
	}
}

export function createUsageResets({ send, read, kept, demo, newAttempt = randomId }: UsageResetsOptions): PhoneUsageResets {
	const saved = readIds(kept.get());
	const demos = new Map<string, string>();
	let states: PhoneResetStates = {};
	let reading: PhoneReading = null;
	/** Bumped when what is shown goes, so an answer that comes after is not shown. */
	let generation = 0;
	const listeners = new Set<() => void>();
	const show = (next: PhoneResetStates) => {
		states = next;
		for (const listener of listeners) listener();
	};
	const keep = () => kept.set(JSON.stringify(Object.fromEntries(saved)));
	const clear = () => {
		generation += 1;
		demos.clear();
		reading = null;
		show({});
	};
	return {
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		snapshot: () => states,
		async use(name, readAt) {
			if (states[name]?.using === true) return;
			const ids = demo() ? demos : saved;
			const attempt = ids.get(name) ?? newAttempt();
			ids.set(name, attempt);
			// Kept before it is sent: the page may be gone before an answer comes.
			if (ids === saved) keep();
			const mine = generation;
			show({ ...states, [name]: { using: true, outcome: null, readAt } });
			const outcome = await send({ name, attempt }).catch((): UsageResetOutcome => "failed");
			if (mine !== generation) return;
			if (outcome !== "failed") {
				ids.delete(name);
				if (ids === saved) keep();
			}
			show({ ...states, [name]: { using: false, outcome, readAt } });
		},
		reading: () => reading,
		async refresh(name) {
			if (reading !== null || Object.values(states).some(state => state.using)) return;
			const mine = generation;
			reading = { name: name ?? null };
			show(states);
			await read(name === undefined ? {} : { name }).catch(() => undefined);
			if (mine !== generation) return;
			reading = null;
			show(states);
		},
		forget() {
			saved.clear();
			keep();
			clear();
		},
		leaveDemo: clear,
	};
}

/** Whether a reset used the account's numbers up while the sheet still shows the ones from before it: the button waits for the new ones. */
export const awaitsNewNumbers = (state: PhoneReset | undefined, readAt: number): boolean =>
	state !== undefined && (state.outcome === "reset" || state.outcome === "already-redeemed") && state.readAt === readAt;
