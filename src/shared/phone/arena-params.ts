import { type PickArenaRequest, isArenaName, isAttemptLabel } from "../arenas";
import { asRecord, only, path } from "./action-params";

/**
 * Reads what a phone sent for the arena calls (issue 920): the comparison of
 * an arena's attempts, and the pick of one. Both names must be in Timber's
 * own form, so neither can read as an option, and a key that is not named
 * here is refused. The main process then checks the request again as it does
 * for the window. Pure; a bad shape throws an Error, which the bridge answers
 * as an error without calling the handler.
 */

function arenaOf(record: Record<string, unknown>): string {
	const { arena } = record;
	if (!isArenaName(arena)) throw new Error("The request needs arena as an arena's name.");
	return arena;
}

/** The comparison of one arena's attempts. Throws when it is not exactly that. */
export function readInspectArenaParams(params: unknown): { repository: string; arena: string } {
	const record = asRecord(params, "an arena's comparison");
	only(record, ["repository", "arena"], "an arena's comparison");
	return { repository: path(record, "repository"), arena: arenaOf(record) };
}

/**
 * Keeping one attempt of an arena. `takeName` is always said, so the desktop
 * runs the command the phone showed. Throws when it is not exactly that.
 */
export function readPickArenaParams(params: unknown): PickArenaRequest & { takeName: boolean } {
	const record = asRecord(params, "a pick");
	only(record, ["repository", "arena", "winner", "takeName"], "a pick");
	const { winner, takeName } = record;
	if (!isAttemptLabel(winner)) throw new Error("The request needs winner as an attempt's label.");
	if (typeof takeName !== "boolean") throw new Error("The request needs takeName as true or false.");
	return { repository: path(record, "repository"), arena: arenaOf(record), winner, takeName };
}
