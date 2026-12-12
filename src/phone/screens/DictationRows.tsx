import { type KeyboardEvent, useState } from "react";
import { type DictationSettings, QUIET_MAX, QUIET_MIN, quietSecondsFrom, readDictationSettings, serializeDictationSettings } from "../dictation";
import type { BrowserDictation } from "../platform";

/**
 * The phone's own dictation settings (issue 461, see docs/phone.md), under "Notify this phone" on the Workspace
 * screen: send the words after a pause or keep them in the field, and how long the pause is, by slider or typed in
 * a box. Kept on the phone, so every change is written at once. Shown only where dictation is available.
 */
export function DictationRows({ dictation }: { dictation: BrowserDictation | undefined }) {
	if (dictation === undefined || !dictation.available()) return null;
	return <Rows dictation={dictation} />;
}

function Rows({ dictation }: { dictation: BrowserDictation }) {
	const [settings, setSettings] = useState<DictationSettings>(() => readDictationSettings(dictation.settings.get()));
	const [box, setBox] = useState(() => String(settings.quietSeconds));
	const save = (next: DictationSettings) => {
		setSettings(next);
		dictation.settings.set(serializeDictationSettings(next));
	};
	const sending = settings.whenQuiet === "send";
	const setSeconds = (seconds: number) => {
		save({ ...settings, quietSeconds: seconds });
		setBox(String(seconds));
	};
	// The box saves when it loses focus or on Enter, and shows the number as it was kept; text that is no number goes back.
	const commit = () => setSeconds(quietSecondsFrom(box, settings.quietSeconds));
	const enterKey = (event: KeyboardEvent) => {
		if (event.key !== "Enter") return;
		event.preventDefault();
		commit();
	};

	return (
		<section className="push-row dictation-rows" data-dictation="settings">
			<div className="push-line">
				<div className="push-text">
					<span className="push-title" id="dictation-send-title">Send dictated words after a pause</span>
					<span className="push-note">Off: the words stay in the field until Enter.</span>
				</div>
				<button
					type="button"
					role="switch"
					className="switch"
					aria-labelledby="dictation-send-title"
					aria-checked={sending}
					onClick={() => save({ ...settings, whenQuiet: sending ? "keep" : "send" })}
				/>
			</div>
			<div className="dictation-pause">
				<label className="push-title" htmlFor="dictation-slider">{sending ? "Pause before sending" : "Pause before listening stops"}</label>
				<div className="dictation-control">
					<input
						id="dictation-slider"
						className="dictation-slider"
						type="range"
						min={QUIET_MIN}
						max={QUIET_MAX}
						step="0.25"
						value={settings.quietSeconds}
						onChange={event => setSeconds(quietSecondsFrom(event.target.value, settings.quietSeconds))}
					/>
					<label className="visually-hidden" htmlFor="dictation-seconds">Pause in seconds</label>
					<input
						id="dictation-seconds"
						className="dictation-box"
						type="text"
						inputMode="decimal"
						autoComplete="off"
						value={box}
						onChange={event => setBox(event.target.value)}
						onBlur={commit}
						onKeyDown={enterKey}
					/>
					<span className="dictation-unit" aria-hidden="true">seconds</span>
				</div>
			</div>
		</section>
	);
}
