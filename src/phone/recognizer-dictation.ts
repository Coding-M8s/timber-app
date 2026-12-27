import type { After } from "../shared/speech-service";
import { type DictationSettings, FIRST_WORD_SECONDS, NOTHING_HEARD, NOT_STARTED, dictatedText, dictationProblem, readDictationSettings } from "./dictation";
import type { BrowserDictation } from "./platform";
import { END_LIMIT_MS, type Recognition } from "./recognizer-turns";

/**
 * The microphone button with the phone's own recognizer (issues 461 and 1358, see docs/phone.md). The words are those
 * there when a recognition began and every transcript of it, put in again at each result. It says it listens only
 * while a recognizer does: until the microphone is heard it is starting, and one that ends and cannot go on is told.
 * A quiet timer runs from the first sound and again from each result, and listening ends when it runs out, with the
 * words kept. Plain, so every rule is tested without a page; React is in ./use-dictation.ts.
 */

export type RecognizerDictationState =
	/** `problem` is what went wrong, or null. */
	| { step: "idle"; problem: string | null }
	/** A recognition was asked for and the microphone is not heard yet. */
	| { step: "starting" }
	| { step: "listening"; settings: DictationSettings };

export interface RecognizerDictationParts {
	dictation(): Pick<BrowserDictation, "start" | "settings" | "log"> | undefined;
	/** The keys are off: do not start. */
	disabled(): boolean;
	/** The words now. */
	text(): string;
	put(text: string): void;
	/** Listening was asked for: let Ctrl go. */
	started(): void;
	changed(state: RecognizerDictationState): void;
	after: After;
	now(): number;
}

export interface RecognizerDictation {
	/** The microphone button: start, or stop with the words kept. */
	toggle(): void;
	/** End listening and keep the words. */
	stop(): void;
}

/** How long a recognition may take to be heard: the phone may still be asking for the microphone. */
export const RECOGNIZER_START_MS = FIRST_WORD_SECONDS * 1000;

/** A recognition that was heard for less than this and gave no word is not begun again: it would only end again. */
const RESTART_AFTER_MS = 300;

/** One listening, from a tap until it is over. It may take several recognitions. */
interface Listening {
	settings: DictationSettings;
	/** Whether any word was heard. */
	heard: boolean;
	/** Calls off the quiet timer, which starts at the first sound. */
	quiet: (() => void) | null;
	/** Calls off the limit on a start, or on an end that should follow an error. */
	limit: () => void;
	recognition: Recognition | null;
}

export function createRecognizerDictation(parts: RecognizerDictationParts): RecognizerDictation {
	let held: Listening | null = null;
	/** Counts recognitions, so one that was aborted or replaced cannot speak for the current one. */
	let generation = 0;

	/** Over, with the words kept. All state is cleared before the abort, so an abort that throws cannot leave the button listening (issue 865). */
	function end(mine: Listening, problem: string | null): void {
		if (held !== mine) return;
		held = null;
		generation += 1;
		mine.limit();
		mine.quiet?.();
		parts.changed({ step: "idle", problem });
		abort(mine);
	}

	function abort(mine: Listening): void {
		const stopped = mine.recognition;
		mine.recognition = null;
		try {
			stopped?.abort();
		} catch {
			// The recognizer is already gone or refuses: nothing it says is heard now.
		}
	}

	function limit(mine: Listening, milliseconds: number, run: () => void): void {
		mine.limit();
		mine.limit = parts.after(milliseconds, run);
	}

	function arm(mine: Listening): void {
		const quiet = mine.settings.quietSeconds * 1000;
		mine.quiet?.();
		mine.quiet = parts.after(mine.heard ? quiet : Math.max(quiet, FIRST_WORD_SECONDS * 1000), () => end(mine, mine.heard ? null : NOTHING_HEARD));
	}

	function notStarted(mine: Listening): void {
		parts.dictation()?.log.note("not started");
		end(mine, NOT_STARTED);
	}

	/** One recognition, from the words now. */
	function listen(mine: Listening): void {
		const dictation = parts.dictation();
		if (dictation === undefined) return end(mine, null);
		const base = parts.text();
		const turn = ++generation;
		const current = () => held === mine && generation === turn;
		/** When the microphone was first heard, or null before. */
		let began: number | null = null;
		let words = false;
		const sound = () => {
			if (began !== null) return;
			began = parts.now();
			mine.limit();
			parts.changed({ step: "listening", settings: mine.settings });
			// The quiet time runs through a recognition begun again, so a recognizer that keeps ending comes to a stop.
			if (mine.quiet === null) arm(mine);
		};
		/** Go on with another, or say that it cannot. */
		const ended = () => {
			mine.limit();
			mine.recognition = null;
			if (began === null) return notStarted(mine);
			if (!words && parts.now() - began < RESTART_AFTER_MS) return end(mine, dictationProblem(""));
			listen(mine);
		};
		parts.changed({ step: "starting" });
		limit(mine, RECOGNIZER_START_MS, () => notStarted(mine));
		try {
			mine.recognition = dictation.start({
				began() {
					if (current()) sound();
				},
				words(transcripts) {
					if (!current()) return;
					sound();
					// A result with nothing in it is not a word.
					if (transcripts.join("").trim() === "") return;
					words = mine.heard = true;
					parts.put(dictatedText(base, transcripts));
					arm(mine);
				},
				ended() {
					if (current()) ended();
				},
				failed(code) {
					if (!current()) return;
					const said = dictationProblem(code);
					if (said !== null) return end(mine, said);
					// Silence or an abort: nothing listens now. The end should follow, and is not waited for longer than the limit.
					parts.changed({ step: "starting" });
					limit(mine, END_LIMIT_MS, () => {
						abort(mine);
						ended();
					});
				},
			});
		} catch {
			end(mine, dictationProblem(""));
		}
	}

	function start(): void {
		const dictation = parts.dictation();
		if (dictation === undefined || parts.disabled()) return;
		const mine: Listening = { settings: readDictationSettings(dictation.settings.get()), heard: false, quiet: null, limit: () => undefined, recognition: null };
		held = mine;
		parts.started();
		listen(mine);
	}

	function stop(): void {
		if (held !== null) end(held, null);
	}

	return { toggle: () => held === null ? start() : stop(), stop };
}
