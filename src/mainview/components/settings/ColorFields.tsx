import type { ReactNode } from "react";

/** A group of colors a person can change: a picker each, and one button for the defaults. */
export function ColorFields<Key extends string>({ legend, keys, labels, values, sample, reset, disabled, hint, problem, onPick, onReset }: {
	legend: string;
	keys: readonly Key[];
	labels: Readonly<Record<Key, string>>;
	/** What each picker shows, as `#rrggbb`. */
	values: Readonly<Record<Key, string>>;
	/** Drawn beside a color's name. */
	sample?: (key: Key) => ReactNode;
	/** The words of the button, and whether there is nothing to reset. */
	reset: { label: string; unchanged: boolean };
	disabled?: boolean;
	hint?: string;
	/** Why the last save failed, or null. */
	problem: string | null;
	onPick: (key: Key, color: string) => void;
	onReset: () => void;
}) {
	return (
		<fieldset className="settings-choice" disabled={disabled}>
			<legend className="field-label">{legend}</legend>
			{keys.map(key => (
				<label key={key} className="plan-limits-color">
					<input className="theme-color-picker" type="color" value={values[key]} onInput={event => onPick(key, event.currentTarget.value)} />
					<span className="field-label">{labels[key]}</span>
					{sample?.(key)}
				</label>
			))}
			<button type="button" className="button" disabled={reset.unchanged} onClick={onReset}>{reset.label}</button>
			{hint !== undefined && <span className="field-hint">{hint}</span>}
			{problem !== null && <p className="field-hint error" role="alert">{problem}</p>}
		</fieldset>
	);
}
