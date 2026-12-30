/**
 * A comment with a blank line under it heads what follows it, not one entry of
 * a list: it stays in its place when an entry is put in under it. So before a
 * merge it is made an entry of its own. Nothing of the text moves. Pure.
 */

import type { Entry, List } from "./outline";

const HEADING = /^([\s\S]*\S)([^\S\n]*\r?\n(?:[^\S\n]*\r?\n)+[^\S\n]*)([\s\S]*)$/;

function headed(entry: Entry): Entry[] {
	const [, heading, gap, rest] = HEADING.exec(entry.comment) ?? [];
	if (heading === undefined) return [entry];
	const alone: Entry = { key: null, kind: "Heading", label: heading.split("\n")[0]!.slice(0, 40), line: entry.line, space: entry.space, comment: "", separator: "", unit: { parts: [heading] }, after: "", independent: true };
	return [alone, { ...entry, space: gap!, comment: rest! }];
}

/** A list with separators takes none for a heading, so only lists whose entries end by themselves are touched. */
export function withHeadings(list: List): List {
	if (list.separator !== "" || list.leading) return list;
	return { ...list, entries: list.entries.flatMap(headed) };
}
