import { Fragment, type PointerEvent, type ReactNode } from "react";
import { FOOT_KEYS, type FootKey, type Held, ROW_KEY_LABELS, ROW_KEY_NAMES, type RowKey } from "../terminal-keys";
import type { Voice } from "../use-voice";
import { KeyboardIcon, MicrophoneIcon } from "./parts";

/** What the Terminal screen's foot is made of: the one key row (issue 1157), its buttons, and dictation's line. */

/** Keeps a tap on a key from taking focus off the hidden field, so the phone's keyboard stays up. */
export const keepFocus = (event: PointerEvent) => event.preventDefault();

interface KeyButtonProps {
	id: string;
	label: string;
	/** What a screen reader says. */
	name: string;
	disabled: boolean;
	/** Whether it is held, for a key that holds. */
	pressed?: boolean | undefined;
	press: () => void;
}

/** One key with a word or a sign on it. */
export function KeyButton({ id, label, name, disabled, pressed, press }: KeyButtonProps) {
	return <button type="button" className="key" data-key={id} aria-label={name} aria-pressed={pressed} disabled={disabled} onPointerDown={keepFocus} onClick={press}>{label}</button>;
}

/** A key of the terminal's own table. */
export function TerminalKey({ id, held, disabled, press }: { id: RowKey; held: Held; disabled: boolean; press: (key: RowKey) => void }) {
	return <KeyButton id={id} label={ROW_KEY_LABELS[id]} name={ROW_KEY_NAMES[id]} pressed={id === "ctrl" || id === "alt" ? held === id : undefined} disabled={disabled} press={() => press(id)} />;
}

/** The row, as `FOOT_KEYS` lists it: all but the last scroll sideways, and the last stays in place at the right end. */
export function KeyBar({ draw }: { draw: (key: FootKey) => ReactNode }) {
	return (
		<div className="key-bar">
			<div className="key-row" role="toolbar" aria-label="Keys">
				{FOOT_KEYS.slice(0, -1).map(key => <Fragment key={key}>{draw(key)}</Fragment>)}
			</div>
			{FOOT_KEYS.slice(-1).map(key => <Fragment key={key}>{draw(key)}</Fragment>)}
		</div>
	);
}

/** Shows or hides the phone's keyboard. */
export function KeyboardButton({ open, disabled, toggle }: { open: boolean; disabled: boolean; toggle: () => void }) {
	return (
		<button type="button" className="keyboard-toggle" aria-label={open ? "Hide keyboard" : "Show keyboard"} disabled={disabled} onPointerDown={keepFocus} onClick={toggle}>
			<KeyboardIcon open={open} />
		</button>
	);
}

/** The microphone, where there is one. While it is busy it stays in sight as the row scrolls, since a tap on it is what ends that. */
export function MicrophoneButton({ voice, disabled }: { voice: Voice; disabled: boolean }) {
	if (!voice.offered) return null;
	return (
		<button type="button" className="mic" data-busy={voice.busy || undefined} aria-label={voice.label} aria-pressed={voice.recording} disabled={disabled} onPointerDown={keepFocus} onClick={voice.toggle}>
			<MicrophoneIcon />
		</button>
	);
}

/** What dictation is doing, or what went wrong, over the keys. */
export function DictationLine({ voice }: { voice: Voice }) {
	if (voice.line === null) return null;
	return <p className={voice.line.problem ? "dictation-line dictation-problem" : "dictation-line"} role="status">{voice.line.text}</p>;
}
