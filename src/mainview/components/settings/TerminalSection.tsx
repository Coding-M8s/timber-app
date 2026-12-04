import { useId, useState } from "react";
import { DEFAULT_TERMINAL_FONT, TERMINAL_CURSORS, type TerminalAppearance } from "../../../shared/terminal-appearance";
import { useAppState } from "../../store/react";
import { SESSION_NAMINGS, type SessionNaming } from "../../../shared/terminal";
import {
	NEW_SESSIONS_TEXT, SESSION_NAMING_HINTS, SESSION_NAMING_LABELS, TERMINAL_APPEARANCE_TEXT, TERMINAL_CURSOR_HINTS, TERMINAL_CURSOR_LABELS, TERMINAL_FONT_HINT,
	TERMINAL_SECTION_DESCRIPTION, TERMINAL_SIZE_HINT, type TerminalDraft, missingFontNote, terminalDraftModel, terminalDraftOf,
} from "../../terminal-appearance-format";
import { terminalFontInstalled } from "../../terminal-look";
import { type SectionSave, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

export interface TerminalSectionViewProps {
	draft: TerminalDraft;
	saved: TerminalAppearance;
	/** How new sessions are named, as chosen, and as saved. */
	naming: SessionNaming;
	savedNaming: SessionNaming;
	save: SectionSave;
	/** Whether the typed font is on this computer. */
	fontInstalled: boolean;
	onEdit: (change: Partial<TerminalDraft>) => void;
	onNaming: (naming: SessionNaming) => void;
	onSave: () => void;
}

/** The Terminal section as drawn from its data, so it can be tested without a window. */
export function TerminalSectionView({ draft, saved, naming, savedNaming, save, fontInstalled, onEdit, onNaming, onSave }: TerminalSectionViewProps) {
	const fontId = useId();
	const fontNoteId = useId();
	const sizeId = useId();
	const sizeNoteId = useId();
	const model = terminalDraftModel(draft, saved);
	const missing = model.fontError === null ? missingFontNote(draft.fontFamily, fontInstalled) : null;
	return (
		<SettingsSection
			title="Terminal"
			description={TERMINAL_SECTION_DESCRIPTION}
			save={save}
			canSave={model.appearance !== null && (model.canSave || naming !== savedNaming)}
			onSave={onSave}
		>
			<SettingsGroup title="Appearance" description={TERMINAL_APPEARANCE_TEXT}>
				<SettingsRows>
					<div className="field">
						<label className="field-label" htmlFor={fontId}>Font</label>
						<input
							id={fontId}
							className="field-input"
							type="text"
							autoComplete="off"
							spellCheck={false}
							placeholder={DEFAULT_TERMINAL_FONT}
							aria-describedby={fontNoteId}
							aria-invalid={model.fontError !== null}
							value={draft.fontFamily}
							onChange={event => onEdit({ fontFamily: event.target.value })}
						/>
						<FieldNote id={fontNoteId} error={model.fontError ?? missing} hint={TERMINAL_FONT_HINT} alert={model.fontError !== null} />
					</div>
					<div className="field">
						<label className="field-label" htmlFor={sizeId}>Text size</label>
						<input
							id={sizeId}
							className="field-input"
							type="text"
							inputMode="numeric"
							autoComplete="off"
							aria-describedby={sizeNoteId}
							aria-invalid={model.sizeError !== null}
							value={draft.fontSize}
							onChange={event => onEdit({ fontSize: event.target.value })}
						/>
						<FieldNote id={sizeNoteId} error={model.sizeError} hint={TERMINAL_SIZE_HINT} alert />
					</div>
					{/* In a row of its own: a fieldset's top border would be drawn through its legend. */}
					<div>
						<fieldset className="settings-choice">
							<legend className="field-label">Cursor</legend>
							{TERMINAL_CURSORS.map(option => (
								<label key={option} className="check">
									<input type="radio" name="terminal-cursor" value={option} checked={draft.cursor === option} onChange={() => onEdit({ cursor: option })} />
									<span className="check-text">
										{TERMINAL_CURSOR_LABELS[option]}
										<span className="check-hint">{TERMINAL_CURSOR_HINTS[option]}</span>
									</span>
								</label>
							))}
						</fieldset>
					</div>
				</SettingsRows>
			</SettingsGroup>
			<SettingsGroup title="New sessions" description={NEW_SESSIONS_TEXT}>
				<SettingsRows>
					<fieldset className="settings-choice">
						<legend className="field-label">Name new sessions after</legend>
						{SESSION_NAMINGS.map(option => (
							<label key={option} className="check">
								<input type="radio" name="session-naming" value={option} checked={naming === option} onChange={() => onNaming(option)} />
								<span className="check-text">
									{SESSION_NAMING_LABELS[option]}
									<span className="check-hint">{SESSION_NAMING_HINTS[option]}</span>
								</span>
							</label>
						))}
					</fieldset>
				</SettingsRows>
			</SettingsGroup>
		</SettingsSection>
	);
}

/**
 * The line under a field: its hint, or in its place what is wrong with the
 * field. An `alert` problem is a new node, so a screen reader says it once.
 */
function FieldNote({ id, error, hint, alert }: { id: string; error: string | null; hint: string; alert: boolean }) {
	if (error === null) return <span id={id} className="field-hint">{hint}</span>;
	return <span key="error" id={id} className="field-hint error" role={alert ? "alert" : undefined}>{error}</span>;
}

/** The Terminal section of Settings: the font, the text size, the cursor's shape, and how new sessions are named, saved with its own Save. */
export function TerminalSection() {
	const preferences = useAppState().preferences;
	const saved = preferences.terminal;
	const savedNaming = preferences.sessionNames;
	const { draft, save, change, commit, reset } = useDraftSection(terminalDraftOf(saved));
	// Null follows what is saved, so the choice only ever differs from it by what the person did.
	const [editedNaming, setEditedNaming] = useState<SessionNaming | null>(null);
	const naming = editedNaming ?? savedNaming;

	const onEdit = (edit: Partial<TerminalDraft>) => change({ ...draft, ...edit });
	const onNaming = (next: SessionNaming) => {
		setEditedNaming(next);
		reset();
	};
	const onSave = async () => {
		const { appearance, canSave } = terminalDraftModel(draft, saved);
		if (appearance === null || (!canSave && naming === savedNaming)) return;
		await commit({ terminal: appearance, sessionNames: naming }, () => setEditedNaming(null));
	};

	return (
		<TerminalSectionView
			draft={draft}
			saved={saved}
			naming={naming}
			savedNaming={savedNaming}
			save={save}
			fontInstalled={terminalFontInstalled(draft.fontFamily.trim())}
			onEdit={onEdit}
			onNaming={onNaming}
			onSave={() => void onSave()}
		/>
	);
}
