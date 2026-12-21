import { UnicodeGraphemesAddon } from "@xterm/addon-unicode-graphemes";
import type { IUnicodeVersionProvider, Terminal } from "@xterm/xterm";

/**
 * The widths today's programs count for emoji (issue 1124), as a table xterm
 * can use in place of its own: an emoji joined from several, one with a skin
 * tone, and one with the emoji variation selector each take two cells
 * together. It is the table of xterm's graphemes addon, which lacks the emoji
 * added since Unicode 14, so those are read as an emoji it has. Loaded by the
 * phone only while the setting is on.
 */

/** The table's name among a terminal's Unicode versions. */
const GRAPHEMES_VERSION = "timber-graphemes";

/** The emoji that take two cells and that the addon's table counts as one, up to Unicode 17: first and last of each run. */
const NEWER_EMOJI: readonly (readonly [number, number])[] = [
	[0x1f6d8, 0x1f6d8], [0x1f6dc, 0x1f6df], [0x1f7f0, 0x1f7f0], [0x1f979, 0x1f979], [0x1f9cc, 0x1f9cc],
	[0x1fa75, 0x1fa77], [0x1fa7b, 0x1fa7c], [0x1fa87, 0x1fa8a], [0x1fa8e, 0x1fa8f], [0x1faa9, 0x1faaf],
	[0x1fab7, 0x1fabf], [0x1fac3, 0x1fac6], [0x1fac8, 0x1fac8], [0x1facd, 0x1facf], [0x1fad7, 0x1fadc],
	[0x1fadf, 0x1faea], [0x1faef, 0x1faf8],
];
const FIRST_NEWER = NEWER_EMOJI[0]![0];
const LAST_NEWER = NEWER_EMOJI.at(-1)![1];

/** An emoji the addon's table has, two cells wide, which others join to as they do to a newer one. */
const KNOWN_EMOJI = 0x1f600;

/**
 * The vowels AM of Thai and Lao. The addon joins them to the letter before
 * them with no cell of their own, but they are drawn in one, and programs and
 * the Unicode 11 table count one.
 */
const VOWELS_AM: readonly number[] = [0x0e33, 0x0eb3];

/** A Thai letter: one cell, and never joined to what comes before it. */
const THAI_LETTER = 0x0e01;

/** The character the addon's table is asked about: a newer emoji is asked about as one it has, and a vowel AM as a letter. */
function asked(code: number): number {
	if (VOWELS_AM.includes(code)) return THAI_LETTER;
	if (code < FIRST_NEWER || code > LAST_NEWER) return code;
	return NEWER_EMOJI.some(([first, last]) => code >= first && code <= last) ? KNOWN_EMOJI : code;
}

/** The addon's table, taken as it registers it. */
function addonTable(): IUnicodeVersionProvider {
	const tables: IUnicodeVersionProvider[] = [];
	const unicode = { activeVersion: "", register: (table: IUnicodeVersionProvider) => void tables.push(table) };
	new UnicodeGraphemesAddon().activate({ unicode } as unknown as Terminal);
	const table = tables.find(({ version }) => version === "15-graphemes");
	if (table === undefined) throw new Error("The graphemes addon has no table of joined characters.");
	return table;
}

function createGraphemes(): IUnicodeVersionProvider {
	const table = addonTable();
	return {
		version: GRAPHEMES_VERSION,
		wcwidth: code => table.wcwidth(asked(code)),
		charProperties: (code, preceding) => table.charProperties(asked(code), preceding),
	};
}

/** One for every terminal: it keeps nothing between characters. */
let graphemes: IUnicodeVersionProvider | null = null;

/** Count what a terminal prints from now on by this table. Cells already printed keep their widths. */
export function countGraphemes(terminal: Terminal): void {
	graphemes ??= createGraphemes();
	terminal.unicode.register(graphemes);
	terminal.unicode.activeVersion = GRAPHEMES_VERSION;
}
