/** Where inside a unit two changes collide, to name it in a reason. It decides nothing. Pure. */

import { mergeLines } from "./lines";
import { matchEntries } from "./match";
import type { Place } from "./merge-context";
import { printUnit, type Entry, type List, type Unit } from "./outline";

const listsOf = (unit: Unit) => unit.parts.filter((part): part is List => typeof part !== "string");
const around = (unit: Unit) => unit.parts.map(part => typeof part === "string" ? part : "\0").join("");

interface Three { base: Entry; ours: Entry; theirs: Entry }

/** The entries of a list that both sides have and each changed, to two different things. */
function changedByBoth(base: List, ours: List, theirs: List): Three[] {
	const [mine, other] = [matchEntries(base.entries, ours.entries), matchEntries(base.entries, theirs.entries)];
	return base.entries.flatMap((entry, index) => {
		const [a, b] = [ours.entries[mine.indexOf(index)], theirs.entries[other.indexOf(index)]];
		if (!a || !b) return [];
		const [was, one, two] = [entry, a, b].map(found => printUnit(found.unit));
		return one !== was && two !== was && one !== two ? [{ base: entry, ours: a, theirs: b }] : [];
	});
}

/**
 * The innermost entry that alone holds the trouble, or `place` itself when the
 * text around the lists collides too, or when more than one entry does.
 */
export function troubleIn(base: Unit, ours: Unit, theirs: Unit, place: Place): Place {
	const [a, b, c] = [listsOf(base), listsOf(ours), listsOf(theirs)];
	const paired = a.length === b.length && a.length === c.length && a.every((list, index) => list.what === b[index]!.what && list.what === c[index]!.what);
	if (!paired || mergeLines(around(base), around(ours), around(theirs)) === null) return place;
	const found = a.flatMap((list, index) => changedByBoth(list, b[index]!, c[index]!))
		.filter(one => mergeLines(printUnit(one.base.unit), printUnit(one.ours.unit), printUnit(one.theirs.unit)) === null);
	if (found.length !== 1) return place;
	const [only] = found as [Three];
	return troubleIn(only.base.unit, only.ours.unit, only.theirs.unit, { label: only.base.label, line: only.base.line });
}
