import { type ClipboardEvent, type CompositionEvent, type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import type { BrowserClipboard } from "../clipboard";
import { hardwareKey, interrupts } from "../direct-typing";
import { showKeyboard } from "../keyboard";
import { FILLER } from "../typing-field";
import { ROW_KEYS, type RowKey, agentRuns } from "../terminal-keys";
import { type DirectInputProps, type DirectInputView, useDirectInput } from "../use-direct-input";
import { AttachButton, AttachmentPicker, AttachmentTray } from "./Attachments";
import { type BarKey, DictationLine, KeyBar, MicrophoneButton, keepFocus, rowKey } from "./KeyBar";

/**
 * The Terminal screen's foot while the terminal is typed into directly (issue 949, see docs/phone.md): one key row,
 * and over it what dictation, a file, or a Return that waits has to say. The keyboard types into a field nobody sees.
 */
export interface DirectKeysProps extends DirectInputProps {
	keyboardOpen: boolean;
	clipboard: BrowserClipboard | undefined;
	/** Focus the field once, as soon as it takes typing. */
	focusField: boolean | undefined;
}

/** The row's keys in this mode: Ctrl, then Clear and Paste, which only it has, then the others. */
function directKeys({ held }: DirectInputView, clear: () => void, paste: () => void, press: (key: RowKey) => void): BarKey[] {
	return [
		rowKey("ctrl", held, press),
		{ id: "clear", label: "Clear", name: "Clear what is typed", press: clear },
		...ROW_KEYS.filter(key => key !== "ctrl").map(key => rowKey(key, held, press)),
		{ id: "paste", label: "Paste", name: "Paste", press: paste },
	];
}

export function DirectKeys(props: DirectKeysProps) {
	const { disabled, files, field, keyboardOpen, clipboard } = props;
	const view = useDirectInput(props);
	const { input, voice, endVoice } = view;
	const [pasting, setPasting] = useState(false);
	useFocusOnce(field, props.focusField, disabled);

	const press = (key: RowKey) => {
		// As the screen's Stop: the interrupt would clear words typed before it.
		if (key === "ctrl-c") {
			input.press(key);
			return endVoice();
		}
		// The Return's own way ends listening, and waits for words still to come.
		if (key !== "enter") endVoice();
		input.press(key);
	};
	const clear = () => {
		voice.clear();
		input.clear();
	};
	const paste = () => {
		endVoice();
		const read = clipboard?.read?.() ?? null;
		if (read === null) return setPasting(true);
		read.then(text => input.paste(text), () => setPasting(true));
	};
	const attach = () => {
		endVoice();
		files.choose(true);
	};
	const toggleKeyboard = () => {
		if (keyboardOpen) field.current?.blur();
		else showKeyboard(field.current, false);
	};

	return (
		<div className="terminal-input direct-input">
			<DictationLine voice={voice} />
			<Lines heard={view.heard} note={view.note} />
			<AttachmentTray files={files} />
			<KeyBar keys={directKeys(view, clear, paste, press)} disabled={disabled} keyboardOpen={keyboardOpen} toggleKeyboard={toggleKeyboard}>
				<AttachButton files={files} disabled={disabled} open={attach} />
				<MicrophoneButton voice={voice} disabled={disabled} />
			</KeyBar>
			<HiddenField view={view} field={field} disabled={disabled} corrects={agentRuns(props.session)} />
			<AttachmentPicker files={files} />
			{pasting && <PasteSheet onPaste={text => {
				setPasting(false);
				input.paste(text);
			}} onClose={() => setPasting(false)} />}
		</div>
	);
}

/** Focuses the field once, when it is `wanted` and first not `disabled`, and never again while the screen shows. */
export function useFocusOnce(field: RefObject<HTMLElement | null>, wanted: boolean | undefined, disabled: boolean): void {
	const done = useRef(false);
	useEffect(() => {
		if (wanted !== true || disabled || done.current) return;
		done.current = true;
		field.current?.focus({ preventScroll: true });
	}, [field, wanted, disabled]);
}

/** The words heard so far, and what became of a Return or of the last keys. */
export function Lines({ heard, note }: { heard: string; note: string | null }) {
	return (
		<>
			{heard !== "" && <p className="dictation-line direct-heard" role="status">{heard}</p>}
			{note !== null && <p className="dictation-line" data-direct="note" role="status">{note}</p>}
		</>
	);
}

/**
 * The field the keyboard types into: there and focusable, but not seen. 16px, so an iPhone does not zoom to it. Spell
 * check is off, which also keeps an iPhone from curling quotes and joining dashes. The keyboard corrects words for an
 * agent, never in a plain terminal, where it could change a command.
 */
function HiddenField({ view: { input, endVoice }, field, disabled, corrects }: { view: DirectInputView; field: RefObject<HTMLTextAreaElement | null>; disabled: boolean; corrects: boolean }) {
	useFieldRules(field);
	const composed = (event: CompositionEvent<HTMLTextAreaElement>) => input.changed({ value: event.currentTarget.value, composing: false, kind: "" });
	const pasted = (event: ClipboardEvent) => {
		event.preventDefault();
		endVoice();
		input.paste(event.clipboardData.getData("text/plain"));
	};
	const keyDown = (event: KeyboardEvent) => {
		if (hardwareKey(event.nativeEvent) === null) return;
		event.preventDefault();
		const type = () => input.keyDown(event.nativeEvent);
		// As the row's ^C: the interrupt goes before the words heard.
		for (const step of interrupts(event) ? [type, endVoice] : [endVoice, type]) step();
	};
	return (
		<>
			<label className="visually-hidden" htmlFor="terminal-typing">Type into the terminal</label>
			<textarea
				id="terminal-typing"
				ref={field}
				className="direct-field"
				defaultValue={FILLER}
				disabled={disabled}
				rows={1}
				autoCapitalize="off"
				autoCorrect={corrects ? "on" : "off"}
				autoComplete="off"
				spellCheck={false}
				enterKeyHint="enter"
				onFocus={input.focused}
				onKeyDown={keyDown}
				onPaste={pasted}
				onCompositionEnd={composed}
				onInput={event => {
					const { inputType, isComposing } = event.nativeEvent as InputEvent;
					input.changed({ value: event.currentTarget.value, composing: isComposing, kind: inputType });
					// After the change was read: the words heard until now are put in the field too.
					endVoice();
				}}
			/>
		</>
	);
}

/** The caret stays at the field's end, where the terminal's cursor is, and the phone's undo changes nothing the terminal could follow. */
function useFieldRules(field: RefObject<HTMLTextAreaElement | null>): void {
	useEffect(() => {
		const typed = field.current;
		if (typed === null) return;
		let composing = false;
		const mark = (event: Event) => void (composing = event.type !== "compositionend");
		const toEnd = () => {
			const { length } = typed.value;
			if (composing || document.activeElement !== typed || typed.selectionStart === length) return;
			typed.setSelectionRange(length, length);
		};
		const noUndo = (event: InputEvent) => {
			if (event.inputType.startsWith("history")) event.preventDefault();
		};
		typed.addEventListener("compositionstart", mark);
		typed.addEventListener("compositionend", mark);
		typed.addEventListener("beforeinput", noUndo);
		document.addEventListener("selectionchange", toEnd);
		return () => {
			typed.removeEventListener("compositionstart", mark);
			typed.removeEventListener("compositionend", mark);
			typed.removeEventListener("beforeinput", noUndo);
			document.removeEventListener("selectionchange", toEnd);
		};
	}, [field]);
}

/** Where the page may not read the clipboard, as over plain http: a box to paste into by hand. */
function PasteSheet({ onPaste, onClose }: { onPaste: (text: string) => void; onClose: () => void }) {
	const [text, setText] = useState("");
	return (
		<div className="sheet-backdrop" data-sheet="paste">
			<div className="sheet" role="dialog" aria-label="Paste">
				<h2 className="sheet-title">Paste</h2>
				<p className="sheet-note">This browser does not let the page read the clipboard, so press and hold the box to paste into it.</p>
				<textarea id="paste-box" className="copy-box" value={text} rows={6} aria-label="Text to paste" onChange={event => setText(event.target.value)} />
				<button type="button" className="button-main" data-action="paste" disabled={text === ""} onPointerDown={keepFocus} onClick={() => onPaste(text)}>Put it in the terminal</button>
				<button type="button" className="button-second" data-action="cancel" onClick={onClose}>Cancel</button>
			</div>
		</div>
	);
}
