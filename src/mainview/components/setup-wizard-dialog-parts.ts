import type { TimberConfigScope, TimberSettingsReadResult, TimberSettingsSaveRequest, TimberSettingsSaveResult, TimberSettingsSnapshot, TimberValues } from "../../shared/timber-config";
import { WIZARD_STEPS, type WizardStep, firstStepOf, wizardSaveRequest } from "../setup-wizard-format";
import { type GroupDrafts, type GroupOutcome, draftsOf, jiraTokenProblem } from "../timber-settings-format";

/** What the wizard reads and holds, as its pieces need it. */
export interface WizardInput {
	scope: TimberConfigScope;
	step: WizardStep;
	/** This scope's settings as read, or null while they are read. */
	result: TimberSettingsReadResult | null;
	/** The machine defaults as read, while the repository's own settings are shown. */
	machineResult: TimberSettingsReadResult | null;
	edited: Partial<GroupDrafts>;
	outcome: GroupOutcome;
}

/**
 * What the setup wizard shows, worked out from what it read and holds.
 * Pure, so the wizard's choices can be tested without a window.
 */
export interface WizardLook {
	settings: TimberSettingsSnapshot | null;
	machine: TimberValues | null;
	drafts: GroupDrafts | null;
	busy: boolean;
	/** The shown step's position, from 0. */
	index: number;
	messages: readonly string[];
	tokenRefused: boolean;
}

export function describeWizard({ scope, step, result, machineResult, edited, outcome }: WizardInput): WizardLook {
	const settings = result?.outcome === "read" ? result.settings : null;
	const machine = scope === "repository" && machineResult?.outcome === "read" ? machineResult.settings.values : null;
	const drafts: GroupDrafts | null = settings === null ? null : { ...draftsOf(settings.values), ...edited };
	return {
		settings,
		machine,
		drafts,
		busy: outcome.state === "saving",
		index: WIZARD_STEPS.indexOf(step),
		messages: outcome.state === "invalid" ? outcome.fields : [],
		tokenRefused: drafts !== null && jiraTokenProblem(drafts.tracking, machine) !== null,
	};
}

/** Which body the shown step has: the settings are read, could not be read, or each step draws its own. */
export type WizardBody = "reading" | "failed" | "intro" | "review" | "fields";

export function wizardBodyKind(result: TimberSettingsReadResult | null, step: WizardStep): WizardBody {
	if (result === null) return "reading";
	if (result.outcome === "failed") return "failed";
	if (step === "scope") return "intro";
	return step === "review" ? "review" : "fields";
}

/** The foot of the wizard: the notes under the command, and what Back and the last button do. */
export function wizardFoot(look: WizardLook, step: WizardStep) {
	const review = step === "review";
	return {
		/** Whether the command shown passes `--edit-tracked`. */
		editsTracked: look.settings?.tracked === true,
		tokenNote: review && look.tokenRefused,
		backDisabled: look.busy || look.index === 0,
		nextDisabled: look.busy || look.settings === null || (review && look.tokenRefused),
		nextLabel: review ? (look.busy ? "Saving" : "Save") : "Next",
	};
}

/**
 * What Enter or the last button does: the next step, or, on the last step
 * once it has shown for `delay` milliseconds, the save. Nothing while it
 * saves or before the settings are read.
 */
export function wizardSubmit(look: WizardLook, step: WizardStep, shownFor: number, delay: number): "next" | "save" | null {
	if (look.busy || look.settings === null) return null;
	if (step !== "review") return "next";
	return shownFor >= delay ? "save" : null;
}

/**
 * What Save sends, or null when it may not run yet: the settings or drafts
 * are still being read, or a login typed is refused.
 */
export function wizardSaveOf(look: Pick<WizardLook, "settings" | "drafts" | "machine">, scope: TimberConfigScope, repository: string): TimberSettingsSaveRequest | null {
	if (look.settings === null || look.drafts === null) return null;
	return wizardSaveRequest(scope, repository, look.settings, look.drafts, look.machine);
}

/** The step to show after a save that did not go through: the first that draws a field Timber refused, else the same one. */
export function stepAfterSave(answer: TimberSettingsSaveResult, step: WizardStep): WizardStep {
	return answer.outcome === "invalid" ? firstStepOf(answer.invalidFields) : step;
}
