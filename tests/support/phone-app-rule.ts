import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The stylesheet of the phone page, with its line ends as written: a Windows checkout has CRLF. */
export const phoneStyles = (): string => readFileSync(join(import.meta.dirname, "../../src/phone/styles.css"), "utf8").replaceAll("\r\n", "\n");

/** What only an iPhone's home-screen app is styled with (issue 1187): the guard's two blocks, as the stylesheet has them. */
const GUARDED = /@supports \(-webkit-touch-callout: none\) \{\n\t@media \(display-mode: standalone\) \{\n([\s\S]*?)\n\t\}\n\}/;

/** The rule inside the guard. */
export function appRule(): string {
	const rule = GUARDED.exec(phoneStyles())?.[1];
	if (rule === undefined) throw new Error("The stylesheet has no home-screen app rule");
	return rule;
}
