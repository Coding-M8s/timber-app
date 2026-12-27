import { type HardwareKey, editWrites, hardwareKey, heldBytes, pasteWrites } from "./direct-typing";
import { type Held, type RowKey, pressKey, rowKeyBytes } from "./terminal-keys";
import type { Arrows } from "./cursor-move";
import type { TypedOutput } from "./terminal-output";
import { type FieldChange, createTypingField } from "./typing-field";
import { RETURN_NOT_SENT, type WaitingReturnParts, createWaitingReturn } from "./waiting-return";

/**
 * Everything the Terminal screen sends (issue 949): the hidden field, the
 * key row, pastes, dictated words, files, and the one way a Return goes. Plain, so it is tested without a page; React
 * is in ./use-direct-input.ts.
 */

export const TYPING_LOST = "What you typed last may not have reached the terminal. Look before you type it again.";

/** A Return this soon after a letter waits a moment, or an agent reads both as one paste and does not send. */
const LETTER_SETTLES_MS = 100;

export interface DirectInputParts extends Pick<WaitingReturnParts, "files" | "insert" | "after" | "now"> {
	/** Put this in the hidden field, with the caret at its end. */
	set(value: string): void;
	out: TypedOutput;
	/** What the program is like now. */
	program(): { agent: boolean; bracketed: boolean; applicationCursor: boolean; clear: string };
	/** The keyboard's Return: dictation may have words still to come, and calls `enter` after them. */
	returned(): void;
	/** Letters are typed while dictation listens: end it, and take the words heard so far, which go in before them. */
	heard(): string;
	/** Something was typed: the cursor belongs in view. */
	typed(): void;
	held(held: Held): void;
	/** A line for the person, or null. */
	tell(note: string | null): void;
}

export interface DirectInput {
	/** The hidden field changed. */
	changed(change: FieldChange): void;
	/** The hidden field's caret or selection moved: whether it belongs back at the end (`TypingField.strayed`). */
	strayed(start: number, end: number, length: number): boolean;
	/** A real key went down, one the field does not take (`hardwareKey`). */
	keyDown(event: HardwareKey): void;
	/** A key of the row. */
	press(key: RowKey): void;
	paste(text: string): void;
	/** Dictated words: at the cursor, a space apart from what was typed. */
	say(words: string): void;
	clear(): void;
	/** A tap in the text moves the cursor (issue 1161). Not while a Return is on its way, a word is composed, or Ctrl or Alt is held: the arrows would mean something else. */
	move(arrows: Arrows): void;
	/** Send Return, once the files are in. */
	enter(): void;
	/** The header's Stop sends an interrupt. */
	stopped(): void;
	filesChanged(): void;
	/** Dictation began: let Ctrl or Alt go. */
	release(): void;
	/** The session cannot be typed into now. */
	off(): void;
	/** Something typed got no answer. */
	lost(): void;
	/** The field has the keyboard again. */
	focused(): void;
	leave(): void;
}

/** The last character, or "" when it is a space or there is none. */
const lastLetter = (text: string): string => text.slice(-1).trim();

export function createDirectInput(parts: DirectInputParts): DirectInput {
	const { out, program, tell } = parts;
	let held: Held = null;
	let letterAt = Number.NEGATIVE_INFINITY;
	/** The character before the terminal's cursor, as far as it is known: words and files go in a space apart from it. */
	let before = "";

	const field = createTypingField({
		set: parts.set,
		edit(edit, returning) {
			// Ctrl or Alt is for the Return, not for the correction it accepts.
			const bytes = returning ? null : heldBytes(edit, held);
			if (!returning) hold(null);
			if (bytes !== null) return other([bytes]);
			// Backspaces are for what stands at the cursor now, so with any the words wait until after the change.
			const words = returning || edit.gone !== "" ? "" : parts.heard();
			if (words !== "") speak(words);
			write(editWrites(edit, program()));
			letterAt = parts.now();
			// The words lie between what was typed before and this.
			if (words !== "") field.keepLast(edit.text);
			before = lastLetter(field.typed());
		},
		enter: () => press("enter"),
	});

	const returns = createWaitingReturn({
		files: parts.files,
		insert: insertFiles,
		after: parts.after,
		now: parts.now,
		tell,
		mayInsert: () => !field.composing(),
		reads: () => program().agent,
		send() {
			if (program().agent && parts.now() - letterAt < LETTER_SETTLES_MS) out.soon("\r");
			else out.send("\r");
			before = "";
			field.startOver();
			parts.typed();
		},
	});

	function hold(next: Held): void {
		if (next === held) return;
		held = next;
		parts.held(next);
	}

	/** Type these. A Return that waits would send them with the message before, so it goes no further. */
	function write(writes: readonly string[]): void {
		tell(null);
		returns.drop();
		for (const bytes of writes) out.send(bytes);
		parts.typed();
	}

	/** Type something the field knows nothing of. */
	function other(writes: readonly string[]): void {
		write(writes);
		before = "";
		field.startOver();
	}

	/** The files go in after what was typed, a space apart. Nothing typed before them is edited any more, since they lie between. */
	function insertFiles(): Promise<boolean> {
		if (before !== "") out.send(" ");
		before = "";
		field.startOver();
		parts.typed();
		return parts.insert();
	}

	/** Type dictated words, a space apart from what is there. Answers what went. */
	function speak(words: string): string {
		const text = before === "" ? words : ` ${words}`;
		write(editWrites({ gone: "", text }, program()));
		letterAt = parts.now();
		before = lastLetter(words);
		return text;
	}

	function press(key: RowKey): void {
		// Alt and Return is a key of its own, a line break to an agent. Ctrl means nothing for Return.
		if (key === "enter" && held !== "alt") return parts.returned();
		const pressed = pressKey(key, held, program().applicationCursor);
		if (pressed.send !== null) other([pressed.send]);
		hold(pressed.held);
	}

	return {
		changed(change) {
			field.changed(change);
			returns.changed();
		},
		strayed: field.strayed,
		keyDown(event) {
			const real = hardwareKey(event);
			if (real === null) return;
			if ("key" in real) press(real.key);
			else other([real.bytes]);
		},
		press,
		paste: text => other(pasteWrites(text, program().bracketed)),
		say(words) {
			if (words !== "") field.add(speak(words));
		},
		clear: () => other([program().clear]),
		move(arrows) {
			if (held !== null || field.composing() || returns.waits() || out.waits()) return;
			const { applicationCursor } = program();
			other([arrows.map(([key, times]) => rowKeyBytes(key, applicationCursor)!.repeat(times)).join("")]);
		},
		enter() {
			hold(null);
			returns.press();
		},
		stopped() {
			returns.drop();
			before = "";
			field.startOver();
		},
		filesChanged: returns.changed,
		release: () => hold(null),
		off() {
			hold(null);
			returns.drop();
			if (out.cancel()) tell(RETURN_NOT_SENT);
			field.startOver();
		},
		lost: () => tell(TYPING_LOST),
		focused: field.startOver,
		leave: returns.stop,
	};
}
