import { type CSSProperties, type KeyboardEvent, type PointerEvent, useId, useRef, useState } from "react";
import { BUILT_IN_THEMES } from "../../shared/builtin-themes";
import { type CustomTagColor, TAG_COLOR_NUMBERS, type TagColor, describeTagColor, isCustomTagColor } from "../../shared/worktree-tags";
import {
	ANY_COLOR_SWATCH,
	COLOR_PICKER_HEX_LABEL,
	COLOR_PICKER_HUE_LABEL,
	COLOR_PICKER_SQUARE_LABEL,
	CUSTOM_COLOR_LABEL,
	DEFAULT_CUSTOM_COLOR,
	HUE_STRIP_BACKGROUND,
	type Hsv,
	customColorNotes,
	describeSv,
	hexToHsv,
	hsvToHex,
	pointToSv,
	readHexInput,
	squareBackground,
	stepSv,
} from "../color-picker-format";
import { TagSwatch } from "./TagSwatch";

interface ColorPickerProps {
	value: CustomTagColor;
	onChange: (color: CustomTagColor) => void;
	/** What the picker is for, such as "Color of Review". */
	label: string;
}

/**
 * A color picked freely (issue 531): a square of saturation and
 * brightness, a strip of hues, and the color in hex. The square takes the
 * pointer and the arrows; the strip is a native range, so it takes the keys
 * of one; the hex field takes a color as it is typed.
 */
export function ColorPicker({ value, onChange, label }: ColorPickerProps) {
	// The hue is kept apart from the color, so a gray or black does not lose it.
	const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value));
	const [typed, setTyped] = useState<string | null>(null);
	const square = useRef<HTMLDivElement>(null);
	const hexId = useId();
	const shown = hsvToHex(hsv) === value ? hsv : hexToHsv(value, hsv.h);

	const pick = (next: Hsv) => {
		setHsv(next);
		setTyped(null);
		const color = hsvToHex(next);
		if (color !== value) onChange(color);
	};
	const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
		const box = square.current?.getBoundingClientRect();
		if (box) pick({ ...shown, ...pointToSv(event.clientX, event.clientY, box) });
	};
	const onSquareKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const next = stepSv(shown, event.key, event.shiftKey);
		if (next === null) return;
		event.preventDefault();
		pick(next);
	};

	return (
		<div className="color-picker" role="group" aria-label={label}>
			<div
				ref={square}
				className="color-picker-square"
				style={{ background: squareBackground(shown.h) }}
				role="slider"
				tabIndex={0}
				aria-label={COLOR_PICKER_SQUARE_LABEL}
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={Math.round(shown.s * 100)}
				aria-valuetext={describeSv(shown)}
				onPointerDown={event => {
					event.currentTarget.setPointerCapture?.(event.pointerId);
					event.currentTarget.focus();
					fromPointer(event);
				}}
				onPointerMove={event => {
					if (event.currentTarget.hasPointerCapture?.(event.pointerId)) fromPointer(event);
				}}
				onKeyDown={onSquareKeyDown}
			>
				<span className="color-picker-thumb" style={{ left: `${shown.s * 100}%`, top: `${(1 - shown.v) * 100}%`, background: value }} aria-hidden="true" />
			</div>
			<input
				type="range"
				className="color-picker-hue"
				style={{ background: HUE_STRIP_BACKGROUND }}
				aria-label={COLOR_PICKER_HUE_LABEL}
				min={0}
				max={359}
				value={Math.round(shown.h) % 360}
				onChange={event => pick({ ...shown, h: Number(event.target.value) })}
			/>
			<div className="color-picker-hex">
				<label className="field-label" htmlFor={hexId}>{COLOR_PICKER_HEX_LABEL}</label>
				<input
					id={hexId}
					className="field-input"
					value={typed ?? value}
					aria-invalid={typed !== null && readHexInput(typed) === null}
					maxLength={7}
					autoComplete="off"
					spellCheck={false}
					onChange={event => {
						setTyped(event.target.value);
						const color = readHexInput(event.target.value);
						if (color !== null && color !== value) {
							setHsv(hexToHsv(color, shown.h));
							onChange(color);
						}
					}}
					onBlur={() => setTyped(null)}
				/>
			</div>
		</div>
	);
}

interface TagColorChoiceProps {
	/** The color chosen, or null for none where none can be chosen. */
	color: TagColor | null;
	onChange: (color: TagColor | null) => void;
	/** What is being colored, such as "Review" or "the header of timber". */
	label: string;
	/** Offer No color too, as a header's color does. */
	allowNone?: boolean;
	/** Show the picker from the start, as the dialog a header's Custom... opens does. */
	startOpen?: boolean;
}

/** The theme's five colors, and No color where it can be chosen, as a native radio group. */
function ThemeColorRadios({ color, onChange, label, allowNone }: Pick<TagColorChoiceProps, "color" | "onChange" | "label"> & { allowNone: boolean }) {
	const name = useId();
	const radio = (choice: TagColor | null, description: string) => (
		<label key={choice ?? "none"} className="tag-color" title={description}>
			<input type="radio" name={name} checked={color === choice} aria-label={description} onChange={() => onChange(choice)} />
			<TagSwatch color={choice} />
		</label>
	);
	return (
		<div className="tag-colors" role="radiogroup" aria-label={`Color of ${label}`}>
			{TAG_COLOR_NUMBERS.map(theme => radio(theme, describeTagColor(theme)))}
			{allowNone && radio(null, "No color")}
		</div>
	);
}

interface CustomColorPanelProps {
	id: string;
	color: CustomTagColor;
	/** The custom color chosen, for the notes; null while a theme color is. */
	chosen: CustomTagColor | null;
	onChange: (color: CustomTagColor) => void;
	label: string;
	onClose: () => void;
}

/** The picker under Custom, with notes on how the color shows in the built-in themes. Escape puts it away, and not the dialog it is in. */
function CustomColorPanel({ id, color, chosen, onChange, label, onClose }: CustomColorPanelProps) {
	const notesId = useId();
	const notes = chosen === null ? [] : customColorNotes(chosen, BUILT_IN_THEMES);
	return (
		<div
			id={id}
			className="tag-color-panel"
			aria-describedby={notes.length > 0 ? notesId : undefined}
			onKeyDown={event => {
				if (event.key !== "Escape") return;
				event.preventDefault();
				event.stopPropagation();
				onClose();
			}}
		>
			<ColorPicker value={color} onChange={onChange} label={`Custom color of ${label}`} />
			{notes.length > 0 && <p id={notesId} className="field-hint tag-color-notes" role="status">{notes.join(" ")}</p>}
		</div>
	);
}

/**
 * The colors a tag or a header can take (issues 409 and 531): the theme's
 * five as a native radio group, then Custom, which shows the color picker
 * under them, with notes on how the color shows in the built-in themes.
 * Settings, Tags, and a header's color dialog both use it.
 */
export function TagColorChoice({ color, onChange, label, allowNone = false, startOpen = false }: TagColorChoiceProps) {
	const panelId = useId();
	const [open, setOpen] = useState(startOpen);
	const customButton = useRef<HTMLButtonElement>(null);
	const custom = isCustomTagColor(color) ? color : null;
	// The last color picked, so closing and opening the picker again starts from it.
	const [lastCustom, setLastCustom] = useState<CustomTagColor>(custom ?? DEFAULT_CUSTOM_COLOR);
	const pickerColor = custom ?? lastCustom;
	const toggle = () => {
		// Opening the picker picks its color, as a press on Custom chooses it.
		if (!open && custom === null) onChange(pickerColor);
		setOpen(!open);
	};
	return (
		<div className="tag-color-choice">
			<ThemeColorRadios color={color} onChange={onChange} label={label} allowNone={allowNone} />
			<button
				ref={customButton}
				type="button"
				className={custom === null ? "button quiet tag-color-custom" : "button quiet tag-color-custom chosen"}
				aria-expanded={open}
				aria-controls={open ? panelId : undefined}
				aria-pressed={custom !== null}
				title={custom === null ? "Pick a color of your own" : describeTagColor(custom)}
				style={{ "--custom-swatch": custom ?? ANY_COLOR_SWATCH } as CSSProperties}
				onClick={toggle}
			>
				{CUSTOM_COLOR_LABEL}
			</button>
			{open && (
				<CustomColorPanel
					id={panelId}
					color={pickerColor}
					chosen={custom}
					label={label}
					onChange={next => {
						setLastCustom(next);
						onChange(next);
					}}
					onClose={() => {
						// The keyboard goes back to Custom.
						setOpen(false);
						customButton.current?.focus();
					}}
				/>
			)}
		</div>
	);
}
