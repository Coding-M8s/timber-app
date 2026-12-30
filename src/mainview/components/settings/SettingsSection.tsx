import { type ReactNode, type RefObject, type SubmitEvent, useContext, useEffect, useId, useRef, useState } from "react";
import type { RepositoryAgentChange } from "../../../shared/repository-agents";
import { type Preferences, restartNeededFor } from "../../../shared/preferences";
import { useStore } from "../../store/react";
import { RestartPrompt } from "./RestartPrompt";
import { SettingsSavingContext } from "./settings-saving";

/**
 * Where saving a section stands. A failure keeps what was chosen on screen,
 * so Save can be tried again. `restart` says the save changed a preference
 * the app reads only when it starts, so a restart is offered.
 */
export type SectionSave =
	| { state: "idle" }
	| { state: "saving" }
	| { state: "saved"; restart: boolean }
	| { state: "failed"; message: string };

/** How a section saved at once, without its own Save button, says how the save went. */
export function saveNote(save: SectionSave) {
	if (save.state === "saving") return <span className="field-hint" role="status">Saving</span>;
	if (save.state === "saved") return <span className="field-hint" role="status">Saved</span>;
	if (save.state === "failed") return <span className="field-hint error" role="alert">{save.message}</span>;
	return null;
}

/**
 * Saving one section's preferences through the store: only the preferences
 * the section names, so it never undoes another section's. The store changes
 * what is on screen only once the save worked.
 */
export function useSectionSave() {
	const store = useStore();
	const { reportSaving } = useContext(SettingsSavingContext);
	const [save, setSave] = useState<SectionSave>({ state: "idle" });
	// A ref, not the state: a second Enter can arrive before the next render.
	const running = useRef(false);

	const run = async (change: Partial<Preferences>, repositoryAgents?: RepositoryAgentChange): Promise<boolean> => {
		if (running.current) return false;
		running.current = true;
		// Told at once, not after a render, so an Escape right after Save cannot close the dialog in between.
		reportSaving(true);
		setSave({ state: "saving" });
		try {
			const result = await (repositoryAgents === undefined ? store.savePreferences(change) : store.savePreferences(change, repositoryAgents));
			setSave(result.outcome === "saved" ? { state: "saved", restart: needsRestart(store.getState().preferencesAtStart, result.preferences, change) } : { state: "failed", message: result.message });
			return result.outcome === "saved";
		} finally {
			running.current = false;
			reportSaving(false);
		}
	};
	// Choosing something new puts the last outcome away, so "Saved" never stands beside an unsaved choice.
	const reset = () => {
		if (save.state === "saved" || save.state === "failed") setSave({ state: "idle" });
	};
	return { save, run, reset };
}

/**
 * `useSectionSave` with the section's draft. Until the person changes
 * something, the draft is `fromSaved`, so the fields only ever differ from
 * what is saved by what the person did. A change puts the last outcome away,
 * and a save that worked makes the draft follow what is saved again.
 */
export function useDraftSection<Draft>(fromSaved: Draft) {
	const [edited, setEdited] = useState<Draft | null>(null);
	const { save, run, reset } = useSectionSave();

	/** A new draft, or a change to the draft as it is when React applies it. */
	const change = (next: Draft | ((current: Draft) => Draft)) => {
		setEdited(current => typeof next === "function" ? (next as (current: Draft) => Draft)(current ?? fromSaved) : next);
		reset();
	};
	/** Save `preferences`, and `repositoryAgents` in the same save. When it worked, the draft follows what is saved, and `saved` runs alongside. */
	const commit = async (preferences: Partial<Preferences>, saved?: () => void, repositoryAgents?: RepositoryAgentChange) => {
		if (!await run(preferences, repositoryAgents)) return;
		setEdited(null);
		saved?.();
	};
	return { draft: edited ?? fromSaved, save, change, commit, reset };
}

/**
 * Whether a save of `change` left a preference that this section named, and
 * that the app reads only when it starts, different from what this run
 * started with. Unknown start preferences offer nothing.
 */
export function needsRestart(atStart: Preferences | null, saved: Preferences, change: Partial<Preferences>): boolean {
	if (atStart === null) return false;
	return restartNeededFor(atStart, saved).some(key => change[key] !== undefined);
}

interface SettingsSectionProps {
	title: string;
	/** One or two sentences on what the section changes and where it is kept. */
	description: string;
	/** Shown under the description, such as links to other sections it names. */
	related?: ReactNode;
	save: SectionSave;
	/** False while nothing differs from what is saved, or while what is chosen cannot be saved. */
	canSave: boolean;
	onSave: () => void;
	/** Shown before Save, such as a Cancel. */
	secondary?: ReactNode;
	/**
	 * False when a restart would not change what the saved preference does
	 * here, so none is offered after a save that would otherwise offer one.
	 */
	offerRestart?: boolean;
	/** True while nothing of the section can be edited, so its fields are off. The section says why. */
	locked?: boolean;
	/** What this Save saves, said beside it, for a section with settings its Save does not cover. */
	covers?: string | undefined;
	/** Groups that each save on their own, drawn under the form and its Save, outside the form, so they can be forms themselves. */
	after?: ReactNode;
	children: ReactNode;
}

/**
 * A labelled group of a section's settings: a heading, a short description,
 * then its rows or cards. A screen reader names the group by its heading and
 * reads the description with it. A section whose settings are all in groups
 * stacks them apart instead of setting them in one panel (docs/design.md,
 * "Settings layout").
 */
export function SettingsGroup({ title, description, className, titleRef, children }: {
	title: string;
	description?: string;
	className?: string;
	/** Lets the heading take the focus. */
	titleRef?: (element: HTMLHeadingElement | null) => void;
	children: ReactNode;
}) {
	const titleId = useId();
	const textId = useId();
	return (
		<div role="group" className={className === undefined ? "settings-group" : `settings-group ${className}`} aria-labelledby={titleId} aria-describedby={description === undefined ? undefined : textId}>
			<SettingsGroupHead titleId={titleId} title={title} textId={textId} description={description} titleRef={titleRef} />
			{children}
		</div>
	);
}

/**
 * A group's heading and its short description, as `SettingsGroup` draws
 * them, for a group that is its own form, such as one of Timber's, which
 * names itself by `titleId` and is described by `textId`. `titleRef` lets
 * the heading take the focus.
 */
export function SettingsGroupHead({ titleId, title, textId, description, titleRef }: {
	titleId: string;
	title: string;
	textId: string;
	description: string | undefined;
	titleRef?: ((element: HTMLHeadingElement | null) => void) | undefined;
}) {
	return (
		<div className="settings-group-head">
			<h4 id={titleId} ref={titleRef} tabIndex={titleRef ? -1 : undefined} className="settings-group-title">{title}</h4>
			{description !== undefined && <p id={textId} className="settings-group-text">{description}</p>}
		</div>
	);
}

/**
 * The line under a field: its hint, or in its place what is wrong with the
 * field, or a `warning` about what it holds, which can still be saved. An
 * `alert` problem is a new node, so a screen reader says it once; a warning
 * is a new status node too.
 */
export function FieldNote({ id, error, warning = null, hint, alert }: { id: string; error: string | null; warning?: string | null; hint: string; alert: boolean }) {
	if (error === null && warning !== null) return <span key="warning" id={id} className="field-hint" role="status">{warning}</span>;
	if (error === null) return <span id={id} className="field-hint">{hint}</span>;
	return <span key="error" id={id} className="field-hint error" role={alert ? "alert" : undefined}>{error}</span>;
}

/** A group's settings in one panel, a row each, as a section without groups sets them. */
export function SettingsRows({ children }: { children: ReactNode }) {
	return <div className="settings-rows">{children}</div>;
}

/**
 * One item of a list in a group, such as an agent, in a card: its fields on
 * top, and how it stands below them, set apart. The status part is left out
 * when `status` is not given, and hidden by CSS while it draws nothing. Goes
 * in a `ul.settings-cards`.
 */
export function SettingsCard({ fields, status, className }: { fields: ReactNode; status?: ReactNode; className?: string }) {
	return (
		<li className={className === undefined ? "settings-card" : `settings-card ${className}`}>
			<div className="settings-card-fields">{fields}</div>
			{status !== undefined && <div className="settings-card-status">{status}</div>}
		</li>
	);
}

/** A section's title and what it is for, as every section opens. */
function SettingsSectionHead({ titleId, title, description, related }: { titleId: string; title: string; description: string; related?: ReactNode }) {
	return (
		<header className="settings-section-head">
			<h3 id={titleId} className="settings-section-title">{title}</h3>
			<p className="settings-section-text">{description}</p>
			{related}
		</header>
	);
}

/**
 * A section with nothing to save, such as About, or whose groups each save
 * on their own, such as Machine and Repository: the same title and
 * description as a section with a Save, then its groups, with no form,
 * no foot, and no Save of its own.
 */
export function SettingsPage({ title, description, related, children }: { title: string; description: string; related?: ReactNode; children: ReactNode }) {
	const titleId = useId();
	return (
		<section className="settings-section" aria-labelledby={titleId}>
			<SettingsSectionHead titleId={titleId} title={title} description={description} related={related} />
			<div className="dialog-fields">{children}</div>
		</section>
	);
}

/**
 * The fields are disabled while a section saves, which takes focus away from
 * the one in use. When the save ends and focus was lost that way, give it to
 * Save, which stays focusable. The groups under the form stay in use while
 * it saves, so focus there was not lost.
 */
function useFocusAfterSave(saving: boolean) {
	const form = useRef<HTMLFormElement>(null);
	const saveButton = useRef<HTMLButtonElement>(null);
	const wasSaving = useRef(false);
	useEffect(() => {
		const ended = wasSaving.current && !saving;
		wasSaving.current = saving;
		const section = form.current?.closest(".settings-section");
		if (ended && section && !section.contains(document.activeElement)) saveButton.current?.focus();
	}, [saving]);
	return { form, saveButton };
}

/** Why a section's save failed, above its Save. */
function SaveFailure({ save }: { save: SectionSave }) {
	if (save.state !== "failed") return null;
	return (
		<div className="sidebar-error" role="alert">
			<p className="sidebar-error-title">Could not save</p>
			<p className="sidebar-error-text">{save.message}</p>
			<p className="sidebar-error-text">Nothing changed. What you chose is still here to save again.</p>
		</div>
	);
}

/** The bar along the bottom of a section's form: what its Save covers, when said, how the last save went, and Save. */
function SectionFoot({ save, blocked, covers, secondary, saveButton }: Pick<SettingsSectionProps, "save" | "covers" | "secondary"> & { blocked: boolean; saveButton: RefObject<HTMLButtonElement | null> }) {
	const coversId = useId();
	return (
		<div className="settings-section-foot">
			{covers !== undefined && <p id={coversId} className="settings-section-covers">{covers}</p>}
			<p className="settings-section-status" role="status">{save.state === "saved" ? "Saved" : ""}</p>
			{secondary}
			{/* Marked, not disabled, so a keyboard user who just saved keeps focus here. */}
			<button ref={saveButton} type="submit" className="button primary" data-reserve="Saving" aria-disabled={blocked} aria-describedby={covers === undefined ? undefined : coversId}>
				{save.state === "saving" ? "Saving" : "Save"}
			</button>
		</div>
	);
}

/**
 * One section of the Settings dialog: its fields, and a Save of its own, as
 * the design asks. With `after`, the Save stays with the form it saves, and
 * the groups that save on their own follow it in the same layout.
 */
export function SettingsSection({ title, description, related, save, canSave, onSave, secondary, offerRestart = true, locked = false, covers, after, children }: SettingsSectionProps) {
	const titleId = useId();
	const saving = save.state === "saving";
	const blocked = saving || !canSave;
	const { form, saveButton } = useFocusAfterSave(saving);

	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!blocked) onSave();
	};
	const formProps = { ref: form, "aria-labelledby": titleId, "aria-busy": saving, onSubmit: submit };
	const head = <SettingsSectionHead titleId={titleId} title={title} description={description} related={related} />;
	const fields = (
		<>
			<fieldset className="dialog-fields" disabled={saving || locked}>{children}</fieldset>
			<SaveFailure save={save} />
			<SectionFoot save={save} blocked={blocked} covers={covers} secondary={secondary} saveButton={saveButton} />
			{save.state === "saved" && save.restart && offerRestart && <RestartPrompt />}
		</>
	);
	if (after === undefined) return <form className="settings-section" {...formProps}>{head}{fields}</form>;
	return (
		<section className="settings-section" aria-labelledby={titleId}>
			{head}
			<form className="settings-section-form" {...formProps}>{fields}</form>
			<div className="dialog-fields">{after}</div>
		</section>
	);
}
