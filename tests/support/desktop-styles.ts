import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** The desktop's entry stylesheet, which imports every other file (src/mainview/stylesheets.ts loads it). */
export const DESKTOP_STYLES = resolve(import.meta.dir, "../../src/mainview/styles.css");

const IMPORT = /^@import "([^"]+)"[^;\n]*;$/gm;

/** A stylesheet's text with LF line ends, as the lookups in the tests expect even on a Windows checkout. */
export function cssText(file: string): string {
	return readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}

/** The files a stylesheet imports, in order, as absolute paths. */
export function importsOf(file: string): string[] {
	return [...cssText(file).matchAll(IMPORT)].map(match => join(dirname(file), match[1]!));
}

/**
 * Every desktop rule as one text, in the order the page reads them: styles.css
 * with each `@import` replaced by the imported file's text. Tests that look a
 * rule up by its selector read this, so they do not depend on which file holds it.
 */
export function desktopStyles(file = DESKTOP_STYLES): string {
	return cssText(file).replace(IMPORT, (_, path: string) => desktopStyles(join(dirname(file), path)));
}
