import type { After } from "../shared/speech-service";
import { transcriptsOf } from "./dictation";

/**
 * The browser's speech recognizer, one recognition after another (issue 1358, see docs/phone.md). A new one starts
 * only once the last has ended, since WebKit marks a recognition started before that as inactive: it then ignores
 * `abort` and never ends. A phone that never says so is not waited for longer than `END_LIMIT_MS`. There is one of
 * these a page, so leaving the Terminal screen forgets nothing. Plain, so every rule is tested without a page; the
 * browser's recognizer comes from ./platform.ts.
 */

/** How long a recognition that was stopped, or failed, may take to say it ended before the next starts anyway. */
export const END_LIMIT_MS = 1500;

/** The part of the browser's speech recognizer the page uses, declared here so no dependency or DOM library has to have it. */
export interface PageRecognizer {
	continuous: boolean;
	interimResults: boolean;
	lang: string;
	onaudiostart: (() => void) | null;
	onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> | undefined> }) => void) | null;
	onend: (() => void) | null;
	onerror: ((event: { error: string }) => void) | null;
	start(): void;
	abort(): void;
}

/** What a listening recognizer tells the page. After `abort` it tells nothing more. */
export interface DictationListener {
	/** The microphone is open and heard. */
	began(): void;
	/** Every transcript of this recognition so far, final and interim, in order. */
	words(transcripts: string[]): void;
	/** The recognizer ended by itself. */
	ended(): void;
	/** The recognizer's error code, as the browser says it ("not-allowed", "network", and the rest). Empty when a start that waited was refused. */
	failed(code: string): void;
}

export interface Recognition {
	/** Stop listening, or give up a start that still waits. */
	abort(): void;
}

export interface RecognizerParts {
	/** A new recognizer. Throws when there is none. */
	create(): PageRecognizer;
	language(): string;
	after: After;
	now(): number;
	note(what: string, code?: string): void;
}

/** A recognition that has not said it ended. */
interface Turn {
	/** When it was stopped or failed, or null while it listens. */
	endingSince: number | null;
	callOff: () => void;
}

export function createRecognizerTurns(parts: RecognizerParts): { start(listener: DictationListener): Recognition } {
	/** The last recognition, until it ends or is given up on. */
	let last: Turn | null = null;
	/** The start that waits for it. */
	let waiting: (() => void) | null = null;

	/** `turn` is over. Only the last one counts: an end that comes late is of one already given up on. */
	function free(turn: Turn): void {
		if (turn !== last) return;
		turn.callOff();
		last = null;
		const run = waiting;
		waiting = null;
		run?.();
	}

	/** `turn` was stopped or failed: its end is waited for, and not for ever. */
	function ending(turn: Turn): void {
		if (turn !== last || turn.endingSince !== null) return;
		turn.endingSince = parts.now();
		turn.callOff = parts.after(END_LIMIT_MS, () => giveUp(turn));
	}

	function giveUp(turn: Turn): void {
		if (turn !== last) return;
		parts.note("no end from the last recognition");
		free(turn);
	}

	/** Start one now. Throws when the browser refuses at once, and then nothing is waited for. */
	function begin(listener: DictationListener): Recognition {
		let recognizer: PageRecognizer;
		let heard = true;
		const turn: Turn = { endingSince: null, callOff: () => undefined };
		parts.note("start");
		try {
			recognizer = parts.create();
			recognizer.continuous = true;
			recognizer.interimResults = true;
			recognizer.lang = parts.language();
			recognizer.onaudiostart = () => {
				if (!heard) return;
				parts.note("listening");
				listener.began();
			};
			recognizer.onresult = event => {
				if (heard) listener.words(transcriptsOf(event.results));
			};
			recognizer.onend = () => {
				parts.note("end");
				free(turn);
				if (heard) listener.ended();
			};
			recognizer.onerror = event => {
				parts.note("error", event.error);
				ending(turn);
				if (heard) listener.failed(event.error);
			};
			recognizer.start();
		} catch (error) {
			parts.note("start refused", (error as { name?: string } | null)?.name ?? "");
			throw error;
		}
		last = turn;
		return {
			abort() {
				heard = false;
				parts.note("abort");
				// Before the abort, which may throw and then never says it ended.
				ending(turn);
				recognizer.abort();
			},
		};
	}

	/** Start once the last one is over. */
	function later(turn: Turn, listener: DictationListener): Recognition {
		let started: Recognition | null = null;
		const run = () => {
			try {
				started = begin(listener);
			} catch {
				listener.failed("");
			}
		};
		parts.note("start waits for the last end");
		waiting = run;
		ending(turn);
		return {
			abort() {
				if (waiting === run) waiting = null;
				started?.abort();
			},
		};
	}

	return {
		start(listener) {
			// A page that was put away may not have run its timer yet, and a start inside the tap is worth keeping.
			if (last !== null && last.endingSince !== null && parts.now() - last.endingSince >= END_LIMIT_MS) giveUp(last);
			return last === null ? begin(listener) : later(last, listener);
		},
	};
}
