import { FIND_AND_REPLACE_TEXT } from "../../find-and-replace-format";
import { isMac } from "../../platform";
import { useAppState } from "../../store/react";
import { SettingsGroup, SettingsRows, saveNote, useSectionSave } from "./SettingsSection";

/** Settings, Editor, Find and replace (issue 1661): the one switch. Saved at once, as `LineBlameGroup` is. */
export function FindAndReplaceGroup() {
	const on = useAppState().preferences.findAndReplace;
	const { save, run } = useSectionSave();
	return (
		<SettingsGroup title={FIND_AND_REPLACE_TEXT.group}>
			<SettingsRows>
				<div className="field">
					<label className="check">
						<input type="checkbox" checked={on} onChange={event => void run({ findAndReplace: event.target.checked })} />
						<span className="check-text">
							{FIND_AND_REPLACE_TEXT.label}
							<span className="check-hint">{isMac() ? FIND_AND_REPLACE_TEXT.macHint : FIND_AND_REPLACE_TEXT.hint}</span>
						</span>
					</label>
					{saveNote(save)}
				</div>
			</SettingsRows>
		</SettingsGroup>
	);
}
