import { useId } from "react";
import { type SkippableSync, type SyncConfirmSetting, sameSyncConfirmSetting, skipsConfirmation, withSkipped } from "../../../shared/sync-confirm-setting";
import { useAppState } from "../../store/react";
import { type SectionSave, SettingsCard, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

/** A repository in the app, as the section lists it. */
export interface PullSectionRepository {
	/** The primary checkout, which the settings are kept by. */
	path: string;
	name: string;
}

/** Pull's setting and Push's, each saved on its own (`Preferences.pull` and `Preferences.push`). */
export type PullSectionDraft = Readonly<Record<SkippableSync, SyncConfirmSetting>>;

export interface PullSectionViewProps {
	draft: PullSectionDraft;
	saved: PullSectionDraft;
	repositories: readonly PullSectionRepository[];
	save: SectionSave;
	onEdit: (next: PullSectionDraft) => void;
	onSave: () => void;
}

/** The section's words, for its view and its tests. */
export const PULL_SECTION_TEXT = {
	description: "When Pull and Push show their commands in a dialog before they run, kept in the app's settings and never in a repository.",
	confirmation: "Publishing a branch for the first time always shows its dialog.",
	askHint: {
		pull: "When this is off, Pull runs at once in every repository. A pull that Git refuses, or that fails, still opens the dialog with what Git said. Sync base, in the Start from field of a new worktree, asks or not as Pull does.",
		push: "When this is off, Push runs at once in every repository, and its Timber command shows on the control before you press it. A push that Timber refuses, or that fails, still opens the dialog with what Timber said. Push on a phone always asks.",
	},
	skipOn: "Pull or Push runs at once in each repository where it is turned on here.",
	skipOff: {
		pull: "Ask before pulling is off, so Pull asks in no repository. Its switches take effect when it is on again.",
		push: "Ask before pushing is off, so Push asks in no repository. Its switches take effect when it is on again.",
		both: "Ask before pulling and Ask before pushing are off, so no repository asks. These take effect when they are on again.",
	},
	none: "No repositories are in the app yet.",
} as const;

const ACTIONS = [
	{ action: "pull", label: "Pull", ask: "Ask before pulling" },
	{ action: "push", label: "Push", ask: "Ask before pushing" },
] as const satisfies readonly { action: SkippableSync; label: string; ask: string }[];

/** The line over the repositories: what their switches do, or which of them do nothing now. */
export function skipDescription({ pull, push }: PullSectionDraft): string {
	const { skipOn, skipOff } = PULL_SECTION_TEXT;
	if (pull.ask) return push.ask ? skipOn : skipOff.push;
	return push.ask ? skipOff.pull : skipOff.both;
}

/** The section's changes against what is saved, only those that differ, so saving a Push choice never writes Pull's. */
export function changedConfirmSettings(draft: PullSectionDraft, saved: PullSectionDraft): Partial<PullSectionDraft> {
	return Object.fromEntries(ACTIONS.filter(({ action }) => !sameSyncConfirmSetting(draft[action], saved[action])).map(({ action }) => [action, draft[action]]));
}

/** The section as drawn from its data, so it can be tested without a window. */
export function PullSectionView({ draft, saved, repositories, save, onEdit, onSave }: PullSectionViewProps) {
	return (
		<SettingsSection
			title="Pull and push"
			description={PULL_SECTION_TEXT.description}
			save={save}
			canSave={Object.keys(changedConfirmSettings(draft, saved)).length > 0}
			onSave={onSave}
		>
			<SettingsGroup title="Confirmation" description={PULL_SECTION_TEXT.confirmation}>
				<SettingsRows>
					{ACTIONS.map(({ action, ask }) => (
						<AskSwitch key={action} label={ask} hint={PULL_SECTION_TEXT.askHint[action]} checked={draft[action].ask} onChange={on => onEdit({ ...draft, [action]: { ...draft[action], ask: on } })} />
					))}
				</SettingsRows>
			</SettingsGroup>
			{/* With no repositories, the line about them would speak of nothing, so the group says only that there are none. */}
			<SettingsGroup title="Skip for these repositories" {...(repositories.length === 0 ? {} : { description: skipDescription(draft) })}>
				{repositories.length === 0
					? <p className="dialog-note">{PULL_SECTION_TEXT.none}</p>
					: (
						<ul className="settings-cards pull-cards" aria-label="Repositories">
							{repositories.map(repository => <SettingsCard key={repository.path} fields={<RepositorySwitches repository={repository} draft={draft} onEdit={onEdit} />} />)}
						</ul>
					)}
			</SettingsGroup>
		</SettingsSection>
	);
}

function AskSwitch({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
	const hintId = useId();
	return (
		<div className="field">
			<label className="check">
				<input type="checkbox" role="switch" checked={checked} aria-describedby={hintId} onChange={event => onChange(event.target.checked)} />
				<span className="check-text">{label}</span>
			</label>
			<span id={hintId} className="field-hint">{hint}</span>
		</div>
	);
}

/** One repository's card: its name and path, then a switch for Pull and one for Push, each off while its Ask is. */
function RepositorySwitches({ repository, draft, onEdit }: { repository: PullSectionRepository; draft: PullSectionDraft; onEdit: (next: PullSectionDraft) => void }) {
	const id = useId();
	return (
		<>
			<span id={id} className="check-text">
				{repository.name}
				<span className="check-hint">{repository.path}</span>
			</span>
			<div className="pull-card-switches">
				{ACTIONS.map(({ action, label }) => (
					<label key={action} className="check">
						<input
							type="checkbox"
							role="switch"
							// The name and path are part of each switch's name: two repositories can share a name.
							aria-labelledby={`${id}-${action} ${id}`}
							checked={skipsConfirmation(draft[action], repository.path)}
							disabled={!draft[action].ask}
							onChange={event => onEdit({ ...draft, [action]: withSkipped(draft[action], repository.path, event.target.checked) })}
						/>
						<span id={`${id}-${action}`} className="check-text">{label}</span>
					</label>
				))}
			</div>
		</>
	);
}

/** The Pull and push section of Settings: whether each asks first, and a card per repository to skip its dialog in, saved with one Save. */
export function PullSection() {
	const { preferences, repositories } = useAppState();
	const saved: PullSectionDraft = { pull: preferences.pull, push: preferences.push };
	const { draft, save, change, commit } = useDraftSection(saved);
	return (
		<PullSectionView
			draft={draft}
			saved={saved}
			repositories={repositories.map(repository => ({ path: repository.path, name: repository.name }))}
			save={save}
			onEdit={change}
			onSave={() => void commit(changedConfirmSettings(draft, saved))}
		/>
	);
}
