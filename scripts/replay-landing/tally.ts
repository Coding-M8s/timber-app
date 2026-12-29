// How many of what was looked at became no case, by reason (issue 1537).
import type { CaseKind, Cases } from "./types";

export type Tally = Map<string, number>;

export const count = (tally: Tally, reason: string, more = 1): void => {
	tally.set(reason, (tally.get(reason) ?? 0) + more);
};

/** The tally as it is stored, the most common reason first. */
export const leftOf = (kind: CaseKind, tally: Tally): Cases["left"] =>
	[...tally].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([reason, count]) => ({ kind, reason, count }));
