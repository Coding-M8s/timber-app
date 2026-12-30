/**
 * What the TypeScript grammar cannot read, blanked out of a copy of the text,
 * character for character, so the rest of the file still gets its tree. Only
 * what stands where the grammar stopped is blanked, so a fault anywhere else is
 * still one. The outline is cut from the text itself, so nothing of it
 * changes. Pure.
 */

function blank(text: string): string {
	return text.replace(/[^\n]/g, " ");
}

type Gap = [RegExp, (...found: string[]) => string];

const GAPS: Gap[] = [
	// A comment alone between braces, as in TSX.
	[/\{\s*\/\*(?:(?!\*\/)[\s\S])*\*\/\s*\}/g, all => `{0${blank(all.slice(2, -1))}}`],
	// A type predicate as what an arrow or a function type gives back.
	[/(\)\s*(?::|=>)\s*)((?:asserts )?[\w$]+ is )/g, (_all, before, predicate) => before + blank(predicate!)],
	// The type of a module, as in typeof import("x").
	[/typeof import\("[^"\n]*"\)/g, all => `any${blank(all.slice(3))}`],
	// "!" for a value that is surely set, and "?" for one that may be missing.
	[/([\w$\]])!(?=:|\s*[-+*/]?=[^=])/g, (_all, before) => `${before} `],
	[/([\w$])\?(?=:)/g, (_all, before) => `${before} `],
	// "type" before a name in an export list.
	[/export\s*\{[^}]*\}/g, all => all.replace(/([{,]\s*)type (?=[\w$])/g, "$1     ")],
	// Type arguments of an element, as in <Menu<Id>.
	[/(<[A-Z][\w$.]*)(<[\w$., |[\]]+>)(?=\s|\/>)/g, (_all, name, types) => name + blank(types!)],
	// "export" between a decorator and its class: the class is read as declared, with its decorators.
	[/(@[\w$.]+(?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))?\s*)(export\s+(?:default\s+)?)(?=(?:abstract\s+)?class\b)/g, (_all, decorator, exported) => decorator + blank(exported!)],
	// A member of a tuple that may be missing.
	[/([\w$>\]])\?(?=\s*[,\]])/g, (_all, before) => `${before} `],
	// The type of what a catch takes.
	[/(\bcatch\s*\(\s*[\w$]+)(\s*:\s*[\w$]+)(?=\s*\))/g, (_all, before, type) => before + blank(type!)],
	// The type parameters of an async arrow function.
	[/(\basync\s*)(<[^<>()=]*(?:<[^<>()=]*>[^<>()=]*)*>)(?=\s*\()/g, (_all, before, types) => before + blank(types!)],
	// A value given another type where it is assigned to, in brackets.
	[/\(([\w$.]+)(\s+as\s+[\w$.]+)\)(?=\s*=[^=>])/g, (_all, value, type) => ` ${value}${blank(type!)} `],
	// The type parameters of a call signature.
	[/^([ \t]*)(<[^<>(){};=]*>)(?=\()/gm, (_all, before, types) => before + blank(types!)],
	// A module declared by its path: read as one with a name.
	[/(\bdeclare\s+module\s+)(["'][^"'\n]*["'])(?=\s*\{)/g, (_all, before, path) => before + "_".repeat(path!.length)],
	// "type" before the star of an export.
	[/(\bexport\s+)type(?=\s*\*)/g, (_all, before) => `${before}    `],
	// A class without a name that implements something.
	[/(\bclass\s+)(implements\s+[\w$.]+(?:<[^<>{}]*>)?)(?=\s*\{)/g, (_all, before, type) => before + blank(type!)],
	// What an import is to be read as.
	[/(\bfrom\s*(?:"[^"\n]*"|'[^'\n]*'))(\s*with\s*\{[^{}]*\})/g, (_all, before, attributes) => before + blank(attributes!)],
];

/** How far the grammar may stop from the start or the end of what it could not read. */
const BEFORE = 2;
const BEHIND = 80;

/** The text with each gap blanked that stands where one of `errors`, in rising order, is. */
export function withoutGaps(text: string, errors: readonly number[]): string {
	return GAPS.reduce((copy, [pattern, put]) => copy.replace(pattern, (...found) => {
		const all = found[0] as string;
		const at = found.at(-2) as number;
		const near = errors.find(error => error >= at - BEFORE);
		return near !== undefined && near <= at + all.length + BEHIND ? put(...found.slice(0, -2) as string[]) : all;
	}), text);
}
