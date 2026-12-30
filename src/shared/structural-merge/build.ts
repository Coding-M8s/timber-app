/**
 * Turns ranges of a text into an outline: a grammar says which ranges are lists
 * and what their entries are, and this cuts the text so that not one byte of it
 * is lost. Pure.
 */

import { cutFrom, type Entry, type List, type ListOrder, type Part, type Unit } from "./outline";

/** A list found in a text: the range between its brackets, and its entries in order. */
export interface ListSpec {
	from: number;
	to: number;
	name: string;
	what: string;
	order: ListOrder;
	separator: string;
	leading: boolean;
	items: Item[];
}

export interface Item {
	from: number;
	to: number;
	/** Where its separator starts (leading) or ends (trailing), when it has one. */
	separatorAt?: number;
	key: string | null;
	kind: string;
	/** What to call it; its key, or the start of its text, when not given. */
	label?: string;
	independent?: boolean;
	/** The lists inside it, outermost only, in order. */
	lists: (label: string) => ListSpec[];
}

export interface Source {
	text: string;
	/** Where each line starts. */
	starts: number[];
}

export function sourceOf(text: string): Source {
	const starts = [0];
	for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
	return { text, starts };
}

function lineOf(source: Source, at: number): number {
	let low = 0;
	let high = source.starts.length;
	while (high - low > 1) {
		const middle = (low + high) >> 1;
		if (source.starts[middle]! <= at) low = middle;
		else high = middle;
	}
	return low + 1;
}

export function unitOf(source: Source, from: number, to: number, lists: readonly ListSpec[]): Unit {
	const parts: Part[] = [];
	let at = from;
	for (const found of lists) {
		const spec = { ...found, from: afterHeader(source, found) };
		parts.push(source.text.slice(at, spec.from), listOf(source, spec));
		at = spec.to;
	}
	parts.push(source.text.slice(at, to));
	const unit = { parts: parts.filter(part => part !== "") };
	cutFrom(unit, source.text.slice(from, to));
	return unit;
}

/** A comment with a blank line under it, at the start of a list, heads the list and not its first entry. */
function afterHeader(source: Source, spec: ListSpec): number {
	const first = spec.items[0];
	if (!first) return spec.from;
	const lead = source.text.slice(spec.from, spec.leading ? first.separatorAt ?? first.from : first.from);
	const header = /^[\s\S]*\S[^\n]*\n(?:[ \t\r]*\n)+/.exec(lead);
	// Back to the end of the comment, so the blank line stays the first entry's space.
	return header ? spec.from + header[0].trimEnd().length : spec.from;
}

/** A comment behind something on its line, with nothing but the line's end or a closing bracket after it. */
const AFTER = /[ \t]*(?:\/\/[^\n]*|(?:\/\*(?:(?!\*\/)[^\n])*\*\/[ \t]*)*\/\*(?:(?!\*\/)[^\n])*\*\/)(?=[ \t]*(?:\r?\n|$))/y;

function listOf(source: Source, spec: ListSpec): List {
	const entries: Entry[] = [];
	let at = spec.from;
	spec.items.forEach((item, index) => {
		const entry = entryOf(source, spec, item, spec.items[index + 1], at);
		entries.push(entry.entry);
		at = entry.end;
	});
	const list = { name: spec.name, what: spec.what, order: spec.order, separator: spec.separator, leading: spec.leading, entries, tail: source.text.slice(at, spec.to) };
	cutFrom(list, source.text.slice(spec.from, spec.to));
	return list;
}

/** Where an entry starts and ends in its list, its separator apart from a leading one. */
function boundsOf(spec: ListSpec, item: Item): { start: number; end: number } {
	if (spec.leading) return { start: item.separatorAt ?? item.from, end: item.to };
	return { start: item.from, end: item.separatorAt ?? item.to };
}

/** The comment behind an entry, given what stands between it and the next or the list's end. */
function behindOf(text: string, hasNext: boolean): string {
	AFTER.lastIndex = 0;
	const found = AFTER.exec(text)?.[0] ?? "";
	// A comment right before the next entry, on its line, is that entry's.
	return hasNext && found.length === text.length ? "" : found;
}

/** The entry an item makes, with all from `at` up to where it ends. */
function entryOf(source: Source, spec: ListSpec, item: Item, next: Item | undefined, at: number): { entry: Entry; end: number } {
	const { start, end } = boundsOf(spec, item);
	const lead = source.text.slice(at, start);
	const space = /^\s*/.exec(lead)![0];
	const after = behindOf(source.text.slice(end, next ? boundsOf(spec, next).start : spec.to), next !== undefined);
	const label = item.label ?? item.key ?? shortened(source.text.slice(item.from, item.to));
	const entry: Entry = {
		key: item.key,
		kind: item.kind,
		label,
		line: lineOf(source, item.from),
		space,
		comment: lead.slice(space.length),
		separator: spec.leading ? source.text.slice(start, item.from) : source.text.slice(item.to, end),
		unit: unitOf(source, item.from, item.to, item.lists(label)),
		after,
		independent: item.independent ?? false,
	};
	return { entry, end: end + after.length };
}

export function shortened(text: string): string {
	const trimmed = text.trim();
	// Only the first line is cut out: an entry may be most of a large file.
	const end = trimmed.indexOf("\n");
	const line = (end < 0 ? trimmed : trimmed.slice(0, end)).trim();
	const words = line.replace(/\s*\{$/, "");
	return words.length > 40 ? `${words.slice(0, 37)}...` : words;
}
