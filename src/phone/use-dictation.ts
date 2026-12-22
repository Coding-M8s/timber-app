import { useCallback, useEffect, useRef, useState } from "react";
import { type DictationSettings, FIRST_WORD_SECONDS, dictatedText, dictationProblem, readDictationSettings } from "./dictation";
import type { BrowserDictation } from "./platform";

/** What the hook needs of the Terminal screen: the words heard so far, and where they go. */
export interface DictationField {
	/** Absent where there is no microphone: the page is not a secure context, or has no recognizer. */
	dictation: BrowserDictation | undefined;
	/** The keys are off: stop listening. */
	disabled: boolean;
	/** The words now. */
	text(): string;
	/** Keep these words. Never through the typing path, which sends a control byte while Ctrl is held. */
	put(text: string): void;
	/** Listening began: let Ctrl go. */
	started(): void;
}

/** How long listening waits for a first word, when the quiet time is shorter: the phone may still be asking for the microphone. */
const FIRST_WORD_MS = FIRST_WORD_SECONDS * 1000;

/** A recognition that ended sooner than this after it began is not begun again. */
const RESTART_AFTER_MS = 300;

/**
 * Listening for the Terminal screen's microphone button (issue 461, see docs/phone.md). The words are those there at
 * the start and every transcript heard, put in again at each result. A quiet timer runs again from each result, and
 * listening ends when it runs out, with the words kept. Until a first word is heard the wait is longer. Everything that stops listening aborts the recognizer, and a result that comes after
 * it is dropped.
 */
export function useDictation(field: DictationField) {
	const [listening, setListening] = useState<DictationSettings | null>(null);
	const [problem, setProblem] = useState<string | null>(null);
	const latest = useRef(field);
	latest.current = field;
	const recognition = useRef<{ abort(): void } | null>(null);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	/** Counts recognitions, so one that was aborted or replaced cannot speak for the current one. */
	const generation = useRef(0);
	const settings = useRef<DictationSettings | null>(null);
	/** Whether this listening heard any word yet. */
	const heard = useRef(false);

	const halt = useCallback(() => {
		if (timer.current !== null) clearTimeout(timer.current);
		timer.current = null;
		generation.current += 1;
		// All state is cleared before the abort, so an abort that throws cannot leave the button listening (issue 865).
		const stopped = recognition.current;
		recognition.current = null;
		settings.current = null;
		setListening(null);
		try {
			stopped?.abort();
		} catch {
			// The recognizer is already gone or refuses: nothing it says is heard now.
		}
	}, []);

	const arm = useCallback(() => {
		const held = settings.current;
		if (held === null) return;
		if (timer.current !== null) clearTimeout(timer.current);
		timer.current = setTimeout(halt, heard.current ? held.quietSeconds * 1000 : Math.max(held.quietSeconds * 1000, FIRST_WORD_MS));
	}, [halt]);

	/** One recognition, from the words now. The first shows what goes wrong; one begun again after an end does not. */
	const listen = useCallback((first: boolean) => {
		const { dictation } = latest.current;
		if (dictation === undefined) return;
		const base = latest.current.text();
		generation.current += 1;
		const mine = generation.current;
		const current = () => generation.current === mine && settings.current !== null;
		let again = true;
		const began = performance.now();
		const fail = () => {
			// A first recognition's trouble is told; one begun again only lets the quiet timer run out.
			again = false;
			return first;
		};
		try {
			recognition.current = dictation.start({
				words(transcripts) {
					if (!current()) return;
					heard.current = true;
					latest.current.put(dictatedText(base, transcripts));
					arm();
				},
				ended() {
					// One that ended as soon as it began would only end again: the quiet timer runs out instead.
					if (current() && again && performance.now() - began >= RESTART_AFTER_MS) listen(false);
				},
				failed(code) {
					if (!current()) return;
					const said = dictationProblem(code);
					if (said === null) return;
					if (!fail()) return;
					halt();
					setProblem(said);
				},
			});
		} catch {
			recognition.current = null;
			if (!first) return;
			halt();
			setProblem(dictationProblem("") ?? null);
		}
	}, [arm, halt]);

	/** The microphone button: start, or stop with the words kept. */
	const toggle = useCallback(() => {
		if (settings.current !== null) return halt();
		const { dictation, disabled } = latest.current;
		if (dictation === undefined || disabled) return;
		setProblem(null);
		const held = readDictationSettings(dictation.settings.get());
		settings.current = held;
		heard.current = false;
		setListening(held);
		latest.current.started();
		listen(true);
		if (settings.current !== null) arm();
	}, [arm, halt, listen]);

	useEffect(() => {
		if (field.disabled) halt();
	}, [field.disabled, halt]);
	useEffect(() => halt, [halt]);

	return { listening, problem, toggle, stop: halt };
}
