import type { Keyring } from "../../src/bun/secret-store";

/**
 * A keyring in memory, for tests of the app's keys (issue 1154): no test
 * reaches the person's. It can be locked as the Secret Service is (measured
 * with gnome-keyring: a get answers null and a delete false, not an error, and
 * a set throws), missing altogether, or held so a call answers late.
 */
export interface FakeKeyring extends Keyring {
	mode: "working" | "locked" | "missing";
	/** A set of an entry whose name holds this throws. */
	refuses: string | null;
	/** Every get answers with something else than was set. */
	garbles: boolean;
	/** The entries, by name. */
	entries: Map<string, string>;
	/** Every call made, as "set <name>". */
	calls: string[];
	/** Hold every later call of this kind until the answered function is called. */
	hold(operation: "get" | "set" | "delete"): () => void;
}

export function fakeKeyring(): FakeKeyring {
	const held = new Map<string, Promise<void>>();
	const entries = new Map<string, string>();
	const calls: string[] = [];

	async function asked(ring: FakeKeyring, operation: string, name: string): Promise<void> {
		calls.push(`${operation} ${name}`);
		await held.get(operation);
		if (ring.mode === "missing") throw new Error("There is no secret service.");
	}

	const ring: FakeKeyring = {
		mode: "working",
		refuses: null,
		garbles: false,
		entries,
		calls,
		hold(operation) {
			let release = () => {};
			held.set(operation, new Promise<void>(resolve => (release = resolve)));
			return () => {
				held.delete(operation);
				release();
			};
		},
		async get({ name }) {
			await asked(ring, "get", name);
			if (ring.mode === "locked") return null;
			const value = entries.get(name);
			return value === undefined ? null : ring.garbles ? `${value}?` : value;
		},
		async set({ name, value }) {
			await asked(ring, "set", name);
			if (ring.mode === "locked" || (ring.refuses !== null && name.includes(ring.refuses))) throw new Error("Cannot create an item in a locked collection");
			entries.set(name, value);
		},
		async delete({ name }) {
			await asked(ring, "delete", name);
			return ring.mode === "locked" ? false : entries.delete(name);
		},
	};
	return ring;
}
