import { useId } from "react";
import { type SpeechStatus, downloadPercent } from "../../../shared/speech";
import { SPEECH_TEXT, type SpeechModelAction, speechActions, speechStatusText } from "../../speech-format";
import { useAppState, useStore } from "../../store/react";
import { type SectionSave, SettingsGroup, SettingsPage, SettingsRows, saveNote, useSectionSave } from "./SettingsSection";

export interface SpeechSectionViewProps {
	on: boolean;
	status: SpeechStatus;
	save: SectionSave;
	onSwitch: (on: boolean) => void;
	onModel: (what: SpeechModelAction) => void;
}

/** The Speech section as drawn from its data, so it can be tested without a window. */
export function SpeechSectionView({ on, status, save, onSwitch, onModel }: SpeechSectionViewProps) {
	const hintId = useId();
	const actions = speechActions(status);
	const percent = status.kind === "downloading" ? downloadPercent(status.received, status.total) : null;
	return (
		<SettingsPage title="Speech" description={SPEECH_TEXT.description}>
			<SettingsGroup title={SPEECH_TEXT.group} description={SPEECH_TEXT.groupDescription}>
				<SettingsRows>
					<div className="field">
						<label className="check">
							<input type="checkbox" role="switch" checked={on} aria-describedby={hintId} onChange={event => onSwitch(event.target.checked)} />
							<span className="check-text">{SPEECH_TEXT.label}</span>
						</label>
						<span id={hintId} className="field-hint">{SPEECH_TEXT.hint}</span>
						{saveNote(save)}
					</div>
				</SettingsRows>
			</SettingsGroup>
			<SettingsGroup title={SPEECH_TEXT.modelGroup}>
				<SettingsRows>
					<div className="field">
						<span className="field-label">{SPEECH_TEXT.model}</span>
						<span className="field-hint">{SPEECH_TEXT.modelNote}</span>
						{/* Drawn while it downloads too, but said aloud only when the state changes, not at each percent. */}
						<span className={status.kind === "failed" ? "field-hint error" : "field-hint"} role={percent === null ? "status" : undefined}>{speechStatusText(status)}</span>
						{percent !== null && (
							<span className="speech-progress" role="progressbar" aria-label={SPEECH_TEXT.progress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
								<span style={{ width: `${percent}%` }} />
							</span>
						)}
						{actions.length > 0 && (
							<div className="button-row">
								{actions.map(({ what, label }) => <button key={what} type="button" className="button" onClick={() => onModel(what)}>{label}</button>)}
							</div>
						)}
					</div>
				</SettingsRows>
			</SettingsGroup>
		</SettingsPage>
	);
}

/**
 * Settings, Speech (issue 922): the switch, off at first and saved at once,
 * and the speech model with its size and license, to download, stop, or
 * remove. The model can be removed while the switch is off.
 */
export function SpeechSection() {
	const store = useStore();
	const { preferences, speech } = useAppState();
	const { save, run } = useSectionSave();
	return (
		<SpeechSectionView
			on={preferences.speechToText}
			status={speech}
			save={save}
			onSwitch={on => void run({ speechToText: on })}
			onModel={what => void store.changeSpeechModel(what)}
		/>
	);
}
