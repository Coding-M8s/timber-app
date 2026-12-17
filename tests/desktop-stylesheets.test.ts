import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { cssText, DESKTOP_STYLES, importsOf } from "./support/desktop-styles";

/**
 * The desktop's stylesheets (issue 931): styles.css holds the layer order, the
 * tokens, and the resets, and imports every other file in its layer. A rule
 * outside the layers beats every rule inside them, whatever its specificity,
 * so only the rules that restyle a library's own unlayered styles may stay out.
 */

const MAINVIEW = join(import.meta.dir, "..", "src/mainview");

/** The files imported without a layer, because they restyle a library's own styles, which are not in a layer either. */
const UNLAYERED = ["components/codemirror.css", "components/diff-words.css", "components/terminal-xterm.css"];

const at = (file: string) => relative(MAINVIEW, file).replaceAll("\\", "/");

/** The `@import` lines of styles.css, by the file each names. */
function importLines(): Map<string, string> {
	const lines = cssText(DESKTOP_STYLES).split("\n").filter(line => line.startsWith("@import "));
	return new Map(lines.map(line => [/"\.\/([^"]+)"/.exec(line)![1]!, line]));
}

/** What sits at the top level of a stylesheet, outside every block, comments removed: each at-rule or selector with its block or statement. */
function topLevel(css: string): string[] {
	const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
	const items: string[] = [];
	let depth = 0;
	let start = 0;
	for (let index = 0; index < text.length; index++) {
		const character = text[index];
		if (character === "{") depth++;
		if (character === "}") depth--;
		if ((character === "}" && depth === 0) || (character === ";" && depth === 0)) {
			items.push(text.slice(start, index + 1).trim());
			start = index + 1;
		}
	}
	expect(depth).toBe(0);
	expect(text.slice(start).trim()).toBe("");
	return items;
}

describe("the desktop's stylesheets", () => {
	test("every stylesheet of the desktop is imported by styles.css, once", () => {
		const imported = importsOf(DESKTOP_STYLES).map(at);
		const files = readdirSync(MAINVIEW, { recursive: true }).map(String).map(name => name.replaceAll("\\", "/"))
			.filter(name => name.endsWith(".css") && name !== "styles.css");
		expect(new Set(imported).size).toBe(imported.length);
		expect([...imported].sort()).toEqual([...files].sort());
	});

	test("each file is imported into the components layer, unless it restyles a library", () => {
		for (const [file, line] of importLines()) {
			const layered = `@import "./${file}" layer(components);`;
			expect(line).toBe(UNLAYERED.includes(file) ? `@import "./${file}";` : layered);
		}
	});

	test("a component's file takes its layer from its import, so it declares none and imports nothing", () => {
		for (const file of importsOf(DESKTOP_STYLES)) {
			const css = cssText(file).replace(/\/\*[\s\S]*?\*\//g, "");
			expect({ file: basename(file), layer: /@layer|@import/.test(css) }).toEqual({ file: basename(file), layer: false });
		}
	});

	test("each file closes every block it opens, so none runs on into the next", () => {
		for (const file of importsOf(DESKTOP_STYLES)) {
			const items = topLevel(cssText(file));
			expect({ file: basename(file), open: items.filter(item => !item.endsWith("}")).length }).toEqual({ file: basename(file), open: 0 });
		}
	});

	test("no rule in a layer is !important, which a layer turns around", () => {
		for (const file of importsOf(DESKTOP_STYLES).filter(file => !UNLAYERED.includes(at(file)))) {
			expect({ file: basename(file), important: cssText(file).includes("!important") }).toEqual({ file: basename(file), important: false });
		}
	});

	test("in styles.css, only the arena's rule over xterm.js's own is !important, until the arena's rules move out", () => {
		const important = cssText(DESKTOP_STYLES).split("\n").filter(line => line.includes("!important")).map(line => line.trim());
		expect(important).toEqual(["background-color: var(--bg-pane) !important;"]);
		const viewports = [...cssText(DESKTOP_STYLES).matchAll(/\n([^\n{}]+) \{[^}]*!important/g)].map(match => match[1]);
		expect(viewports).toEqual([".arena-tile-terminal .xterm-viewport"]);
	});

	test("the terminal's rules over xterm.js's own need no !important: a class more than xterm.css wins outside the layers", () => {
		const css = cssText(join(MAINVIEW, "components/terminal-xterm.css"));
		expect(css).not.toContain("!important");
		expect(css).toContain("\n.terminal-host .xterm .xterm-viewport {");
	});

	test("styles.css declares the layer order first, then holds only imports, tokens, and the layers' blocks", () => {
		const items = topLevel(cssText(DESKTOP_STYLES));
		expect(items[0]).toBe("@layer reset, components;");
		const kinds = items.slice(1).map(item => {
			if (item.startsWith("@import ")) return "import";
			if (item.startsWith("@font-face")) return "font";
			if (item.startsWith(":root {")) return "tokens";
			return /^@layer (\w+) \{/.exec(item)?.[1] ?? item.slice(0, 60);
		});
		const imports = kinds.filter(kind => kind === "import").length;
		expect(kinds).toEqual([...Array<string>(imports).fill("import"), "font", "font", "tokens", "reset", "components"]);
	});
});
