import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** A rule as written: its selectors, one by one, and its declarations, in order. */
interface Rule {
	selectors: string[];
	declarations: string[];
}

const REDUCED = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g;

function rules(css: string): Rule[] {
	return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(match => ({
		selectors: match[1]!.split(",").map(selector => selector.replace(/\s+/g, " ").trim()),
		declarations: match[2]!
			.split(";")
			.map(declaration => declaration.replace(/\s+/g, " ").trim())
			.filter(Boolean),
	}));
}

/** Every stylesheet of the interface, without comments: the rules in reduced-motion blocks, and the rest. */
function stylesheets(): { name: string; reduced: Rule[]; plain: Rule[] }[] {
	const folder = join(import.meta.dir, "..", "src/mainview");
	return readdirSync(folder, { recursive: true })
		.map(String)
		.filter(name => name.endsWith(".css"))
		.map(name => {
			const css = readFileSync(join(folder, name), "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "");
			const reduced = [...css.matchAll(REDUCED)].flatMap(match => rules(match[1]!));
			const plain = rules(css.replace(REDUCED, "").replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, ""));
			return { name, reduced, plain };
		});
}

const endless = (rule: Rule) => rule.declarations.some(declaration => /^animation(-iteration-count)?:.*\binfinite\b/.test(declaration));

function still(found: Rule[], selector: string): string[] | undefined {
	return found.find(rule => rule.selectors.includes(selector) && rule.declarations.includes("animation: none"))?.declarations;
}

describe("endless animations", () => {
	const sheets = stylesheets();
	const looping = sheets.flatMap(sheet => sheet.plain.filter(endless).flatMap(rule => rule.selectors.map(selector => ({ sheet, selector }))));

	test("the working ring, the progress bar, and the fetch arrow are among the endless animations found", () => {
		expect(looping.map(({ selector }) => selector)).toEqual(expect.arrayContaining([".status-glyph.status-working", ".progress::before", ".group-fetch.fetching svg"]));
	});

	test("each stands still when less motion is asked for", () => {
		for (const { sheet, selector } of looping) expect({ selector, still: still(sheet.reduced, selector) !== undefined }).toEqual({ selector, still: true });
	});

	test("each stands still, the same way, while the window is hidden or not focused", () => {
		for (const { sheet, selector } of looping) {
			expect({ selector, away: still(sheet.plain, `:root[data-away] ${selector}`) }).toEqual({ selector, away: still(sheet.reduced, selector) });
		}
	});
});
