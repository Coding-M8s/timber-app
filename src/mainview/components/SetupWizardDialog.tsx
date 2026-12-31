import { type ReactNode, type SubmitEvent, useEffect, useId, useRef, useState } from "react";
import type { Repository } from "../../shared/model";
import { type Integration, type TimberConfigScope, type TimberSettingsReadResult, REPOSITORY_CONFIG_FILE, shownApplyArguments } from "../../shared/timber-config";
import { describeTimberCommand } from "../../shared/timber-result";
import { WIZARD_STEPS, WIZARD_STEP_TITLES, type WizardStep, describeChoices, describeScope } from "../setup-wizard-format";
import { useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { type GroupDrafts, type GroupOutcome, type TimberGroup, DRAWN_PATHS, IDLE_OUTCOME as IDLE, TIMBER_EDITOR_DESCRIPTION, TIMBER_GROUP_TITLES, groupMessages, outcomeOfSave } from "../timber-settings-format";
import { CopiedFields, GitFields, LauncherFields, RowRemovedContext, SaveOutcomeNotes, ScriptsFields, TrackingFields, rowRemover, useTimberDrafts, useTimberRead } from "./settings/TimberSections";
import { reservedLabels } from "./OperationDialog";
import { TimberFailureDetails } from "./TimberFailureDetails";
import { type WizardBody, type WizardLook, describeWizard, stepAfterSave, wizardBodyKind, wizardFoot, wizardSaveOf, wizardSubmit } from "./setup-wizard-dialog-parts";
import { useDialogDismiss } from "./dialog-dismiss";

/** How long the last step shows before Save acts, so a double click on Next cannot save unseen. */
const SAVE_DELAY_MILLISECONDS = 500;
const ALL_DRAWN = Object.values(DRAWN_PATHS).flat();
/** Every label of the last button, so it keeps one width and Cancel and Back never move. */
const NEXT_LABELS = reservedLabels(["Next", "Save", "Saving"]);

function useWizardRefs() {
	return {
		dialog: useRef<HTMLDialogElement>(null),
		// A ref, not the state: a second Enter or an Escape can arrive before the next render.
		saving: useRef(false),
		// When the shown step last changed. A second click of a double click, or a held Enter, that walked
		// onto the last step must not save before the command there could be seen.
		stepShownAt: useRef(0),
		stepTitle: useRef<HTMLParagraphElement>(null),
		firstRender: useRef(true),
	};
}

type WizardRefs = ReturnType<typeof useWizardRefs>;

function useWizardIds() {
	return { titleId: useId(), stepTitleId: useId() };
}

function useWizardEffects({ dialog, stepShownAt, stepTitle, firstRender }: WizardRefs, step: WizardStep) {
	// Opened as a modal, so the rest of the window is inert and focus stays inside.
	useEffect(() => {
		const element = dialog.current;
		if (element && !element.open) element.showModal();
		return () => element?.close();
	}, []);

	// Each step takes the focus on its title, so Enter held on Next stops there, and a screen reader hears the step.
	useEffect(() => {
		stepShownAt.current = performance.now();
		if (firstRender.current) {
			firstRender.current = false;
			return;
		}
		stepTitle.current?.focus();
	}, [step]);
}

/** What the wizard's pieces share: what it holds, what it read, and what it shows. */
interface WizardState {
	store: AppStore;
	repository: Repository;
	refs: WizardRefs;
	ids: ReturnType<typeof useWizardIds>;
	scope: TimberConfigScope;
	setScope: (scope: TimberConfigScope) => void;
	step: WizardStep;
	setStep: (step: WizardStep) => void;
	timberDrafts: ReturnType<typeof useTimberDrafts>;
	outcome: GroupOutcome;
	setOutcome: (outcome: GroupOutcome) => void;
	read: ReturnType<typeof useTimberRead>[0];
	readAgain: () => Promise<void>;
	look: WizardLook;
}

interface WizardParts extends WizardState {
	actions: ReturnType<typeof wizardActions>;
}

/** What the wizard does when the person closes it, changes a field, or picks where to save. */
function wizardEdits({ store, scope, setScope, outcome, setOutcome, timberDrafts, refs }: WizardState) {
	const close = () => {
		if (!refs.saving.current) store.closeDialog();
	};

	const change = <Group extends TimberGroup>(group: Group, draft: GroupDrafts[Group]) => timberDrafts.change(group, draft, outcome, () => setOutcome(IDLE));

	const chooseScope = (next: TimberConfigScope) => {
		if (next === scope) return;
		setScope(next);
		setOutcome(IDLE);
		timberDrafts.clearChecks();
	};
	return { close, change, chooseScope };
}

/** What the wizard does when the person checks a connection, moves on, or saves. */
function wizardActions(state: WizardState) {
	const { store, repository, scope, step, setStep, setOutcome, timberDrafts, refs, look } = state;
	const { settings, drafts, machine, index } = look;
	const saving = refs.saving;

	const save = async () => {
		const request = saving.current ? null : wizardSaveOf(look, scope, repository.path);
		if (request === null) return;
		saving.current = true;
		setOutcome({ state: "saving" });
		try {
			const answer = await store.saveTimberSettings(request);
			if (answer.outcome === "saved") {
				saving.current = false;
				store.closeDialog();
				return;
			}
			setOutcome(outcomeOfSave(answer, scope));
			setStep(stepAfterSave(answer, step));
		} finally {
			saving.current = false;
		}
	};

	const check = async (integration: Integration) => {
		if (settings === null || drafts === null) return;
		await timberDrafts.check(integration, { scope, repository: scope === "repository" ? repository.path : null, tracking: drafts.tracking, values: settings.values, machine });
	};

	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		const action = wizardSubmit(look, step, performance.now() - refs.stepShownAt.current, SAVE_DELAY_MILLISECONDS);
		if (action === "next") setStep(WIZARD_STEPS[index + 1]!);
		else if (action === "save") void save();
	};
	return { ...wizardEdits(state), check, submit };
}

function groupProps<Group extends TimberGroup>({ look, scope, actions }: WizardParts, group: Group) {
	return {
		draft: look.drafts![group],
		onChange: (draft: GroupDrafts[Group]) => actions.change(group, draft),
		scope,
		machine: look.machine,
		messages: look.messages,
	};
}

function scopeChoice({ repository, ids, scope, actions }: WizardParts) {
	return (
		<fieldset className="settings-choice">
			<legend className="field-label">Save these settings for</legend>
			{(["repository", "machine"] as const).map(candidate => (
				<label key={candidate} className="check">
					<input type="radio" name={`${ids.titleId}-scope`} value={candidate} checked={scope === candidate} onChange={() => actions.chooseScope(candidate)} />
					<span className="check-text">
						{describeScope(candidate, repository.name)}
						<span className="check-hint">
							{candidate === "repository"
								? `In ${REPOSITORY_CONFIG_FILE} in its primary checkout. The machine defaults fill in what it leaves alone.`
								: "As machine defaults, as timber setup --global saves them. A repository's own settings take their place."}
						</span>
					</span>
				</label>
			))}
		</fieldset>
	);
}

function failedBody(parts: WizardParts) {
	const { step, read, readAgain } = parts;
	const { failure } = read.result as Extract<TimberSettingsReadResult, { outcome: "failed" }>;
	return (
		<>
			{/* The other scope stays a choice, so a file Timber cannot read does not hold the wizard on it. */}
			{step === "scope" && scopeChoice(parts)}
			<TimberFailureDetails title="Could not read these settings" failure={failure} />
			<p className="dialog-note">Nothing can be set up here until Timber can read them. A file Timber cannot read is fixed in an editor.</p>
			<div><button type="button" className="button quiet" disabled={read.reading} onClick={() => void readAgain()}>{read.reading ? "Reading" : "Read again"}</button></div>
		</>
	);
}

function introBody(parts: WizardParts) {
	const settings = parts.look.settings!;
	return (
		<>
			<p className="settings-section-text">
				Everything works with Timber's defaults. These steps set your editor, coding assistant, starting branch, setup scripts, the ignored files copied into new worktrees, and issue tracking.
				Each one can be left as it is. Nothing is saved until the last step.
			</p>
			{scopeChoice(parts)}
			<p className="settings-section-text">
				{settings.exists ? <>Changes <span className="mono">{settings.path}</span>.</> : <>Creates <span className="mono">{settings.path}</span>.</>}
			</p>
		</>
	);
}

function trackedFileNote({ look }: WizardParts) {
	return look.settings!.tracked && (
		<div className="sidebar-error info" role="status">
			<p className="sidebar-error-title">Git tracks this {REPOSITORY_CONFIG_FILE}</p>
			<p className="sidebar-error-text">
				Saving changes the file in the working tree, so the change shows in Git status for everyone's next commit. The index is left alone.
			</p>
		</div>
	);
}

function reviewBody(parts: WizardParts) {
	const { repository, scope, look, outcome, setOutcome, readAgain } = parts;
	const rest = groupMessages(look.messages, ALL_DRAWN).rest;
	return (
		<>
			<dl className="wizard-summary">
				<dt>{WIZARD_STEP_TITLES.scope}</dt>
				<dd>{describeScope(scope, repository.name)}</dd>
				{describeChoices(look.drafts!, scope).map(choice => [
					<dt key={`${choice.group}-title`}>{TIMBER_GROUP_TITLES[choice.group]}</dt>,
					<dd key={`${choice.group}-text`}>{choice.text}</dd>,
				])}
			</dl>
			{trackedFileNote(parts)}
			<SaveOutcomeNotes outcome={outcome} rest={rest} onReadAgain={() => void readAgain().then(() => setOutcome(IDLE))} marked="The fields it named are marked in their steps." />
		</>
	);
}

/** The fields of one step, drawn only while that step shows. */
function onStep(parts: WizardParts, step: WizardStep, fields: () => ReactNode) {
	return parts.step === step && fields();
}

function fieldsBody(parts: WizardParts) {
	const { look, timberDrafts, actions, outcome, setOutcome } = parts;
	return (
		<RowRemovedContext value={rowRemover(outcome, setOutcome)}>
			{onStep(parts, "editor", () => (
				<>
					<p className="settings-section-text">{TIMBER_EDITOR_DESCRIPTION}</p>
					<LauncherFields kind="editor" {...groupProps(parts, "editor")} />
				</>
			))}
			{onStep(parts, "agent", () => <LauncherFields kind="agent" {...groupProps(parts, "agent")} />)}
			{onStep(parts, "git", () => <GitFields {...groupProps(parts, "git")} />)}
			{onStep(parts, "scripts", () => <ScriptsFields {...groupProps(parts, "scripts")} />)}
			{onStep(parts, "copied", () => <CopiedFields {...groupProps(parts, "copied")} />)}
			{onStep(parts, "tracking", () => <TrackingFields {...groupProps(parts, "tracking")} values={look.settings!.values} credentials={look.settings!.credentials} checks={timberDrafts.checks} onCheck={integration => void actions.check(integration)} busy={look.busy} />)}
		</RowRemovedContext>
	);
}

const BODIES: Record<WizardBody, (parts: WizardParts) => ReactNode> = {
	reading: () => <p className="settings-section-text" role="status">Reading</p>,
	failed: failedBody,
	intro: introBody,
	review: reviewBody,
	fields: fieldsBody,
};

function savingStatus() {
	return (
		<div className="dialog-status">
			<div className="dialog-progress">
				<div className="progress" role="progressbar" aria-label="Saving" />
				<p className="dialog-progress-text" role="status">Saving</p>
			</div>
		</div>
	);
}

function wizardFooter({ scope, step, setStep, look, actions }: WizardParts) {
	const foot = wizardFoot(look, step);
	return (
		<footer className="dialog-foot">
			{step === "review" && (
				<pre className="dialog-command" aria-label="Command that will run">{describeTimberCommand(shownApplyArguments(scope, foot.editsTracked))}</pre>
			)}
			{foot.tokenNote && <p className="dialog-note">The Jira API token looks like the site address. Go back to {TIMBER_GROUP_TITLES.tracking} to correct it.</p>}
			<div className="dialog-buttons">
				<button type="button" className="button quiet" disabled={look.busy} onClick={actions.close}>Cancel</button>
				<button type="button" className="button quiet" disabled={foot.backDisabled} onClick={() => setStep(WIZARD_STEPS[look.index - 1]!)}>Back</button>
				<button type="submit" className="button primary" data-reserve={NEXT_LABELS} disabled={foot.nextDisabled}>
					{foot.nextLabel}
				</button>
			</div>
		</footer>
	);
}

function wizardForm(parts: WizardParts) {
	const { repository, scope, ids, refs, step, read, look, actions } = parts;
	return (
		<form className="dialog-form" aria-busy={look.busy} aria-describedby={ids.stepTitleId} onSubmit={actions.submit} noValidate>
			<header className="dialog-head">
				<h2 id={ids.titleId} className="dialog-title">{scope === "machine" ? "Set up Timber for this machine" : `Set up Timber for ${repository.name}`}</h2>
			</header>
			<p id={ids.stepTitleId} ref={refs.stepTitle} tabIndex={-1} className="wizard-step" aria-live="polite">
				Step {look.index + 1} of {WIZARD_STEPS.length}: {WIZARD_STEP_TITLES[step]}
			</p>
			{/* The step scrolls when it is taller than the dialog; the header and the buttons stay. */}
			<div className="dialog-body">
				<fieldset className="dialog-fields" disabled={look.busy}>{BODIES[wizardBodyKind(read.result, step)](parts)}</fieldset>
			</div>
			{look.busy && savingStatus()}
			{wizardFooter(parts)}
		</form>
	);
}

/**
 * "Set up Timber": the choices of `timber setup`, one step at a time,
 * saved once at the end through Timber's settings commands, as Settings
 * saves them. The last step shows the exact command before it runs. Cancel,
 * Escape, or closing saves nothing, and a setup prompt stays. Once Timber
 * saved, the store has read the repositories again, so the prompt is gone
 * when the wizard closes.
 *
 * It opens from the setup prompt of a repository new to Timber, and at any
 * time from the palette and from Settings, for a repository already set up
 * too. The settings go to the repository's `.timber.toml`, or, as `timber
 * setup --global` offers, to the machine defaults. It starts on
 * `initialScope`: the machine defaults when Settings, Machine opened it,
 * otherwise the repository. Each scope is read through Timber when chosen,
 * and what was typed carries over between them.
 */
export function SetupWizardDialog({ repository, initialScope = "repository" }: { repository: Repository; initialScope?: TimberConfigScope | undefined }) {
	const store = useStore();
	const refs = useWizardRefs();
	const ids = useWizardIds();
	const [scope, setScope] = useState<TimberConfigScope>(initialScope);
	const [step, setStep] = useState<WizardStep>("scope");
	const timberDrafts = useTimberDrafts();
	const [outcome, setOutcome] = useState<GroupOutcome>(IDLE);

	const [read, readAgain] = useTimberRead({ scope, repository: scope === "repository" ? repository.path : null }, scope);
	const [machineRead] = useTimberRead(scope === "repository" ? { scope: "machine", repository: null } : null, scope);
	useWizardEffects(refs, step);

	const look = describeWizard({ scope, step, result: read.result, machineResult: machineRead.result, edited: timberDrafts.edited, outcome });
	const state: WizardState = { store, repository, refs, ids, scope, setScope, step, setStep, timberDrafts, outcome, setOutcome, read, readAgain, look };
	const parts: WizardParts = { ...state, actions: wizardActions(state) };

	const dismiss = useDialogDismiss(() => {
		// Escape and a click outside ask to close, through the store, and never while the save runs.
		parts.actions.close();
	}, { kind: "set-up-timber", dialog: refs.dialog });
	return (
		<dialog
			ref={refs.dialog}
			className="dialog setup-wizard steady"
			aria-labelledby={ids.titleId}
			{...dismiss}
		>
			{/* Timber decides what is valid, an email included, so the webview's own checks never hold a step back. */}
			{wizardForm(parts)}
		</dialog>
	);
}
