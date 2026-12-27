import { type Edit, editOf } from "./direct-typing";

/**
 * The hidden field a phone's keyboard types into on the Terminal screen (issue 949): what it
 * holds, what of it the terminal has, and what each change of it sends. Plain, so it is tested without a page.
 *
 * The field starts with spaces nobody typed, since a keyboard sends no Backspace from an empty field. `base` is the
 * length of the part that is not edited any more: those spaces, and what was typed before something the field knows
 * nothing of went to the terminal, such as an arrow or a picture. A keyboard may still correct a word that lies in
 * it, and the terminal must not follow, since its cursor is past that word.
 */

/** Long, so that holding Backspace does not run out and have the field filled again under the finger. */
export const FILLER = " ".repeat(64);
/** With fewer characters than this before what is typed, the field is filled again. */
const FEW = 8;

export interface TypingFieldParts {
	/** Put this in the field, with the caret at its end. */
	set(value: string): void;
	/** Something was typed by hand: the terminal must be edited so. `returning` when a Return follows in the same change, as where it accepts a correction. */
	edit(edit: Edit, returning: boolean): void;
	/** Return was pressed. */
	enter(): void;
}

export interface FieldChange {
	value: string;
	/** A word is still being composed: setting the field now would make some Android keyboards type it twice. */
	composing: boolean;
	/** The `inputType` the browser gave, or "" at the end of a composition. */
	kind: string;
}

export interface TypingField {
	/** The field changed, or a composition ended. */
	changed(change: FieldChange): void;
	/** What was typed since the field last started over, as the terminal has it. */
	typed(): string;
	/** Something else went to the terminal: what was typed before it is not edited any more. */
	startOver(): void;
	/** The words the terminal was given another way, so that they can be corrected as if typed. */
	add(text: string): void;
	/** Something else went to the terminal just before `text`, the last that was typed: only `text` is edited from here on, also while it is composed. */
	keepLast(text: string): void;
	composing(): boolean;
	/**
	 * Whether the caret, or a selection the keyboard made, belongs back at the field's end. A selection of what was typed
	 * stays: an iPhone's dictation selects the words it wrote and then inserts their new version over them, and with the
	 * selection collapsed in between, the new version went behind the old one and was typed twice (issue 1359).
	 */
	strayed(start: number, end: number, length: number): boolean;
}

const BREAKS = ["insertLineBreak", "insertParagraph"];
/** One character deleted, for a Backspace that has nothing the field knows left to delete. */
const UNKNOWN = " ";

const REPLACES = "insertReplacementText";
/** Safari takes a composed word out of the field and puts it back in whole when it ends. Only the second is a change. */
const TAKEN_OUT = "deleteCompositionText";

/**
 * Where the part that is not edited any more ends in the field's next text. A correction of a word in it can change its
 * length: then what was typed after it still ends the text, and only a space or Return that came with the correction is new.
 */
function baseIn(next: string, value: string, base: number): number {
	if (next.startsWith(value.slice(0, base)) || value.startsWith(next)) return Math.min(base, next.length);
	const live = value.slice(base);
	const [ends, words] = [live.trimEnd(), next.trimEnd()];
	if (live !== "") return words.endsWith(ends) ? words.length - ends.length : Math.min(base, next.length);
	return /\s$/.test(value) ? next.length : next.trimEnd().length;
}

export function createTypingField({ set, edit, enter }: TypingFieldParts): TypingField {
	let value = FILLER;
	let base = value.length;
	let composing = false;
	/** The field must start over once the composition ends. */
	let owed = false;

	/** Accents as one code point each, so that a plain terminal line loses them with one Backspace. */
	const typed = () => value.slice(base).normalize("NFC");

	function fill(words: string): void {
		owed = false;
		value = FILLER + words;
		base = FILLER.length;
		set(value);
	}

	function startOver(): void {
		if (!composing) return fill("");
		base = value.length;
		owed = true;
	}

	/** What a change does to the terminal. Only a deletion reaches into the part before what was typed, as one Backspace. */
	function editTo(next: string, kind: string): Edit {
		const known = typed();
		// A word being composed is only said to be shorter, so a deletion is known by what is left.
		const into = next.length < base && kind !== REPLACES && value.startsWith(next);
		base = baseIn(next, value, base);
		value = next;
		const change = editOf(known, typed());
		return into ? { ...change, gone: change.gone + UNKNOWN } : change;
	}

	return {
		changed(change) {
			if (change.kind === TAKEN_OUT) return;
			composing = change.composing;
			const { gone, text } = editTo(change.value, change.kind);
			const line = text === "\n" || (BREAKS.includes(change.kind) && text.endsWith("\n"));
			const words = line ? text.slice(0, -1) : text;
			if (gone !== "" || words !== "") edit({ gone, text: words }, line);
			if (line) {
				enter();
				startOver();
			} else if (!composing && (owed || base < FEW)) fill(owed ? "" : typed());
		},
		typed,
		startOver,
		add(text) {
			if (composing) return startOver();
			fill(typed() + text);
		},
		keepLast(text) {
			base = Math.max(base, value.length - text.length);
		},
		composing: () => composing,
		// Backspaces past what was typed shorten the filler, and words then start in it: `base` says where.
		strayed: (start, end, length) => start !== length && (start === end || start < Math.min(base, FILLER.length)),
	};
}
