import { type ReactNode, useEffect, useId, useMemo } from "react";
import { type AgentRuleChoices, sameFollowUpsOff, sameSignInKinds } from "../../../shared/agent-rules";
import { PLAN_AMOUNT_CHOICES, type PlanAmounts } from "../../../shared/plan-hold";
import { type CrewSettings, sameCrewSettings } from "../../../shared/crews";
import { type CrewsDraft, barredFromRoles, crewsDraftOf, crewsModel, toolsOf } from "../../crews-format";
import { useModelLists } from "../../use-model-lists";
import { type LandingDraft, LandingSettings, keptChecks, sameLandingDraft } from "./LandingSettings";
import { CrewsGroup, type CrewsGroupProps } from "./CrewsGroup";
import { ORCHESTRATION_PLACES, type OrchestrationPlace } from "../../../shared/preferences";
import { type CrewAnswerers, answererBoxes, withAnswerer } from "../../../shared/crew-answers";
import { CREW_ANSWERERS_TEXT, ORCHESTRATION_PLACE_LABELS, ORCHESTRATION_SETTINGS_TEXT, PLAN_HOLD_TEXT, REVIEW_LOOP_SETTINGS_TEXT, planAmountLabel } from "../../orchestration-format";
import { REVIEW_ROUND_CHOICES, publishesUnasked, reviewRoundsLabel } from "../../../shared/review-loop";
import { describeQueuedCount } from "../../dispatch-queue-format";
import { useAppState, useStore } from "../../store/react";
import { ProviderRulesGroup } from "./ProviderRulesGroup";
import { type SectionSave, SettingsGroup, SettingsRows, SettingsSection, useDraftSection } from "./SettingsSection";

/** What the section saves: Landing's switch, view and checks, whether the row shows, where it sits, who answers workers, what is kept of a plan, the review loop's limit, the crews, and the provider rules' two choices. */
export interface OrchestrationDraft extends AgentRuleChoices, PlanAmounts {
	landing: LandingDraft;
	shown: boolean;
	place: OrchestrationPlace;
	answerers: CrewAnswerers;
	rounds: number;
	/** Whether passing checks alone may merge what the review loop never saw (issue 1554). */
	mergeUnreviewed: boolean;
	crews: CrewsDraft;
}

export interface OrchestrationSectionViewProps {
	draft: OrchestrationDraft;
	/** How many issues are queued, and what the switch does to them, or null with none. */
	queued?: string | null;
	/** Whether the loop's reviewer publishes without asking, as Settings, Agents has it. */
	unasked?: boolean;
	saved: OrchestrationDraft;
	/** The Crews group as drawn from the draft, and whether the draft's crews differ from the saved ones and can be saved. Left out, the group is not drawn. */
	crews?: { group: Omit<CrewsGroupProps, "onChange">; changed: boolean };
	save: SectionSave;
	onEdit: (change: Partial<OrchestrationDraft>) => void;
	onSave: () => void;
	onOpenLink: (url: string) => void;
	/** The Landing group, drawn after the board's. */
	landingGroup?: ReactNode;
}

/** The Orchestration section as drawn from its data, so it can be tested without a window. */
export function OrchestrationSectionView({ draft, queued = null, unasked = false, saved, crews, save, onEdit, onSave, onOpenLink, landingGroup }: OrchestrationSectionViewProps) {
	const hintId = useId();
	const placeHintId = useId();
	const changed = draft.shown !== saved.shown || draft.place !== saved.place || draft.answerers !== saved.answerers || draft.floor !== saved.floor || draft.reserve !== saved.reserve || draft.rounds !== saved.rounds || draft.mergeUnreviewed !== saved.mergeUnreviewed
		|| !sameFollowUpsOff(draft.agentFollowUpsOff, saved.agentFollowUpsOff) || !sameSignInKinds(draft.agentSignInKinds, saved.agentSignInKinds)
		|| crews?.changed === true || !sameLandingDraft(draft.landing, saved.landing);
	return (
		<SettingsSection title="Orchestration" description={ORCHESTRATION_SETTINGS_TEXT.description} save={save} canSave={changed && crews?.group.model.valid !== false} onSave={onSave}>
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
			{landingGroup}
			<QuestionAnswerers value={draft.answerers} onPick={answerers => onEdit({ answerers })} />
			<SettingsGroup title={PLAN_HOLD_TEXT.group} description={PLAN_HOLD_TEXT.description}>
				<SettingsRows>
					<PlanAmount label={PLAN_HOLD_TEXT.floor} hint={PLAN_HOLD_TEXT.floorHint} value={draft.floor} onPick={floor => onEdit({ floor })} />
					<PlanAmount label={PLAN_HOLD_TEXT.reserve} hint={PLAN_HOLD_TEXT.reserveHint} value={draft.reserve} onPick={reserve => onEdit({ reserve })} />
				</SettingsRows>
			</SettingsGroup>
			<ReviewRounds value={draft.rounds} unasked={unasked} mergeUnreviewed={draft.mergeUnreviewed} onEdit={onEdit} />
			{crews !== undefined && <CrewsGroup {...crews.group} onChange={next => onEdit({ crews: next })} />}
			<ProviderRulesGroup choices={draft} onChange={onEdit} onOpenLink={onOpenLink} />
		</SettingsSection>
	);
}

/** Who answers workers' questions (issue 1242). The only ticked box cannot be unticked. */
function QuestionAnswerers({ value, onPick }: { value: CrewAnswerers; onPick: (answerers: CrewAnswerers) => void }) {
	const hintId = useId();
	const boxes = answererBoxes(value);
	return (
		<SettingsGroup title={CREW_ANSWERERS_TEXT.group} description={CREW_ANSWERERS_TEXT.description}>
			<SettingsRows>
				<div className="field">
					<fieldset className="settings-choice" aria-describedby={hintId}>
						<legend className="field-label">{CREW_ANSWERERS_TEXT.legend}</legend>
						{(["orchestrator", "person"] as const).map(box => (
							<label key={box} className="check">
								<input type="checkbox" checked={boxes[box]} disabled={boxes[box] && value !== "both"} onChange={event => onPick(withAnswerer(value, box, event.target.checked))} />
								<span className="check-text">{CREW_ANSWERERS_TEXT[box]}</span>
							</label>
						))}
					</fieldset>
					<span id={hintId} className="field-hint">{CREW_ANSWERERS_TEXT.hint}</span>
				</div>
			</SettingsRows>
		</SettingsGroup>
	);
}

interface ReviewRoundsProps {
	value: number;
	unasked: boolean;
	mergeUnreviewed: boolean;
	onEdit: (change: Partial<Pick<OrchestrationDraft, "rounds" | "mergeUnreviewed">>) => void;
}

/** How many reviews a worker gets (issue 1245), whether each waits for the person to publish it, and what merging makes of later commits (issue 1554). */
function ReviewRounds({ value, unasked, mergeUnreviewed, onEdit }: ReviewRoundsProps) {
	const id = useId();
	const { group, description, rounds, roundsHint, publishes, asks, mergeUnreviewed: unreviewed, mergeUnreviewedHint } = REVIEW_LOOP_SETTINGS_TEXT;
	return (
		<SettingsGroup title={group} description={description}>
			<SettingsRows>
				<div className="field">
					<label className="field-label" htmlFor={id}>{rounds}</label>
					<select id={id} className="field-input" aria-describedby={`${id}-hint`} value={value} onChange={event => onEdit({ rounds: Number(event.target.value) })}>
						{REVIEW_ROUND_CHOICES.map(choice => <option key={choice} value={choice}>{reviewRoundsLabel(choice)}</option>)}
					</select>
					<span id={`${id}-hint`} className="field-hint">{roundsHint}{value > 0 && ` ${unasked ? publishes : asks}`}</span>
				</div>
				<div className="field">
					<label className="check">
						<input type="checkbox" role="switch" checked={mergeUnreviewed} disabled={value === 0} aria-describedby={`${id}-unreviewed`} onChange={event => onEdit({ mergeUnreviewed: event.target.checked })} />
						<span className="check-text">{unreviewed}</span>
					</label>
					<span id={`${id}-unreviewed`} className="field-hint">{mergeUnreviewedHint}</span>
				</div>
			</SettingsRows>
		</SettingsGroup>
	);
}

/** How much of a plan is kept back (issue 1230). */
function PlanAmount({ label, hint, value, onPick }: { label: string; hint: string; value: number; onPick: (percent: number) => void }) {
	const id = useId();
	return (
		<div className="field">
			<label className="field-label" htmlFor={id}>{label}</label>
			<select id={id} className="field-input" aria-describedby={`${id}-hint`} value={value} onChange={event => onPick(Number(event.target.value))}>
				{PLAN_AMOUNT_CHOICES.map(choice => <option key={choice} value={choice}>{planAmountLabel(choice)}</option>)}
			</select>
			<span id={`${id}-hint`} className="field-hint">{hint}</span>
		</div>
	);
}

/** The Crews group of the draft: what its fields show, and what Save keeps of it. */
function useCrews(draft: OrchestrationDraft, saved: CrewSettings) {
	const { preferences: { agents }, agentLocations, agentSignIns, repositories } = useAppState();
	const store = useStore();
	// Which agents are installed is said beside each.
	useEffect(() => {
		void store.locateAgents();
	}, [store]);
	// Timber lists a tool's models for a repository: the first that is there stands for all.
	const { lists, read } = useModelLists(repositories.find(repository => repository.available)?.path ?? null);
	const model = crewsModel(draft.crews, { saved, agents, locations: agentLocations, signInKinds: draft.agentSignInKinds, lists });
	const tools = toolsOf(model);
	useEffect(() => read(tools), [read, tools]);
	const group = {
		draft: draft.crews, model, agents, locations: agentLocations, signIns: agentSignIns,
		barred: barredFromRoles(agents, draft.agentSignInKinds), repositories: repositories.map(({ path, name }) => ({ path, name })),
	};
	return { group, changed: !sameCrewSettings(model.settings, saved) };
}

/**
 * Settings, Orchestration (issue 1090): the Show Orchestration switch, off at
 * first, and where the row sits, under Issues or beside it, saved with the
 * section's Save. They show, hide, or move the Orchestration row of each
 * repository at once. What is kept of a plan (issue 1230), the crews (issue
 * 1231), the provider rules (issue 1227), and who answers workers' questions
 * (issue 1242) save with them.
 */
export function OrchestrationSection() {
	const store = useStore();
	const { preferences, dispatches, repositories } = useAppState();
	useEffect(() => void store.readEveryDispatch(), [store]);
	const { agentFollowUpsOff, agentSignInKinds } = preferences;
	const savedCrews = useMemo(() => crewsDraftOf(preferences.crews), [preferences.crews]);
	const saved: OrchestrationDraft = {
		shown: preferences.showOrchestration, place: preferences.orchestrationPlace, answerers: preferences.crewAnswerers, agentFollowUpsOff, agentSignInKinds,
		floor: preferences.planHoldPercent, reserve: preferences.orchestratorReservePercent, rounds: preferences.reviewRounds, mergeUnreviewed: preferences.mergeUnreviewed, crews: savedCrews,
		landing: { shown: preferences.showLanding, view: preferences.landingView, checks: preferences.landingChecks },
	};
	const { draft, save, change, commit } = useDraftSection(saved);
	const crews = useCrews(draft, preferences.crews);
	return (
		<OrchestrationSectionView
			draft={draft}
			queued={describeQueuedCount(Object.values(dispatches))}
			saved={saved}
			unasked={publishesUnasked(preferences.agentReviews)}
			crews={crews}
			save={save}
			onEdit={edit => change(current => ({ ...current, ...edit }))}
			onSave={() => void commit({
				showOrchestration: draft.shown, orchestrationPlace: draft.place, crewAnswerers: draft.answerers, agentFollowUpsOff: draft.agentFollowUpsOff, agentSignInKinds: draft.agentSignInKinds,
				showLanding: draft.landing.shown, landingView: draft.landing.view, landingChecks: keptChecks(draft.landing.checks),
				planHoldPercent: draft.floor, orchestratorReservePercent: draft.reserve, reviewRounds: draft.rounds, mergeUnreviewed: draft.mergeUnreviewed, ...(crews.changed ? { crews: crews.group.model.settings } : {}),
			})}
			onOpenLink={url => void store.openLink(url)}
			landingGroup={<LandingSettings draft={draft.landing} repositories={repositories.map(({ path, name }) => ({ path, name }))} onEdit={landing => change(current => ({ ...current, landing }))} />}
		/>
	);
}
