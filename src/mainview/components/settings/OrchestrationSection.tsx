import { useEffect, useId } from "react";
import { type AgentRuleChoices, sameFollowUpsOff, sameSignInKinds } from "../../../shared/agent-rules";
import { ORCHESTRATION_PLACES, type OrchestrationPlace } from "../../../shared/preferences";
import { ORCHESTRATION_PLACE_LABELS, ORCHESTRATION_SETTINGS_TEXT } from "../../orchestration-format";
import { describeQueuedCount } from "../../dispatch-queue-format";
import { useAppState, useStore } from "../../store/react";
import { ProviderRulesGroup } from "./ProviderRulesGroup";
import { type SectionSave, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

/** What the section saves: whether the row shows, where it sits, and the provider rules' two choices. */
export interface OrchestrationDraft extends AgentRuleChoices {
	shown: boolean;
	place: OrchestrationPlace;
}

export interface OrchestrationSectionViewProps {
	draft: OrchestrationDraft;
	/** How many issues are queued, and what the switch does to them, or null with none. */
	queued?: string | null;
	saved: OrchestrationDraft;
	save: SectionSave;
	onEdit: (change: Partial<OrchestrationDraft>) => void;
	onSave: () => void;
	onOpenLink: (url: string) => void;
}

/** The Orchestration section as drawn from its data, so it can be tested without a window. */
export function OrchestrationSectionView({ draft, queued = null, saved, save, onEdit, onSave, onOpenLink }: OrchestrationSectionViewProps) {
	const hintId = useId();
	const placeHintId = useId();
	const changed = draft.shown !== saved.shown || draft.place !== saved.place
		|| !sameFollowUpsOff(draft.agentFollowUpsOff, saved.agentFollowUpsOff) || !sameSignInKinds(draft.agentSignInKinds, saved.agentSignInKinds);
	return (
		<SettingsSection title="Orchestration" description={ORCHESTRATION_SETTINGS_TEXT.description} save={save} canSave={changed} onSave={onSave}>
			<SettingsGroup title={ORCHESTRATION_SETTINGS_TEXT.group} description={ORCHESTRATION_SETTINGS_TEXT.groupDescription}>
				<SettingsRows>
					<div className="field">
						<label className="check">
							<input type="checkbox" role="switch" checked={draft.shown} aria-describedby={hintId} onChange={event => onEdit({ shown: event.target.checked })} />
							<span className="check-text">{ORCHESTRATION_SETTINGS_TEXT.label}</span>
						</label>
						<span id={hintId} className="field-hint">{ORCHESTRATION_SETTINGS_TEXT.hint}{queued !== null && ` ${queued}`}</span>
					</div>
					<div className="field">
						<fieldset className="settings-choice" disabled={!draft.shown} aria-describedby={placeHintId}>
							<legend className="field-label">{ORCHESTRATION_SETTINGS_TEXT.place}</legend>
							{ORCHESTRATION_PLACES.map(place => (
								<label key={place} className="check">
									<input type="radio" name="orchestration-place" value={place} checked={draft.place === place} onChange={() => onEdit({ place })} />
									<span className="check-text">{ORCHESTRATION_PLACE_LABELS[place]}</span>
								</label>
							))}
						</fieldset>
						<span id={placeHintId} className="field-hint">{ORCHESTRATION_SETTINGS_TEXT.placeHint}</span>
					</div>
				</SettingsRows>
			</SettingsGroup>
			<ProviderRulesGroup choices={draft} onChange={onEdit} onOpenLink={onOpenLink} />
		</SettingsSection>
	);
}

/**
 * Settings, Orchestration (issue 1090): the Show Orchestration switch, off at
 * first, and where the row sits, under Issues or beside it, saved with the
 * section's Save. They show, hide, or move the Orchestration row of each
 * repository at once. The provider rules (issue 1227) save with them.
 */
export function OrchestrationSection() {
	const store = useStore();
	const { preferences, dispatches } = useAppState();
	useEffect(() => void store.readEveryDispatch(), [store]);
	const { agentFollowUpsOff, agentSignInKinds } = preferences;
	const saved: OrchestrationDraft = { shown: preferences.showOrchestration, place: preferences.orchestrationPlace, agentFollowUpsOff, agentSignInKinds };
	const { draft, save, change, commit } = useDraftSection(saved);
	return (
		<OrchestrationSectionView
			draft={draft}
			queued={describeQueuedCount(Object.values(dispatches))}
			saved={saved}
			save={save}
			onEdit={edit => change(current => ({ ...current, ...edit }))}
			onSave={() => void commit({ showOrchestration: draft.shown, orchestrationPlace: draft.place, agentFollowUpsOff: draft.agentFollowUpsOff, agentSignInKinds: draft.agentSignInKinds })}
			onOpenLink={url => void store.openLink(url)}
		/>
	);
}
