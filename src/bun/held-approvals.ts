import { randomUUID } from "node:crypto";

/**
 * Previews waiting for the person's answer, each under a name the interface
 * gets in place of the approval itself. A preview is used up by one `take`.
 * At most `limit` are kept: the oldest go first, and expired ones go as new
 * ones come.
 */
export interface HeldApprovals<Held extends { expiresAt: number }> {
	/** Keep one preview, and answer the name that takes it. */
	hold(preview: Held): string;
	/** The preview of this name, which is then gone. Undefined when it is not held. */
	take(id: string): Held | undefined;
	/** The preview of this name, which stays. */
	peek(id: string): Held | undefined;
}

export function createHeldApprovals<Held extends { expiresAt: number }>(limit: number, now: () => number): HeldApprovals<Held> {
	const held = new Map<string, Held>();
	return {
		hold(preview) {
			for (const [id, entry] of held) if (entry.expiresAt <= now()) held.delete(id);
			// A Map keeps the order of insertion, so the first key is the oldest preview.
			while (held.size >= limit) held.delete(held.keys().next().value!);
			const id = randomUUID();
			held.set(id, preview);
			return id;
		},
		take(id) {
			const preview = held.get(id);
			held.delete(id);
			return preview;
		},
		peek: id => held.get(id),
	};
}
