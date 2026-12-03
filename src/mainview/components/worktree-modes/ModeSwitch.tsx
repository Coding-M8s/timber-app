import { useId, useRef } from "react";

interface ModeSwitchProps {
	/** One per mode, in order, for example "New branch" and "Existing branch". */
	labels: readonly string[];
	/** The position of the selected mode in `labels`. */
	selected: number;
	/** True while a command runs: the mode cannot change under it. */
	disabled: boolean;
	/** A mode was chosen, by a click or tap ("pointer") or from the keyboard ("keys"). */
	onSelect: (index: number, by: PickedBy) => void;
	/** What the choice is about, for a screen reader. */
	label?: string;
	/** The id of a hint that says more about the choice. */
	describedBy?: string;
	/** Per mode, true when that one mode cannot be chosen now. The others stay usable. */
	unavailable?: readonly boolean[];
	/** Per mode, a tooltip, such as why it cannot be chosen now. */
	notes?: readonly (string | null | undefined)[];
}

/** How a mode was chosen on the switch. */
export type PickedBy = "pointer" | "keys";

/**
 * How the click that changed a radio came about: a click or tap counts at
 * least one press in `detail`, while the arrow keys and Space make a click
 * with none. WebKitGTK, the desktop window, hits the label's text and passes
 * the radio a click with none too, so `pressed`, a pointer press on the
 * switch since its last key, also makes it "pointer". A click from a script
 * or assistive technology counts none and has no press, so it reads as
 * "keys" and the keyboard stays on the switch.
 */
export function pickedBy(event: object, pressed = false): PickedBy {
	if (pressed) return "pointer";
	return "detail" in event && typeof event.detail === "number" && event.detail > 0 ? "pointer" : "keys";
}

/**
 * The switch between the modes of the worktree dialog. A group of radio
 * buttons drawn as one segmented control, so Tab reaches it, the arrow keys
 * move the choice, and a screen reader hears one choice out of several.
 */
export function ModeSwitch({ labels, selected, disabled, onSelect, label = "What to make the worktree from", describedBy, unavailable = [], notes = [] }: ModeSwitchProps) {
	const name = useId();
	// A pointer went down on the switch since its last key. Any key forgets it, so a press dragged off a mode does not make the next arrow a click.
	const pressed = useRef(false);
	return (
		<div
			className="mode-switch"
			role="radiogroup"
			aria-label={label}
			aria-describedby={describedBy}
			onPointerDown={() => {
				pressed.current = true;
			}}
			onKeyDown={() => {
				pressed.current = false;
			}}
		>
			{labels.map((label, index) => (
				<label key={label} className={index === selected ? "mode-option selected" : "mode-option"} title={notes[index] ?? undefined}>
					<input
						className="mode-radio"
						type="radio"
						name={name}
						checked={index === selected}
						disabled={disabled || unavailable[index] === true}
						onChange={event => {
							const by = pickedBy(event.nativeEvent, pressed.current);
							pressed.current = false;
							onSelect(index, by);
						}}
					/>
					<span className="mode-label">{label}</span>
				</label>
			))}
		</div>
	);
}
