import { type RefObject, useEffect, useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import { afterTimeout } from "../shared/speech-service";
import { type TerminalSession, agentRuns } from "../shared/terminal";
import { clearBytes } from "./direct-typing";
import { type DirectInput, type DirectInputParts, type TypingMode, createDirectInput } from "./direct-input";
import type { Arrows } from "./cursor-move";
import type { BrowserDictation } from "./platform";
import type { TerminalDrawing } from "./screens/TerminalView";
import type { Held } from "./terminal-keys";
import type { KeptTyping } from "./kept-typing";
import type { TypedOutput } from "./terminal-output";
import type { Attachments } from "./use-attachments";
import { type Voice, useVoice } from "./use-voice";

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
	/** Set to what moves the cursor to a tap (issue 1161). */
	moved: RefObject<(arrows: Arrows) => void>;
	/** Where what is typed while not connected is kept, and whether it is now (issue 1165). Absent while the switch is off. */
	keep?: { typing: KeptTyping; keeping: boolean } | undefined;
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

/** Where what is typed goes now. */
const modeOf = ({ disabled, keep }: Pick<DirectInputProps, "disabled" | "keep">): TypingMode => !disabled ? "live" : keep?.keeping === true ? "keep" : "off";

/** What becomes of words heard: said to the terminal or to what is kept, or, while neither takes them, waiting for the terminal. With the switch of issue 1165 on nothing is typed by itself later, so they are dropped. */
export const heardGo = (mode: TypingMode, switchedOn: boolean): "say" | "wait" | "drop" => mode !== "off" ? "say" : switchedOn ? "drop" : "wait";

/** Dictated words are shown over the keys while they are heard, and typed once when listening ends, so nothing typed is ever taken back. There they wait for a Return (issue 949). */
function useSpokenWords(input: DirectInput, returned: RefObject<() => void>, props: DirectInputProps): Pick<DirectInputView, "voice" | "heard" | "endVoice"> & { take(): string } {
	const [heard, setHeard] = useState("");
	const words = useRef("");
	const put = (text: string) => {
		words.current = text;
		setHeard(text);
	};
	const flush = () => {
		const said = words.current;
		const go = heardGo(modeOf(props), props.keep !== undefined);
		if (said === "" || go === "wait") return;
		put("");
		if (go === "say") input.say(said);
	};
	const voice = useVoice({
		engine: props.engine, dictation: props.dictation, disabled: props.disabled, text: () => words.current, put,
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
	const clear = () => {
		// Dropped first, or the end of listening would type them behind what Clear sends.
		put("");
		voice.clear();
	};
	const take = () => {
		const said = words.current;
		put("");
		voice.stop();
		return said;
	};
	return { voice: { ...voice, clear }, heard, endVoice, take };
}

/** The Terminal screen's typing (issue 949): ./direct-input.ts over this page's field. */
export function useDirectInput(props: DirectInputProps): DirectInputView {
	const { engine, session, disabled, files, stopListening, stopped } = props;
	const [held, setHeld] = useState<Held>(null);
	const [note, setNote] = useState<string | null>(null);
	const latest = useRef(props);
	latest.current = props;
	const returned = useRef<() => void>(() => undefined);
	const taken = useRef<() => string>(() => "");
	const [input] = useState(() => createDirectInput({
		set: value => setField(latest.current.field.current, value),
		// Through the newest output: a reconnect makes another.
		out: { soon: bytes => latest.current.out.soon(bytes), send: bytes => latest.current.out.send(bytes), flush: () => latest.current.out.flush(), cancel: () => latest.current.out.cancel(), waits: () => latest.current.out.waits() },
		program: () => {
			const { session: now, drawing } = latest.current;
			return { agent: agentRuns(now), bracketed: drawing?.bracketedPaste() === true, applicationCursor: drawing?.applicationCursor() === true, clear: clearBytes(now) };
		},
		files: () => latest.current.files.now(),
		insert: async () => (await latest.current.files.insert(latest.current.session.id)).sent,
		returned: () => returned.current(),
		heard: () => taken.current(),
		typed: sent => latest.current.drawing?.typed(sent),
		held: setHeld,
		tell: setNote,
		kept: () => latest.current.keep?.typing.read(latest.current.session.id) ?? "",
		keep: edit => latest.current.keep?.typing.edit(latest.current.session.id, edit),
		after: afterTimeout,
		now: () => performance.now(),
	} satisfies DirectInputParts));
	const mode = modeOf(props);
	// Before the words heard, which go where the mode says.
	useEffect(() => input.turn(mode), [input, mode]);
	const { take, ...spoken } = useSpokenWords(input, returned, props);
	taken.current = take;
	stopListening.current = spoken.endVoice;
	stopped.current = input.stopped;
	props.moved.current = arrows => {
		// Words heard and not typed yet belong where the cursor is.
		if (!disabled && !spoken.voice.recording && spoken.heard === "") input.move(arrows);
	};
	useEffect(() => {
		if (!disabled) input.filesChanged();
	}, [input, disabled, files.items, files.sending, files.picking]);
	useEffect(() => engine.onTypingLost(id => {
		if (id === session.id) input.lost();
	}), [input, engine, session.id]);
	useEffect(() => () => input.leave(), [input]);
	return { input, held, note, ...spoken };
}
