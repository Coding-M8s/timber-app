/**
 * A file as the merge by structure sees it: text, with the lists in it whose
 * entries can be told apart, such as imports, members, or Markdown sections.
 * An outline holds every byte of its file, so `printUnit` gives the file back
 * exactly. Pure.
 */

/** Text with lists in it: a whole file, or one entry of a list. */
export interface Unit {
	parts: Part[];
}

/** A run of text, or a list. The brackets around a list are in the text beside it. */
export type Part = string | List;

/**
 * What the order of a list's entries means. "free": nothing, so what both
 * sides add to one place is kept, ours first. "statements": it may matter,
 * except among declarations and named tests. "kept": it always matters.
 */
export type ListOrder = "free" | "statements" | "kept";

export interface List {
	/** What a person would call it, as in "the imports of X": for reasons and rules. */
	name: string;
	/** The plain sort of list it is, with nothing of its owner: "statements", "items". The same on each side, so lists are paired by it. */
	what: string;
	order: ListOrder;
	/** What stands between two entries, such as "," or "|"; "" for entries that end by themselves. */
	separator: string;
	/** Whether the separator is written before its entry, as in a union type, and not after it. */
	leading: boolean;
	entries: Entry[];
	/** What follows the last entry, up to the closing bracket: space, and comments that belong to no entry. */
	tail: string;
}

/** One entry of a list. Printed in the order of the fields here, save that a trailing separator follows the unit. */
export interface Entry {
	/** The name that makes it the same entry on each side, or null when only its content tells. */
	key: string | null;
	/** The kind of thing it is; entries of two kinds are never the same one. */
	kind: string;
	/** What to call it in a reason or a rule: its name, or the start of its text. */
	label: string;
	/** The line of the file it starts on, counted from 1. */
	line: number;
	/** The space before it. Only its look, except where the list's order is "kept". */
	space: string;
	/** The comments on their own lines above it, with the space after them. */
	comment: string;
	/** The separator as written, with the space around it that belongs to it, or "". */
	separator: string;
	unit: Unit;
	/** A comment behind it on its last line, with the space before that. */
	after: string;
	/** In a list of statements: whether it only declares or is a named test, so its order among others like it does not matter. */
	independent: boolean;
}

/** The text of what was cut from a file, so it is not put together again. An outline is never changed, only copied. */
const cut = new WeakMap<Unit | List, string>();

export function cutFrom(found: Unit | List, text: string): void {
	cut.set(found, text);
}

export function printUnit(unit: Unit): string {
	return cut.get(unit) ?? unit.parts.map(part => typeof part === "string" ? part : printList(part)).join("");
}

export function printList(list: List): string {
	return cut.get(list) ?? list.entries.map(entry => printEntry(entry, list.leading)).join("") + list.tail;
}

export function printEntry(entry: Entry, leading: boolean): string {
	const body = printUnit(entry.unit);
	return entry.space + entry.comment + (leading ? entry.separator + body : body + entry.separator) + entry.after;
}
