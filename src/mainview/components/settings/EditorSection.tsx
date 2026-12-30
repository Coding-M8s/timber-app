import { type ReactNode, useId } from "react";
import type { EditorSetting } from "../../../shared/editor";
import {
	EDITOR_CHOICES, EDITOR_SECTION_TEXT, type EditorChoice, type EditorDraft, chooseEditor, draftOf, editEditor, editorDraftModel, previewDescription,
} from "../../editor-format";
import { isWindows } from "../../platform";
import { useAppState } from "../../store/react";
import { FindAndReplaceGroup } from "./FindAndReplaceGroup";
import { FileOpensGroup } from "./FileOpensGroup";
import { LineBlameGroup } from "./LineBlameGroup";
import { SettingsLinks } from "./SettingsLinks";
import { FieldNote, type SectionSave, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

export interface EditorSectionViewProps {
	draft: EditorDraft;
	saved: EditorSetting | null;
	save: SectionSave;
	onChoose: (choice: EditorChoice) => void;
	onEdit: (change: { command?: string; terminal?: boolean }) => void;
	onSave: () => void;
	/** The last groups, which save by themselves, for this app's own file tabs. */
	fileTabs?: ReactNode;
	/** Whether the window runs on Windows, for the example folder and what runs in place of a launcher there. */
	windows?: boolean;
}

/**
 * The Editor section as drawn from its data, so it can be tested without a
 * window. Three groups (issue 594): Editor, the choice and where Timber's
 * own editor is set; Command, the command and whether it runs in a
 * terminal, with what is wrong with the command, or what to do, in place of
 * its hint; and Preview, the exact command for an example worktree. With
 * None chosen, Command and Preview are left out, and Preview is too while
 * the command is empty or cannot be read. `fileTabs`, the Opening a file
 * (issue 910), File tabs (issue 856), and Find and replace (issue 1661)
 * groups, comes last.
 */
export function EditorSectionView({ draft, saved, save, onChoose, onEdit, onSave, fileTabs, windows = false }: EditorSectionViewProps) {
	const commandId = useId();
	const commandNoteId = useId();
	const noneHintId = useId();
	const exampleNoteId = useId();
	const model = editorDraftModel(draft, saved, windows);
	const none = draft.choice === "none";
	return (
		<SettingsSection
			title="Editor"
			description={EDITOR_SECTION_TEXT.description}
			save={save}
			canSave={model.canSave}
			onSave={onSave}
		>
			<SettingsGroup title="Editor">
				<SettingsRows>
					<div className="field">
						<fieldset className="settings-choice" aria-describedby={none ? noneHintId : undefined}>
							<legend className="field-label">Editor</legend>
							{EDITOR_CHOICES.map(option => (
								<label key={option.id} className="check">
									<input type="radio" name="editor-choice" value={option.id} checked={draft.choice === option.id} onChange={() => onChoose(option.id)} />
									<span className="check-text">{option.label}</span>
								</label>
							))}
						</fieldset>
						{none && <span id={noneHintId} className="field-hint">{EDITOR_SECTION_TEXT.noneHint}</span>}
					</div>
					<div className="field">
						<span className="field-hint">{EDITOR_SECTION_TEXT.timberNote}</span>
						<SettingsLinks label={EDITOR_SECTION_TEXT.timberLinks} sections={["machine", "repository"]} />
					</div>
				</SettingsRows>
			</SettingsGroup>
			{!none && (
				<SettingsGroup title="Command">
					<SettingsRows>
						<div className="field">
							<label className="field-label" htmlFor={commandId}>Command</label>
							<input
								id={commandId}
								className="field-input mono"
								type="text"
								spellCheck={false}
								autoComplete="off"
								aria-describedby={commandNoteId}
								aria-invalid={model.error !== null}
								value={draft.command}
								onChange={event => onEdit({ command: event.target.value })}
							/>
							<FieldNote id={commandNoteId} error={model.error} warning={model.warning} hint={model.hint ?? EDITOR_SECTION_TEXT.commandHint} alert />
						</div>
						<label className="check">
							<input type="checkbox" checked={draft.terminal} onChange={event => onEdit({ terminal: event.target.checked })} />
							<span className="check-text">
								Runs in a terminal
								<span className="check-hint">For editors such as Neovim. Opens in a new session of the worktree.</span>
							</span>
						</label>
					</SettingsRows>
				</SettingsGroup>
			)}
			{model.example !== null && (
				<SettingsGroup title="Preview" description={previewDescription(windows)}>
					<SettingsRows>
						<div className="field">
							<pre className="dialog-command" aria-label="Example command" aria-describedby={model.note === null ? undefined : exampleNoteId}>{model.example}</pre>
							{model.note !== null && <span id={exampleNoteId} className="field-hint">{model.note}</span>}
						</div>
					</SettingsRows>
				</SettingsGroup>
			)}
			{fileTabs}
		</SettingsSection>
	);
}

/** The Editor section of Settings: a preset or a command of one's own, saved with its own Save. */
export function EditorSection() {
	const saved = useAppState().preferences.editor;
	const { draft, save, change, commit } = useDraftSection(draftOf(saved));

	const onSave = async () => {
		const { setting, canSave } = editorDraftModel(draft, saved);
		if (!canSave) return;
		await commit({ editor: setting });
	};

	return (
		<EditorSectionView
			draft={draft}
			saved={saved}
			save={save}
			onChoose={choice => change(chooseEditor(draft, choice))}
			onEdit={edit => change(editEditor(draft, edit))}
			onSave={() => void onSave()}
			fileTabs={<><FileOpensGroup /><LineBlameGroup /><FindAndReplaceGroup /></>}
			windows={isWindows()}
		/>
	);
}
