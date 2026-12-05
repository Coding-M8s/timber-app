import { useId } from "react";
import type { TimberChoice } from "../../../shared/timber-choice";
import { TIMBER_CHOICE_OPTIONS, TIMBER_EXECUTABLE_TEXT, type TimberChoiceDraft, describeTimberInUse, timberDraftModel, timberDraftOf } from "../../timber-choice-format";
import { useAppState } from "../../store/react";
import type { TimberState } from "../../store/state";
import { FieldNote, type SectionSave, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

export interface TimberExecutableSectionViewProps {
	draft: TimberChoiceDraft;
	saved: TimberChoice;
	timber: TimberState;
	save: SectionSave;
	onChange: (draft: TimberChoiceDraft) => void;
	onSave: () => void;
}

/**
 * The Executable section as drawn from its data, so it can be tested without
 * a window: "In use", the Timber the app runs now, first, as status, then
 * "Which Timber", the choice and, for a Timber of your own, its Path.
 */
export function TimberExecutableSectionView({ draft, saved, timber, save, onChange, onSave }: TimberExecutableSectionViewProps) {
	const pathId = useId();
	const noteId = useId();
	const model = timberDraftModel(draft, saved);
	return (
		<SettingsSection
			title="Executable"
			description="Which Timber the app runs for every Timber command. The app looks for it again as soon as this is saved."
			save={save}
			canSave={model.canSave}
			onSave={onSave}
		>
			<SettingsGroup title={TIMBER_EXECUTABLE_TEXT.inUseTitle}>
				<SettingsRows>
					<p className="dialog-note" role="status">{describeTimberInUse(timber)}</p>
				</SettingsRows>
			</SettingsGroup>
			<SettingsGroup title={TIMBER_EXECUTABLE_TEXT.choiceTitle} description={TIMBER_EXECUTABLE_TEXT.choiceText}>
				<SettingsRows>
					{/* A div, not a fieldset: the group's heading names the choice, so it needs no legend of its own. */}
					<div className="settings-choice">
						{TIMBER_CHOICE_OPTIONS.map(option => (
							<label key={option.kind} className="check">
								<input type="radio" name="timber-choice" value={option.kind} checked={draft.kind === option.kind} onChange={() => onChange({ ...draft, kind: option.kind })} />
								<span className="check-text">
									{option.label}
									<span className="check-hint">{option.hint}</span>
								</span>
							</label>
						))}
					</div>
					{draft.kind === "file" && (
						<div className="field">
							<label className="field-label" htmlFor={pathId}>Path</label>
							<input
								id={pathId}
								className="field-input mono"
								type="text"
								spellCheck={false}
								autoComplete="off"
								placeholder="/usr/local/bin/timber"
								aria-describedby={noteId}
								aria-invalid={model.error !== null}
								value={draft.path}
								onChange={event => onChange({ ...draft, path: event.target.value })}
							/>
							<FieldNote id={noteId} error={model.error} hint={TIMBER_EXECUTABLE_TEXT.pathHint} alert />
						</div>
					)}
				</SettingsRows>
			</SettingsGroup>
		</SettingsSection>
	);
}

/** Settings, Timber, Executable: the bundled Timber, the one on PATH, or a file, saved with its own Save. */
export function TimberExecutableSection() {
	const { preferences, timber } = useAppState();
	const saved = preferences.timber;
	const { draft, save, change, commit } = useDraftSection(timberDraftOf(saved));

	const onSave = async () => {
		const { choice, canSave } = timberDraftModel(draft, saved);
		if (choice === null || !canSave) return;
		await commit({ timber: choice });
	};

	return (
		<TimberExecutableSectionView
			draft={draft}
			saved={saved}
			timber={timber}
			save={save}
			onChange={change}
			onSave={() => void onSave()}
		/>
	);
}
