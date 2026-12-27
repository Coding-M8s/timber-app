import { useEffect, useRef, useState } from "react";
import type { PhoneClips } from "../shared/phone/clips";
import type { SpeechStatus } from "../shared/speech";
import { afterTimeout } from "../shared/speech-service";
import { type DesktopDictation, type DesktopDictationState, createDesktopDictation } from "./desktop-dictation";
import { type DictationEngine, type DictationSettings, dictationEngine, listeningLine, readDictationSettings } from "./dictation";
import type { BrowserDictation } from "./platform";
import { type DictationField, useDictation, useStopWhenAway } from "./use-dictation";
import { useStored } from "./use-stored";

/** The microphone button and its line, whoever turns the speech into words. */
export interface Voice {
	/** Whether there is a microphone button. */
	offered: boolean;
	label: string;
	/** The button is drawn red: the microphone is on. */
	recording: boolean;
	line: { text: string; problem: boolean } | null;
	/** It listens, or turns speech into words: the button ends it, so it has to stay in sight. */
	busy: boolean;
	/** The button. */
	toggle(): void;
	/** End listening and keep the words. */
	stop(): void;
	/** Enter: ends listening, and answers whether it is sent later, once the words came. */
	enter(): boolean;
	/** What is typed is emptied: end listening, with no words to come. */
	clear(): void;
}

const problemLine = (problem: string | null) => problem === null ? null : { text: problem, problem: true };

/** How this browser's own dictation (issue 461) shows. */
export function browserVoice(listening: DictationSettings | null, problem: string | null): Pick<Voice, "label" | "recording" | "line" | "busy"> {
	if (listening === null) return { label: "Dictate", recording: false, busy: false, line: problemLine(problem) };
	return { label: "Recording. Tap to stop", recording: true, busy: true, line: { text: listeningLine(listening), problem: false } };
}

/** How a dictation's state shows, this browser's or the desktop's (issue 829). */
export function voiceOf(state: DesktopDictationState): Pick<Voice, "label" | "recording" | "line" | "busy"> {
	switch (state.step) {
		case "idle": return browserVoice(null, state.problem);
		case "listening": return browserVoice(state.settings, null);
		case "starting": return { label: "Starting the microphone. Tap to stop", recording: true, busy: true, line: { text: "Starting the microphone.", problem: false } };
		case "working": return { label: "Turning speech into words. Tap to cancel", recording: false, busy: true, line: { text: "The desktop is turning what you said into words. Tap the microphone to cancel.", problem: false } };
	}
}

/** What the hook needs of the Terminal screen, and the desktop. */
export interface VoiceField extends DictationField {
	/** Type the words and send them, for an Enter that waited for them. */
	submit(): void;
	engine: PhoneClips & { speechStatus(): Promise<SpeechStatus> };
}

const engineOf = (dictation: BrowserDictation | undefined): DictationEngine | null => dictation === undefined
	? null
	: dictationEngine(readDictationSettings(dictation.settings.get()), { browser: dictation.available(), record: dictation.canRecord() });

/** Dictation through the desktop, while `on`: ./desktop-dictation.ts over this page's microphone. */
function useDesktopDictation(field: VoiceField, on: boolean): { state: DesktopDictationState; dictation: DesktopDictation } {
	const [state, setState] = useState<DesktopDictationState>({ step: "idle", problem: null });
	const latest = useRef(field);
	latest.current = field;
	const [dictation] = useState(() => createDesktopDictation({
		record: listener => latest.current.dictation!.record(listener),
		engine: () => latest.current.engine,
		settings: () => readDictationSettings(latest.current.dictation!.settings.get()),
		text: () => latest.current.text(),
		put: text => latest.current.put(text),
		submit: () => latest.current.submit(),
		started: () => latest.current.started(),
		note: (what, code) => latest.current.dictation!.log.note(what, code),
		changed: setState,
		after: afterTimeout,
	}));
	const off = field.disabled;
	useEffect(() => {
		if (off) dictation.cut();
		else if (on) dictation.check();
	}, [dictation, off, on]);
	useStopWhenAway(dictation.stop, dictation.discard);
	return { state, dictation };
}

/** The Terminal screen's microphone button: this browser's own dictation (issue 461), or the desktop's (issue 829) when the phone is set so. */
export function useVoice(field: VoiceField): Voice {
	// Read again when the setting changes, which it may in Settings over this screen (issue 1192).
	const [engine] = useStored(field.dictation?.settings, () => engineOf(field.dictation));
	const browser = useDictation(field);
	const { state, dictation } = useDesktopDictation(field, engine === "desktop");
	const offered = engine !== null;
	const stopBrowser = browser.stop;
	useEffect(() => {
		// Changed in Settings over this screen: the one no longer chosen would go on listening unseen.
		if (engine !== "browser") stopBrowser();
		if (engine !== "desktop") dictation.stop();
	}, [engine, stopBrowser, dictation]);
	if (engine === "desktop") {
		return {
			offered, ...voiceOf(state), stop: dictation.stop, enter: dictation.enter, clear: () => dictation.discard(),
			toggle: () => {
				if (!field.disabled) dictation.toggle();
			},
		};
	}
	const enter = () => {
		browser.stop();
		return false;
	};
	return { offered, ...voiceOf(browser.state), toggle: browser.toggle, stop: browser.stop, clear: browser.stop, enter };
}
