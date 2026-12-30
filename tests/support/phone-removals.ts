import type { PhoneRemovalsView } from "../../src/phone/use-removals";

/** Nothing removed and nothing ended (issue 1346), for a screen drawn on its own. */
export const noRemovals: PhoneRemovalsView = { rows: [], ended: [], problem: null, start: () => {}, dismiss: () => {}, dismissProblem: () => {}, notes: [], note: () => {}, dismissNote: () => {} };
