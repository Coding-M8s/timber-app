// The style rules of a style sheet, each with a key that names it the same in the sheet a page loaded and in the
// source file it came from: its at-rule context and its selector (docs/test-records.md).

export interface CssRule {
	/** At-rules and outer selectors, then the selector, joined by " | ". */
	key: string;
	/** Where the rule starts and just past where it ends, as offsets of the text. */
	start: number;
	end: number;
}

interface Open {
	prelude: string;
	start: number;
}

const tidy = (prelude: string): string => prelude.replace(/\s+/g, " ").trim();

/** Where the comment or quoted string that starts at `at` ends, or `at` for neither. */
function skipped(text: string, at: number): number {
	if (text.startsWith("/*", at)) {
		const end = text.indexOf("*/", at + 2);
		return end === -1 ? text.length : end + 2;
	}
	const quote = text[at];
	if (quote !== "\"" && quote !== "'") return at;
	for (let next = at + 1; next < text.length; next += 1) {
		if (text[next] === "\\") next += 1;
		else if (text[next] === quote || text[next] === "\n") return next + 1;
	}
	return text.length;
}

/** The rule's key, or null for a block that is not a style rule: an at-rule, or a step of @keyframes. */
function keyOf(rule: Open, outer: Open[]): string | null {
	if (rule.prelude.startsWith("@") || outer.some(open => /^@(-\w+-)?keyframes\b/.test(open.prelude))) return null;
	// @layer only orders the rules, and a sheet that imports another adds one the source file does not have.
	return [...outer.map(open => open.prelude), rule.prelude].filter(prelude => !/^@layer\b/.test(prelude)).join(" | ");
}

/** The blocks open at this point, and the prelude read since the last one ended. */
class Reading {
	readonly rules: CssRule[] = [];
	private readonly open: Open[] = [];
	private prelude = "";
	private start = -1;

	/** A character that is neither in a comment nor in a string. */
	read(character: string, at: number): void {
		if (character === "{") this.open.push({ prelude: tidy(this.prelude), start: this.start });
		else if (character === "}") this.close(at);
		if (character === "{" || character === "}" || character === ";") this.reset();
		else this.add(character, at);
	}

	/** A string is part of a selector, such as [data-x="{"]; a comment is not. */
	quoted(text: string): void {
		if (this.start !== -1) this.prelude += text;
	}

	private add(text: string, at: number): void {
		if (this.start === -1 && !/\s/.test(text)) this.start = at;
		this.prelude += text;
	}

	private close(at: number): void {
		const rule = this.open.pop();
		const key = rule ? keyOf(rule, this.open) : null;
		if (rule && key !== null) this.rules.push({ key, start: rule.start, end: at + 1 });
	}

	private reset(): void {
		this.prelude = "";
		this.start = -1;
	}
}

/** The style rules of `text`, nested ones included. */
export function cssRules(text: string): CssRule[] {
	const reading = new Reading();
	for (let at = 0; at < text.length; at += 1) {
		const past = skipped(text, at);
		if (past === at) reading.read(text[at]!, at);
		else {
			if (text[at] !== "/") reading.quoted(text.slice(at, past));
			at = past - 1;
		}
	}
	return reading.rules;
}

/** The innermost rule of `rules` that holds `offset`. */
export function ruleAt(rules: CssRule[], offset: number): CssRule | undefined {
	return rules.filter(rule => rule.start <= offset && offset < rule.end).sort((a, b) => b.start - a.start)[0];
}

/** What `text` brings in with `@import`, as written. */
export function cssImports(text: string): string[] {
	return [...text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/@import\s+(?:url\()?\s*["']([^"']+)["']/g)].map(match => match[1]!);
}
