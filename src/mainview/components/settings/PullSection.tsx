import { useId } from "react";
import { type PullConfirmSetting, samePullConfirmSetting, skipsPullConfirmation, withPullSkipped } from "../../../shared/pull-confirm-setting";
import { useAppState } from "../../store/react";
import { type SectionSave, SettingsCard, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

/** A repository in the app, as the section lists it. */
export interface PullSectionRepository {
	/** The primary checkout, which the setting is kept by. */
	path: string;
	name: string;
}

export interface PullSectionViewProps {
	draft: PullConfirmSetting;
	saved: PullConfirmSetting;
	repositories: readonly PullSectionRepository[];
	save: SectionSave;
	onEdit: (next: PullConfirmSetting) => void;
	onSave: () => void;
}

/** The Pull section's words, for its view and its tests. */
export const PULL_SECTION_TEXT = {
	description: "When Pull shows its Git commands before they run, kept in the app's settings and never in a repository.",
	confirmation: "Push always shows its dialog.",
	askHint: "When this is off, Pull runs at once in every repository. A pull that Git refuses, or that fails, still opens the dialog with what Git said. Sync base, in the Start from field of a new worktree, asks or not as Pull does.",
	skipOn: "Pull runs at once in each repository turned on here.",
	skipOff: "Ask before pulling is off, so no repository asks. These take effect when it is on again.",
	none: "No repositories are in the app yet.",
} as const;

/** The Pull section as drawn from its data, so it can be tested without a window. */
export function PullSectionView({ draft, saved, repositories, save, onEdit, onSave }: PullSectionViewProps) {
	const askHintId = useId();
	return (
		<SettingsSection
			title="Pull"
			description={PULL_SECTION_TEXT.description}
			save={save}
			canSave={!samePullConfirmSetting(draft, saved)}
			onSave={onSave}
		>
			<SettingsGroup title="Confirmation" description={PULL_SECTION_TEXT.confirmation}>
				<SettingsRows>
					<div className="field">
						<label className="check">
							<input type="checkbox" role="switch" checked={draft.ask} aria-describedby={askHintId} onChange={event => onEdit({ ...draft, ask: event.target.checked })} />
							<span className="check-text">Ask before pulling</span>
						</label>
						<span id={askHintId} className="field-hint">{PULL_SECTION_TEXT.askHint}</span>
					</div>
				</SettingsRows>
			</SettingsGroup>
			{/* With no repositories, the line about them would speak of nothing, so the group says only that there are none. */}
			<SettingsGroup title="Skip for these repositories" {...(repositories.length === 0 ? {} : { description: draft.ask ? PULL_SECTION_TEXT.skipOn : PULL_SECTION_TEXT.skipOff })}>
				{repositories.length === 0
					? <p className="dialog-note">{PULL_SECTION_TEXT.none}</p>
					: (
						<ul className="settings-cards pull-cards" aria-label="Repositories">
							{repositories.map(repository => (
								<SettingsCard
									key={repository.path}
									fields={(
										// The path stays in the switch's name: two repositories can share a name.
										<label className="check">
											<input
												type="checkbox"
												role="switch"
												checked={skipsPullConfirmation(draft, repository.path)}
												disabled={!draft.ask}
												onChange={event => onEdit(withPullSkipped(draft, repository.path, event.target.checked))}
											/>
											<span className="check-text">
												{repository.name}
												<span className="check-hint">{repository.path}</span>
											</span>
										</label>
									)}
								/>
							))}
						</ul>
					)}
			</SettingsGroup>
		</SettingsSection>
	);
}

/** The Pull section of Settings: "Ask before pulling", and a card per repository to skip the dialog in, disabled while it is off, saved with one Save. */
export function PullSection() {
	const state = useAppState();
	const saved = state.preferences.pull;
	const { draft, save, change, commit } = useDraftSection(saved);
	const repositories = state.repositories.map(repository => ({ path: repository.path, name: repository.name }));
	return (
		<PullSectionView
			draft={draft}
			saved={saved}
			repositories={repositories}
			save={save}
			onEdit={change}
			onSave={() => void commit({ pull: draft })}
		/>
	);
}
