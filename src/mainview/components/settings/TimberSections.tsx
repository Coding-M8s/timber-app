import { type ReactNode, type RefObject, type SubmitEvent, createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import {
	type Integration, type TimberConfigScope, type TimberSettingsReadResult, type TimberSettingsRequest, type TimberSettingsSaveRequest,
	type TimberSettingsSnapshot, type TimberValues, REPOSITORY_CONFIG_FILE, invalidFieldPath, shownApplyArguments, shownCheckArguments,
} from "../../../shared/timber-config";
import type { TimberFailure } from "../../../shared/model";
import { describeTimberCommand } from "../../../shared/timber-result";
import { useAppState, useStore } from "../../store/react";
import type { AppState, SettingsFocusGroup } from "../../store/state";
import type { AppStore } from "../../store/store";
import {
	type CheckOutcome, type CopiedDraft, type GitDraft, type GroupDrafts, type GroupOutcome, type LauncherDraft, type LauncherPreset, type Mode, type ScriptsDraft, type SettingsGroup, type TimberGroup,
	type TrackingDraft, LAUNCHER_AGENT_PRESETS, LAUNCHER_COMMAND_HINT, EDITOR_PRESETS, IDLE_OUTCOME as IDLE, INTEGRATION_LABELS, SETTINGS_GROUP_TITLES, TRACKER_CHOICES, sameValue,
	COPIED_FILES_HINT, COPIED_HINT, COPIED_UNSET_LABEL, GIT_BLANK_HINT, GITHUB_LOGIN_HINT, JIRA_SITE_HINT, SCRIPTS_HINT, TIMBER_SCOPE_TEXT, WORKTREE_FOLDER_HINT,
	credentialsToCheck, describeCheck, describeJiraLogin, describeLinearLogin, draftsOf, fieldMessage, groupChanged, groupMessages, inheritLabel,
	jiraDefault, jiraTokenProblem, machineDefault, messagesAfterRemoval, outcomeOfSave, placeholderFor, scopeGroups, scopePlaceholder, trackerPlaceholder, typingPutsAway, valuesWith, withCopiedMode, withJiraMode, withPreset,
	type JiraSprintSource,
} from "../../timber-settings-format";
import {
	type WorkflowFields, type WorkflowsDraft, newWorkflowFields, settledWorkflows, undrawnWorkflowMessages, valuesWithWorkflows, withHidden,
	askedWorkflowForm, withWorkflow, withoutWorkflow, workflowFieldsOf, workflowMessages, workflowNameNote, workflowNameProblem, workflowPath, workflowRows,
} from "../../workflow-settings-format";
import { TimberFailureDetails } from "../TimberFailureDetails";
import { SettingsSavingContext } from "./settings-saving";
import { SettingsLinks } from "./SettingsLinks";
import { SettingsCard, SettingsGroup as SettingsGroupView, SettingsGroupHead, SettingsPage, SettingsRows } from "./SettingsSection";
import { ReviewsGroup } from "./ReviewsGroup";
import { groupBlocked, groupRest, loginsToSave, scopeWorkflows, textFieldLook, workflowsBlocked } from "./timber-sections-parts";
import {
	type BitbucketDraft, BITBUCKET_LOGIN_DESCRIPTION, BITBUCKET_LOGIN_UNKNOWN, EMPTY_BITBUCKET_DRAFT, bitbucketChanged, bitbucketCheckCredentials, bitbucketCredentials,
	bitbucketMessages, describeBitbucketLogin, settledBitbucketDraft,
} from "../../bitbucket-login-format";

/** What a connection check asks about: the scope, and its values with the tracking group as typed. */
interface CheckTarget {
	scope: TimberConfigScope;
	repository: string | null;
	tracking: TrackingDraft;
	values: TimberValues;
	/** The machine defaults, for the Jira site a repository inherits. Null for the machine scope, or when they could not be read. */
	machine: TimberValues | null;
}

/**
 * What was typed in each group, kept until it is saved, and the connection
 * checks, which typing in the tracking group puts away. Settings and the
 * setup wizard both edit Timber's settings with it.
 */
export function useTimberDrafts() {
	const store = useStore();
	const [edited, setEdited] = useState<Partial<GroupDrafts>>({});
	const [checks, setChecks] = useState<Partial<Record<Integration, CheckOutcome>>>({});

	/** Keep what was typed in `group`. `putAway` sets its outcome back to idle, called when typing puts `outcome` away. */
	const change = <Group extends TimberGroup>(group: Group, draft: GroupDrafts[Group], outcome: GroupOutcome | undefined, putAway: () => void) => {
		setEdited(previous => ({ ...previous, [group]: draft }));
		if (outcome && typingPutsAway(outcome)) putAway();
		if (group === "tracking") setChecks({});
	};

	const check = async (integration: Integration, { scope, repository, tracking, values, machine }: CheckTarget) => {
		const logins = credentialsToCheck(tracking, integration, machine);
		// The field says why. Nothing is sent, and the check never starts.
		if ("refused" in logins) return;
		setChecks(previous => ({ ...previous, [integration]: { state: "checking" } }));
		const answer = await store.checkTimberConnection({
			scope,
			repository,
			integration,
			values: valuesWith("tracking", tracking, values),
			...logins,
		});
		setChecks(previous => ({ ...previous, [integration]: { state: "done", result: answer } }));
	};

	return { edited, setEdited, checks, clearChecks: () => setChecks({}), change, check };
}

/**
 * Read one scope through Timber when shown, when `key` changes, and again
 * when asked. The last answer stays on screen while reading again, and an
 * older answer that arrives after a newer request is dropped.
 */
export function useTimberRead(request: TimberSettingsRequest | null, key: string): [{ result: TimberSettingsReadResult | null; reading: boolean }, () => Promise<void>] {
	const store = useStore();
	const [state, setState] = useState<{ result: TimberSettingsReadResult | null; reading: boolean }>({ result: null, reading: request !== null });
	const ticket = useRef(0);
	const latest = useRef(request);
	latest.current = request;
	const run = useCallback(async () => {
		const asked = latest.current;
		if (asked === null) return;
		const mine = ++ticket.current;
		setState(previous => ({ ...previous, reading: true }));
		const result = await store.readTimberSettings(asked);
		if (mine === ticket.current) setState({ result, reading: false });
	}, [store]);
	useEffect(() => {
		setState({ result: null, reading: latest.current !== null });
		void run();
	}, [run, key]);
	return [state, run];
}

interface FieldProps {
	label: string;
	value: string;
	onChange: (value: string) => void;
	messages: readonly string[];
	placeholder?: string;
	hint?: string;
	mono?: boolean;
	/** "secret" hides what is typed. No kind is ever filled in from what is saved, or by the webview. */
	kind?: "text" | "email" | "secret";
	/** What this app itself says about the value, in its own words, before Timber's. */
	problem?: string | null;
	/** The keyboard a touch screen shows, such as "numeric" for a board number. */
	inputMode?: "numeric" | "text";
	/** Takes the keyboard when it first shows, such as a form's first field. */
	autoFocus?: boolean;
}

/** One text field, with Timber's words about it beside it. */
function TextField({ label, value, onChange, messages, placeholder, hint, mono = true, kind = "text", problem = null, inputMode, autoFocus }: FieldProps) {
	const id = useId();
	const hintId = useId();
	const errorId = useId();
	const look = textFieldLook({ hint, problem, messages, mono, kind }, hintId, errorId);
	return (
		<div className="field">
			<label className="field-label" htmlFor={id}>{label}</label>
			<input
				id={id}
				className={look.className}
				type={look.type}
				spellCheck={false}
				autoComplete={look.autoComplete}
				placeholder={placeholder}
				inputMode={inputMode}
				autoFocus={autoFocus}
				aria-invalid={look.invalid}
				aria-describedby={look.described}
				value={value}
				onChange={event => onChange(event.target.value)}
			/>
			{hint && <span id={hintId} className="field-hint">{hint}</span>}
			<FieldMessages id={errorId} messages={messages} problem={problem} />
		</div>
	);
}

function FieldMessages({ id, messages, problem = null }: { id?: string; messages: readonly string[]; problem?: string | null }) {
	if (problem === null && messages.length === 0) return null;
	return <span id={id} className="field-error" role="alert">{[...(problem === null ? [] : [problem]), ...messages.map(fieldMessage)].join(" ")}</span>;
}

/**
 * Hears a row of a list being removed, by the list's path, so Timber's
 * messages about the rows after it move down with them.
 */
export const RowRemovedContext = createContext<(path: string, index: number) => void>(() => {});

/** What a save's outcome becomes once a row is removed: a refusal loses that row's message, and is put away with none left. */
export function outcomeAfterRemoval(outcome: GroupOutcome, path: string, index: number): GroupOutcome {
	if (outcome.state !== "invalid") return outcome;
	const fields = messagesAfterRemoval(outcome.fields, path, index);
	return fields.length === 0 ? IDLE : { ...outcome, fields };
}

/**
 * The `RowRemovedContext` handler for one outcome. It writes only over a
 * refusal: the removal is typing too, which has just put any other outcome
 * away, and writing the one drawn here would bring it back.
 */
export function rowRemover(outcome: GroupOutcome, setOutcome: (outcome: GroupOutcome) => void): (path: string, index: number) => void {
	return (path, index) => {
		if (outcome.state === "invalid") setOutcome(outcomeAfterRemoval(outcome, path, index));
	};
}

/**
 * A list of free-form entries, such as arguments or script commands, each
 * edited on its own, so an entry can hold spaces, quotes, or several lines.
 */
function ListField({ label, items, onChange, at, path, multiline, addLabel, empty, hint }: {
	label: string;
	/** A line under the label on what every entry is, which the list is described by. */
	hint?: string;
	items: readonly string[];
	onChange: (items: string[]) => void;
	at: (path: string) => string[];
	path: string;
	multiline: boolean;
	addLabel: string;
	empty: string;
}) {
	const idPrefix = useId();
	const hintId = useId();
	const rowRemoved = useContext(RowRemovedContext);
	const remove = (index: number) => {
		onChange(items.filter((_, at) => at !== index));
		rowRemoved(path, index);
	};
	// Messages about the whole list, such as "editor.args is invalid". Those about one entry show at it.
	const own = at(path).filter(message => invalidFieldPath(message) === path);
	return (
		<fieldset className="list-field" aria-describedby={hint === undefined ? undefined : hintId}>
			<legend className="field-label">{label}</legend>
			{hint !== undefined && <p id={hintId} className="field-hint">{hint}</p>}
			{items.length === 0 && <p className="dialog-note">{empty}</p>}
			{items.map((item, index) => {
				const id = `${idPrefix}-${index}`;
				const messages = at(`${path}.${index}`);
				const props = {
					id,
					className: "field-input mono",
					spellCheck: false,
					autoComplete: "off",
					"aria-label": `${label} ${index + 1}`,
					"aria-invalid": messages.length > 0,
					value: item,
					onChange: (event: { target: { value: string } }) => onChange(items.map((old, at) => at === index ? event.target.value : old)),
				};
				return (
					<div key={index} className="list-field-row">
						<div className="list-field-entry">
							{multiline ? <textarea rows={Math.min(6, Math.max(1, item.split("\n").length))} {...props} /> : <input type="text" {...props} />}
							<FieldMessages messages={messages} />
						</div>
						<button type="button" className="button quiet" aria-label={`Remove ${label.toLowerCase()} ${index + 1}`} onClick={() => remove(index)}>Remove</button>
					</div>
				);
			})}
			<FieldMessages messages={own} />
			<div>
				<button type="button" className="button quiet" onClick={() => onChange([...items, ""])}>{addLabel}</button>
			</div>
		</fieldset>
	);
}

/** Inherit, off, or set here. */
function ModeChoice({ legend, mode, onChange, scope, setLabel, inherited, inheritText, hint = null }: {
	legend: string;
	mode: Mode;
	onChange: (mode: Mode) => void;
	scope: TimberConfigScope;
	setLabel: string;
	/** What inheriting gives, when known. */
	inherited: string | null;
	/** The inherit choice's own words, in place of the scope's. */
	inheritText?: string;
	/** A line under the choices, which the choice is described by. */
	hint?: string | null;
}) {
	const name = useId();
	const hintId = useId();
	const inheritWords = inheritText ?? inheritLabel(scope);
	const options: { value: Mode; label: string }[] = [
		{ value: "inherit", label: inherited !== null ? `${inheritWords}: ${inherited}` : inheritWords },
		{ value: "off", label: "Off" },
		{ value: "set", label: setLabel },
	];
	return (
		<fieldset className="settings-choice" aria-describedby={hint === null ? undefined : hintId}>
			<legend className="field-label">{legend}</legend>
			{options.map(option => (
				<label key={option.value} className="check">
					<input type="radio" name={name} value={option.value} checked={mode === option.value} onChange={() => onChange(option.value)} />
					<span className="check-text">{option.label}</span>
				</label>
			))}
			{hint !== null && <p id={hintId} className="field-hint">{hint}</p>}
		</fieldset>
	);
}

function Presets({ presets, onPick }: { presets: readonly LauncherPreset[]; onPick: (preset: LauncherPreset) => void }) {
	return (
		<div className="preset-row" role="group" aria-label="Presets">
			<span className="field-label">Presets</span>
			{presets.map(preset => <button key={preset.label} type="button" className="button quiet" onClick={() => onPick(preset)}>{preset.label}</button>)}
		</div>
	);
}

export interface GroupViewProps<Draft> {
	draft: Draft;
	onChange: (draft: Draft) => void;
	scope: TimberConfigScope;
	/** The machine defaults, for what a repository inherits. Null for the machine scope, or when they could not be read. */
	machine: TimberValues | null;
	/** Timber's messages about this group's fields. */
	messages: readonly string[];
}

/**
 * Whether the fields are drawn in a group of Settings, whose line says what
 * holds for all of them, so they leave it out. The setup wizard draws them
 * without a group, with that line among them.
 */
interface Grouped {
	grouped?: boolean;
}

/** What a workflow's editor or agent changes: the path Timber names its fields under, and what inheriting it is called. */
export interface WorkflowLauncher {
	/** Such as "workflows.review.agent". */
	path: string;
	inheritText: string;
}

/**
 * The editor or the coding assistant: a command Timber may start, with its
 * arguments. For a workflow's (`workflow`), inheriting uses the ordinary
 * setting, and there is no "by itself", which a workflow does not have.
 */
export function LauncherFields({ kind, draft, onChange, scope, machine, messages, workflow }: GroupViewProps<LauncherDraft> & { kind: "editor" | "agent"; workflow?: WorkflowLauncher }) {
	const { at } = groupMessages(messages, []);
	const set = (change: Partial<LauncherDraft>) => onChange({ ...draft, ...change });
	const path = workflow?.path ?? kind;
	return (
		<>
			<ModeChoice
				legend={kind === "editor" ? "Editor" : "Coding assistant"}
				mode={draft.mode}
				onChange={mode => set({ mode })}
				scope={scope}
				setLabel={kind === "editor" ? "This editor" : "This assistant"}
				inherited={machine === null || workflow ? null : machineDefault(kind, machine)}
				{...(workflow ? { inheritText: workflow.inheritText } : {})}
			/>
			{draft.mode === "set" && (
				<>
					<Presets presets={kind === "editor" ? EDITOR_PRESETS : LAUNCHER_AGENT_PRESETS} onPick={preset => onChange(withPreset(draft, preset))} />
					<TextField
						label="Command"
						value={draft.command}
						onChange={command => set({ command })}
						messages={at(`${path}.command`)}
						hint={LAUNCHER_COMMAND_HINT}
					/>
					<ListField label="Argument" items={draft.args} onChange={args => set({ args })} at={at} path={`${path}.args`} multiline={false} addLabel="Add argument" empty="No arguments." />
					{!workflow && (
						<label className="check">
							<input type="checkbox" checked={draft.enabled} onChange={event => set({ enabled: event.target.checked })} />
							<span className="check-text">
								{kind === "editor" ? "Open it by itself when opening a workspace" : "Start it by itself when opening a workspace"}
								<FieldMessages messages={at(`${kind}.enabled`)} />
							</span>
						</label>
					)}
					{kind === "editor" ? (
						<label className="check">
							<input type="checkbox" checked={draft.orca} onChange={event => set({ orca: event.target.checked })} />
							<span className="check-text">
								Orca terminals
								<span className="check-hint">Setup scripts and the assistant run in the Orca window.</span>
								<FieldMessages messages={at(`${path}.integration`)} />
							</span>
						</label>
					) : (
						<label className="check">
							<input type="checkbox" checked={draft.waitForSetup === true} onChange={event => set({ waitForSetup: event.target.checked })} />
							<span className="check-text">
								Wait for setup scripts first
								<span className="check-hint">In a new worktree, the app and Orca terminals start the agent only once setup succeeds, not beside it.</span>
								<FieldMessages messages={at(`${path}.wait_for_setup`)} />
							</span>
						</label>
					)}
				</>
			)}
		</>
	);
}

/** The starting branch, the remote, and where worktrees go. Blank inherits. */
export function GitFields({ draft, onChange, scope, machine, messages, grouped = false }: GroupViewProps<GitDraft> & Grouped) {
	const { at } = groupMessages(messages, []);
	return (
		<>
			<TextField label="Starting branch" value={draft.base_branch} onChange={base_branch => onChange({ ...draft, base_branch })} messages={at("base_branch")} placeholder={placeholderFor("base_branch", scope, machine)} />
			<TextField label="Git remote" value={draft.remote} onChange={remote => onChange({ ...draft, remote })} messages={at("remote")} placeholder={placeholderFor("remote", scope, machine)} />
			<TextField
				label="Worktree folder"
				value={draft.worktree_dir}
				onChange={worktree_dir => onChange({ ...draft, worktree_dir })}
				messages={at("worktree_dir")}
				placeholder={placeholderFor("worktree_dir", scope, machine)}
				hint={grouped ? WORKTREE_FOLDER_HINT : `${WORKTREE_FOLDER_HINT} ${GIT_BLANK_HINT}`}
			/>
		</>
	);
}

/** Setup scripts and pre-done scripts: trusted shell commands, each one an entry. */
export function ScriptsFields({ draft, onChange, scope, machine, messages, grouped = false }: GroupViewProps<ScriptsDraft> & Grouped) {
	const { at } = groupMessages(messages, []);
	return (
		<>
			<ModeChoice legend="Scripts" mode={draft.mode} onChange={mode => onChange({ ...draft, mode })} scope={scope} setLabel="These scripts" inherited={machine === null ? null : machineDefault("scripts", machine)} />
			{draft.mode === "set" && (
				<>
					{!grouped && <p className="field-hint">{SCRIPTS_HINT}</p>}
					<ListField label="Setup script" items={draft.setup} onChange={setup => onChange({ ...draft, setup })} at={at} path="hooks.post_create" multiline addLabel="Add setup script" empty="No setup scripts. They run when a workspace is first created." />
					<ListField label="Pre-done script" items={draft.preDone} onChange={preDone => onChange({ ...draft, preDone })} at={at} path="hooks.pre_delete" multiline addLabel="Add pre-done script" empty="No pre-done scripts. They run before a workspace is removed; a failure stops the removal." />
				</>
			)}
		</>
	);
}

/**
 * The ignored files Timber copies into a new worktree. The list stays on
 * screen while copying is off, which keeps it.
 */
export function CopiedFields({ draft, onChange, scope, machine, messages, grouped = false }: GroupViewProps<CopiedDraft> & Grouped) {
	const { at } = groupMessages(messages, []);
	return (
		<>
			{!grouped && <p className="field-hint">{COPIED_HINT}</p>}
			<ModeChoice
				legend={SETTINGS_GROUP_TITLES.copied}
				mode={draft.mode}
				onChange={mode => onChange(withCopiedMode(draft, mode, scope, machine))}
				scope={scope}
				setLabel="Copy these files"
				inherited={machine === null ? null : machineDefault("copied", machine)}
				{...(scope === "machine" ? { inheritText: COPIED_UNSET_LABEL } : {})}
			/>
			{draft.mode !== "inherit" && (
				<ListField label="File or pattern" hint={COPIED_FILES_HINT} items={draft.files} onChange={files => onChange({ ...draft, files })} at={at} path="copy_ignored.files" multiline={false} addLabel="Add file or pattern" empty="No files listed, so nothing is copied." />
			)}
		</>
	);
}

export interface TrackingFieldsProps extends GroupViewProps<TrackingDraft> {
	/** The scope's settings as read, for whether it has a GitHub or Linear table of its own. */
	values: TimberValues;
	credentials: TimberSettingsSnapshot["credentials"];
	checks: Partial<Record<Integration, CheckOutcome>>;
	onCheck: (integration: Integration) => void;
	/** Nothing may start while a save runs. */
	busy: boolean;
}

/** One "Test connection", with the exact command it runs and what came of it. */
function ConnectionTest({ integration, scope, outcome, onCheck, busy }: { integration: Integration; scope: TimberConfigScope; outcome: CheckOutcome | undefined; onCheck: () => void; busy: boolean }) {
	const checking = outcome?.state === "checking";
	return (
		<div className="connection-test">
			<div className="connection-test-row">
				<pre className="dialog-command" aria-label={`${INTEGRATION_LABELS[integration]} check command`}>{describeTimberCommand(shownCheckArguments(integration, scope))}</pre>
				<button type="button" className="button quiet" data-reserve="Test connection" disabled={checking || busy} onClick={onCheck}>{checking ? "Testing" : "Test connection"}</button>
			</div>
			{outcome?.state === "done" && outcome.result.outcome === "checked" && (
				<p className={outcome.result.check.ok ? "connection-result ok" : "connection-result"} role="status">{describeCheck(outcome.result.check)}</p>
			)}
			{outcome?.state === "done" && outcome.result.outcome === "failed" && <TimberFailureDetails title="Could not test the connection" failure={outcome.result.failure} />}
		</div>
	);
}

const SPRINT_SOURCES: readonly { value: JiraSprintSource; label: string; hint: string }[] = [
	{ value: "none", label: "Not set", hint: "The Issues board has no Current sprint for Jira." },
	{ value: "board", label: "Scrum board", hint: "The board's active sprint." },
	{ value: "jql", label: "JQL", hint: "The issues a JQL query finds." },
];

/** Where Jira's current sprint comes from: a Scrum board or a JQL query, never both, and the Jira project. */
function JiraSprintFields({ draft, set, at }: { draft: TrackingDraft; set: (change: Partial<TrackingDraft>) => void; at: (path: string) => string[] }) {
	const name = useId();
	// The not-both message names sprint_jql; with a board chosen it shows at the board.
	const sourceMessages = draft.sprintSource === "board" ? [...at("jira.board"), ...at("jira.sprint_jql")] : at("jira.sprint_jql");
	return (
		<>
			<fieldset className="settings-choice">
				<legend className="field-label">Current sprint from</legend>
				{SPRINT_SOURCES.map(option => (
					<label key={option.value} className="check">
						<input type="radio" name={name} value={option.value} checked={draft.sprintSource === option.value} onChange={() => set({ sprintSource: option.value })} />
						<span className="check-text">
							{option.label}
							<span className="check-hint">{option.hint}</span>
						</span>
					</label>
				))}
			</fieldset>
			{draft.sprintSource === "board" && (
				<TextField label="Board ID" value={draft.board} onChange={board => set({ board })} messages={sourceMessages} inputMode="numeric" hint="The number in the board's address, after /boards/." />
			)}
			{draft.sprintSource === "jql" && (
				<TextField label="Sprint JQL" value={draft.sprintJql} onChange={sprintJql => set({ sprintJql })} messages={sourceMessages} placeholder="project = TIM AND sprint in openSprints()" hint="Up to 2000 characters." />
			)}
			<TextField label="Jira project" value={draft.jiraProject} onChange={jiraProject => set({ jiraProject })} messages={at("jira.project")} placeholder="Not set" hint="A project key, such as TIM." />
		</>
	);
}

/** What the tracking group's pieces draw from: its props, its messages by path, and a change to its draft. */
interface TrackingParts extends TrackingFieldsProps {
	at: (path: string) => string[];
	set: (change: Partial<TrackingDraft>) => void;
	/** What is wrong with the Jira API token as typed, or null. */
	tokenProblem: string | null;
}

function trackerField({ draft, scope, machine, at, set }: TrackingParts, trackerId: string) {
	return (
		<div className="field">
			<label className="field-label" htmlFor={trackerId}>Default issue tracker</label>
			<select id={trackerId} className="field-input" value={draft.tracker} aria-invalid={at("default_tracker").length > 0} onChange={event => set({ tracker: event.target.value as TrackingDraft["tracker"] })}>
				<option value="">{trackerPlaceholder(scope, machine)}</option>
				{TRACKER_CHOICES.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
			</select>
			<FieldMessages messages={at("default_tracker")} />
		</div>
	);
}

/** GitHub's Project and Milestone, which name its sprint. */
function githubScope({ draft, scope, machine, values, at, set }: TrackingParts) {
	return (
		<>
			<TextField
				label="Project"
				value={draft.githubProject}
				onChange={githubProject => set({ githubProject })}
				messages={at("github.project")}
				placeholder={scopePlaceholder("github", "project", draft, scope, machine, values)}
				hint="A Projects board with an iteration field, as owner/number. Its current iteration is the sprint."
			/>
			<TextField
				label="Milestone"
				value={draft.githubMilestone}
				onChange={githubMilestone => set({ githubMilestone })}
				messages={at("github.milestone")}
				placeholder={scopePlaceholder("github", "milestone", draft, scope, machine, values)}
				mono={false}
				hint={scope === "repository" ? "A milestone's title. Setting either field here replaces both of the machine's." : "A milestone's title."}
			/>
		</>
	);
}

/** Where GitHub's login comes from, and its check. */
function githubLogin({ scope, checks, onCheck, busy }: TrackingParts) {
	return (
		<>
			<p className="field-hint">{GITHUB_LOGIN_HINT}</p>
			<ConnectionTest integration="github" scope={scope} outcome={checks.github} onCheck={() => onCheck("github")} busy={busy} />
		</>
	);
}

/** The Jira site, inherited, off, or set here, and with it the sprint and the project. `hinted` puts why they are missing as the choice's hint, not a line after it. */
function jiraSite({ draft, onChange, scope, machine, at, set }: TrackingParts, hinted: boolean) {
	const unset = draft.jiraMode !== "set";
	return (
		<>
			<ModeChoice legend="Jira site" mode={draft.jiraMode} onChange={jiraMode => onChange(withJiraMode(draft, jiraMode, scope, machine))} scope={scope} setLabel="This site" inherited={jiraDefault(scope, machine)} hint={hinted && unset ? JIRA_SITE_HINT : null} />
			{draft.jiraMode === "set" && (
				<>
					<TextField label="Site address" value={draft.siteUrl} onChange={siteUrl => set({ siteUrl })} messages={at("jira.site_url")} placeholder="https://your-team.atlassian.net" />
					<TextField label="Cloud ID" value={draft.cloudId} onChange={cloudId => set({ cloudId })} messages={at("jira.cloud_id")} hint="Only for a scoped API token. Leave blank otherwise." />
					<JiraSprintFields draft={draft} set={set} at={at} />
				</>
			)}
			{!hinted && unset && <p className="field-hint">{JIRA_SITE_HINT}</p>}
		</>
	);
}

/** Whether a Jira login is saved, the email and token to save one, removing it, and its check. */
function jiraLogin({ draft, scope, credentials, checks, onCheck, busy, at, set, tokenProblem }: TrackingParts) {
	return (
		<>
			<p className="dialog-note">{describeJiraLogin(credentials)}</p>
			<TextField label="Jira email" value={draft.jiraEmail} onChange={jiraEmail => set({ jiraEmail, removeJira: false })} messages={[]} mono={false} kind="email" hint="Kept by Timber in its private store, for this site, on this machine." />
			<TextField label="Jira API token" value={draft.jiraToken} onChange={jiraToken => set({ jiraToken, removeJira: false })} messages={at("credentials.jira")} kind="secret" problem={tokenProblem} />
			{credentials.jira.state === "saved" && (
				<label className="check">
					<input type="checkbox" checked={draft.removeJira} onChange={event => set({ removeJira: event.target.checked, jiraEmail: "", jiraToken: "" })} />
					<span className="check-text">Remove the saved Jira login</span>
				</label>
			)}
			<ConnectionTest integration="jira" scope={scope} outcome={checks.jira} onCheck={() => onCheck("jira")} busy={busy || tokenProblem !== null} />
		</>
	);
}

/** Linear's team, which names its sprint. */
function linearScope({ draft, scope, machine, values, at, set }: TrackingParts) {
	return (
		<TextField
			label="Team"
			value={draft.linearTeam}
			onChange={linearTeam => set({ linearTeam })}
			messages={at("linear.team")}
			placeholder={scopePlaceholder("linear", "team", draft, scope, machine, values)}
			hint="A team key, such as ENG: up to 7 letters and digits. Its current cycle is the sprint."
		/>
	);
}

/** Whether a Linear key is saved, the key to save one, removing it, and its check. */
function linearLogin({ draft, scope, credentials, checks, onCheck, busy, at, set }: TrackingParts) {
	return (
		<>
			<p className="dialog-note">{describeLinearLogin(credentials)}</p>
			<TextField label="Linear API key" value={draft.linearKey} onChange={linearKey => set({ linearKey, removeLinear: false })} messages={at("credentials.linear")} kind="secret" hint="Kept by Timber in its private store, for every repository on this machine." />
			{credentials.linear.state === "saved" && (
				<label className="check">
					<input type="checkbox" checked={draft.removeLinear} onChange={event => set({ removeLinear: event.target.checked, linearKey: "" })} />
					<span className="check-text">Remove the saved Linear key</span>
				</label>
			)}
			<ConnectionTest integration="linear" scope={scope} outcome={checks.linear} onCheck={() => onCheck("linear")} busy={busy} />
		</>
	);
}

/** The tracking group's pieces, from its props. */
function useTrackingParts(props: TrackingFieldsProps): TrackingParts {
	const { draft, onChange, machine, messages } = props;
	const { at } = groupMessages(messages, []);
	const set = (change: Partial<TrackingDraft>) => onChange({ ...draft, ...change });
	return { ...props, at, set, tokenProblem: jiraTokenProblem(draft, machine) };
}

/**
 * The default tracker, the Jira site and sprint, GitHub's and Linear's
 * scope, the logins, and their checks, one after another under a heading
 * per tracker, as the setup wizard draws them. A login is typed only to
 * save or check it.
 */
export function TrackingFields(props: TrackingFieldsProps) {
	const parts = useTrackingParts(props);
	const trackerId = useId();
	return (
		<>
			{trackerField(parts, trackerId)}

			<h5 className="wizard-subtitle">GitHub</h5>
			{githubScope(parts)}
			{githubLogin(parts)}

			<h5 className="wizard-subtitle">Jira</h5>
			{jiraSite(parts, false)}
			{jiraLogin(parts)}

			<h5 className="wizard-subtitle">Linear</h5>
			{linearScope(parts)}
			{linearLogin(parts)}
		</>
	);
}

/** One tracker's card: its name and what names its sprint on top, and its login and check below. */
function TrackerCard({ name, scope, login }: { name: string; scope: ReactNode; login: ReactNode }) {
	return <SettingsCard fields={<><h5 className="settings-card-title">{name}</h5>{scope}</>} status={login} />;
}

/**
 * The tracking group in Settings (issue 603): the default tracker in a panel
 * of its own, then a card each for GitHub, Jira, and Linear, with what
 * names the sprint on top and the login and its check below.
 */
export function TrackingCards(props: TrackingFieldsProps) {
	const parts = useTrackingParts(props);
	const trackerId = useId();
	return (
		<>
			<SettingsRows>{trackerField(parts, trackerId)}</SettingsRows>
			<ul className="settings-cards tracker-cards" aria-label="Issue trackers">
				<TrackerCard name="GitHub" scope={githubScope(parts)} login={githubLogin(parts)} />
				<TrackerCard name="Jira" scope={jiraSite(parts, true)} login={jiraLogin(parts)} />
				<TrackerCard name="Linear" scope={linearScope(parts)} login={linearLogin(parts)} />
			</ul>
		</>
	);
}

/** The workflow form as open: the name of the workflow it edits, null for a new one, and its fields as typed. */
export interface WorkflowForm {
	original: string | null;
	fields: WorkflowFields;
}

export interface WorkflowsFieldsProps {
	scope: TimberConfigScope;
	/** The scope's `workflows` as drafted. */
	draft: WorkflowsDraft;
	onChange: (draft: WorkflowsDraft) => void;
	/** The workflows a repository takes from the machine, by name. Empty for the machine. */
	inherited: Record<string, unknown>;
	form: WorkflowForm | null;
	onForm: (form: WorkflowForm | null) => void;
	/** Timber's messages from the last save of this group. */
	messages: readonly string[];
}

/**
 * One workflow's fields: its name, checked as it is typed, a description,
 * setup commands, and its editor and agent. Settings and the side panel's
 * Workflows view both draw it. Its name takes the keyboard as it first
 * shows, unless `takesKeyboard` is false.
 */
export function WorkflowFormFields({ scope, draft, inherited, form, onForm, messages, takesKeyboard = true }: Pick<WorkflowsFieldsProps, "scope" | "draft" | "inherited" | "messages"> & { form: WorkflowForm; onForm: (form: WorkflowForm) => void; takesKeyboard?: boolean }) {
	const { fields, original } = form;
	const set = (change: Partial<WorkflowFields>) => onForm({ original, fields: { ...fields, ...change } });
	// Timber names a workflow by the name it was saved under, so messages stay at its fields while it is renamed.
	const prefix = workflowPath(original ?? fields.name);
	const { at } = groupMessages(messages, []);
	const problem = workflowNameProblem(fields.name, original, draft);
	const note = problem === null ? workflowNameNote(fields.name, original, scope, inherited) : null;
	const undrawn = original === null ? [] : undrawnWorkflowMessages(messages, original);
	return (
		<>
			<FieldMessages messages={undrawn} />
			<TextField
				label="Name"
				value={fields.name}
				onChange={name => set({ name })}
				messages={at(prefix).filter(message => invalidFieldPath(message) === prefix)}
				problem={problem}
				hint={note ?? "Lowercase letters, digits, - and _, starting with a letter. New worktree offers it by this name."}
				autoFocus={takesKeyboard}
			/>
			<TextField label="Description" value={fields.description} onChange={description => set({ description })} messages={at(`${prefix}.description`)} mono={false} placeholder="Not set" />
			<ListField
				label="Setup command"
				hint="Trusted shell commands, run with your permissions in place of the setup scripts when a worktree is made with this workflow."
				items={fields.setup}
				onChange={setup => set({ setup })}
				at={at}
				path={`${prefix}.post_create`}
				multiline
				addLabel="Add setup command"
				empty="No setup commands."
			/>
			<LauncherFields
				kind="editor"
				draft={fields.editor}
				onChange={editor => set({ editor })}
				scope={scope}
				machine={null}
				messages={at(`${prefix}.editor`)}
				workflow={{ path: `${prefix}.editor`, inheritText: "Use Timber's Editor setting" }}
			/>
			<LauncherFields
				kind="agent"
				draft={fields.agent}
				onChange={agent => set({ agent })}
				scope={scope}
				machine={null}
				messages={at(`${prefix}.agent`)}
				workflow={{ path: `${prefix}.agent`, inheritText: "Use Timber's Coding assistant setting" }}
			/>
		</>
	);
}

type WorkflowRow =ReturnType<typeof workflowRows>["rows"][number];

/** What the workflows group's pieces draw from: its props, Timber's messages by workflow, and whether the form is open. */
interface WorkflowsParts extends WorkflowsFieldsProps {
	of: (name: string) => readonly string[];
	open: boolean;
}

/** What a workflow's row says about it: where it comes from, what it does, and whether Timber refused it. */
function workflowCardText(row: WorkflowRow, refused: boolean) {
	const described = row.kind === "own" || row.kind === "inherited";
	return (
		<div className="workflow-card-text">
			<span className="workflow-name mono">{row.name}</span>
			{row.kind === "inherited" && <span className="workflow-tag">From the machine</span>}
			{row.kind === "hidden" && <span className="workflow-tag">Hidden here</span>}
			{row.kind === "off" && <span className="workflow-tag">Off</span>}
			{row.kind === "own" && !row.editable && <span className="workflow-tag">Not editable here</span>}
			{described && row.description !== null && <span className="workflow-description">{row.description}</span>}
			{described && <span className="workflow-details">{row.details.join(" · ")}</span>}
			{refused && <span className="field-error" role="alert">Timber refused a field of this workflow. Edit it to see which.</span>}
		</div>
	);
}

/** A workflow row's buttons: edit or remove one of the scope's own, hide an inherited one, or show a hidden one again. */
function workflowCardActions(row: WorkflowRow, { draft, onChange, onForm, open }: WorkflowsParts) {
	return (
		<div className="workflow-card-actions">
			{row.kind === "own" && row.editable && (
				<button type="button" className="button quiet" aria-label={`Edit ${row.name}`} disabled={open} onClick={() => onForm({ original: row.name, fields: workflowFieldsOf(row.name, (draft as Record<string, unknown>)[row.name]) })}>Edit</button>
			)}
			{(row.kind === "own" || row.kind === "off") && (
				<button type="button" className="button quiet" aria-label={`Remove ${row.name}`} disabled={open} onClick={() => onChange(withoutWorkflow(draft, row.name))}>Remove</button>
			)}
			{row.kind === "inherited" && (
				<button type="button" className="button quiet" aria-label={`Hide ${row.name}`} disabled={open} onClick={() => onChange(withHidden(draft, row.name))}>Hide</button>
			)}
			{row.kind === "hidden" && (
				<button type="button" className="button quiet" aria-label={`Show ${row.name} again`} disabled={open} onClick={() => onChange(withoutWorkflow(draft, row.name))}>Show again</button>
			)}
		</div>
	);
}

/** A workflow's card: what it says about the workflow beside its buttons, edged in the error color when Timber refused it. */
function workflowCard(row: WorkflowRow, parts: WorkflowsParts) {
	const refused = parts.of(row.name).length > 0;
	return (
		<SettingsCard
			key={row.name}
			{...(refused ? { className: "refused" } : {})}
			fields={<div className="workflow-card-line">{workflowCardText(row, refused)}{workflowCardActions(row, parts)}</div>}
		/>
	);
}

/** New workflow, or the form for the workflow being added or edited. */
function workflowFormBox(parts: WorkflowsParts, allHidden: boolean) {
	const { scope, draft, onChange, inherited, form, onForm, of } = parts;
	if (form === null) {
		return <div><button type="button" className="button quiet" disabled={allHidden} onClick={() => onForm({ original: null, fields: newWorkflowFields() })}>New workflow</button></div>;
	}
	const problem = workflowNameProblem(form.fields.name, form.original, draft);
	const done = () => {
		if (problem !== null) return;
		onChange(withWorkflow(draft, form.original, form.fields));
		onForm(null);
	};
	const adding = form.original === null;
	return (
		<fieldset className="workflow-form">
			<legend className="field-label">{adding ? "New workflow" : `Edit ${form.original}`}</legend>
			<WorkflowFormFields scope={scope} draft={draft} inherited={inherited} form={form} onForm={onForm} messages={form.original === null ? [] : of(form.original)} />
			<div className="workflow-form-actions">
				<button type="button" className="button quiet" onClick={() => onForm(null)}>Cancel</button>
				<button type="button" className="button" aria-disabled={problem !== null} onClick={done}>{adding ? "Add workflow" : "Keep changes"}</button>
			</div>
			<p className="field-hint">The workflow is saved with the group's Save below.</p>
		</fieldset>
	);
}

/**
 * The named workflows of one scope: New workflow, or the form for a new one
 * or one being edited, then a card per workflow, with what each does. Every change goes into the group's
 * draft, saved with the group's Save. In a repository, a machine workflow is
 * listed as inherited and can be hidden here.
 */
export function WorkflowsFields(props: WorkflowsFieldsProps) {
	const { scope, draft, onChange, inherited, form, messages } = props;
	const { rows, allHidden } = workflowRows(scope, draft, inherited);
	const { of } = workflowMessages(messages, rows.map(row => row.name));
	const parts: WorkflowsParts = { ...props, of, open: form !== null };
	return (
		<>
			{allHidden && (
				<div className="sidebar-error info" role="status">
					<p className="sidebar-error-text">This repository hides every machine workflow (workflows = false), and sets none of its own.</p>
					<div><button type="button" className="button quiet" disabled={parts.open} onClick={() => onChange({})}>Show the machine's workflows again</button></div>
				</div>
			)}
			{rows.length === 0 && !allHidden && <p className="dialog-note">No named workflows{scope === "repository" ? " here or on this machine" : ""}.</p>}
			{workflowFormBox(parts, allHidden)}
			{rows.length > 0 && (
				<ul className="settings-cards workflow-cards" aria-label="Named workflows">
					{rows.map(row => workflowCard(row, parts))}
				</ul>
			)}
		</>
	);
}

/** A group drawn as Timber's groups are: one of Settings' Timber pages, or Agents' Rebase conflicts (issue 779), which sets one key of `[agent]`. */
export type TimberFormGroup = SettingsGroup | "rebase-conflicts";

/** A group's heading: the one given, else its own title. */
function formTitle(group: TimberFormGroup, title?: string): string {
	if (title !== undefined) return title;
	return group === "rebase-conflicts" ? "Rebase conflicts" : SETTINGS_GROUP_TITLES[group];
}

/** Timber's messages no field shows. Rebase conflicts draws one field, whose own messages the caller hands over as `given`. */
function formRest(group: TimberFormGroup, outcome: GroupOutcome, given: readonly string[] | undefined): readonly string[] {
	if (group !== "rebase-conflicts") return groupRest(group, outcome, given);
	return outcome.state === "invalid" ? given ?? outcome.fields : [];
}

export interface TimberGroupFormProps {
	group: TimberFormGroup;
	/** The heading, when it is not the group's own title, such as which scope a Rebase conflicts group is for. */
	title?: string;
	scope: TimberConfigScope;
	outcome: GroupOutcome;
	canSave: boolean;
	/** Why Save is held back, when it is. */
	blocked: string | null;
	editTracked: boolean;
	onSave: () => void;
	onReadAgain: () => void;
	/** Receives the group's title, which can take the focus. */
	titleRef?: (element: HTMLHeadingElement | null) => void;
	/** Timber's messages no field shows, for a group that works them out itself. By default, those about paths the group does not draw. */
	rest?: readonly string[];
	/** Where the fields Timber named are marked, when no message is left over. */
	marked?: string;
	/** A line under the title on what the group sets, which the group is described by. */
	description?: string;
	/** Drawn under the description, such as links to other sections. */
	related?: ReactNode;
	children: ReactNode;
}

/**
 * What came of a save that did not work, as Settings and the setup wizard
 * show it. `rest` holds Timber's messages that no field on screen shows.
 */
export function SaveOutcomeNotes({ outcome, rest, onReadAgain, marked = "The fields it named are marked above." }: {
	outcome: GroupOutcome;
	rest: readonly string[];
	onReadAgain: () => void;
	/** Where the fields Timber named are marked, for when no message is left over. */
	marked?: string;
}) {
	return (
		<>
			{outcome.state === "invalid" && (
				<div className="sidebar-error" role="alert">
					<p className="sidebar-error-title">Timber refused these settings</p>
					<p className="sidebar-error-text">{rest.length > 0 ? rest.join("; ") : marked}</p>
					<p className="sidebar-error-text">Nothing was saved. What you typed is still here to correct.</p>
				</div>
			)}
			{outcome.state === "conflict" && (
				<div className="sidebar-error" role="alert">
					<p className="sidebar-error-title">These settings changed outside the app</p>
					<p className="sidebar-error-text">{outcome.failure.diagnostic}</p>
					<p className="sidebar-error-text">Read them again, check your changes, which are kept, against what is there now, then save again.</p>
					<div><button type="button" className="button quiet" onClick={onReadAgain}>Read again</button></div>
				</div>
			)}
			{outcome.state === "refused" && <TimberFailureDetails title="Timber did not save" failure={outcome.failure} />}
			{outcome.state === "failed" && <TimberFailureDetails title="Could not save" failure={outcome.failure} />}
		</>
	);
}

/**
 * One group of Timber's settings, drawn as every group of Settings is
 * (docs/design.md, "Settings layout"): its heading and line, its fields,
 * what came of the last save, the exact command, and its own Save, which
 * Timber needs, as each group saves on its own.
 */
export function TimberGroupForm({ group, title, scope, outcome, canSave, blocked, editTracked, onSave, onReadAgain, titleRef, rest, marked, description, related, children }: TimberGroupFormProps) {
	const titleId = useId();
	const textId = useId();
	const saving = outcome.state === "saving";
	const held = saving || !canSave || blocked !== null;
	const submit = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!held) onSave();
	};
	return (
		// Timber decides what is valid, an email included, so the webview's own checks never hold a save back.
		<form className="settings-group timber-group" aria-labelledby={titleId} aria-describedby={description === undefined ? undefined : textId} aria-busy={saving} onSubmit={submit} noValidate>
			<SettingsGroupHead titleId={titleId} title={formTitle(group, title)} textId={textId} description={description} titleRef={titleRef} />
			{related}
			<fieldset className="timber-group-fields" disabled={saving}>{children}</fieldset>
			<GroupSave group={group} scope={scope} outcome={outcome} held={held} blocked={blocked} editTracked={editTracked} onReadAgain={onReadAgain} rest={rest} marked={marked} />
		</form>
	);
}

/** The exact command a save runs, shown before it runs. */
export function SaveCommand({ label, scope, editTracked }: { label: string; scope: TimberConfigScope; editTracked: boolean }) {
	return (
		<div className="field">
			<span className="field-label">Save runs</span>
			<pre className="dialog-command" aria-label={label}>{describeTimberCommand(shownApplyArguments(scope, editTracked))}</pre>
		</div>
	);
}

/** Under a group's fields: what came of the last save, the exact command, why Save is held back, and Save. */
function GroupSave({ group, scope, outcome, held, blocked, editTracked, onReadAgain, rest: givenRest, marked }: Pick<TimberGroupFormProps, "group" | "scope" | "outcome" | "blocked" | "editTracked" | "onReadAgain"> & {
	held: boolean;
	rest: TimberGroupFormProps["rest"] | undefined;
	marked: TimberGroupFormProps["marked"] | undefined;
}) {
	const blockedId = useId();
	return (
		<>
			<SaveOutcomeNotes outcome={outcome} rest={formRest(group, outcome, givenRest)} onReadAgain={onReadAgain} {...(marked === undefined ? {} : { marked })} />
			<SaveCommand label={`${formTitle(group)} save command`} scope={scope} editTracked={editTracked} />
			{saveFoot(outcome, held, blocked, blockedId)}
		</>
	);
}

/** Why Save is held back, when it is, and the group's Save with what came of the last one. */
function saveFoot(outcome: GroupOutcome, held: boolean, blocked: string | null, blockedId: string) {
	const saving = outcome.state === "saving";
	return (
		<>
			{blocked !== null && <p id={blockedId} className="dialog-note">{blocked}</p>}
			<div className="settings-section-foot">
				<p className="settings-section-status" role="status">{outcome.state === "saved" ? "Saved" : ""}</p>
				<button type="submit" className="button primary" data-reserve="Saving" aria-disabled={held} aria-describedby={blocked !== null ? blockedId : undefined}>
					{saving ? "Saving" : "Save"}
				</button>
			</div>
		</>
	);
}

/** Where the scope's file is, as Timber said. */
export function FileNote({ settings }: { settings: TimberSettingsSnapshot }) {
	return settings.exists
		? <p className="timber-file-path">From <span className="mono">{settings.path}</span></p>
		: <p className="timber-file-path">No file yet. Saving creates <span className="mono">{settings.path}</span>.</p>;
}

/** The named workflows as edited, and the read the edits started from. */
type WorkflowsEdit = { value: WorkflowsDraft; base: WorkflowsDraft };

/** Everything the groups of one scope draw from and act on, for one render of `TimberScopeSettings`. */
interface ScopeParts {
	store: AppStore;
	scope: TimberConfigScope;
	repository: string | null;
	settings: TimberSettingsSnapshot;
	/** The machine defaults, for what a repository inherits. Null for the machine scope, or when they could not be read. */
	machine: TimberValues | null;
	drafts: GroupDrafts;
	drafting: ReturnType<typeof useTimberDrafts>;
	outcomes: Partial<Record<SettingsGroup, GroupOutcome>>;
	setOutcome: (group: SettingsGroup, outcome: GroupOutcome) => void;
	editTracked: boolean;
	setEditTracked: (editTracked: boolean) => void;
	/** The next save changes the tracked file: it is tracked, and the person agreed. */
	editingTracked: boolean;
	/** The file is tracked, and the person has not agreed to change it. */
	needsTracked: boolean;
	anySaving: boolean;
	reading: boolean;
	readAgain: () => Promise<void>;
	trackedId: string;
	running: RefObject<boolean>;
	reportSaving: (started: boolean) => void;
	readWorkflows: WorkflowsDraft;
	workflowsDraft: WorkflowsDraft;
	inheritedWorkflows: Record<string, unknown>;
	workflowForm: WorkflowForm | null;
	setWorkflowForm: (form: WorkflowForm | null) => void;
	setEditedWorkflows: (edit: WorkflowsEdit | null) => void;
	groupTitles: RefObject<Partial<Record<SettingsGroup, HTMLHeadingElement | null>>>;
}

/** Once, when the settings first show: the group asked for scrolls into view and takes the focus on its title. Answers where the titles are kept. */
function useFocusGroupOnce(focusGroup: SettingsGroup | null, readOk: boolean) {
	const focused = useRef(false);
	const groupTitles = useRef<Partial<Record<SettingsGroup, HTMLHeadingElement | null>>>({});
	useEffect(() => {
		if (focusGroup === null || focused.current || !readOk) return;
		const title = groupTitles.current[focusGroup];
		if (!title) return;
		focused.current = true;
		title.scrollIntoView?.({ block: "start" });
		title.focus();
	}, [focusGroup, readOk]);
	return groupTitles;
}

/** The File group, first on the page: while Timber reads the file, when it could not, and once it did, with `description` and the rows given. */
function FileGroup({ description, children }: { description?: string; children: ReactNode }) {
	return (
		<SettingsGroupView title="File" {...(description === undefined ? {} : { description })}>
			<SettingsRows>{children}</SettingsRows>
		</SettingsGroupView>
	);
}

/** The File group when Timber could not read the file: why, and one Read again. No other group shows. */
function readFailure(failure: TimberFailure, reading: boolean, readAgain: () => Promise<void>) {
	return <FileGroup><ReadFailureRows failure={failure} reading={reading} readAgain={readAgain} /></FileGroup>;
}

/** The rows of a group Timber could not read the file for: why, and Read again. */
export function ReadFailureRows({ failure, reading, readAgain }: { failure: TimberFailure; reading: boolean; readAgain: () => Promise<void> }) {
	return (
		<>
			<TimberFailureDetails title="Could not read these settings" failure={failure} />
			<p className="dialog-note">Nothing can be changed here until Timber can read them. A file Timber cannot read is fixed in an editor.</p>
			<div className="button-row"><button type="button" className="button quiet" data-reserve="Read again" disabled={reading} onClick={() => void readAgain()}>{reading ? "Reading" : "Read again"}</button></div>
		</>
	);
}

/** Set up Timber's tooltip in Settings, Machine and Repository. */
export const SET_UP_TIMBER_TITLE = "Opens the setup wizard, which asks what timber setup asks and shows the Timber command before it saves. Settings closes.";
/**
 * Why Set up Timber cannot open: the wizard opens from a listed repository
 * that is there, which it also offers to set up, even for the machine defaults.
 */
export const setUpBlockedReason = (scope: TimberConfigScope) => scope === "machine"
	? "Add a repository first: the setup wizard opens from a repository, and also offers to set that repository up."
	: "This repository's folder is not there, so the setup wizard cannot open for it.";

/**
 * The repository the setup wizard opens in: the one shown, or for the
 * machine defaults the selected worktree's repository, else the first that
 * is there. Null when there is none, or the one shown is not there, as the
 * wizard shows only for a listed repository that is there.
 */
export function wizardRepository(state: Pick<AppState, "repositories" | "selection">, scope: TimberConfigScope, repository: string | null): string | null {
	const available = state.repositories.filter(candidate => candidate.available);
	const wanted = scope === "repository" ? repository : state.selection?.repository;
	const shown = available.find(candidate => candidate.path === wanted)?.path ?? null;
	return scope === "repository" ? shown : shown ?? available[0]?.path ?? null;
}

/**
 * Set up Timber in Settings: the setup wizard in place of Settings, on this
 * scope, set up or not, as the sidebar's prompt is gone once a repository
 * is. Off while a group saves, and, with its reason, when `wizard`, the
 * repository it opens from, is null.
 */
export function SetUpTimberButton({ scope, wizard, saving, onOpen }: { scope: TimberConfigScope; wizard: string | null; saving: boolean; onOpen: (repository: string) => void }) {
	if (wizard === null) return <button type="button" className="button quiet" disabled title={setUpBlockedReason(scope)}>Set up Timber</button>;
	return <button type="button" className="button quiet" disabled={saving} title={SET_UP_TIMBER_TITLE} onClick={() => onOpen(wizard)}>Set up Timber</button>;
}

/** The say-so a save needs to change a `.timber.toml` that Git tracks. */
export function TrackedFileChoice({ id, checked, disabled, onChange }: { id?: string; checked: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
	return (
		<div className="sidebar-error info" role="status">
			<p className="sidebar-error-title">Git tracks this {REPOSITORY_CONFIG_FILE}</p>
			<p className="sidebar-error-text">
				Saving changes the file in the working tree, so the change shows in Git status for everyone's next commit. The index is left alone.
			</p>
			<label className="check">
				<input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
				<span className="check-text">Change the tracked file with the next save</span>
			</label>
		</div>
	);
}

/** The File group once read: where the file is, the say-so a file that Git tracks needs, Set up Timber, and Read again. Its line says each group saves on its own. */
function fileGroup({ store, scope, settings, reading, anySaving, readAgain, trackedId, editTracked, setEditTracked }: ScopeParts, wizard: string | null) {
	return (
		<FileGroup description={TIMBER_SCOPE_TEXT.file}>
			<FileNote settings={settings} />
			{settings.tracked && <TrackedFileChoice id={trackedId} checked={editTracked} disabled={anySaving} onChange={setEditTracked} />}
			<div className="button-row">
				<SetUpTimberButton scope={scope} wizard={wizard} saving={anySaving} onOpen={repository => store.openDialog({ kind: "set-up-timber", repository, scope })} />
				<button type="button" className="button quiet" data-reserve="Read again" disabled={reading || anySaving} onClick={() => void readAgain()}>{reading ? "Reading" : "Read again"}</button>
			</div>
		</FileGroup>
	);
}

/**
 * Save one group through Timber. Once saved, `saved` runs first, the
 * tracked file needs the say-so again, the scope is read again, and then
 * `afterRead` runs.
 */
async function runSave(parts: ScopeParts, group: SettingsGroup, request: TimberSettingsSaveRequest, afterRead: () => void, saved = () => {}) {
	parts.running.current = true;
	// Told at once, not after a render, so an Escape right after Save cannot close the dialog in between.
	parts.reportSaving(true);
	parts.setOutcome(group, { state: "saving" });
	try {
		const answer = await parts.store.saveTimberSettings(request);
		if (answer.outcome === "saved") {
			saved();
			// Asked each time: the next save of a tracked file needs the say-so again.
			parts.setEditTracked(false);
			await parts.readAgain();
			afterRead();
		}
		parts.setOutcome(group, outcomeOfSave(answer, request.scope));
	} finally {
		parts.running.current = false;
		parts.reportSaving(false);
	}
}

async function saveWorkflows(parts: ScopeParts) {
	if (parts.running.current) return;
	const { scope, repository, settings } = parts;
	await runSave(parts, "workflows", {
		scope,
		repository,
		revision: settings.revision,
		values: valuesWithWorkflows(parts.workflowsDraft, settings.values),
		editTracked: parts.editingTracked,
		saveWorkflows: true,
	}, () => parts.setEditedWorkflows(null));
}

async function saveGroup(parts: ScopeParts, group: TimberGroup) {
	if (parts.running.current) return;
	const { scope, repository, settings, drafting: { setEdited } } = parts;
	const draft = parts.drafts[group];
	const logins = loginsToSave(group, draft, parts.machine);
	// The field says why. Nothing is sent, and the save never starts.
	if ("refused" in logins) return;
	const request = { scope, repository, revision: settings.revision, values: valuesWith(group, draft, settings.values), ...logins, editTracked: parts.editingTracked };
	const forget = () => setEdited(previous => {
		const { [group]: _saved, ...rest } = previous;
		return rest;
	});
	await runSave(parts, group, request, forget, () => {
		// A login is never shown again once it was sent.
		if (group === "tracking") setEdited(previous => ({ ...previous, tracking: { ...(draft as TrackingDraft), jiraEmail: "", jiraToken: "", linearKey: "", removeJira: false, removeLinear: false } }));
	});
}

function changeWorkflows(parts: ScopeParts, value: WorkflowsDraft) {
	parts.setEditedWorkflows({ value: settledWorkflows(value, parts.readWorkflows), base: structuredClone(parts.readWorkflows) });
	const outcome = parts.outcomes.workflows;
	if (outcome && typingPutsAway(outcome)) parts.setOutcome("workflows", IDLE);
}

function readAgainFor(parts: ScopeParts, group: SettingsGroup) {
	void parts.readAgain().then(() => parts.setOutcome(group, IDLE));
}

/** The props every group's fields take: its draft, a change to it, and Timber's messages about it. */
function groupProps<Group extends TimberGroup>(parts: ScopeParts, group: Group) {
	const outcome = parts.outcomes[group] ?? IDLE;
	return {
		draft: parts.drafts[group],
		onChange: (draft: GroupDrafts[Group]) => parts.drafting.change(group, draft, parts.outcomes[group], () => parts.setOutcome(group, IDLE)),
		scope: parts.scope,
		machine: parts.machine,
		messages: outcome.state === "invalid" ? outcome.fields : [],
	};
}

/** What holds the group's Save back besides its own fields. */
function waitsFor(parts: ScopeParts, outcome: GroupOutcome) {
	return { needsTracked: parts.needsTracked, anySaving: parts.anySaving, saving: outcome.state === "saving" };
}

/** Keeps the group's title, which can take the focus. */
function titleRefFor(parts: ScopeParts, group: SettingsGroup) {
	return (element: HTMLHeadingElement | null) => {
		parts.groupTitles.current[group] = element;
	};
}

function workflowsGroup(parts: ScopeParts) {
	const { scope, workflowsDraft, inheritedWorkflows, workflowForm } = parts;
	const group = "workflows";
	const outcome = parts.outcomes.workflows ?? IDLE;
	const changed = !sameValue(workflowsDraft, parts.readWorkflows);
	const messages = outcome.state === "invalid" ? outcome.fields : [];
	const names = workflowRows(scope, workflowsDraft, inheritedWorkflows).rows.map(row => row.name);
	return (
		<TimberGroupForm
			key={group}
			group={group}
			scope={scope}
			outcome={outcome}
			canSave={changed || workflowForm !== null}
			blocked={workflowsBlocked(workflowForm !== null, changed, waitsFor(parts, outcome))}
			editTracked={parts.editingTracked}
			onSave={() => void saveWorkflows(parts)}
			onReadAgain={() => readAgainFor(parts, group)}
			rest={workflowMessages(messages, names).rest}
			marked="The workflows it named are marked in the list."
			titleRef={titleRefFor(parts, group)}
			description={TIMBER_SCOPE_TEXT.groups.workflows}
		>
			<WorkflowsFields
				scope={scope}
				draft={workflowsDraft}
				onChange={value => changeWorkflows(parts, value)}
				inherited={inheritedWorkflows}
				form={workflowForm}
				onForm={parts.setWorkflowForm}
				messages={messages}
			/>
		</TimberGroupForm>
	);
}

function trackingFields(parts: ScopeParts) {
	const { scope, repository, settings, machine, drafts, drafting: { checks, check } } = parts;
	return (
		<TrackingCards {...groupProps(parts, "tracking")} values={settings.values} credentials={settings.credentials} checks={checks} onCheck={integration => void check(integration, { scope, repository, tracking: drafts.tracking, values: settings.values, machine })} busy={parts.anySaving} />
	);
}

/**
 * The Bitbucket login of the machine (issue 661): whether one is saved, the
 * email and token to save or replace it, removing it, and its check. What
 * was typed is kept here until it is saved, and never shown again after.
 * A save sends the machine settings as read, so only the login changes.
 */
function BitbucketLoginGroup({ parts }: { parts: ScopeParts }) {
	const login = parts.settings.credentials.bitbucket;
	if (login === null) {
		return (
			<SettingsGroupView title={SETTINGS_GROUP_TITLES.bitbucket}>
				<p className="dialog-note">{BITBUCKET_LOGIN_UNKNOWN}</p>
			</SettingsGroupView>
		);
	}
	return <BitbucketLoginForm parts={parts} login={login} />;
}

type BitbucketLogin = NonNullable<TimberSettingsSnapshot["credentials"]["bitbucket"]>;

/** Save the login as typed, unless a save is running. `cleared` runs once it went through. */
function saveBitbucketLogin(parts: ScopeParts, draft: BitbucketDraft, cleared: () => void) {
	if (parts.running.current) return;
	const { scope, repository, settings } = parts;
	void runSave(parts, "bitbucket", { scope, repository, revision: settings.revision, values: settings.values, credentials: bitbucketCredentials(draft), editTracked: false }, () => {}, cleared);
}

/** Typing puts a past outcome of the group away, as in every group. */
function putAwayOnTyping(parts: ScopeParts, group: SettingsGroup, outcome: GroupOutcome) {
	if (typingPutsAway(outcome)) parts.setOutcome(group, IDLE);
}

/** The Bitbucket login as a form, once Timber said whether one is saved. What was typed and its check live here. */
function BitbucketLoginForm({ parts, login }: { parts: ScopeParts; login: BitbucketLogin }) {
	const [typed, setDraft] = useState<BitbucketDraft>(EMPTY_BITBUCKET_DRAFT);
	const [check, setCheck] = useState<CheckOutcome | undefined>(undefined);
	const draft = settledBitbucketDraft(typed, login.state);
	const group = "bitbucket";
	const outcome = parts.outcomes.bitbucket ?? IDLE;
	const changed = bitbucketChanged(draft);
	const messages = bitbucketMessages(outcome);
	const change = (next: BitbucketDraft) => {
		setDraft(next);
		setCheck(undefined);
		putAwayOnTyping(parts, group, outcome);
	};
	// What was typed is never shown again, and a check of it no longer says what is saved.
	const cleared = () => {
		setDraft(EMPTY_BITBUCKET_DRAFT);
		setCheck(undefined);
	};
	const runCheck = async () => {
		setCheck({ state: "checking" });
		const result = await parts.store.checkTimberConnection({ scope: parts.scope, repository: parts.repository, integration: "bitbucket", values: parts.settings.values, ...bitbucketCheckCredentials(draft) });
		setCheck({ state: "done", result });
	};
	return (
		<TimberGroupForm
			group={group}
			scope={parts.scope}
			outcome={outcome}
			canSave={changed}
			blocked={groupBlocked(changed, false, waitsFor(parts, outcome))}
			editTracked={false}
			onSave={() => saveBitbucketLogin(parts, draft, cleared)}
			onReadAgain={() => readAgainFor(parts, group)}
			rest={messages.rest}
			titleRef={titleRefFor(parts, group)}
			description={BITBUCKET_LOGIN_DESCRIPTION}
		>
			<BitbucketLoginFields login={login} draft={draft} onChange={change} messages={messages.login} check={check} onCheck={() => void runCheck()} busy={parts.anySaving} />
		</TimberGroupForm>
	);
}

export interface BitbucketLoginFieldsProps {
	login: BitbucketLogin;
	draft: BitbucketDraft;
	onChange: (draft: BitbucketDraft) => void;
	/** Timber's messages about the login, shown at the token. */
	messages: readonly string[];
	check: CheckOutcome | undefined;
	onCheck: () => void;
	/** Nothing may start while a save runs. */
	busy: boolean;
}

/** Whether a Bitbucket login is saved, the email and token to save one, removing it, and its check. */
export function BitbucketLoginFields({ login, draft, onChange, messages, check, onCheck, busy }: BitbucketLoginFieldsProps) {
	const set = (change: Partial<BitbucketDraft>) => onChange({ ...draft, ...change });
	return (
		<SettingsRows>
			<p className="dialog-note">{describeBitbucketLogin(login)}</p>
			<TextField label="Bitbucket email" value={draft.email} onChange={email => set({ email, remove: false })} messages={[]} mono={false} kind="email" hint="Your Atlassian account email." />
			<TextField label="Bitbucket API token" value={draft.token} onChange={token => set({ token, remove: false })} messages={messages} kind="secret" hint="Kept by Timber in its private store, for every repository on this machine." />
			{login.state === "saved" && (
				<label className="check">
					<input type="checkbox" checked={draft.remove} onChange={event => set({ remove: event.target.checked, email: "", token: "" })} />
					<span className="check-text">Remove the saved Bitbucket login</span>
				</label>
			)}
			<ConnectionTest integration="bitbucket" scope="machine" outcome={check} onCheck={onCheck} busy={busy} />
		</SettingsRows>
	);
}

/** The fields of each of Timber's own groups, by group. */
const GROUP_FIELDS: Record<TimberGroup, (parts: ScopeParts) => ReactNode> = {
	editor: parts => <SettingsRows><LauncherFields kind="editor" {...groupProps(parts, "editor")} /></SettingsRows>,
	agent: parts => <SettingsRows><LauncherFields kind="agent" {...groupProps(parts, "agent")} /></SettingsRows>,
	git: parts => <SettingsRows><GitFields {...groupProps(parts, "git")} grouped /></SettingsRows>,
	scripts: parts => <SettingsRows><ScriptsFields {...groupProps(parts, "scripts")} grouped /></SettingsRows>,
	copied: parts => <SettingsRows><CopiedFields {...groupProps(parts, "copied")} grouped /></SettingsRows>,
	tracking: trackingFields,
};

/** The fields of one of Timber's own groups. */
function groupFields(parts: ScopeParts, group: TimberGroup) {
	return GROUP_FIELDS[group](parts);
}

/** A group's line, when it has one, and for Editor the link to the app's own editor. */
function groupLine(group: TimberGroup): { description?: string; related?: ReactNode } {
	const description = (TIMBER_SCOPE_TEXT.groups as Partial<Record<TimberGroup, string>>)[group];
	return {
		...(description === undefined ? {} : { description }),
		...(group === "editor" ? { related: <SettingsLinks label="The app's editor" sections={["editor"]} /> } : {}),
	};
}

function timberGroup(parts: ScopeParts, group: TimberGroup) {
	const outcome = parts.outcomes[group] ?? IDLE;
	const changed = groupChanged(group, parts.drafts[group], parts.settings.values);
	const jiraTokenWrong = group === "tracking" && jiraTokenProblem(parts.drafts.tracking, parts.machine) !== null;
	return (
		<TimberGroupForm
			key={group}
			group={group}
			scope={parts.scope}
			outcome={outcome}
			canSave={changed}
			blocked={groupBlocked(changed, jiraTokenWrong, waitsFor(parts, outcome))}
			editTracked={parts.editingTracked}
			onSave={() => void saveGroup(parts, group)}
			onReadAgain={() => readAgainFor(parts, group)}
			titleRef={titleRefFor(parts, group)}
			{...groupLine(group)}
		>
			<RowRemovedContext value={rowRemover(outcome, next => parts.setOutcome(group, next))}>
				{groupFields(parts, group)}
			</RowRemovedContext>
		</TimberGroupForm>
	);
}

/** What a scope keeps while it shows: what was typed, the outcomes of saves, the say-so for a tracked file, and the titles that can take the focus. */
function useScopeEditing(focusGroup: SettingsGroup | null, readOk: boolean) {
	const drafting = useTimberDrafts();
	// The named workflows as edited, kept until saved as the other groups' fields are, and the workflow form, which is not.
	// `base` is the read the edits started from, so they can be put back onto a newer read by name.
	const [editedWorkflows, setEditedWorkflows] = useState<WorkflowsEdit | null>(null);
	const [workflowForm, setWorkflowForm] = useState<WorkflowForm | null>(null);
	const [outcomes, setOutcomes] = useState<Partial<Record<SettingsGroup, GroupOutcome>>>({});
	const [editTracked, setEditTracked] = useState(false);
	const trackedId = useId();
	// A ref, not the state: a second Enter can arrive before the next render.
	const running = useRef(false);
	const groupTitles = useFocusGroupOnce(focusGroup, readOk);
	return { drafting, editedWorkflows, setEditedWorkflows, workflowForm, setWorkflowForm, outcomes, setOutcomes, editTracked, setEditTracked, trackedId, running, groupTitles };
}

/** Everything the groups draw from, once the scope was read. */
function scopeParts(
	base: Pick<ScopeParts, "store" | "scope" | "repository" | "settings" | "reading" | "readAgain" | "reportSaving">,
	machineRead: TimberSettingsReadResult | null,
	{ editedWorkflows, outcomes, setOutcomes, editTracked, ...editing }: ReturnType<typeof useScopeEditing>,
): ScopeParts {
	const { scope, settings } = base;
	return {
		...base,
		...editing,
		...scopeWorkflows(scope, settings, machineRead, editedWorkflows),
		drafts: { ...draftsOf(settings.values), ...editing.drafting.edited },
		outcomes,
		setOutcome: (group, outcome) => setOutcomes(previous => ({ ...previous, [group]: outcome })),
		editTracked,
		editingTracked: settings.tracked && editTracked,
		needsTracked: settings.tracked && !editTracked,
		anySaving: Object.values(outcomes).some(outcome => outcome?.state === "saving"),
	};
}

/**
 * Every group of one scope, read and saved through Timber. Each group keeps
 * what was typed in it until it is saved, also across reading again, and
 * saves only its own fields on top of what was last read.
 */
export function TimberScopeSettings({ scope, repository, focusGroup = null, workflow = null }: {
	scope: TimberConfigScope;
	repository: string | null;
	/** A group to bring into view and focus once the settings are read, such as Issue tracking when opened from the Issues board. */
	focusGroup?: SettingsGroup | null;
	/** The workflow whose form opens once the settings are read, as from the Workflows view. */
	workflow?: string | null;
}) {
	const store = useStore();
	const state = useAppState();
	const { reportSaving } = useContext(SettingsSavingContext);
	const key = `${scope}:${repository ?? ""}`;
	const [read, readAgain] = useTimberRead({ scope, repository }, key);
	const [machineRead] = useTimberRead(scope === "repository" ? { scope: "machine", repository: null } : null, key);
	const editing = useScopeEditing(focusGroup, read.result?.outcome === "read");
	useWorkflowFormOnce(workflow, read.result, editing.setWorkflowForm);

	const result = read.result;
	if (result === null) return <FileGroup><p className="timber-file-path" role="status">Reading</p></FileGroup>;
	if (result.outcome === "failed") return readFailure(result.failure, read.reading, readAgain);
	const parts = scopeParts({ store, scope, repository, settings: result.settings, reading: read.reading, readAgain, reportSaving }, machineRead.result, editing);

	return (
		<>
			{fileGroup(parts, wizardRepository(state, scope, repository))}
			{scopeGroups(scope).map(group => group === "workflows" ? workflowsGroup(parts) : group === "bitbucket" ? <BitbucketLoginGroup key={group} parts={parts} /> : timberGroup(parts, group))}
		</>
	);
}

/** Once, when the settings are first read: the workflow form Settings was opened at, if the scope has that form (`askedWorkflowForm`). */
function useWorkflowFormOnce(target: string | null, read: TimberSettingsReadResult | null, setForm: (form: WorkflowForm | null) => void) {
	const opened = useRef(false);
	useEffect(() => {
		if (target === null || opened.current || read?.outcome !== "read") return;
		opened.current = true;
		setForm(askedWorkflowForm(read.settings.values.workflows as WorkflowsDraft, target));
	}, [target, read, setForm]);
}

/** The group of Timber's settings Settings was opened at, or null for one on another page, such as Agents' Rebase conflicts. */
function timberFocus(group: SettingsFocusGroup | undefined): SettingsGroup | null {
	return group === undefined || group === "rebase-conflicts" || group === "rebase-conflicts-repository" ? null : group;
}

/** Timber's defaults for every repository on this machine, read and saved through Timber. */
export function MachineSection() {
	const { dialog } = useAppState();
	// Opened at a group, such as the Bitbucket login from a worktree's "PRs need Bitbucket sign-in": that group takes the focus once read.
	const asked = dialog?.kind === "settings" && dialog.section === "machine" ? dialog : null;
	const focusGroup = asked === null ? null : timberFocus(asked.group);
	return (
		<SettingsPage title="Machine" description={TIMBER_SCOPE_TEXT.machine}>
			<TimberScopeSettings scope="machine" repository={null} focusGroup={focusGroup} workflow={asked?.workflow ?? null} />
		</SettingsPage>
	);
}

/** The repository whose settings show, chosen in the page's header, where it stays while the groups under it are drawn anew for another. */
function RepositoryPicker({ repositories, repository, onChoose }: { repositories: AppState["repositories"]; repository: string; onChoose: (path: string) => void }) {
	const pickerId = useId();
	return (
		<div className="field settings-scope-picker">
			<label className="field-label" htmlFor={pickerId}>Repository</label>
			<select id={pickerId} className="field-input" value={repository} onChange={event => onChoose(event.target.value)}>
				{repositories.map(candidate => <option key={candidate.path} value={candidate.path}>{candidate.name}</option>)}
			</select>
		</div>
	);
}

/** One repository's Timber settings, read and saved through Timber, with the repository chosen here. */
export function RepositorySection() {
	const state = useAppState();
	const { repositories } = state;
	// Opened at a repository, such as from its Issues board or its menu: that one, until another is chosen.
	const asked = state.dialog?.kind === "settings" ? state.dialog : null;
	const [chosen, setChosen] = useState<string | null>(asked?.repository ?? null);
	// The group asked for takes the focus once: coming back to the repository later leaves the focus on the picker.
	const [askedShown, setAskedShown] = useState(true);
	// The repository of the selected worktree until another is chosen.
	const fallback = state.selection?.repository ?? repositories[0]?.path ?? null;
	const repository = chosen !== null && repositories.some(candidate => candidate.path === chosen) ? chosen : fallback;
	const focusGroup = askedShown && asked?.repository !== undefined && asked.repository === repository ? timberFocus(asked.group) : null;
	const choose = (path: string) => {
		setChosen(path);
		setAskedShown(false);
	};
	return (
		<SettingsPage
			title="Repository"
			description={TIMBER_SCOPE_TEXT.repository}
			related={repository === null ? undefined : <RepositoryPicker repositories={repositories} repository={repository} onChoose={choose} />}
		>
			{repository === null
				? <p className="dialog-note">{TIMBER_SCOPE_TEXT.noRepository}</p>
				// A new repository starts afresh: nothing typed for another one carries over.
				: (
					<>
						<TimberScopeSettings key={repository} scope="repository" repository={repository} focusGroup={focusGroup} workflow={focusGroup === null ? null : asked?.workflow ?? null} />
						<ReviewsGroup key={`reviews:${repository}`} repository={repository} />
					</>
				)}
		</SettingsPage>
	);
}
