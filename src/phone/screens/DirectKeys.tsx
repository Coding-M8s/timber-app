import { type ClipboardEvent, type CompositionEvent, type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { agentRuns } from "../../shared/terminal";
import type { BrowserClipboard } from "../clipboard";
import { hardwareKey, interrupts } from "../direct-typing";
import { showKeyboard } from "../keyboard";
import type { TextSizeStore } from "../platform";
import { FILLER } from "../typing-field";
import type { FootKey, RowKey } from "../terminal-keys";
import type { DirectInput } from "../direct-input";
import { type DirectInputProps, type DirectInputView, useDirectInput } from "../use-direct-input";
import { ArrangedKeyBar } from "./ArrangedKeyBar";
import { KeptLine } from "./KeptLine";
import { AttachButton, AttachmentPicker, AttachmentTray } from "./Attachments";
import { GearIcon } from "./parts";
import { useSettingsOpener } from "../use-settings-over";
import { DictationLine, KeyboardButton, KeyButton, MicrophoneButton, TerminalKey, keepFocus } from "./KeyBar";

/**
 * The Terminal screen's foot (issues 949 and 1157, see docs/phone.md): one key row,
 * and over it what dictation, a file, or a Return that waits has to say. The keyboard types into a field nobody sees.
 */
export interface DirectKeysProps extends DirectInputProps {
	keyboardOpen: boolean;
	clipboard: BrowserClipboard | undefined;
	/** Focus the field once, as soon as it takes typing. */
	focusField: boolean | undefined;
	/** Where this phone keeps its key row (issue 1158). */
	keyRow?: TextSizeStore | undefined;
}

export function DirectKeys(props: DirectKeysProps) {
	const { disabled, files, field, keyboardOpen, clipboard } = props;
	const view = useDirectInput(props);
	const { input, voice, endVoice } = view;
	const [pasting, setPasting] = useState(false);
	const opener = useSettingsOpener();
	// The keyboard stays up while what is typed is kept (issue 1165).
	const noTyping = disabled && props.keep?.keeping !== true;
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
		// The keyboard goes, or it would lie over the sheet.
		const byHand = () => {
			field.current?.blur();
			setPasting(true);
		};
		const read = clipboard?.read?.() ?? null;
		if (read === null) return byHand();
		read.then(text => input.paste(text), byHand);
	};
	const attach = () => {
		endVoice();
		field.current?.blur();
		files.choose(true);
	};
	const settings = () => {
		endVoice();
		opener?.open();
	};
	const toggleKeyboard = () => {
		if (keyboardOpen) field.current?.blur();
		else showKeyboard(field.current, false);
	};
	// While the keys are arranged nothing may be typed: the words heard go in first, Ctrl or Alt is let go, and the keyboard goes.
	const arrange = () => {
		endVoice();
		input.release();
		field.current?.blur();
	};
	const others: Record<Exclude<FootKey, RowKey>, ReactNode> = {
		attach: <AttachButton files={files} disabled={disabled} open={attach} />,
		voice: <MicrophoneButton voice={voice} disabled={disabled} />,
		clear: <KeyButton id="clear" label="Clear" name="Clear what is typed" disabled={disabled} press={clear} />,
		paste: <KeyButton id="paste" label="Paste" name="Paste" disabled={disabled} press={paste} />,
		keyboard: <KeyboardButton open={keyboardOpen} disabled={noTyping} toggle={toggleKeyboard} />,
		// Also while the terminal takes no input.
		settings: opener === null ? null : <KeyButton id="settings" label={<GearIcon />} name="Settings" disabled={false} press={settings} />,
	};
	const isOther = (key: FootKey): key is keyof typeof others => key in others;

	return (
		<div className="terminal-input">
			{props.keep !== undefined && <KeptLine typing={props.keep.typing} session={props.session.id} send={disabled ? null : words => {
				endVoice();
				input.sendKept(words);
			}} />}
			<DictationLine voice={voice} />
			<Lines heard={view.heard} note={view.note} />
			<AttachmentTray files={files} />
			<ArrangedKeyBar store={props.keyRow} dictates={voice.offered} disabled={disabled} begin={arrange} draw={key => isOther(key) ? others[key] : <TerminalKey id={key} held={view.held} disabled={disabled} press={press} />} />
			<HiddenField view={view} field={field} disabled={noTyping} corrects={agentRuns(props.session)} />
			<AttachmentPicker files={files} />
			{pasting && <PasteSheet onPaste={text => {
				setPasting(false);
				input.paste(text);
			}} onClose={() => setPasting(false)} />}
		</div>
	);
}

/** Focuses the field once, when it is `wanted` and first not `disabled`, and never again while the screen shows. */
function useFocusOnce(field: RefObject<HTMLElement | null>, wanted: boolean | undefined, disabled: boolean): void {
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
	useFieldRules(field, input);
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
		<textarea
			id="terminal-typing"
			aria-label="Type into the terminal"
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
				// Letters took the words heard until now before them. After Backspaces they go in here.
				endVoice();
			}}
		/>
	);
}

/** The caret stays at the field's end, where the terminal's cursor is, and the phone's undo changes nothing the terminal could follow. */
function useFieldRules(field: RefObject<HTMLTextAreaElement | null>, input: DirectInput): void {
	useEffect(() => {
		const typed = field.current;
		if (typed === null) return;
		let composing = false;
		const mark = (event: Event) => void (composing = event.type !== "compositionend");
		const toEnd = () => {
			const { length } = typed.value;
			if (composing || document.activeElement !== typed || !input.strayed(typed.selectionStart, typed.selectionEnd, length)) return;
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
	}, [field, input]);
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
