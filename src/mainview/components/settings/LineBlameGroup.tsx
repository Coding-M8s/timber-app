import { useAppState } from "../../store/react";
import { LINE_BLAME_TEXT } from "../../line-blame-format";
import { SettingsGroup, SettingsRows, saveNote, useSectionSave } from "./SettingsSection";

/**
 * Settings, Editor, File tabs: whether the status line of a file tab shows
 * who last changed the cursor's line (issue 856). Saved at once, apart from
 * the section's Save, which an unreadable command above holds.
 */
export function LineBlameGroup() {
	const shown = useAppState().preferences.showLineBlame;
	const { save, run } = useSectionSave();
	return (
		<SettingsGroup title={LINE_BLAME_TEXT.group}>
			<SettingsRows>
				<div className="field">
					<label className="check">
						<input type="checkbox" checked={shown} onChange={event => void run({ showLineBlame: event.target.checked })} />
						<span className="check-text">
							{LINE_BLAME_TEXT.label}
							<span className="check-hint">{LINE_BLAME_TEXT.hint}</span>
						</span>
					</label>
					{saveNote(save)}
				</div>
			</SettingsRows>
		</SettingsGroup>
	);
}
