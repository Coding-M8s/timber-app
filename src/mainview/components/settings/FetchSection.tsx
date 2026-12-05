import { useId } from "react";
import { type FetchSetting, MAX_FETCH_MINUTES, MIN_FETCH_MINUTES } from "../../../shared/fetch-setting";
import { type FetchDraft, fetchDraftModel, fetchDraftOf } from "../../fetch-format";
import { useAppState } from "../../store/react";
import { FieldNote, type SectionSave, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

export interface FetchSectionViewProps {
	draft: FetchDraft;
	saved: FetchSetting;
	save: SectionSave;
	onEdit: (change: Partial<FetchDraft>) => void;
	onSave: () => void;
}

/** The Fetching section as drawn from its data, so it can be tested without a window. */
export function FetchSectionView({ draft, saved, save, onEdit, onSave }: FetchSectionViewProps) {
	const switchHintId = useId();
	const intervalId = useId();
	const noteId = useId();
	const model = fetchDraftModel(draft, saved);
	return (
		<SettingsSection
			title="Fetching"
			description="How often the app fetches every repository in the list, so the sidebar shows commits to pull, rewritten upstreams, and deleted upstreams."
			save={save}
			canSave={model.canSave}
			onSave={onSave}
		>
			<SettingsGroup
				title="Background fetching"
				description="A fetch only updates remote-tracking branches: it never pulls, merges, rebases, or changes a local branch or a working tree."
			>
				<SettingsRows>
					{/* One row: the interval is the switch's own setting, so it sits under it, set in, with no line between. */}
					<div>
						<div className="field">
							<label className="check">
								<input type="checkbox" role="switch" checked={draft.background} aria-describedby={switchHintId} onChange={event => onEdit({ background: event.target.checked })} />
								<span className="check-text">Fetch in the background</span>
							</label>
							<span id={switchHintId} className="field-hint">When this is off, nothing is fetched until you choose Fetch now on a repository.</span>
						</div>
						<div className="field fetch-interval">
							<label className="field-label" htmlFor={intervalId}>Minutes between fetches</label>
							<input
								id={intervalId}
								className="field-input"
								type="text"
								inputMode="numeric"
								autoComplete="off"
								disabled={!draft.background}
								aria-describedby={noteId}
								aria-invalid={model.error !== null}
								value={draft.interval}
								onChange={event => onEdit({ interval: event.target.value })}
							/>
							<FieldNote
								id={noteId}
								error={model.error}
								hint={`A whole number from ${MIN_FETCH_MINUTES} to ${MAX_FETCH_MINUTES}. After a failed fetch, such as while offline, the app waits longer before it tries again.`}
								alert
							/>
						</div>
					</div>
				</SettingsRows>
			</SettingsGroup>
		</SettingsSection>
	);
}

/** The Fetching section of Settings: background fetching on or off, and how often, saved with its own Save. */
export function FetchSection() {
	const saved = useAppState().preferences.fetch;
	const { draft, save, change, commit } = useDraftSection(fetchDraftOf(saved));

	const onEdit = (edit: Partial<FetchDraft>) => change({ ...draft, ...edit });
	const onSave = async () => {
		const { setting, canSave } = fetchDraftModel(draft, saved);
		if (!canSave || setting === null) return;
		await commit({ fetch: setting });
	};

	return <FetchSectionView draft={draft} saved={saved} save={save} onEdit={onEdit} onSave={() => void onSave()} />;
}
