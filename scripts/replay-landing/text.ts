// Files as text (issue 1537). Pure.
const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** The text of a file, or null when it is binary: a NUL byte, or not UTF-8. */
export function textOf(data: Buffer): string | null {
	if (data.includes(0)) return null;
	try {
		return UTF8.decode(data);
	} catch {
		return null;
	}
}

/** The lines, each with its line end, so that joining them gives the text again. */
export const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** A symlink or a submodule, which no merge of text decides. */
export const isSpecial = (mode: string): boolean => mode === "120000" || mode === "160000";
