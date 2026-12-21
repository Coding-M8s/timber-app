import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import { afterTimeout } from "../shared/speech-service";
import type { TerminalSession } from "../shared/terminal";
import { readDictationSettings, serializeDictationSettings } from "./dictation";
import { clearBytes } from "./direct-typing";
import { type DirectInput, type DirectInputParts, createDirectInput } from "./direct-input";
import type { BrowserDictation } from "./platform";
import type { TerminalDrawing } from "./screens/TerminalView";
import { type Held, agentRuns } from "./terminal-keys";
import type { TypedOutput } from "./terminal-output";
import type { Attachments } from "./use-attachments";
import { type Voice, useVoice } from "./use-voice";

/** The phone's dictation with its words always kept: typed straight into the terminal they wait for a Return, whatever the setting says (issue 949). */
export const waitingForReturn = (dictation: BrowserDictation | undefined): BrowserDictation | undefined => dictation && {
	...dictation,
	settings: { ...dictation.settings, get: () => serializeDictationSettings({ ...readDictationSettings(dictation.settings.get()), whenQuiet: "keep" }) },
};

export interface DirectInputProps {
	engine: PhoneEngine;
	session: TerminalSession;
	disabled: boolean;
	out: TypedOutput;
	files: Attachments;
	drawing: TerminalDrawing | null;
	dictation: BrowserDictation | undefined;
	/** Set to what ends listening, for the screen's Stop and a selection. */
	stopListening: RefObject<() => void>;
	/** Set to what the screen's Stop does here. */
	stopped: RefObject<() => void>;
	field: RefObject<HTMLTextAreaElement | null>;
}

export interface DirectInputView {
	input: DirectInput;
	held: Held;
	note: string | null;
	voice: Voice;
	/** The words heard and not typed yet. */
	heard: string;
	/** End listening, and type what was heard. */
	endVoice(): void;
}

/** Put text in the hidden field with the caret at its end, where a phone's keyboard then types. */
function setField(field: HTMLTextAreaElement | null, value: string): void {
	if (field === null) return;
	field.value = value;
	field.setSelectionRange(value.length, value.length);
}

/** Dictated words are shown over the keys while they are heard, and typed once when listening ends, so nothing typed is ever taken back. */
function useSpokenWords(input: DirectInput, returned: RefObject<() => void>, props: DirectInputProps): Pick<DirectInputView, "voice" | "heard" | "endVoice"> {
	const [heard, setHeard] = useState("");
	const words = useRef("");
	const put = (text: string) => {
		words.current = text;
		setHeard(text);
	};
	const flush = () => {
		if (props.disabled || words.current === "") return;
		const said = words.current;
		put("");
		input.say(said);
	};
	const dictation = useMemo(() => waitingForReturn(props.dictation), [props.dictation]);
	const voice = useVoice({
		engine: props.engine, dictation, disabled: props.disabled, text: () => words.current, put,
		submit: () => {
			flush();
			input.enter();
		},
		started: input.release,
	});
	// Words may also end by themselves, after a pause, or come late from the desktop.
	useEffect(() => {
		if (!voice.recording) flush();
	}, [voice.recording, heard, props.disabled]);
	const endVoice = () => {
		voice.stop();
		flush();
	};
	returned.current = () => {
		const later = voice.enter();
		flush();
		if (!later) input.enter();
	};
	return { voice, heard, endVoice };
}

/** The Terminal screen's typing while it goes straight into the terminal (issue 949): ./direct-input.ts over this page's field. */
export function useDirectInput(props: DirectInputProps): DirectInputView {
	const { engine, session, disabled, files, stopListening, stopped } = props;
	const [held, setHeld] = useState<Held>(null);
	const [note, setNote] = useState<string | null>(null);
	const latest = useRef(props);
	latest.current = props;
	const returned = useRef<() => void>(() => undefined);
	const [input] = useState(() => createDirectInput({
		set: value => setField(latest.current.field.current, value),
		// Through the newest output: a reconnect makes another.
		out: { submit: writes => latest.current.out.submit(writes), soon: bytes => latest.current.out.soon(bytes), send: bytes => latest.current.out.send(bytes), cancel: () => latest.current.out.cancel() },
		program: () => {
			const { session: now, drawing } = latest.current;
			return { agent: agentRuns(now), bracketed: drawing?.bracketedPaste() === true, applicationCursor: drawing?.applicationCursor() === true, clear: clearBytes(now) };
		},
		files: () => latest.current.files.now(),
		insert: async () => (await latest.current.files.insert(latest.current.session.id)).sent,
		returned: () => returned.current(),
		typed: () => latest.current.drawing?.typed(),
		held: setHeld,
		tell: setNote,
		after: afterTimeout,
		now: () => performance.now(),
	} satisfies DirectInputParts));
	const spoken = useSpokenWords(input, returned, props);
	stopListening.current = spoken.endVoice;
	stopped.current = input.stopped;
	useEffect(() => {
		if (disabled) input.off();
	}, [input, disabled]);
	useEffect(() => {
		if (!disabled) input.filesChanged();
	}, [input, disabled, files.items, files.sending, files.picking]);
	useEffect(() => engine.onTypingLost(id => {
		if (id === session.id) input.lost();
	}), [input, engine, session.id]);
	useEffect(() => () => input.leave(), [input]);
	return { input, held, note, ...spoken };
}
