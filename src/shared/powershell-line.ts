/**
 * A command as one line of PowerShell, for showing before it runs. Pasted
 * into Windows PowerShell 5.1 or PowerShell 7 it starts the program with the
 * same arguments. For reading only: commands always run from the argument
 * array. The rules were found by running the text in both
 * (docs/verification/1372-powershell-commands.md).
 *
 * - A word stays as it is when PowerShell takes every character as itself,
 *   and otherwise goes in single quotes, where only a quote is doubled.
 *   PowerShell reads the curly single quotes as quotes too.
 * - A quoted executable needs `&` before it to run.
 * - PowerShell 5.1 passes an empty argument or a double quote on wrongly, and
 *   7.3 and later do it right, so one spelling suits only one of them. A
 *   command with such a word turns the old way on for itself, which both
 *   follow, and spells the word for it.
 *
 * One kind of word cannot be spelled for 5.1 then: one whose every space
 * comes after an odd number of double quotes, such as `"a b"`. 5.1 splits it.
 */

/** Words PowerShell takes as they are. `~`, `@`, `,`, `#`, and `*` are not among them: it reads some of them, by place or version. */
const PLAIN = /^[A-Za-z0-9_%+=:./\\-]+$/;
/** `-a.b` becomes two arguments, `-x:` waits for a value, and `--%` stops PowerShell's reading of the line. */
const READ_AS_PARAMETER = /^-[A-Za-z_][^.:]*[.:]|^--%/;
const PLAIN_EXECUTABLE = /^[A-Za-z_./\\][A-Za-z0-9_./\\:+-]*$/;

/** In single quotes, with every character PowerShell reads as one doubled. */
export const powershellString = (text: string): string => `'${text.replace(/['\u2018\u2019\u201A\u201B]/g, "$&$&")}'`;

/** A word PowerShell 5.1 does not pass on as it is, even in single quotes. */
const isPassedWrongly = (word: string) => word === "" || word === "--%" || word.includes("\"") || endsOpen(word);

/** PowerShell puts a word with a space in double quotes, and a backslash at its end then hides the closing one. */
const endsOpen = (word: string) => /\s/.test(word) && word.endsWith("\\");

/** A word as Windows programs read it from a command line, for PowerShell to pass on unchanged. */
function escapedWord(word: string): string {
	const escaped = word.replace(/(\\*)"/g, "$1$1\\\"");
	// PowerShell adds no double quotes of its own to a word that has them.
	return word === "" || word === "--%" || endsOpen(word) ? `"${escaped.replace(/\\+$/, "$&$&")}"` : escaped;
}

/** One argument. `escaped` when the command turns the old way of passing arguments on. */
function argumentText(word: string, escaped: boolean): string {
	if (PLAIN.test(word) && !READ_AS_PARAMETER.test(word)) return word;
	return powershellString(escaped ? escapedWord(word) : word);
}

/** An executable and its arguments as PowerShell runs them. A word in `placeholders` stands for one not known yet, and stays as it is. */
export function powershellLine(words: readonly string[], placeholders: readonly string[] = []): string {
	const [executable, ...args] = words;
	if (executable === undefined) return "";
	const isPlaceholder = (word: string) => placeholders.includes(word);
	const escaped = args.some(word => !isPlaceholder(word) && isPassedWrongly(word));
	const start = PLAIN_EXECUTABLE.test(executable) ? executable : `& ${powershellString(executable)}`;
	const line = [start, ...args.map(word => isPlaceholder(word) ? word : argumentText(word, escaped))].join(" ");
	return escaped ? `& { $PSNativeCommandArgumentPassing = 'Legacy'; ${line} }` : line;
}
