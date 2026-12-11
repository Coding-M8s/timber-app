import type { TextMatch } from "../shared/worktree-text-search";

/**
 * Lines that define a name, read by text alone, for go to definition (F12)
 * when the definition is in another file (issue 754). A whole-word search
 * for the name finds every line that holds it; these patterns keep the lines
 * that look like where it is defined, as `function foo` or `def foo`. They
 * read no types and run no language server, so they can be wrong; each
 * starts at the line's start, after its indent and modifiers, so a name in a
 * comment, in a string, or in a call is not taken. Pure, keyed by the name
 * CodeMirror's language data gives each language.
 */

/** A pattern's source, where `NAME` stands for the name, escaped. */
type Pattern = string;

/** Letters, digits, `_` and `$` may continue a name, so `foo` is not found in `fooBar` or `foo$`. */
const END = "(?![\\w$])";

const SCRIPT: Pattern[] = [
	// function foo, export default async function* foo
	`^\\s*(export\\s+)?(default\\s+)?(declare\\s+)?(async\\s+)?function(\\s*\\*\\s*|\\s+)NAME${END}`,
	// class foo, export abstract class foo
	`^\\s*(export\\s+)?(default\\s+)?(declare\\s+)?(abstract\\s+)?class\\s+NAME${END}`,
	// const foo =, export let foo: number
	`^\\s*(export\\s+)?(declare\\s+)?(const|let|var)\\s+NAME${END}`,
	// interface foo, type foo =, enum foo, const enum foo, namespace foo
	`^\\s*(export\\s+)?(declare\\s+)?(const\\s+)?(interface|type|enum|namespace|module)\\s+NAME${END}`,
	// A method: foo(a, b) {, private async foo(): Promise<void> {
	`^\\s*((public|private|protected|static|readonly|override|abstract|async|get|set)\\s+)*\\*?NAME\\s*(<[^>]*>)?\\(.*\\)\\s*(:[^=;]*)?\\{\\s*$`,
];

const PYTHON: Pattern[] = [
	`^\\s*(async\\s+)?def\\s+NAME${END}`,
	`^\\s*class\\s+NAME${END}`,
	// A module's own name: foo = 1, foo: int = 1, not foo == 1.
	`^NAME\\s*(:[^=]*)?=(?!=)`,
];

const RUST: Pattern[] = [
	`^\\s*(pub(\\([^)]*\\))?\\s+)?((const|async|unsafe|default)\\s+)*(extern\\s+"[^"]*"\\s+)?fn\\s+NAME${END}`,
	`^\\s*(pub(\\([^)]*\\))?\\s+)?(struct|enum|union|trait|type|mod|const|static(\\s+mut)?)\\s+NAME${END}`,
	`^\\s*macro_rules!\\s*NAME${END}`,
];

const GO: Pattern[] = [
	// func foo(, func (t *T) foo(, func foo[T any](
	`^func\\s+(\\([^)]*\\)\\s*)?NAME\\s*[[(]`,
	`^\\s*(type|const|var)\\s+NAME${END}`,
	// A type in a group: type ( foo struct { ... )
	`^\\s+NAME\\s+(struct|interface)\\s*\\{`,
];

const PHP: Pattern[] = [
	`^\\s*((abstract|final|public|private|protected|static)\\s+)*function\\s+&?\\s*NAME\\s*\\(`,
	`^\\s*((abstract|final|readonly)\\s+)*(class|interface|trait|enum)\\s+NAME${END}`,
	`^\\s*((public|private|protected|final)\\s+)*const\\s+([\\w\\\\]+\\s+)?NAME${END}`,
	// A property: private ?int $foo
	`^\\s*((public|private|protected|static|readonly|var)\\s+)+(\\??[\\w\\\\|]+\\s+)?NAME${END}`,
	// A global variable: $foo = 1
	`^NAME\\s*=(?!=)`,
];

const PATTERNS: Readonly<Record<string, readonly Pattern[]>> = {
	JavaScript: SCRIPT,
	TypeScript: SCRIPT,
	JSX: SCRIPT,
	TSX: SCRIPT,
	Python: PYTHON,
	Rust: RUST,
	Go: GO,
	PHP: PHP,
};

/** Whether a language has patterns; without them a definition elsewhere is looked for as any whole word. */
export function hasDefinitionPatterns(language: string | null): boolean {
	return language !== null && Object.hasOwn(PATTERNS, language);
}

const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The language's patterns for one name, or null when it has none. */
export function definitionPatterns(language: string | null, name: string): RegExp[] | null {
	if (language === null || !Object.hasOwn(PATTERNS, language)) return null;
	return PATTERNS[language]!.map(source => new RegExp(source.replace("NAME", () => escaped(name))));
}

/** Whether a line, whole, looks like where `name` is defined in `language`. Case counts. */
export function definesName(language: string, name: string, line: string): boolean {
	return definitionPatterns(language, name)?.some(pattern => pattern.test(line)) ?? false;
}

/**
 * The matches of a whole-word search for `name` that look like its
 * definition, by the language's patterns. A line cut before its start is
 * left out, as is `skip`, the place the lookup started from.
 */
export function definitionMatches(language: string, name: string, matches: readonly TextMatch[], skip: { path: string; line: number } | null): TextMatch[] {
	const patterns = definitionPatterns(language, name) ?? [];
	return matches.filter(match =>
		!match.cutBefore
		&& !(skip !== null && match.path === skip.path && match.line === skip.line)
		&& patterns.some(pattern => pattern.test(match.text)));
}

/** What go to definition does with a whole-word search for the name in the worktree. */
export type DefinitionStep =
	/** One place: open its file there. */
	| { kind: "open"; match: TextMatch }
	/** Several: show them in search in files, with what they are. */
	| { kind: "list"; matches: TextMatch[]; about: string }
	/** None: the caret stays, and the status line says so. */
	| { kind: "none"; message: string };

const placesOf = (count: number) => (count === 1 ? "1 place" : `${count} places`);

/**
 * What to do with the lines of the worktree that hold `name` as a whole
 * word, after the file itself had no definition of it. With patterns for
 * the language, only the lines that look like its definition count; when
 * none does but the search was cut short, the definition may be past the
 * cut, so every line found is listed instead. Without patterns, every line
 * holding the name counts. `skip` is the place the lookup started from.
 */
export function definitionStep(
	language: string | null,
	name: string,
	found: { matches: readonly TextMatch[]; cut: string | null },
	skip: { path: string; line: number } | null,
): DefinitionStep {
	const others = found.matches.filter(match => !(skip !== null && match.path === skip.path && match.line === skip.line));
	const patterned = language !== null && hasDefinitionPatterns(language);
	const candidates = patterned ? definitionMatches(language, name, others, null) : others;
	if (candidates.length === 1) return { kind: "open", match: candidates[0]! };
	if (candidates.length > 1) {
		const about = patterned ? `${placesOf(candidates.length)} that look like where ${name} is defined.` : `No definition patterns for ${language ?? "this file"}: every use of ${name}.`;
		return { kind: "list", matches: candidates, about };
	}
	if (patterned && found.cut !== null && others.length > 0) return { kind: "list", matches: others, about: `No definition of ${name} among the first matches: every use of ${name}.` };
	return { kind: "none", message: `No definition found for ${name}` };
}
