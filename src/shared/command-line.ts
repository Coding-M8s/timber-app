import { commandStyle } from "./command-style";
import { powershellLine } from "./powershell-line";

/**
 * A command typed as one line, such as the editor setting `code --new-window`,
 * split into an executable and its arguments. Pure: nothing here runs a
 * process or reads the environment.
 *
 * The rules are deliberately few, so that what is typed is what runs:
 *
 * - Spaces, tabs, line breaks (CR and LF), and no-break spaces separate
 *   words.
 * - Single or double quotes group text with spaces into one word. Inside
 *   them every character is itself; there is no escape character.
 * - A backslash is an ordinary character, never an escape.
 * - Nothing is expanded: no variables, no `~`, no wildcards, no `;` or `|`.
 * - A quote that is never closed is an error.
 */

export type CommandLineReading =
	| { ok: true; words: string[] }
	| { ok: false; message: string };

const WHITESPACE = /[ \t\r\n\u00A0]/;

export function splitCommandLine(text: string): CommandLineReading {
	const state: Splitting = { words: [], word: null, quote: null, quoteStart: 0 };
	for (let index = 0; index < text.length; index++) {
		const character = text[index]!;
		if (state.quote !== null) readQuoted(state, character);
		else readUnquoted(state, character, index);
	}

	if (state.quote !== null) {
		return { ok: false, message: `The ${state.quote === "'" ? "single" : "double"} quote at character ${state.quoteStart + 1} is never closed.` };
	}
	endWord(state);
	return { ok: true, words: state.words };
}

/** How far `splitCommandLine` has read: the words so far, the word being read, and any open quote. */
interface Splitting {
	words: string[];
	// Null between words. A string, possibly empty, once a word has started: `""` is an empty word.
	word: string | null;
	quote: "'" | "\"" | null;
	quoteStart: number;
}

/** A character inside quotes: the closing quote, or part of the word. */
function readQuoted(state: Splitting, character: string): void {
	if (character === state.quote) state.quote = null;
	else state.word += character;
}

/** A character outside quotes: an opening quote, a separator, or part of the word. */
function readUnquoted(state: Splitting, character: string, index: number): void {
	if (character === "'" || character === "\"") openQuote(state, character, index);
	else if (WHITESPACE.test(character)) endWord(state);
	else state.word = (state.word ?? "") + character;
}

/** Open a quote, which starts a word if none has started. */
function openQuote(state: Splitting, quote: "'" | "\"", index: number): void {
	state.quote = quote;
	state.quoteStart = index;
	state.word ??= "";
}

/** End the word being read, if one has started. */
function endWord(state: Splitting): void {
	if (state.word !== null) state.words.push(state.word);
	state.word = null;
}

const PLAIN_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/;

/**
 * One word for showing in a command line, quoted as a POSIX shell would need.
 * For reading only: commands are always run from the argument array.
 */
export function quoteWord(word: string): string {
	return PLAIN_WORD.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;
}

/**
 * An executable and its arguments as one line of text, for showing before it
 * runs: as PowerShell reads it when the desktop runs on Windows, and as a
 * POSIX shell does elsewhere (see ./command-style.ts). A word in
 * `placeholders`, such as `<temporary file>`, stands for one not known yet
 * and is never quoted.
 */
export function describeCommandLine(words: readonly string[], placeholders: readonly string[] = []): string {
	if (commandStyle() === "powershell") return powershellLine(words, placeholders);
	return words.map(word => placeholders.includes(word) ? word : quoteWord(word)).join(" ");
}

/**
 * The same for the commands that are shown with their words as they are, as
 * those whose words are names Timber allows. PowerShell gets them quoted,
 * since a label or a link in them may hold a space or a `&`.
 */
export function describePlainCommand(words: readonly string[], placeholders: readonly string[] = []): string {
	return commandStyle() === "powershell" ? powershellLine(words, placeholders) : words.join(" ");
}
