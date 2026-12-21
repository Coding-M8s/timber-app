import { type KeyboardEvent, useState } from "react";
import { type DictationSettings, QUIET_MAX, QUIET_MIN, dictationEngine, quietSecondsFrom, readDictationSettings, serializeDictationSettings } from "../dictation";
import type { BrowserDictation } from "../platform";

/**
 * The phone's own dictation settings (issue 461, see docs/phone.md), under "Notify this phone" on the Settings
 * screen: send the words after a pause or keep them in the field, and how long the pause is, by slider or typed in
 * a box. Kept on the phone, so every change is written at once. Shown only where dictation is available. Last, where
 * the page can record, the switch that has the desktop turn speech into words (issue 829), off at first. A browser that
 * cannot hear speech itself shows only that switch until it is on.
 */
export function DictationRows({ dictation }: { dictation: BrowserDictation | undefined }) {
	if (dictation === undefined || !(dictation.available() || dictation.canRecord())) return null;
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
	const setThroughDesktop = (on: boolean) => {
		const { throughDesktop: _, ...rest } = settings;
		save(on ? { ...rest, throughDesktop: true } : rest);
	};

	const pauseRows = () => (
		<>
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
		</>
	);

	return (
		<section className="push-row dictation-rows" data-dictation="settings">
			{dictationEngine(settings, { browser: dictation.available(), record: dictation.canRecord() }) !== null && pauseRows()}
			{dictation.canRecord() && <DesktopRow on={settings.throughDesktop === true} onChange={setThroughDesktop} />}
		</section>
	);
}

/** Who turns speech into words: this browser, or the desktop. */
function DesktopRow({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
	return (
		<div className="push-line" data-dictation="desktop">
			<div className="push-text">
				<span className="push-title" id="dictation-desktop-title">Dictate through the desktop</span>
				<span className="push-note">The microphone button records, and the desktop turns it into words. Turn on Speech to text there first, in Settings, Speech.</span>
			</div>
			<button type="button" role="switch" className="switch" aria-labelledby="dictation-desktop-title" aria-checked={on} onClick={() => onChange(!on)} />
		</div>
	);
}
