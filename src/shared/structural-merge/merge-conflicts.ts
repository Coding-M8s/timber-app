/** Where keeping what both sides add is not safe, since the order may change what the file means. Pure. */

import type { Matches } from "./match";
import { bothAwait, undisturbed } from "./merge-disturb";
import { guardsFree } from "./merge-guards";
import { printUnit, type Entry, type List } from "./outline";
import { refuse } from "./refusal";

const labels = (entries: readonly Entry[]) => entries.map(entry => entry.label).join(", ");

function together(name: string, ours: readonly Entry[], theirs: readonly Entry[], why: string): never {
	refuse(`Both sides added to one place in ${name}, ${why}: ${labels(ours)}, then ${labels(theirs)}.`);
}

/** The names a statement declares, as far as its key and text say. */
function declared(entry: Entry): string[] {
	const [word, ...rest] = entry.key?.split(" ") ?? [];
	if (word === "value" || word === "type") return rest.join(" ").match(/[\p{L}\p{N}_$]+/gu) ?? [];
	if (word !== "import") return [];
	const clause = /^\s*import\s+(?:type\s+)?([^"']*?)\s+from\b/.exec(printUnit(entry.unit))?.[1] ?? "";
	return (clause.match(/[\p{L}\p{N}_$]+/gu) ?? []).filter(name => name !== "type" && name !== "as");
}

/** Whether a statement's code, its quoted strings left out, says one of the names. */
function uses(entry: Entry, names: ReadonlySet<string>): boolean {
	const code = printUnit(entry.unit).replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, "");
	return (code.match(/[\p{L}\p{N}_$]+/gu) ?? []).some(word => names.has(word));
}

function statementsApart(ours: readonly Entry[], theirs: readonly Entry[]): boolean {
	if (![...ours, ...theirs].every(entry => entry.independent)) return false;
	const [mine, other] = [new Set(ours.flatMap(declared)), new Set(theirs.flatMap(declared))];
	return !ours.some(entry => uses(entry, other)) && !theirs.some(entry => uses(entry, mine));
}

const spread = (entries: readonly Entry[]) => entries.some(entry => entry.kind === "Spread");
const named = (entries: readonly Entry[]) => entries.some(entry => entry.key !== null);

/** What the two CSS shorthands that are not a prefix of their parts stand for. */
const SHORTHANDS: Record<string, readonly string[]> = {
	inset: ["top", "right", "bottom", "left"],
	gap: ["row-gap", "column-gap"],
	font: ["line-height"],
	"place-content": ["align-content", "justify-content"],
	"place-items": ["align-items", "justify-items"],
	"place-self": ["align-self", "justify-self"],
	"flex-flow": ["flex-direction", "flex-wrap"],
	columns: ["column-width", "column-count"],
};

/** Whether one property is a shorthand that also sets the other. */
export function overrides(one: string, other: string): boolean {
	if (one === other) return false;
	if (one === "all" || other === "all") return true;
	const covers = (short: string, long: string) => long.startsWith(`${short}-`) || (SHORTHANDS[short]?.includes(long) ?? false);
	return covers(one, other) || covers(other, one);
}

/** The classes, ids and type of the last compound of each selector of a rule. */
function targets(selectors: string): Set<string> {
	const last = selectors.split(",").map(selector => selector.trim().split(/[\s>+~]+/).pop() ?? "");
	return new Set(last.flatMap(compound => compound.match(/[.#][-\w]+|^[a-zA-Z][-\w]*/g) ?? []));
}

/** The properties a rule sets, in its braces. */
function values(entry: Entry): Map<string, string> {
	const text = printUnit(entry.unit).replace(/\/\*[\s\S]*?\*\//g, "");
	const body = text.slice(text.indexOf("{") + 1);
	return new Map([...body.matchAll(/([-\w]+)\s*:\s*([^;{}]+)(?=[;}]|$)/g)].map(match => [match[1]!, match[2]!.trim()]));
}

/** Whether two CSS rules that may style one element set one property two ways. */
function rulesClash(one: Entry, other: Entry): boolean {
	if (one.kind !== "Rule" || other.kind !== "Rule" || one.key === null || other.key === null) return false;
	const reached = targets(other.key);
	if (![...targets(one.key)].some(target => reached.has(target))) return false;
	const theirs = values(other);
	return [...values(one)].some(([property, value]) => [...theirs].some(([name, set]) => overrides(property, name) || (property === name && value !== set)));
}

/** Declarations that use nothing of each other stand in either order, unless they run something that tells. */
function statementsFree(ours: readonly Entry[], theirs: readonly Entry[], body: boolean): boolean {
	if (!statementsApart(ours, theirs)) return undisturbed(ours, theirs);
	// Cases are branches, of which one runs.
	if ([...ours, ...theirs].every(entry => entry.kind === "Case")) return true;
	return !bothAwait(ours, theirs) && (!body || undisturbed(ours, theirs));
}

/** Refuses what both sides added at one place when the order between them may matter. */
export function checkPlace(list: List, ours: readonly Entry[], theirs: readonly Entry[], body = false, made?: string): void {
	if (list.order === "kept") together(list.name, ours, theirs, "where the order matters");
	if (list.order === "statements") {
		// A declaration made to hold a moved list uses what ours declares, which stands before it.
		const [mine, rest] = [ours, theirs].map(side => side.filter(entry => entry.key !== made || !entry.independent)) as [Entry[], Entry[]];
		if (!statementsFree(mine, rest, body) && !guardsFree(mine, rest)) together(list.name, ours, theirs, "where the order may matter");
		return;
	}
	if ((spread(ours) && (spread(theirs) || named(theirs))) || (spread(theirs) && named(ours))) together(list.name, ours, theirs, "and a spread makes their order matter");
	if (ours.some(entry => entry.kind === "Import") && theirs.some(entry => entry.kind === "Import")) together(list.name, ours, theirs, "where the order of imports matters");
	if (ours.some(one => theirs.some(other => rulesClash(one, other)))) together(list.name, ours, theirs, "rules that style the same thing differently");
}

/** The entries a side added or changed, with whether it added them. */
export interface Touched {
	entry: Entry;
	added: boolean;
}

/** A shorthand and a part of it, one of them new, mean what their order says. */
export function checkShorthands(list: List, ours: readonly Touched[], theirs: readonly Touched[]): void {
	for (const one of ours) {
		const other = theirs.find(({ entry, added }) => (added || one.added) && one.entry.kind === "Declaration" && entry.kind === "Declaration" && overrides(one.entry.key ?? "", entry.key ?? ""));
		if (other) refuse(`One side set ${one.entry.label} and the other ${other.entry.label} in ${list.name}, and their order matters.`);
	}
}

/**
 * Where order can matter, an entry one side added beside one the other side
 * removed or rewrote may have meant to stand with it. A statement that could
 * not disturb what was removed did not.
 */
export function checkBesideRemoved(list: List, side: readonly Entry[], matches: Matches, otherHas: ReadonlySet<number>, base: readonly Entry[]): void {
	if (list.order === "free") return;
	const gone = (match: number | null | undefined): match is number => match !== null && match !== undefined && !otherHas.has(match);
	side.forEach((entry, at) => {
		if (matches[at] !== null || entry.independent) return;
		const before = matches.slice(0, at).findLast(match => match !== null);
		const after = matches.slice(at + 1).find(match => match !== null);
		const removed = [before, after].filter(gone).map(match => base[match]!);
		if (removed.length === 0 || (list.order === "statements" && (undisturbed([entry], removed) || guardsFree([entry], removed)))) return;
		refuse(`One side added ${entry.label} next to what the other side removed from ${list.name}.`);
	});
}
