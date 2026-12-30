/** Why a merge by structure gives up, and the three-way rules for plain text. Pure. */

import { mergeLines } from "./lines";
import { mergeTokens } from "./merge-tokens";

export { mergeSpace } from "./space";

/** Thrown where two changes cannot be put together safely. Its message is for people. */
export class Refusal extends Error {}

export function refuse(reason: string): never {
	throw new Refusal(reason);
}

/** Text that both sides may have changed: the changed one, or Git's line rules. */
export function mergeText(base: string, ours: string, theirs: string, what: string): string {
	if (ours === theirs || theirs === base) return ours;
	if (ours === base) return theirs;
	return mergeLines(base, ours, theirs) ?? mergeTokens(base, ours, theirs, "prose") ?? refuse(`Both sides changed ${what} differently.`);
}
