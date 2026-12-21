import type { IDisposable, IParser } from "@xterm/xterm";

/**
 * The text a program asks its terminal to put on the clipboard with OSC 52
 * (issue 1125), or null when there is nothing to copy. `data` is
 * `<where>;<text in base64>`. Neovim names the clipboard `c`, and tmux names
 * nothing; `s` is whichever selection the terminal picks. A copy meant only for another place, such as the primary
 * selection (`p`), is left alone, and so is a request to read (`?`). Data
 * that is no text copies nothing, where the xterm program empties the clipboard.
 */
export function programCopy(data: string): string | null {
	const split = data.indexOf(";");
	if (split < 0) return null;
	const where = data.slice(0, split);
	if (where !== "" && !/[cs]/.test(where)) return null;
	const text = decodeText(data.slice(split + 1));
	return text === null || text === "" || text.includes("\0") ? null : text;
}

/** UTF-8 text from base64, or null for anything else, such as the `?` of a request to read. */
function decodeText(base64: string): string | null {
	try {
		const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
		return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
	} catch {
		return null;
	}
}

/**
 * Hears the copies programs ask for, and hands on their text while `allowed`
 * says so, asked at each copy. A request to read the clipboard is never
 * answered, whatever it says.
 */
export function watchProgramCopies(parser: Pick<IParser, "registerOscHandler">, allowed: () => boolean, copy: (text: string) => void): IDisposable {
	return parser.registerOscHandler(52, data => {
		const text = allowed() ? programCopy(data) : null;
		if (text !== null) copy(text);
		return true;
	});
}
