/**
 * One side put a list inside something new, such as an element wrapped in
 * another, and the other side changed only the list: its change goes to the
 * list where it now stands. Pure.
 */

import type { Merge, MergeUnits } from "./merge-context";
import { mergeList } from "./merge-list";
import { likeness } from "./merge-pair";
import { printList, type List, type Unit } from "./outline";

const listsOf = (unit: Unit) => unit.parts.filter((part): part is List => typeof part !== "string");
const around = (unit: Unit) => unit.parts.map(part => typeof part === "string" ? part : "\0").join("");

interface Found {
	list: List;
	deep: boolean;
}

/** Every list of a unit, at any depth. */
function allLists(unit: Unit, deep = false): Found[] {
	return listsOf(unit).flatMap(list => [{ list, deep }, ...list.entries.flatMap(entry => allLists(entry.unit, true))]);
}

/** The one list most like `list`: half its words or more, and well ahead of any other. */
function now(list: List, found: readonly Found[]): Found | null {
	const scored = found.filter(one => one.list.what === list.what).map(one => ({ one, score: likeness(list, one.list) })).sort((a, b) => b.score - a.score);
	const [first, second] = scored;
	return first && first.score >= 0.5 && first.score > 1.5 * (second?.score ?? 0) ? first.one : null;
}

/** `unit` with each list that has a replacement, at any depth, replaced. */
function withReplaced(unit: Unit, replaced: ReadonlyMap<List, List>): Unit {
	return {
		parts: unit.parts.map(part => {
			if (typeof part === "string") return part;
			return replaced.get(part) ?? { ...part, entries: part.entries.map(entry => ({ ...entry, unit: withReplaced(entry.unit, replaced) })) };
		}),
	};
}

/** `wrapper`'s unit with `changer`'s lists put where they went, or null when that is not what happened. */
function moved(base: Unit, wrapper: Unit, changer: Unit, merge: Merge, units: MergeUnits, swapped: boolean): Unit | null {
	const [before, after] = [listsOf(base), listsOf(changer)];
	if (around(changer) !== around(base) || before.length !== after.length) return null;
	const found = allLists(wrapper);
	const changed = before.flatMap((list, index) => printList(list) === printList(after[index]!) ? [] : [{ list, change: after[index]!, at: now(list, found) }]);
	if (!changed.some(one => one.at?.deep) || changed.some(one => one.at === null)) return null;
	if (new Set(changed.map(one => one.at!.list)).size !== changed.length) return null;
	const replaced = new Map(changed.map(({ list, change, at }) => {
		const [mine, other] = swapped ? [change, at!.list] : [at!.list, change];
		return [at!.list, mergeList(list, mine, other, merge, units)];
	}));
	return withReplaced(wrapper, replaced);
}

export function mergeWrapped(base: Unit, ours: Unit, theirs: Unit, merge: Merge, units: MergeUnits): Unit | null {
	return moved(base, ours, theirs, merge, units, false) ?? moved(base, theirs, ours, merge, units, true);
}
