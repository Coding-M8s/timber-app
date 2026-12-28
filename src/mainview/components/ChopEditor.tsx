import type { ReactNode, Ref, SubmitEvent } from "react";
import type { AgentSetting } from "../../shared/agent";
import { CHOP_DESCRIPTION_LIMIT, CHOP_KINDS, CHOP_TEXT_LIMIT, type ChopKind, type ListedChop, chopKindWord } from "../../shared/chops";
import type { SoundChoice } from "../../shared/sound-setting";
import { SESSION_NAME_LIMIT } from "../../shared/terminal";
import { type ChopDraftChange, type ChopForm, type ChopScopeOption, chopAgentOptions, describeFileChopView } from "../chop-format";
import { SoundPicker } from "./SoundPicker";

/*
 * What the chops panel draws in its list's place while a chop is made,
 * changed, or viewed (issue 1454): the kind, the name, and the text, then the
 * rest under "More options". Drawn from their data, so they can be tested
 * without a window. The way back, also by Escape, is the panel's
 * (`SidePanelInside` in ./SidePanel.tsx).
 */

/** "More options": whether it is open, which the panel keeps, so it stays as the person left it. */
interface MoreProps {
	more: boolean;
	onMore: (open: boolean) => void;
}

export interface ChopFormViewProps extends MoreProps {
	idBase: string;
	form: ChopForm;
	scopeOptions: readonly ChopScopeOption[];
	agents: readonly AgentSetting[];
	/** Why the form cannot be saved as it is, or null. */
	problem: string | null;
	/** Whether Save was tried with the problem, so it is said as an alert. Before that, a form with nothing typed only says what it needs. */
	tried: boolean;
	/** What the form says without stopping the save, such as a chop it takes the place of. */
	notes: readonly string[];
	/** Why the last save failed, or null. */
	failure: string | null;
	/** Why nothing can be saved now, or null. */
	blocked: string | null;
	saving: boolean;
	/** What choosing or playing the sound last came to, when it went wrong, or null. */
	soundProblem: string | null;
	/** The file "Your own file" last chose for this form, saved or not. */
	customSoundPath: string | undefined;
	nameRef?: Ref<HTMLInputElement>;
	onChange: (change: ChopDraftChange) => void;
	onChooseSoundFile: () => void;
	onPlaySound: () => void;
	onSave: () => void;
	onCancel: () => void;
}

/** The chop's name as the form shows it: "chop" until one is typed. */
export function chopFormName(form: Pick<ChopForm, "name">): string {
	const name = form.name.trim();
	return name === "" ? "chop" : name;
}

/** The title over a form or view. */
export function chopFormTitle(mode: "new" | "edit" | "view"): string {
	return { new: "New chop", edit: "Edit chop", view: "View chop" }[mode];
}

/** The label of a chop's text. */
export function chopTextLabel(kind: ChopKind): string {
	return kind === "command" ? "What to run" : "What to ask the agent";
}

/** The value of a select whose empty value means none. */
const noneIfEmpty = (value: string): string | null => value === "" ? null : value;

/** The form's field ids, each from its part. */
type FieldId = (part: string) => string;

/** Command or Prompt, as two buttons side by side. Without `onKind` they only show which it is. */
function kindSwitch(kind: ChopKind, onKind?: (kind: ChopKind) => void) {
	return (
		<div className="chop-form-kinds" role="group" aria-label="Kind">
			{CHOP_KINDS.map(choice => (
				<button key={choice} type="button" className="chop-form-kind" aria-pressed={choice === kind} disabled={onKind === undefined} onClick={() => onKind?.(choice)}>{chopKindWord(choice)}</button>
			))}
		</div>
	);
}

/** One field: its label, then its control. */
function field(id: string, label: string, control: ReactNode) {
	return (
		<div className="field">
			<label className="field-label" htmlFor={id}>{label}</label>
			{control}
		</div>
	);
}

/** A line of text that is only shown. */
const shownLine = (id: string, value: string) => <input id={id} className="field-input" type="text" readOnly value={value} />;

const textRows = (text: string) => Math.min(8, text.split("\n").length);

function moreOptions({ more, onMore }: MoreProps, fields: ReactNode) {
	return (
		<details className="chop-form-more" open={more} onToggle={event => onMore(event.currentTarget.open)}>
			<summary>More options</summary>
			<div className="chop-form-fields">{fields}</div>
		</details>
	);
}

function nameAndText({ form, problem, tried, nameRef, onChange }: ChopFormViewProps, id: FieldId) {
	const invalid = tried && problem !== null;
	return (
		<>
			{field(id("name"), "Name", (
				<input
					ref={nameRef}
					id={id("name")}
					className="field-input"
					type="text"
					autoComplete="off"
					maxLength={SESSION_NAME_LIMIT}
					value={form.name}
					aria-invalid={invalid}
					data-side-panel-focus=""
					onChange={event => onChange({ name: event.target.value })}
				/>
			))}
			{field(id("text"), chopTextLabel(form.kind), (
				<textarea
					id={id("text")}
					className="field-input mono"
					rows={textRows(form.text)}
					spellCheck={form.kind === "prompt"}
					maxLength={CHOP_TEXT_LIMIT}
					value={form.text}
					aria-invalid={invalid}
					onChange={event => onChange({ text: event.target.value })}
				/>
			))}
		</>
	);
}

function descriptionAndScope({ form, scopeOptions, onChange }: ChopFormViewProps, id: FieldId) {
	return (
		<>
			{field(id("description"), "Description", (
				<input
					id={id("description")}
					className="field-input"
					type="text"
					autoComplete="off"
					maxLength={CHOP_DESCRIPTION_LIMIT}
					value={form.description}
					onChange={event => onChange({ description: event.target.value })}
				/>
			))}
			{field(id("scope"), "For", (
				<select id={id("scope")} className="field-input" value={form.repository ?? ""} onChange={event => onChange({ repository: noneIfEmpty(event.target.value) })}>
					{scopeOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
				</select>
			))}
		</>
	);
}

function agentField({ form, agents, onChange }: ChopFormViewProps, id: FieldId) {
	return form.kind === "prompt" && field(id("agent"), "Agent", (
		<select id={id("agent")} className="field-input" value={form.agent ?? ""} onChange={event => onChange({ agent: noneIfEmpty(event.target.value) })}>
			{chopAgentOptions(agents, form.agent).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
		</select>
	));
}

function soundField({ form, saving, soundProblem, customSoundPath, onChange, onChooseSoundFile, onPlaySound }: ChopFormViewProps, id: FieldId) {
	return (
		<div className="field">
			<label className="field-label" htmlFor={id("sound")}>Sound</label>
			<div className="chop-editor-sound">
				<SoundPicker
					id={id("sound")}
					label={chopFormName(form)}
					sound={form.sound}
					customPath={customSoundPath}
					disabled={saving}
					onPick={sound => onChange({ sound })}
					onChooseFile={onChooseSoundFile}
					onPlay={onPlaySound}
				/>
			</div>
			<span className="field-hint">{CHOP_SOUND_HINT}</span>
			{soundProblem !== null && <p className="field-error" role="alert">{soundProblem}</p>}
		</div>
	);
}

/** What the form says under its fields: notes, what it needs, and why it cannot be or was not saved. */
function formMessages({ form, problem, tried, notes, failure, blocked }: ChopFormViewProps) {
	const blank = form.name.trim() === "" && form.text.trim() === "";
	return (
		<>
			{notes.map(note => <p key={note} className="field-hint">{note}</p>)}
			{problem !== null && !tried && blank && <p className="field-hint">Type a name and a {form.kind}.</p>}
			{problem !== null && !tried && !blank && <p className="field-error">{problem}</p>}
			{problem !== null && tried && <p className="field-error" role="alert">{problem}</p>}
			{blocked !== null && <p className="field-error">{blocked}</p>}
			{failure !== null && <p className="field-error" role="alert">Not saved: {failure}</p>}
		</>
	);
}

/** The form that makes a chop, or changes one of the person's own. */
export function ChopFormView(props: ChopFormViewProps) {
	const { idBase, form, blocked, saving, onChange, onSave, onCancel } = props;
	const id = (part: string) => `${idBase}-${part}`;
	const unavailable = saving || blocked !== null;
	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!unavailable) onSave();
	};
	return (
		<form className="chop-editor chop-form" onSubmit={submit} noValidate>
			{kindSwitch(form.kind, kind => onChange({ kind }))}
			{nameAndText(props, id)}
			{moreOptions(props, <>{descriptionAndScope(props, id)}{agentField(props, id)}{soundField(props, id)}</>)}
			{formMessages(props)}
			<div className="chop-editor-actions">
				<button type="button" className="button quiet" onClick={onCancel}>Cancel</button>
				<button type="submit" className="button primary" aria-disabled={unavailable} title={blocked ?? undefined}>{saving ? "Saving" : "Save"}</button>
			</div>
		</form>
	);
}

/** What a chop's Sound field says under it. */
export const CHOP_SOUND_HINT = "Plays when the chop starts, unless Play each chop's sound is off in Settings, Chops. One sound plays at a time, for at most 4 seconds.";

export interface FileChopViewProps extends MoreProps {
	idBase: string;
	chop: ListedChop;
	/** The repository file's full path. */
	path: string;
	/** Whether the sound's save waits for its answer. */
	saving: boolean;
	/** Why nothing can be saved now, or null. */
	blocked: string | null;
	/** Why the sound was not saved, or what choosing or playing it came to, or null. */
	soundProblem: string | null;
	/** The file "Your own file" last chose here, saved or not. */
	customSoundPath: string | undefined;
	onClose: () => void;
	/** A sound was picked: it is saved at once, in the app's settings. */
	onPickSound: (sound: SoundChoice | null) => void;
	onChooseSoundFile: () => void;
	onPlaySound: () => void;
}

function fileSoundField({ chop, saving, blocked, soundProblem, customSoundPath, onPickSound, onChooseSoundFile, onPlaySound }: FileChopViewProps, id: FieldId) {
	return (
		<div className="field">
			<label className="field-label" htmlFor={id("sound")}>Sound</label>
			<div className="chop-editor-sound">
				<SoundPicker
					id={id("sound")}
					label={chop.name}
					sound={chop.sound}
					customPath={customSoundPath}
					disabled={saving || blocked !== null}
					onPick={onPickSound}
					onChooseFile={onChooseSoundFile}
					onPlay={onPlaySound}
				/>
			</div>
			<span className="field-hint">{saving ? "Saving the sound" : `Kept in the app's settings, never in the file. ${CHOP_SOUND_HINT}`}</span>
			{blocked !== null && <p className="field-error">{blocked}</p>}
			{soundProblem !== null && <p className="field-error" role="alert">{soundProblem}</p>}
		</div>
	);
}

/** A chop from the repository file, in the form's layout and read-only: the app never writes that file. Its sound is the person's, saved at once in the app's settings, so there is no Save. */
export function FileChopView(props: FileChopViewProps) {
	const { idBase, chop, path, onClose } = props;
	const id = (part: string) => `${idBase}-${part}`;
	return (
		<div className="chop-editor chop-form">
			{kindSwitch(chop.kind)}
			{field(id("name"), "Name", shownLine(id("name"), chop.name))}
			{field(id("text"), chopTextLabel(chop.kind), <textarea id={id("text")} className="field-input mono" rows={textRows(chop.text)} readOnly value={chop.text} />)}
			<p className="field-hint">{describeFileChopView(path)}</p>
			{moreOptions(props, (
				<>
					{chop.description !== "" && field(id("description"), "Description", shownLine(id("description"), chop.description))}
					{chop.agent !== null && field(id("agent"), "Agent", shownLine(id("agent"), chop.agent))}
					{fileSoundField(props, id)}
				</>
			))}
			<div className="chop-editor-actions">
				<button type="button" className="button quiet" onClick={onClose}>Close</button>
			</div>
		</div>
	);
}
