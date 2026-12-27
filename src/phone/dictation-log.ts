/**
 * When dictation on the phone started and ended, and the error codes it met (issue 1358), for a problem report.
 * Kept in memory apart from the report's last minute, since a person may report long after the microphone failed.
 * It never holds the words, or a message that could repeat them. Pure.
 */

export interface DictationLine {
	at: number;
	what: string;
}

export interface DictationLog {
	/** `code` is an error's code or name, kept only when it looks like one. */
	note(what: string, code?: string): void;
	/** The newest lines, oldest first. */
	lines(): readonly DictationLine[];
}

export const MAX_DICTATION_LINES = 60;

/** A code such as "no-speech" or a name such as "InvalidStateError": never a sentence. */
const CODE = /^[A-Za-z-]{1,40}$/;

export function createDictationLog(now: () => number): DictationLog {
	let held: DictationLine[] = [];
	return {
		note(what, code) {
			const said = code === undefined ? what : `${what} ${CODE.test(code) ? code : "(no code)"}`;
			held = [...held, { at: now(), what: said }].slice(-MAX_DICTATION_LINES);
		},
		lines: () => held,
	};
}
