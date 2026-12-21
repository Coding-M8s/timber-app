import { FILE_OPENS_IN } from "../../../shared/preferences";
import { useAppState } from "../../store/react";
import { FILE_OPENS_LABELS, FILE_OPENS_TEXT } from "../../file-opens-format";
import { SettingsGroup, SettingsRows, saveNote, useSectionSave } from "./SettingsSection";

/**
 * Settings, Editor, Opening a file: whether a single click or a quick open
 * pick replaces the preview tab or keeps a tab of its own (issue 910). Saved
 * at once, and it applies to the next file opened.
 */
export function FileOpensGroup() {
	const chosen = useAppState().preferences.fileOpensIn;
	const { save, run } = useSectionSave();
	return (
		<SettingsGroup title={FILE_OPENS_TEXT.group}>
			<SettingsRows>
				<div className="field">
					<fieldset className="settings-choice" aria-describedby="file-opens-hint">
						<legend className="field-label">{FILE_OPENS_TEXT.legend}</legend>
						{FILE_OPENS_IN.map(choice => (
							<label key={choice} className="check">
								<input type="radio" name="file-opens-in" value={choice} checked={chosen === choice} onChange={() => void run({ fileOpensIn: choice })} />
								<span className="check-text">{FILE_OPENS_LABELS[choice]}</span>
							</label>
						))}
					</fieldset>
					<span id="file-opens-hint" className="field-hint">{FILE_OPENS_TEXT.hint}</span>
					{saveNote(save)}
				</div>
			</SettingsRows>
		</SettingsGroup>
	);
}
