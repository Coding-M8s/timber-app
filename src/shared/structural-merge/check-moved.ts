/**
 * A list one side moved into a new entry beside the one that had it. The check
 * finds that by itself and counts base's entries, and the other side's, where
 * they went, so that none of them may be lost on the way. Pure.
 */

import type { Four, Lists } from "./check-lists";
import { printUnit, type Entry, type List } from "./outline";

const words = (entry: Entry) => ((entry.comment + printUnit(entry.unit)).match(/[\p{L}\p{N}_$]+|\S/gu) ?? []).join(" ");

const entriesAt = (lists: Lists, path: string) => (lists.get(path) ?? []).flatMap((list: List) => list.entries);

function held(entries: readonly Entry[], there: readonly Entry[]): number {
	const found = new Set(there.map(words));
	return entries.filter(entry => found.has(words(entry))).length;
}

/** The path a list of base went to on a side, or null when it did not move. */
function wentTo(base: Lists, side: Lists, from: string): string | null {
	const slash = from.lastIndexOf("/");
	const owner = from.slice(0, slash);
	const what = from.slice(slash);
	const colon = owner.lastIndexOf(":");
	const around = owner.slice(0, colon);
	const entries = entriesAt(base, from);
	if (colon < 0 || entries.length < 2 || side.has(from) || !entriesAt(side, around).some(entry => entry.key === owner.slice(colon + 1))) return null;
	const share = (path: string) => held(entries, entriesAt(side, path)) / entries.length;
	const near = [...side.keys()].filter(path => path.startsWith(`${around}:`) && path.endsWith(what) && !base.has(path));
	const whole = near.filter(path => share(path) >= 2 / 3);
	const rival = near.some(path => !path.startsWith(whole[0] ?? "") && share(path) >= 1 / 3);
	return whole.length === 1 && !rival ? whole[0]! : null;
}

/** The lists with those at and under `from` filed under `to`, where base had them. */
export function refiled(lists: Lists, from: string, to: string): Lists {
	const found: Lists = new Map();
	for (const [path, list] of lists) {
		const at = path === from || path.startsWith(`${from}:`) ? `${to}${path.slice(from.length)}` : path;
		found.set(at, [...found.get(at) ?? [], ...list]);
	}
	return found;
}

/** The four with each moved list filed where it went. */
export function followed(four: Four<Lists>): Four<Lists> {
	let [base, ours, theirs, merged] = four;
	for (const from of four[0].keys()) {
		const [mine, other] = [wentTo(four[0], four[1], from), wentTo(four[0], four[2], from)];
		const to = mine ?? other;
		if (to === null || (mine !== null && other !== null) || !merged.has(to)) continue;
		base = refiled(base, from, to);
		if (mine === null) ours = refiled(ours, from, to);
		else theirs = refiled(theirs, from, to);
	}
	return [base, ours, theirs, merged];
}
