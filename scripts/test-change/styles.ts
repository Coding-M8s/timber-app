// What changed between two versions of a style sheet, rule by rule, and which classes a selector needs
// (issue 1509; docs/test-change.md). Rules are keyed as the recorder keys them. Pure.
import { cssRules } from "../record/css";

export interface SheetChange {
	/** Rules that were there before: their declarations changed, they were removed, or they moved past another. */
	changed: string[];
	/** Rules that are new, among them those whose selector or condition changed. */
	added: string[];
	/** Rules that are there in both, in which only custom properties changed: the rule, and the properties. */
	variables: { key: string; names: string[] }[];
	/** Why every page with this sheet is reached, or null. */
	whole: string | null;
}

/** One place a rule stands. */
interface Occurrence {
	/** The layers around it, which decide what it wins over. */
	layers: string;
	body: string;
}

interface Sheet {
	/** Each rule's places, by key, in order. */
	rules: Map<string, Occurrence[]>;
	/** Every rule's key in the order they stand, the second of one key marked, and so on. */
	order: string[];
	/** What is not inside a style rule: at-rules that are not only conditions. */
	rest: string;
}

const uncommented = (text: string): string => text.replace(/("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*')|\/\*[\s\S]*?\*\//g, (_all, quoted: string | undefined) => quoted ?? " ");
const tidy = (text: string): string => text.replace(/\s+/g, " ").replace(/ ?([{};:,]) ?/g, "$1").trim();

/** A condition with nothing left in it, or a layer statement's block. */
const EMPTY_GROUP = /@(media|supports|container|layer|starting-style|scope)[^{};]*\{\s*\}/g;

function emptied(text: string): string {
	const next = text.replace(EMPTY_GROUP, "");
	return next === text ? text : emptied(next);
}

/** `text` without these spans, which may hold one another. */
function without(text: string, spans: { start: number; end: number }[], from = 0, to = text.length): string {
	let kept = "";
	let done = from;
	for (const { start, end } of [...spans].sort((a, b) => a.start - b.start)) {
		if (start < done || end > to) continue;
		kept += text.slice(done, start);
		done = end;
	}
	return kept + text.slice(done, to);
}

/** Where the block that opens at `open` closes. */
function closing(text: string, open: number): number {
	let depth = 0;
	for (let at = open; at < text.length; at += 1) {
		if (text[at] === "{") depth += 1;
		else if (text[at] === "}" && (depth -= 1) === 0) return at;
	}
	return text.length;
}

const layerBlocks = (text: string): { name: string; start: number; end: number }[] =>
	[...text.matchAll(/@layer\b([^{};]*)\{/g)].map(match => ({ name: match[1]!.trim(), start: match.index, end: closing(text, match.index + match[0].length - 1) }));

function readSheet(source: string): Sheet {
	const text = uncommented(source);
	const found = cssRules(text);
	const layered = layerBlocks(text);
	const rules = new Map<string, Occurrence[]>();
	const order: string[] = [];
	for (const rule of [...found].sort((a, b) => a.start - b.start)) {
		const open = text.indexOf("{", rule.start);
		const nested = found.filter(other => other !== rule && other.start > open && other.end < rule.end);
		const body = tidy(without(text, nested, open + 1, rule.end - 1));
		const layers = layered.filter(layer => layer.start < rule.start && rule.start < layer.end).map(layer => layer.name).join(".");
		const places = [...(rules.get(rule.key) ?? []), { layers, body }];
		rules.set(rule.key, places);
		order.push(`${places.length}\n${rule.key}`);
	}
	return { rules, order, rest: tidy(emptied(without(text, found))) };
}

const declarations = (bodies: string[]): string[] => bodies.flatMap(body => body.split(/;(?![^()]*\))/)).filter(Boolean);
const plain = (bodies: string[]): string => declarations(bodies).filter(line => !line.startsWith("--")).join(";");

/** The custom properties that differ, when nothing else does, or null. */
function variablesOnly(before: string[], after: string[]): string[] | null {
	if (plain(before) !== plain(after)) return null;
	const [first, second] = [new Set(declarations(before)), new Set(declarations(after))];
	const differ = [...first].filter(line => !second.has(line)).concat([...second].filter(line => !first.has(line)));
	const names = [...new Set(differ.map(line => line.slice(0, line.indexOf(":"))))].filter(name => name.startsWith("--"));
	return names.length > 0 ? names : null;
}

/** The keys that are no longer in the order they were in: those outside a longest run kept in order. */
function moved(before: string[], after: string[]): string[] {
	const place = new Map(after.map((key, at) => [key, at]));
	const common = before.filter(key => place.has(key));
	// The longest increasing run of places, by patience sorting.
	const tails: number[] = [];
	const ends: number[] = [];
	const back = common.map((key, at) => {
		const value = place.get(key)!;
		let low = 0;
		while (low < tails.length && tails[low]! < value) low += 1;
		tails[low] = value;
		ends[low] = at;
		return low > 0 ? ends[low - 1]! : -1;
	});
	const kept = new Set<string>();
	for (let at = ends.length > 0 ? ends[tails.length - 1]! : -1; at >= 0; at = back[at]!) kept.add(common[at]!);
	return common.filter(key => !kept.has(key));
}

/** How one rule that was there differs now. */
function compareRule(key: string, places: Occurrence[], now: Occurrence[] | undefined, change: SheetChange): void {
	if (now !== undefined && JSON.stringify(now) === JSON.stringify(places)) return;
	const layers = (found: Occurrence[]) => found.map(place => place.layers).join(",");
	const bodies = (found: Occurrence[]) => found.map(place => place.body);
	const names = now !== undefined && layers(now) === layers(places) ? variablesOnly(bodies(places), bodies(now)) : null;
	if (names === null) change.changed.push(key);
	else change.variables.push({ key, names });
}

/** What differs between two versions of one sheet. Null stands for a sheet that is not there. */
export function compareSheets(before: string | null, after: string | null): SheetChange {
	const none: Sheet = { rules: new Map(), order: [], rest: "" };
	const [old, next] = [before === null ? none : readSheet(before), after === null ? none : readSheet(after)];
	const change: SheetChange = { changed: [], added: [], variables: [], whole: null };
	for (const [key, places] of old.rules) compareRule(key, places, next.rules.get(key), change);
	change.added = [...next.rules.keys()].filter(key => !old.rules.has(key));
	const past = moved(old.order, next.order).map(entry => entry.slice(entry.indexOf("\n") + 1));
	change.changed.push(...[...new Set(past)].filter(key => !change.changed.includes(key)));
	// A new sheet's own animations are used by its own rules alone.
	const counted = before === null ? next.rest.replace(/@(-\w+-)?keyframes[^{]*\{([^{}]*\{[^{}]*\})*[^{}]*\}/g, "").trim() : next.rest;
	if (counted !== old.rest) change.whole = "an at-rule changed";
	return change;
}

/** `text` split at the commas that no bracket holds. */
function selectors(text: string): string[] {
	const parts: string[] = [""];
	let depth = 0;
	for (const character of text) {
		if (character === "(" || character === "[") depth += 1;
		else if (character === ")" || character === "]") depth -= 1;
		if (character === "," && depth === 0) parts.push("");
		else parts[parts.length - 1] += character;
	}
	return parts;
}

/** The classes written outside `:not()`, `:is()`, `:has()`, and attributes, which an element must have to match. */
function classesIn(selector: string): string[] {
	let outside = selector;
	let next = outside;
	do {
		outside = next;
		next = outside.replace(/\([^()]*\)|\[[^[\]]*\]/g, "");
	} while (next !== outside);
	return [...outside.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map(match => match[1]!);
}

/**
 * For each selector of a rule's list, the classes it cannot match without: those of its own and of the
 * rules around it. Null when a selector needs none, so that any element may match it.
 */
export function neededClasses(key: string): string[][] | null {
	const [own, ...outer] = key.split(" | ").reverse().filter(part => !part.startsWith("@"));
	// An outer list of selectors asks for one of them, not for all.
	const around = outer.filter(part => selectors(part).length === 1).flatMap(classesIn);
	const needed = selectors(own ?? "").map(selector => [...classesIn(selector), ...around]);
	return needed.every(classes => classes.length > 0) ? needed : null;
}

/** The custom properties a declaration list reads through `var()`, per property it sets. */
export function variableReads(css: string): { set: string; reads: string[] }[] {
	return [...uncommented(css).matchAll(/(--[\w-]+)\s*:([^;{}]*)/g)].map(match => ({ set: match[1]!, reads: [...match[2]!.matchAll(/var\(\s*(--[\w-]+)/g)].map(read => read[1]!) }));
}
