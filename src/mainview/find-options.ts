import { MAX_MATCHES } from "./text-editor-format";

/*
 * The rules of the find widget's switches (issue 1661), as VS Code has them,
 * without a window: their keys, what the count says, and what a replacement
 * becomes with a regular expression or Preserve case.
 */

/** A switch of the find widget that a key turns on and off. */
export type FindSwitch = "caseSensitive" | "wholeWord" | "regex" | "preserveCase" | "scope";

const SWITCH_KEYS: Readonly<Record<string, FindSwitch>> = { KeyC: "caseSensitive", KeyW: "wholeWord", KeyR: "regex", KeyP: "preserveCase", KeyL: "scope" };

/** The switch an Alt (Option) chord in the widget's fields turns: Alt+C, W, R, P, and L. Null for any other key. */
export function findSwitchKey(event: { code: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): FindSwitch | null {
	if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
	return SWITCH_KEYS[event.code] ?? null;
}

/** What the widget says beside the field: "3 of 12", "? of 12" with none selected, "No results". */
export function describeResults(count: number, current: number, badPattern: boolean): string {
	if (badPattern) return "Bad pattern";
	if (count === 0) return "No results";
	const total = count >= MAX_MATCHES ? `${MAX_MATCHES.toLocaleString("en-US")}+` : count.toLocaleString("en-US");
	return `${current < 0 ? "?" : (current + 1).toLocaleString("en-US")} of ${total}`;
}

/** Whether `text` is a regular expression that cannot be read. */
export function badPattern(text: string): boolean {
	try {
		new RegExp(text, "u");
		return false;
	} catch {
		return text !== "";
	}
}

/** `text` as a regular expression that finds it as it is. */
export const escapePattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const ESCAPES: Readonly<Record<string, string>> = { n: "\n", r: "\r", t: "\t", "\\": "\\" };

/** The group `$<digits>` names, with the digits left over, or the text as written when there is no such group. */
function groupText(digits: string, groups: readonly (string | undefined)[], written: string): string {
	for (let length = digits.length; length > 0; length--) {
		const group = Number(digits.slice(0, length));
		if (group > 0 && group < groups.length) return (groups[group] ?? "") + digits.slice(length);
	}
	return written;
}

/** A regular expression's replacement: `\n` and `\t` are those characters, `$&` the match, `$1` its first group, `$$` a dollar. */
export function expandReplacement(replacement: string, groups: readonly (string | undefined)[]): string {
	return replacement
		.replace(/\\([nrt\\])/g, (_, letter: string) => ESCAPES[letter]!)
		.replace(/\$([$&]|\d+)/g, (written, what: string) => {
			if (what === "&") return groups[0] ?? "";
			return what === "$" ? "$" : groupText(what, groups, written);
		});
}

const isUpper = (text: string) => text !== text.toLowerCase() && text === text.toUpperCase();
const isLower = (text: string) => text !== text.toUpperCase() && text === text.toLowerCase();

/** `replacement` with the capitals of the text it replaces, part by part where both are joined alike by `-` or `_`. */
export function keepCase(found: string, replacement: string): string {
	const joint = ["-", "_"].find(mark => found.includes(mark) && found.split(mark).length === replacement.split(mark).length);
	if (joint === undefined) return keepWordCase(found, replacement);
	const parts = found.split(joint);
	return replacement.split(joint).map((part, at) => keepWordCase(parts[at]!, part)).join(joint);
}

/** All capitals, none, or the first letter's. */
function keepWordCase(found: string, replacement: string): string {
	if (isUpper(found)) return replacement.toUpperCase();
	if (isLower(found)) return replacement.toLowerCase();
	const first = found.slice(0, 1);
	if (isUpper(first)) return replacement.slice(0, 1).toUpperCase() + replacement.slice(1);
	if (isLower(first)) return replacement.slice(0, 1).toLowerCase() + replacement.slice(1);
	return replacement;
}
