import { useEffect, useRef, useState } from "react";
import { afterTimeout } from "../shared/speech-service";
import type { BrowserDictation } from "./platform";
import { type RecognizerDictationState, createRecognizerDictation } from "./recognizer-dictation";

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

/** A page put away does not go on listening (the phone was locked, or another app opened), and neither does a screen that is left. */
export function useStopWhenAway(stop: () => void, leave: () => void): void {
	useEffect(() => {
		const hidden = () => {
			if (document.hidden) stop();
		};
		document.addEventListener("visibilitychange", hidden);
		return () => {
			document.removeEventListener("visibilitychange", hidden);
			leave();
		};
	}, [stop, leave]);
}

/** Listening for the Terminal screen's microphone button with the phone's own recognizer: ./recognizer-dictation.ts over this page. */
export function useDictation(field: DictationField) {
	const [state, setState] = useState<RecognizerDictationState>({ step: "idle", problem: null });
	const latest = useRef(field);
	latest.current = field;
	const [dictation] = useState(() => createRecognizerDictation({
		dictation: () => latest.current.dictation,
		disabled: () => latest.current.disabled,
		text: () => latest.current.text(),
		put: text => latest.current.put(text),
		started: () => latest.current.started(),
		changed: setState,
		after: afterTimeout,
		now: () => performance.now(),
	}));

	useEffect(() => {
		if (field.disabled) dictation.stop();
	}, [dictation, field.disabled]);
	useStopWhenAway(dictation.stop, dictation.stop);

	return { state, toggle: dictation.toggle, stop: dictation.stop };
}
