/**
 * Copying text on the phone (issue 810). A secure page may write to the
 * clipboard with `navigator.clipboard`, which must be called inside the tap.
 * Over plain http the browser has none, and the older way works: select the
 * text of a field and run the copy command, which a tap allows. When neither
 * works the answer is false, and the screen shows the text to copy by hand.
 */

/** What copying needs of the page, so the decisions are tested without one. */
export interface ClipboardParts {
	/** The browser's clipboard write, or null when the page is not secure or the browser has none. */
	write: ((text: string) => Promise<void>) | null;
	/** The copy command over a selected field: whether the browser did it. */
	command(text: string): boolean;
}

export interface BrowserClipboard {
	/** Copy `text`. Call it inside the tap, with nothing awaited before it. Answers whether the text is on the clipboard. */
	copy(text: string): Promise<boolean>;
	/** The clipboard's text, or null where the page may not ask for it. Call it inside the tap. The phone may ask the person first, and rejects when they say no. */
	read?(): Promise<string> | null;
}

export function clipboardOf(parts: ClipboardParts): BrowserClipboard {
	return {
		async copy(text) {
			if (parts.write !== null) {
				try {
					await parts.write(text);
					return true;
				} catch {
					// Refused, as when the page lost the tap: the command is tried next.
				}
			}
			try {
				return parts.command(text);
			} catch {
				return false;
			}
		},
	};
}

/** The copy command over a hidden, read-only field of 16px (so iOS does not zoom), putting focus back where it was. */
export function copyCommand(text: string): boolean {
	const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	const field = document.createElement("textarea");
	field.value = text;
	field.readOnly = true;
	field.setAttribute("aria-hidden", "true");
	field.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;";
	document.body.append(field);
	try {
		field.focus({ preventScroll: true });
		field.setSelectionRange(0, text.length);
		return document.execCommand("copy");
	} finally {
		field.remove();
		before?.focus({ preventScroll: true });
	}
}

/** The page's own clipboard. */
export function browserClipboard(): BrowserClipboard {
	return {
		copy(text) {
			const write = window.isSecureContext && navigator.clipboard !== undefined ? (value: string) => navigator.clipboard.writeText(value) : null;
			return clipboardOf({ write, command: copyCommand }).copy(text);
		},
		read: () => window.isSecureContext && navigator.clipboard?.readText !== undefined ? navigator.clipboard.readText() : null,
	};
}
