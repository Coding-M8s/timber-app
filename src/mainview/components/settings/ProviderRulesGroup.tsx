import { useId } from "react";
import type { AgentRuleChoices } from "../../../shared/agent-rules";
import { AGENT_RULES_TEXT, type AgentRuleCard, agentRuleCards, followUpsLabel, signInLabel, withFollowUps, withSignInKind } from "../../agent-rules-format";
import { AgentIcon } from "../AgentIcon";
import { SettingsCard, SettingsGroup } from "./SettingsSection";

export interface ProviderRulesGroupProps {
	choices: AgentRuleChoices;
	onChange: (change: Partial<AgentRuleChoices>) => void;
	onOpenLink: (url: string) => void;
}

function ruleCard(card: AgentRuleCard, { choices, onChange, onOpenLink }: ProviderRulesGroupProps, groupId: string) {
	const { agent, name, signIns, source } = card;
	const [ruleId, whyId, hintId] = ["rule", "why", "hint"].map(part => `${groupId}-${agent}-${part}`);
	return (
		<SettingsCard
			key={agent}
			fields={(
				<>
					<h5 className="settings-card-title provider-rule-name"><AgentIcon brand={agent} size={14} />{name}</h5>
					{signIns !== null && (
						<>
							<label className="field">
								<span className="field-label">{signInLabel(name)}</span>
								<select className="field-input" aria-describedby={hintId} value={signIns.chosen} onChange={event => onChange({ agentSignInKinds: withSignInKind(choices.agentSignInKinds, agent, event.target.value) })}>
									<option value="">{AGENT_RULES_TEXT.notSaid}</option>
									{signIns.options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
								</select>
							</label>
							<span id={hintId} className="field-hint">{AGENT_RULES_TEXT.signInHint}</span>
						</>
					)}
					<label className="check">
						<input type="checkbox" role="switch" checked={card.followUps} disabled={!card.mayStart} aria-describedby={`${ruleId} ${whyId}`} onChange={event => onChange({ agentFollowUpsOff: withFollowUps(choices.agentFollowUpsOff, agent, event.target.checked) })} />
						<span className="check-text">{followUpsLabel(name)}</span>
					</label>
				</>
			)}
			status={(
				<>
					<p id={ruleId}>{card.rule}</p>
					<p id={whyId} className="field-hint">{card.why}</p>
					{source !== null && (
						<p className="field-hint">
							<button type="button" className="provider-rule-source" onClick={() => onOpenLink(source.url)}>{source.label}</button>
							{` \u00b7 ${source.date}`}
						</p>
					)}
				</>
			)}
		/>
	);
}

/**
 * Settings, Orchestration, "Provider rules" (issue 1227): a card for each
 * agent the app knows, with what Timber may do by itself with it, why, the
 * provider's page, and the switch for its automatic follow-ups.
 */
export function ProviderRulesGroup(props: ProviderRulesGroupProps) {
	const id = useId();
	return (
		<SettingsGroup title={AGENT_RULES_TEXT.group} description={AGENT_RULES_TEXT.groupDescription}>
			<details className="settings-more">
				<summary className="field-hint">{AGENT_RULES_TEXT.more}</summary>
				<p className="field-hint">{AGENT_RULES_TEXT.moreText}</p>
			</details>
			<ul className="settings-cards">{agentRuleCards(props.choices).map(card => ruleCard(card, props, id))}</ul>
		</SettingsGroup>
	);
}
