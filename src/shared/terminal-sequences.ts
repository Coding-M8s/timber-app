/**
 * Where an escape sequence ends, as xterm reads it, so that a session's
 * history never starts with the rest of one, printed as text (issue 1122).
 * Only the end is looked for, not what a sequence says. Pure.
 */

/**
 * A whole sequence, from its ESC to the character that ends it. An ESC also
 * ends any of them, and a non-ASCII character a CSI or a short escape,
 * without being part of it.
 */
const SEQUENCE = new RegExp(`^\\x1b(?:${[
	/\[[^\x18\x1a\x1b@-~\x80-\uffff]*(?:[\x18\x1a@-~]|(?=[\x1b\x80-\uffff]))/, // CSI
	/\][^\x07\x18\x1a\x1b\x9c]*(?:[\x07\x18\x1a\x9c]|(?=\x1b))/, // OSC
	/[PX^_][^\x18\x1a\x1b\x9c]*(?:[\x18\x1a\x9c]|(?=\x1b))/, // DCS, SOS, PM, APC
	/(?![[\]PX^_])[^\x18\x1a\x1b0-~\x80-\uffff]*(?:[\x18\x1a0-~]|(?=[\x1b\x80-\uffff]))/, // a short escape, such as ESC ( B
].map(part => part.source).join("|")})`);

/**
 * The sequence `text` ends inside, as its first one or two characters, which say what
 * ends it, such as ESC [ for a CSI, or "" when it ends between two. All before
 * the last ESC is over, since an ESC ends any sequence.
 */
export function unfinishedSequence(text: string): string {
	const last = text.lastIndexOf("\x1b");
	if (last < 0) return "";
	const tail = text.slice(last);
	return SEQUENCE.test(tail) ? "" : tail.slice(0, 2);
}

/**
 * Where the sequence left `open` (see `unfinishedSequence`) ends in the text
 * that follows it: the index of the first character that is not part of it,
 * or -1 when it goes on past this text.
 */
export function sequenceEnd(open: string, text: string): number {
	const match = SEQUENCE.exec(open + text);
	return match ? match[0].length - open.length : -1;
}
