import type { PointerEvent, ReactNode } from "react";
import { type Held, ROW_KEY_LABELS, ROW_KEY_NAMES, type RowKey } from "../terminal-keys";
import type { Voice } from "../use-voice";
import { KeyboardIcon, MicrophoneIcon } from "./parts";

/** What the Terminal screen's foot is made of, with its field (issue 450) or typed into directly (issue 949): the key row, the microphone, and dictation's line. */

/** Keeps a tap on a key from taking focus off the field, so the phone's keyboard stays up. */
export const keepFocus = (event: PointerEvent) => event.preventDefault();

/** One key of the row. */
export interface BarKey {
	id: string;
	label: string;
	/** What a screen reader says. */
	name: string;
	/** Whether it is held, for a key that holds. */
	pressed?: boolean | undefined;
	press(): void;
}

/** A key of the terminal's own table. */
export const rowKey = (key: RowKey, held: Held, press: (key: RowKey) => void): BarKey => ({
	id: key, label: ROW_KEY_LABELS[key], name: ROW_KEY_NAMES[key], pressed: key === "ctrl" || key === "alt" ? held === key : undefined, press: () => press(key),
});

/** The keys, which scroll sideways, and pinned at the bar's right end, outside the scroller, `children` and the button for the phone's keyboard. */
export function KeyBar({ keys, disabled, keyboardOpen, toggleKeyboard, children }: { keys: readonly BarKey[]; disabled: boolean; keyboardOpen: boolean; toggleKeyboard: () => void; children?: ReactNode }) {
	return (
		<div className="key-bar">
			<div className="key-row" role="toolbar" aria-label="Keys">
				{keys.map(key => (
					<button
						key={key.id}
						type="button"
						className="key"
						data-key={key.id}
						aria-label={key.name}
						aria-pressed={key.pressed}
						disabled={disabled}
						onPointerDown={keepFocus}
						onClick={key.press}
					>
						{key.label}
					</button>
				))}
			</div>
			{children}
			<button
				type="button"
				className="keyboard-toggle"
				aria-label={keyboardOpen ? "Hide keyboard" : "Show keyboard"}
				disabled={disabled}
				onPointerDown={keepFocus}
				onClick={toggleKeyboard}
			>
				<KeyboardIcon open={keyboardOpen} />
			</button>
		</div>
	);
}

/** The microphone, where there is one. */
export function MicrophoneButton({ voice, disabled }: { voice: Voice; disabled: boolean }) {
	if (!voice.offered) return null;
	return (
		<button type="button" className="mic" aria-label={voice.label} aria-pressed={voice.recording} disabled={disabled} onPointerDown={keepFocus} onClick={voice.toggle}>
			<MicrophoneIcon />
		</button>
	);
}

/** What dictation is doing, or what went wrong, over the field. */
export function DictationLine({ voice }: { voice: Voice }) {
	if (voice.line === null) return null;
	return <p className={voice.line.problem ? "dictation-line dictation-problem" : "dictation-line"} role="status">{voice.line.text}</p>;
}
