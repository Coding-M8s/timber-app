import { type DispatchState, crewOfDispatch } from "../../shared/dispatch";
import type { StackFrom } from "../../shared/stacked-start";
import type { Workflow } from "../../shared/workflows";
import { CREWS_TEXT } from "../crews-format";
import { CREW_HINT, CREW_LABEL, DEFAULT_EFFORT, START_FROM_LABEL, describeFixedEffort, describeFixedModel, describeUnlisted, startFromBranch, waitForBlocker } from "../dispatch-format";
import type { ModelPick } from "../dispatch-models";
import { LIMIT_CHOICES, LIMIT_HINT, LIMIT_LABEL, QUEUE_RUNS_TEXT } from "../dispatch-queue-format";
import { ModelField } from "./worktree-modes/model-field";

/** The parts that the desktop's Dispatch dialog shares with the phone's Dispatch screen, and with Settings' crews. */

export interface ModelEffortFieldsProps {
	pick: ModelPick;
	/** The Model field's text. */
	model: string;
	modelLabel: string;
	effortLabel: string;
	/** The class of a line that says what the command fixes. */
	noteClass: string;
	effortClass: string;
	disabled?: boolean;
	onModel: (model: string) => void;
	onEffort: (effort: string) => void;
}

/** An agent's Model and Effort fields, or what its command fixes in their place. */
export function ModelEffortFields({ pick, model, modelLabel, effortLabel, noteClass, effortClass, disabled = false, onModel, onEffort }: ModelEffortFieldsProps) {
	return (
		<>
			{pick.fixedModel === null
				? <ModelField value={model} onChange={onModel} suggestions={pick.suggestions} toolName={pick.name} disabled={disabled} placeholder={pick.placeholder} ariaLabel={modelLabel} unmatched={describeUnlisted(pick.name)} />
				: <span className={noteClass}>{describeFixedModel(pick.fixedModel)}</span>}
			{pick.fixedEffort !== null && <span className={noteClass}>{describeFixedEffort(pick.fixedEffort)}</span>}
			{pick.levels.length > 0 && (
				<select className={effortClass} aria-label={effortLabel} value={pick.level} disabled={disabled} onChange={event => onEffort(event.target.value)}>
					{pick.defaultLevel && <option value="">{DEFAULT_EFFORT}</option>}
					{pick.levels.map(level => <option key={level} value={level}>{level}</option>)}
				</select>
			)}
		</>
	);
}

/** Workers at once, with its hint. */
export function DispatchLimitField({ limit, disabled, onLimit }: { limit: number; disabled?: boolean; onLimit: (limit: number) => void }) {
	return (
		<div className="field dispatch-limit">
			<label className="field-label" htmlFor="dispatch-limit">{LIMIT_LABEL}</label>
			<select id="dispatch-limit" className="field-input" aria-describedby="dispatch-limit-hint" value={limit} disabled={disabled} onChange={event => onLimit(Number(event.target.value))}>
				{LIMIT_CHOICES.map(choice => <option key={choice} value={choice}>{choice}</option>)}
			</select>
			<span id="dispatch-limit-hint" className="field-hint">{LIMIT_HINT} {QUEUE_RUNS_TEXT}</span>
		</div>
	);
}

/** The crew a Dispatch starts on (issue 1237), only with a crew saved. `pick` is undefined for the repository's own. */
export function DispatchCrewField({ state, pick, disabled, onPick }: { state: Pick<DispatchState, "crews" | "crew"> | null | undefined; pick: string | undefined; disabled?: boolean; onPick: (crew: string) => void }) {
	const crews = state?.crews ?? [];
	if (crews.length === 0) return null;
	return (
		<div className="field dispatch-crew">
			<label className="field-label" htmlFor="dispatch-crew">{CREW_LABEL}</label>
			<select id="dispatch-crew" className="field-input" aria-describedby="dispatch-crew-hint" value={crewOfDispatch(state, pick)} disabled={disabled} onChange={event => onPick(event.target.value)}>
				<option value="">{CREWS_TEXT.noCrew}</option>
				{crews.map(({ name }) => <option key={name} value={name}>{name}</option>)}
			</select>
			<span id="dispatch-crew-hint" className="field-hint">{CREW_HINT}</span>
		</div>
	);
}

/** Where a blocked issue starts (issue 1241): after its blocker, or now from the blocker's branch. */
export function DispatchStartField({ offer, blocker, label, chosen, onChoose }: { offer: StackFrom; blocker: string; label: string; chosen: boolean; onChoose: (stacked: boolean) => void }) {
	return (
		<label className="dispatch-note dispatch-start-from">
			{START_FROM_LABEL}
			<select className="field-input" aria-label={label} value={chosen ? "branch" : ""} onChange={event => onChoose(event.target.value !== "")}>
				<option value="">{waitForBlocker(blocker)}</option>
				<option value="branch">{startFromBranch(offer)}</option>
			</select>
		</label>
	);
}

/** An issue's workflow choices, none first. */
export function DispatchWorkflowOptions({ workflows }: { workflows: readonly Pick<Workflow, "name">[] }) {
	return (
		<>
			<option value="">None</option>
			{workflows.map(({ name }) => <option key={name} value={name}>{name}</option>)}
		</>
	);
}
