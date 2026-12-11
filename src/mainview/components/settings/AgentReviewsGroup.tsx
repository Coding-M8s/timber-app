import { useId } from "react";
import type { AgentReviewSetting } from "../../../shared/agent-review-setting";
import { useAppState } from "../../store/react";
import { AGENT_REVIEWS_TEXT } from "./agent-reviews-text";
import { SettingsGroup, SettingsRows, type SectionSave, saveNote, useSectionSave } from "./SettingsSection";

export interface AgentReviewsGroupViewProps {
	setting: AgentReviewSetting;
	save: SectionSave;
	onChange: (setting: AgentReviewSetting) => void;
}

/**
 * Settings, Agents, Agent reviews, as drawn from its data, so it can be
 * tested without a window. The publish switch keeps its saved value while
 * agent reviews are off, but is disabled: sessions are then told to ask.
 */
export function AgentReviewsGroupView({ setting, save, onChange }: AgentReviewsGroupViewProps) {
	const reviewsHintId = useId();
	const publishHintId = useId();
	const publishOffId = useId();
	const saving = save.state === "saving";
	const publishBlocked = !setting.timberReviews;
	return (
		<SettingsGroup title={AGENT_REVIEWS_TEXT.title} description={AGENT_REVIEWS_TEXT.description}>
			<SettingsRows>
				<div className="field">
					<label className="check">
						<input type="checkbox" role="switch" checked={setting.timberReviews} disabled={saving} aria-describedby={reviewsHintId} onChange={event => onChange({ ...setting, timberReviews: event.target.checked })} />
						<span className="check-text">{AGENT_REVIEWS_TEXT.timberReviews}</span>
					</label>
					<span id={reviewsHintId} className="field-hint">{AGENT_REVIEWS_TEXT.timberReviewsHint}</span>
				</div>
				<div className="field">
					<label className="check">
						<input
							type="checkbox"
							role="switch"
							checked={setting.publishWithoutAsking}
							disabled={saving || publishBlocked}
							aria-describedby={publishBlocked ? `${publishHintId} ${publishOffId}` : publishHintId}
							onChange={event => onChange({ ...setting, publishWithoutAsking: event.target.checked })}
						/>
						<span className="check-text">{AGENT_REVIEWS_TEXT.publish}</span>
					</label>
					<span id={publishHintId} className="field-hint">{AGENT_REVIEWS_TEXT.publishHint}</span>
					{publishBlocked && <span id={publishOffId} className="field-hint">{AGENT_REVIEWS_TEXT.publishOff}</span>}
				</div>
			</SettingsRows>
			{saveNote(save)}
		</SettingsGroup>
	);
}

/** Settings, Agents, Agent reviews (issue 775): the `agentReviews` preference, saved as soon as a switch changes. */
export function AgentReviewsGroup() {
	const { preferences } = useAppState();
	const { save, run } = useSectionSave();
	return <AgentReviewsGroupView setting={preferences.agentReviews} save={save} onChange={agentReviews => void run({ agentReviews })} />;
}
